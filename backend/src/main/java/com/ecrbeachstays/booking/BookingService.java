package com.ecrbeachstays.booking;

import com.ecrbeachstays.auth.Profile;
import com.ecrbeachstays.common.*;
import com.ecrbeachstays.config.AppProperties;
import com.ecrbeachstays.notify.Notifier;
import com.ecrbeachstays.pricing.*;
import com.ecrbeachstays.property.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

import static com.ecrbeachstays.common.ApiException.conflict;
import static com.ecrbeachstays.common.ApiException.invalid;

/**
 * The life of a booking. Every method that changes one locks the property first, then the booking,
 * always in that order, so two requests can never interleave or deadlock.
 */
@Service
public class BookingService {
    private static final int MAX_OPEN_HOLDS = 2;

    public record Guest(String name, String email, String phone, String specialRequests) {}

    public record CancellationQuote(int daysBefore, int refundPercent, long paid, long refund) {}

    record PolicyRule(int daysBefore, int refundPercent) {}

    private final Db db;
    private final PropertyStore properties;
    private final PricingService pricing;
    private final AvailabilityService availability;
    private final Notifier notifier;
    private final Audit audit;
    private final AppProperties app;
    private final Clock clock;

    BookingService(Db db, PropertyStore properties, PricingService pricing, AvailabilityService availability,
                   Notifier notifier, Audit audit, AppProperties app, Clock clock) {
        this.db = db;
        this.properties = properties;
        this.pricing = pricing;
        this.availability = availability;
        this.notifier = notifier;
        this.audit = audit;
        this.app = app;
        this.clock = clock;
    }

    public Booking get(UUID id) {
        return db.one(Booking.class, "select " + Booking.COLUMNS + " from ecr.booking_overview where id = :id", "id", id)
                .orElseThrow(() -> ApiException.notFound("Booking"));
    }

    /** Must run inside a transaction. */
    public Booking lock(UUID id) {
        properties.lock(get(id).propertyId());
        db.sql("select id from ecr.bookings where id = :id for update", "id", id).query(UUID.class).single();
        return get(id);
    }

    /**
     * Customer checkout: reserves the rooms for a few minutes while they pay.
     *
     * @param requestId identifies one attempt; sending it again returns the booking already made. May be null.
     */
    @Transactional
    public UUID hold(Stay stay, Guest guest, Profile customer, long expectedTotal, UUID requestId) {
        Property p = properties.lock(stay.propertyId());
        // Lock the customer too, so parallel requests for different properties cannot dodge the limit
        db.sql("select id from ecr.profiles where id = :c for update", "c", customer.id()).query(UUID.class).single();
        UUID made = requestId == null ? null : alreadyMade(requestId, stay, customer.id());
        if (made != null) return made;
        int open = db.sql("select count(*) from ecr.bookings where customer_id = :c and status = 'HELD'", "c", customer.id())
                .query(Integer.class).single();
        if (open >= MAX_OPEN_HOLDS) {
            throw conflict("TOO_MANY_HOLDS", "Please finish or cancel your unpaid booking first");
        }
        Quote quote = lockedQuote(stay, customer.id(), false);
        if (quote.total() != expectedTotal) {
            throw conflict("PRICE_CHANGED", "The price has changed. Please review the new total.");
        }
        List<Property.Room> rooms = pricing.selectedRooms(p, stay);
        availability.requireFree(p, rooms, stay);
        boolean free = quote.total() == 0;
        UUID id = insert(stay, guest, customer.id(), quote, p, free ? "CONFIRMED" : "HELD", "WEBSITE", null, requestId);
        availability.occupy(id, p, rooms, stay);
        if (free) notifier.bookingConfirmed(get(id));
        return id;
    }

    /** Both locks are held here, so a repeated request waits for the first one and then finds its booking. */
    private UUID alreadyMade(UUID requestId, Stay stay, UUID customerId) {
        UUID id = db.one(UUID.class, "select id from ecr.bookings where customer_id = :c and request_id = :r", "c", customerId, "r", requestId).orElse(null);
        if (id == null) return null;
        Booking b = get(id);
        if (!b.propertyId().equals(stay.propertyId()) || !b.mode().equals(stay.mode().name())
                || !b.checkIn().equals(stay.checkIn()) || !b.checkOut().equals(stay.checkOut())) {
            throw conflict("REQUEST_REUSED", "Your booking details changed. Please try again.");
        }
        return id;
    }

