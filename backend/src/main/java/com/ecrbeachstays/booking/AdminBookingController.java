package com.ecrbeachstays.booking;

import com.ecrbeachstays.auth.*;
import com.ecrbeachstays.common.*;
import com.ecrbeachstays.pricing.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("/api/admin/bookings")
class AdminBookingController {
    record NewBooking(@NotNull @Valid Stay stay, @NotNull @Pattern(regexp = "WALK_IN|PHONE|EXTERNAL") String source,
                      @NotBlank @Size(max = 120) String guestName, @Email @Size(max = 200) String guestEmail,
                      @Pattern(regexp = CustomerBookingController.PHONE, message = "is not a valid phone number") String guestPhone,
                      @Size(max = 1000) String specialRequests, @Min(0) Long agreedTotal, UUID enquiryId) {}
    record Modify(@NotNull @Valid Stay stay, @Min(0) Long agreedTotal, @NotBlank @Size(max = 500) String reason) {}
    record Cancel(@NotBlank @Size(max = 500) String reason, @Min(0) Long refund) {}
    record Deposit(@Min(0) long collected, @Min(0) long deducted, @NotNull @Size(max = 500) String reason,
                   @NotNull @Pattern(regexp = "HELD|RETURNED") String status) {}

    private static final int PAGE = 50;
    private final BookingService bookings;
    private final BookingViews views;
    private final BookingDocuments documents;
    private final PricingService pricing;
    private final Access access;
    private final Audit audit;
    private final Db db;

    AdminBookingController(BookingService bookings, BookingViews views, BookingDocuments documents, PricingService pricing,
                           Access access, Audit audit, Db db) {
        this.bookings = bookings;
        this.views = views;
        this.documents = documents;
        this.pricing = pricing;
        this.access = access;
        this.audit = audit;
        this.db = db;
    }

    /** `view`: "coming" for guests who are here or still to come, "calendar" for all that take up dates. Both in the order of arrival. */
    @GetMapping
    Map<String, Object> search(@RequestParam(required = false) String q, @RequestParam(required = false) UUID propertyId,
                               @RequestParam(required = false) UUID customerId,
                               @RequestParam(required = false) String status, @RequestParam(required = false) String paymentStatus,
                               @RequestParam(required = false) String source,
                               @RequestParam(required = false) LocalDate stayFrom, @RequestParam(required = false) LocalDate stayTo,
                               @RequestParam(required = false) LocalDate bookedFrom, @RequestParam(required = false) LocalDate bookedTo,
                               @RequestParam(defaultValue = "") String view, @RequestParam(defaultValue = "0") @Min(0) int page) {
        List<Map<String, Object>> rows = db.rows("""
                select id, reference, guest_name, guest_email, guest_phone, property_id, property_name, room_names, mode, check_in, check_out,
                       adults, children, status, source, total, discount_total, paid, refunded, balance, payment_status, created_at,
                       p.check_in_time, p.check_out_time, p.day_from, p.day_until, m.paid_by, m.paid_at, count(*) over () as matches
                from ecr.booking_overview b
                join (select id as villa, check_in_time, check_out_time, day_from, day_until from ecr.properties) p on p.villa = b.property_id
                cross join lateral (select array_agg(distinct method) as paid_by, max(captured_at) as paid_at
                                    from ecr.payments x where x.booking_id = b.id and x.status = 'CAPTURED') m where""" + Access.scoped("b.property_id") + """
                  and (:q::text is null or position(lower(:q) in lower(concat_ws(' ', reference, guest_name, guest_email, guest_phone))) > 0)
                  and (:property::uuid is null or property_id = :property) and (:customer::uuid is null or customer_id = :customer)
                  and (:status::text is null or status = :status)
                  and (:paymentStatus::text is null or payment_status = :paymentStatus) and (:source::text is null or source = :source)
                  and (:stayFrom::date is null or check_out > :stayFrom or check_in = :stayFrom) and (:stayTo::date is null or check_in <= :stayTo)
                  and (:bookedFrom::date is null or (created_at at time zone 'Asia/Kolkata')::date >= :bookedFrom)
                  and (:bookedTo::date is null or (created_at at time zone 'Asia/Kolkata')::date <= :bookedTo)
                  and (:view <> 'coming' or status = 'CHECKED_IN' or status = 'CONFIRMED' and check_out >= (now() at time zone 'Asia/Kolkata')::date)
                  and (:view <> 'calendar' or status in ('HELD','CONFIRMED','CHECKED_IN','CHECKED_OUT'))
                order by case when :view <> '' then check_in end, created_at desc, id limit :limit offset :offset""",
                "view", view,
                "scope", access.scope(Permission.VIEW_BOOKINGS), "q", q == null || q.isBlank() ? null : q.trim(), "property", propertyId,
                "customer", customerId, "status", status, "paymentStatus", paymentStatus, "source", source, "stayFrom", stayFrom, "stayTo", stayTo,
                "bookedFrom", bookedFrom, "bookedTo", bookedTo, "limit", PAGE, "offset", (long) page * PAGE);
        Object matches = rows.isEmpty() ? 0 : rows.getFirst().get("matches");
        rows.forEach(r -> r.remove("matches"));
        return Map.of("items", rows, "total", matches, "pageSize", PAGE);
    }

    @GetMapping("/{id}")
    Map<String, Object> one(@PathVariable UUID id) {
        Booking b = check(Permission.VIEW_BOOKINGS, id);
        Map<String, Object> view = views.full(id);
        if (b.is("HELD", "CONFIRMED")) view.put("cancellation", bookings.cancellationQuote(b));
        view.put("deposit", db.row("select collected, deducted, reason, status, updated_at from ecr.security_deposits where booking_id = :b", "b", id).orElse(null));
        view.put("history", db.rows("""
                select a.action, a.details, a.created_at, p.full_name as by from ecr.audit_log a left join ecr.profiles p on p.id = a.actor_id
                where a.entity = 'booking' and a.entity_id = :b order by a.id""", "b", id.toString()));
        return view;
    }