    /** Walk-in, phone or external booking entered by staff, or the request of a guest that they accept. Confirmed straight away.
     *  @param customer the account that follows this booking, or null */
    @Transactional
    public UUID createByStaff(Stay stay, Guest guest, UUID customer, String source, Long agreedTotal, Profile staff) {
        Property p = properties.lock(stay.propertyId());
        Quote quote = withAgreedTotal(lockedQuote(stay, null, true), agreedTotal);
        List<Property.Room> rooms = pricing.selectedRooms(p, stay);
        availability.requireFree(p, rooms, stay);
        UUID id = insert(stay, guest, customer, quote, p, "CONFIRMED", source, staff.id(), null);
        availability.occupy(id, p, rooms, stay);
        audit.log(staff.id(), "CREATE", "booking", id, p.id(), Map.of("source", source, "total", quote.total()));
        notifier.bookingConfirmed(get(id));
        return id;
    }

    /** Change dates, rooms or guests of a confirmed booking. The new price is today's price unless one is agreed. */
    @Transactional
    public void modify(UUID id, Stay stay, Long agreedTotal, String reason, Profile staff) {
        Booking old = lock(id);
        if (!old.is("CONFIRMED", "CHECKED_IN")) throw conflict("WRONG_STATUS", "Only active bookings can be changed");
        if (!old.propertyId().equals(stay.propertyId())) throw invalid("WRONG_PROPERTY", "A booking cannot move to another property");
        Property p = properties.get(stay.propertyId());
        Quote quote = withAgreedTotal(lockedQuote(stay, old.customerId(), true), agreedTotal);
        List<Property.Room> rooms = pricing.selectedRooms(p, stay);
        db.update("delete from ecr.room_occupancy where booking_id = :b", "b", id);
        availability.requireFree(p, rooms, stay);
        availability.occupy(id, p, rooms, stay);
        db.update("""
                update ecr.bookings set mode = :mode, check_in = :in, check_out = :out, adults = :adults, children = :children,
                  subtotal = :subtotal, addon_total = :addons, discount_total = :discount, tax_total = :tax, total = :total,
                  advance_due = :advance, discount_id = :discountId, non_refundable = :nr, price_breakdown = :breakdown::jsonb
                where id = :id""",
                "mode", stay.mode().name(), "in", stay.checkIn(), "out", stay.checkOut(), "adults", stay.adults(), "children", stay.children(),
                "subtotal", quote.subtotal(), "addons", quote.addonTotal(), "discount", quote.discountTotal(), "tax", quote.taxTotal(),
                "total", quote.total(), "advance", quote.advanceDue(), "discountId", quote.discountId(), "nr", quote.nonRefundable(),
                "breakdown", db.json(quote), "id", id);
        audit.log(staff.id(), "MODIFY", "booking", id, p.id(), Map.of("reason", reason,
                "from", old.checkIn() + " to " + old.checkOut(), "to", stay.checkIn() + " to " + stay.checkOut(),
                "oldTotal", old.total(), "newTotal", quote.total()));
        notifier.bookingChanged(get(id));
    }

    /** What the guest would get back right now, using the policy saved when they booked. */
    public CancellationQuote cancellationQuote(Booking b) {
        LocalDate today = properties.get(b.propertyId()).today(clock);
        int days = (int) ChronoUnit.DAYS.between(today, b.checkIn());
        int percent = b.nonRefundable() ? 0 : Arrays.stream(db.fromJson(b.cancellationPolicy(), PolicyRule[].class))
                .filter(r -> r.daysBefore <= days).max(Comparator.comparingInt(PolicyRule::daysBefore))
                .map(PolicyRule::refundPercent).orElse(0);
        long refundable = Math.max(0, b.paid() - reservedRefunds(b.id()));
        return new CancellationQuote(days, percent, b.paid(), refundable * percent / 100);
    }

    /**
     * @param refund amount to send for refund approval; null applies the cancellation policy
     * @param actor  null when the system cancels
     */
    @Transactional
    public void cancel(UUID id, String reason, Long refund, Long expectedRefund, boolean byCustomer, UUID actor) {
        Booking b = lock(id);
        if (!b.is("HELD", "CONFIRMED")) throw conflict("WRONG_STATUS", "This booking can no longer be cancelled");
        CancellationQuote q = cancellationQuote(b);
        if (byCustomer && q.daysBefore < 0) throw conflict("STAY_STARTED", "This stay has already started. Please contact us.");
        long amount = refund == null ? q.refund : refund;
        if (expectedRefund != null && expectedRefund != amount) {
            throw conflict("REFUND_CHANGED", "The refund amount has changed. Please review it again.");
        }
        db.update("update ecr.bookings set status = 'CANCELLED', cancel_reason = :r, cancelled_at = now() where id = :id", "r", reason, "id", id);
        availability.release(id);
        if (amount > 0) requestRefund(id, amount, "Cancellation: " + reason, actor);
        audit.log(actor, "CANCEL", "booking", id, b.propertyId(), Map.of("reason", reason, "refundRequested", amount));
        if (!b.is("HELD")) notifier.bookingCancelled(get(id), amount);
    }

    /** Splits the amount over the booking's payments, newest first. Each part waits for approval. */
    @Transactional
    public void requestRefund(UUID bookingId, long amount, String reason, UUID actor) {
        lock(bookingId);
        record Left(UUID id, long remaining) {}
        List<Left> payments = db.sql("""
                select p.id, p.amount - coalesce((select sum(r.amount) from ecr.refunds r
                                                  where r.payment_id = p.id and r.status <> 'REJECTED'), 0) as remaining
                from ecr.payments p where p.booking_id = :b and p.status = 'CAPTURED' order by p.captured_at desc""", "b", bookingId)
                .query(Left.class).list();
        long left = amount;
        for (Left p : payments) {
            long part = Math.min(left, p.remaining);
            if (part <= 0) continue;
            db.update("""
                    insert into ecr.refunds (booking_id, payment_id, amount, status, reason, requested_by)
                    values (:b, :p, :a, 'REQUESTED', :r, :by)""", "b", bookingId, "p", p.id, "a", part, "r", reason, "by", actor);
            left -= part;
        }
        if (left > 0) throw invalid("REFUND_TOO_LARGE", "The refund is more than the amount still refundable");
    }

    /** Refunds already promised or paid. A failed one still counts, because it can be retried. */
    private long reservedRefunds(UUID bookingId) {
        return db.sql("select coalesce(sum(amount), 0)::bigint from ecr.refunds where booking_id = :b and status <> 'REJECTED'", "b", bookingId)
                .query(Long.class).single();
    }

    /** Called with the booking locked, right after a payment was recorded. Returns false if the money must go back. */
    @Transactional
    public boolean onPaymentCaptured(UUID id) {
        Booking b = lock(id);
        if (b.is("HELD") || (b.is("EXPIRED") && !b.checkIn().isBefore(properties.get(b.propertyId()).today(clock)) && availability.reacquire(id))) {
            db.update("update ecr.bookings set status = 'CONFIRMED', hold_expires_at = null where id = :id", "id", id);
            notifier.bookingConfirmed(get(id));
            return true;
        }
        return !b.is("EXPIRED", "CANCELLED");
    }

    @Transactional
    public void expireHold(UUID id) {
        Booking b = lock(id);
        if (!b.is("HELD") || b.holdExpiresAt().isAfter(clock.instant())) return;
        db.update("update ecr.bookings set status = 'EXPIRED' where id = :id", "id", id);
        availability.release(id);
    }

    @Transactional
    public void checkIn(UUID id, Profile staff) {
        Booking b = lock(id);
        LocalDate today = properties.get(b.propertyId()).today(clock);
        if (!b.is("CONFIRMED")) throw conflict("WRONG_STATUS", "Only a confirmed booking can be checked in");
        if (today.isBefore(b.checkIn())) throw conflict("TOO_EARLY", "This stay starts on " + b.checkIn());
        if (!today.isBefore(b.over())) throw conflict("TOO_LATE", "This stay ended on " + b.checkOut());
        db.update("update ecr.bookings set status = 'CHECKED_IN', checked_in_at = now() where id = :id", "id", id);
        housekeeping(id, "OCCUPIED");
        audit.log(staff.id(), "CHECK_IN", "booking", id, b.propertyId(), null);
    }

    /** Leaving early frees the remaining nights. */
    @Transactional
    public void checkOut(UUID id, Profile staff) {
        Booking b = lock(id);
        if (!b.is("CHECKED_IN")) throw conflict("WRONG_STATUS", "This guest is not checked in");
        Property p = properties.get(b.propertyId());
        LocalDate today = p.today(clock);
        LocalDate left = today.isAfter(b.checkIn()) ? today : b.checkIn().plusDays(1);
        if (left.isBefore(b.checkOut())) {
            db.update("update ecr.room_occupancy set stay = daterange(:in, :until) where booking_id = :b and active",
                    "in", b.checkIn(), "until", p.occupiedUntil(left), "b", id);
        }
        db.update("update ecr.bookings set status = 'CHECKED_OUT', checked_out_at = now() where id = :id", "id", id);
        housekeeping(id, "CLEANING");
        audit.log(staff.id(), "CHECK_OUT", "booking", id, b.propertyId(), Map.of("balance", b.balance()));
    }

    @Transactional
    public void noShow(UUID id, Profile staff) {
        Booking b = lock(id);
        if (!b.is("CONFIRMED") || !properties.get(b.propertyId()).today(clock).isAfter(b.checkIn())) {
            throw conflict("WRONG_STATUS", "A no-show can be marked from the day after check-in");
        }
        db.update("update ecr.bookings set status = 'NO_SHOW' where id = :id", "id", id);
        availability.release(id);
        audit.log(staff.id(), "NO_SHOW", "booking", id, b.propertyId(), null);
    }