    /** What the QR code on the voucher contains. */
    @GetMapping("/by-voucher/{token}")
    Map<String, Object> byVoucher(@PathVariable UUID token) {
        UUID id = db.one(UUID.class, "select id from ecr.bookings where voucher_token = :t", "t", token).orElseThrow(() -> ApiException.notFound("Voucher"));
        return one(id);
    }

    @PostMapping("/quote")
    Quote quote(@Valid @RequestBody Stay stay) {
        access.require(Permission.MANAGE_BOOKINGS, stay.propertyId());
        return pricing.quote(stay, null, true);
    }

    /** With `enquiryId` this accepts the booking request of a guest, who then follows the booking in their account. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> create(@Valid @RequestBody NewBooking in) {
        Profile staff = access.require(Permission.MANAGE_BOOKINGS, in.stay().propertyId());
        requirePriceRight(in.agreedTotal(), in.stay().propertyId());
        String email = in.guestEmail() == null || in.guestEmail().isBlank() ? null : in.guestEmail().trim();
        BookingService.Guest guest = new BookingService.Guest(in.guestName(), email, in.guestPhone(), in.specialRequests());
        if (in.enquiryId() == null) return views.full(bookings.createByStaff(in.stay(), guest, null, in.source(), in.agreedTotal(), staff));
        Map<String, Object> asked = db.row("select property_id, customer_id, booking_id from ecr.enquiries where id = :id for update", "id", in.enquiryId())
                .orElseThrow(() -> ApiException.notFound("Enquiry"));
        access.require(Permission.MANAGE_BOOKINGS, (UUID) asked.get("propertyId"));
        if (asked.get("bookingId") != null) throw ApiException.conflict("ALREADY_BOOKED", "This request is booked already");
        UUID id = bookings.createByStaff(in.stay(), guest, (UUID) asked.get("customerId"), "WEBSITE", in.agreedTotal(), staff);
        db.update("update ecr.enquiries set booking_id = :b, status = 'RESOLVED', updated_at = now() where id = :id", "b", id, "id", in.enquiryId());
        return views.full(id);
    }

    @PutMapping("/{id}")
    Map<String, Object> modify(@PathVariable UUID id, @Valid @RequestBody Modify in) {
        UUID property = check(Permission.MANAGE_BOOKINGS, id).propertyId();
        requirePriceRight(in.agreedTotal(), property);
        bookings.modify(id, in.stay(), in.agreedTotal(), in.reason(), access.me());
        return views.full(id);
    }

    /** Leave refund empty to follow the cancellation policy. Any other amount needs refund rights. */
    @PostMapping("/{id}/cancel")
    void cancel(@PathVariable UUID id, @Valid @RequestBody Cancel in) {
        check(in.refund() == null ? Permission.MANAGE_BOOKINGS : Permission.APPROVE_REFUNDS, id);
        bookings.cancel(id, in.reason(), in.refund(), null, false, access.me().id());
    }

    @DeleteMapping("/{id}")
    void delete(@PathVariable UUID id) {
        bookings.delete(id, access.require(Permission.OWNER_ONLY));
    }

    @PostMapping("/{id}/check-in")
    void checkIn(@PathVariable UUID id) {
        check(Permission.MANAGE_BOOKINGS, id);
        bookings.checkIn(id, access.me());
    }

    @PostMapping("/{id}/check-out")
    void checkOut(@PathVariable UUID id) {
        check(Permission.MANAGE_BOOKINGS, id);
        bookings.checkOut(id, access.me());
    }

    @PostMapping("/{id}/no-show")
    void noShow(@PathVariable UUID id) {
        check(Permission.MANAGE_BOOKINGS, id);
        bookings.noShow(id, access.me());
    }

    /** Refundable security deposit: tracked apart from booking revenue. */
    @PutMapping("/{id}/deposit")
    @Transactional
    public void deposit(@PathVariable UUID id, @Valid @RequestBody Deposit in) {
        UUID property = check(Permission.MANAGE_BOOKINGS, id).propertyId();
        if (in.deducted() > in.collected()) throw ApiException.invalid("TOO_MUCH", "The deduction is more than the deposit");
        if (in.deducted() > 0 && in.reason().isBlank()) throw ApiException.invalid("REASON_REQUIRED", "Please give a reason for the deduction");
        UUID me = access.me().id();
        db.update("""
                insert into ecr.security_deposits (booking_id, collected, deducted, reason, status, updated_by) values (:b, :c, :d, :r, :s, :u)
                on conflict (booking_id) do update set collected = :c, deducted = :d, reason = :r, status = :s, updated_by = :u, updated_at = now()""",
                "b", id, "c", in.collected(), "d", in.deducted(), "r", in.reason(), "s", in.status(), "u", me);
        audit.log(me, "DEPOSIT", "booking", id, property, in);
    }

    @GetMapping("/{id}/invoice.pdf")
    ResponseEntity<byte[]> invoice(@PathVariable UUID id) {
        check(Permission.VIEW_BOOKINGS, id);
        return documents.response(id, false);
    }

    private Booking check(Permission permission, UUID id) {
        Booking b = bookings.get(id);
        access.require(permission, b.propertyId());
        return b;
    }

    private void requirePriceRight(Long agreedTotal, UUID property) {
        if (agreedTotal != null) access.require(Permission.EDIT_PRICES, property);
    }
}