    /** Takes a booking away for good and frees its dates. One that money was taken for stays: the accounts need it. */
    @Transactional
    public void delete(UUID id, Profile owner) {
        Booking b = lock(id);
        if (b.is("HELD")) throw conflict("WRONG_STATUS", "A guest is paying for this booking right now. Cancel it first");
        if (db.exists("select 1 from ecr.payments where booking_id = :b and status = 'CAPTURED'", "b", id)
                || db.exists("select 1 from ecr.security_deposits where booking_id = :b and collected > 0", "b", id)) {
            throw conflict("MONEY_RECEIVED", "Money was received for this booking, so it stays in your accounts. You can cancel it instead");
        }
        // An order at Razorpay can still be paid for a while, and that money must find its booking
        if (db.exists("select 1 from ecr.payments where booking_id = :b and created_at > now() - interval '1 day'", "b", id)) {
            throw conflict("PAYMENT_OPEN", "The guest started to pay online less than a day ago. Please try again tomorrow");
        }
        db.update("update ecr.enquiries set booking_id = null where booking_id = :b", "b", id);
        for (String table : List.of("notifications", "reviews", "security_deposits", "payments", "room_occupancy")) {
            db.update("delete from ecr." + table + " where booking_id = :b", "b", id);
        }
        db.update("delete from ecr.bookings where id = :b", "b", id);
        audit.log(owner.id(), "DELETE", "booking", id, b.propertyId(), Map.of("reference", b.reference(), "guest", b.guestName(), "status", b.status(),
                "checkIn", b.checkIn().toString(), "checkOut", b.checkOut().toString()));
    }

    private void housekeeping(UUID bookingId, String status) {
        db.update("""
                update ecr.rooms set housekeeping_status = :s
                where id in (select room_id from ecr.room_occupancy where booking_id = :b)""", "s", status, "b", bookingId);
    }

    /** Locks the chosen offer and prices again, so a usage limit cannot be passed by two guests at once. */
    private Quote lockedQuote(Stay stay, UUID customerId, boolean staff) {
        Quote q = pricing.quote(stay, customerId, staff);
        if (q.discountId() == null) return q;
        db.sql("select id from ecr.discounts where id = :d for update", "d", q.discountId()).query(UUID.class).single();
        return pricing.quote(stay, customerId, staff);
    }

    /** Staff agreed a different price: show the difference as its own line. */
    private static Quote withAgreedTotal(Quote q, Long agreed) {
        if (agreed == null || agreed == q.total()) return q;
        List<Quote.Line> lines = new ArrayList<>(q.lines());
        lines.add(new Quote.Line("Agreed price adjustment", agreed - q.total()));
        long extraDiscount = Math.max(0, q.total() - agreed);
        return new Quote(q.nights(), q.nightly(), lines, q.subtotal() + Math.max(0, agreed - q.total()), q.addonTotal(),
                q.discountTotal() + extraDiscount, q.taxTotal(), agreed, Math.min(q.advanceDue(), agreed), q.securityDeposit(),
                q.discountId(), q.discountName(), q.nonRefundable());
    }

    private UUID insert(Stay s, Guest g, UUID customerId, Quote q, Property p, String status, String source, UUID createdBy,
                        UUID requestId) {
        return db.sql("""
                insert into ecr.bookings (property_id, customer_id, guest_name, guest_email, guest_phone, mode, check_in, check_out,
                  adults, children, status, source, hold_expires_at, subtotal, addon_total, discount_total, tax_total, total, advance_due,
                  security_deposit, discount_id, non_refundable, price_breakdown, cancellation_policy, special_requests, created_by, request_id)
                values (:p, :c, :name, :email::text, nullif(:phone::text, ''), :mode, :in, :out, :adults, :children, :status, :source,
                  case when :status = 'HELD' then :now::timestamptz + make_interval(mins => :mins) end,
                  :subtotal, :addons, :discount, :tax, :total, :advance, :deposit, :discountId, :nr, :breakdown::jsonb, :policy::jsonb,
                  coalesce(:requests::text, ''), :by, :requestId)
                returning id""",
                "p", p.id(), "c", customerId, "name", g.name().trim(), "email", g.email(), "phone", g.phone(), "mode", s.mode().name(),
                "in", s.checkIn(), "out", s.checkOut(), "adults", s.adults(), "children", s.children(), "status", status, "source", source,
                "now", clock.instant().toString(), "mins", app.holdMinutes(), "subtotal", q.subtotal(), "addons", q.addonTotal(),
                "discount", q.discountTotal(), "tax", q.taxTotal(), "total", q.total(), "advance", q.advanceDue(),
                "deposit", q.securityDeposit(), "discountId", q.discountId(), "nr", q.nonRefundable(), "breakdown", db.json(q),
                "policy", p.cancellationPolicy(), "requests", g.specialRequests(), "by", createdBy, "requestId", requestId)
                .query(UUID.class).single();
    }
}
