package com.ecrbeachstays.payment;

import com.ecrbeachstays.auth.Profile;
import com.ecrbeachstays.booking.Booking;
import com.ecrbeachstays.booking.BookingService;
import com.ecrbeachstays.common.*;
import com.ecrbeachstays.notify.Notifier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.*;

import static com.ecrbeachstays.common.ApiException.conflict;
import static com.ecrbeachstays.common.ApiException.invalid;

/** Money going back: REQUESTED -> PROCESSING -> PROCESSED, or REJECTED / FAILED (which can be retried). */
@Service
public class RefundService {
    private static final Logger log = LoggerFactory.getLogger(RefundService.class);

    record Row(UUID id, UUID bookingId, long amount, String status, int attempt, String razorpayRefundId, String method, String razorpayPaymentId) {}

    private static final String SELECT = """
            select r.id, r.booking_id, r.amount, r.status, r.attempt, r.razorpay_refund_id, p.method, p.razorpay_payment_id
            from ecr.refunds r join ecr.payments p on p.id = r.payment_id where\s""";

    private final Db db;
    private final PaymentGateway gateway;
    private final BookingService bookings;
    private final Notifier notifier;
    private final Audit audit;
    private final TransactionTemplate tx;

    RefundService(Db db, PaymentGateway gateway, BookingService bookings, Notifier notifier, Audit audit, TransactionTemplate tx) {
        this.db = db;
        this.gateway = gateway;
        this.bookings = bookings;
        this.notifier = notifier;
        this.audit = audit;
        this.tx = tx;
    }

    public UUID propertyOf(UUID refundId) {
        return bookings.get(get(refundId).bookingId).propertyId();
    }

    /** Owner-initiated refund. On a stay that still stands it is a goodwill gesture, not a new debt for the guest. */
    @Transactional
    public void request(UUID bookingId, long amount, String reason, Profile staff) {
        Booking b = bookings.lock(bookingId);
        boolean ended = b.is("CANCELLED", "EXPIRED");
        long overpaid = ended ? 0 : overpaid(bookingId);
        if (overpaid > 0 && amount > overpaid) {
            throw invalid("REFUND_OVERPAYMENT_FIRST", "This booking is overpaid by " + Notifier.rupees(overpaid) + ". Refund that amount first.");
        }
        bookings.requestRefund(bookingId, amount, reason, staff.id());
        if (!ended && overpaid == 0) {
            db.update("update ecr.refunds set goodwill = true where booking_id = :b and status = 'REQUESTED' and created_at = now()", "b", bookingId);
        }
        audit.log(staff.id(), "REFUND_REQUEST", "booking", bookingId, b.propertyId(), Map.of("amount", amount, "reason", reason));
    }

    /** Money held beyond the agreed price, not counting refunds already on their way. */
    long overpaid(UUID bookingId) {
        return db.sql("""
                select greatest(0, paid - total + coalesce((select coalesce(sum(amount) filter (where goodwill), 0) - sum(amount)
                         from ecr.refunds where booking_id = b.id and status <> 'REJECTED'), 0))::bigint
                from ecr.booking_overview b where id = :b""", "b", bookingId).query(Long.class).single();
    }

    /** Approve a request, or retry one that failed. Cash and bank refunds need the reference of the transfer staff made. */
    public void approve(UUID id, String reference, Profile staff) {
        boolean online = Boolean.TRUE.equals(tx.execute(s -> {
            Row r = locked(id);
            if (!r.status.equals("REQUESTED") && !r.status.equals("FAILED")) throw conflict("WRONG_STATUS", "This refund was already decided");
            boolean viaGateway = r.method.equals("RAZORPAY");
            if (!viaGateway && (reference == null || reference.isBlank())) {
                throw invalid("REFERENCE_REQUIRED", "Enter how this was returned to the guest, for example the UPI reference or 'cash'");
            }
            db.update("""
                    update ecr.refunds set status = 'PROCESSING', decided_by = :by, external_reference = :ref, last_error = null,
                      razorpay_refund_id = null, attempt = attempt + case when status = 'FAILED' then 1 else 0 end where id = :id""",
                    "by", staff.id(), "ref", reference, "id", id);
            audit.log(staff.id(), "REFUND_APPROVE", "refund", id, bookings.get(r.bookingId).propertyId(), Map.of("amount", r.amount));
            if (!viaGateway) complete(id);
            return viaGateway;
        }));
        if (online) send(id);
    }

    @Transactional
    public void reject(UUID id, String reason, Profile staff) {
        Row r = locked(id);
        if (!r.status.equals("REQUESTED") && !r.status.equals("FAILED")) throw conflict("WRONG_STATUS", "This refund was already decided");
        db.update("update ecr.refunds set status = 'REJECTED', decided_by = :by, last_error = :r where id = :id", "by", staff.id(), "r", reason, "id", id);
        audit.log(staff.id(), "REFUND_REJECT", "refund", id, bookings.get(r.bookingId).propertyId(), Map.of("reason", reason));
    }

    /** Sends to Razorpay. If the answer is lost the refund stays PROCESSING and a job repeats it with the same key. */
    void send(UUID id) {
        Row r = get(id);
        if (!r.status.equals("PROCESSING") || r.razorpayRefundId != null) return;
        PaymentGateway.GatewayRefund result;
        try {
            result = gateway.refund(r.razorpayPaymentId, r.amount, r.id + "-" + r.attempt);
        } catch (PaymentGateway.Rejected e) {
            log.error("Razorpay refused refund {}: {}", id, e.getMessage());
            tx.executeWithoutResult(s -> fail(id, e.getMessage()));
            return;
        } catch (RuntimeException e) {
            log.warn("Refund {} not confirmed yet, will retry: {}", id, e.toString());
            return;
        }
        tx.executeWithoutResult(s -> {
            locked(id);
            db.update("update ecr.refunds set razorpay_refund_id = :rid where id = :id", "rid", result.id(), "id", id);
            if (result.status().equals("processed")) complete(id);
            else if (result.status().equals("failed")) fail(id, "Razorpay reported the refund as failed");
        });
    }

    /** From the webhook. */
    void finished(String razorpayRefundId, boolean success) {
        tx.executeWithoutResult(s -> db.one(UUID.class, "select id from ecr.refunds where razorpay_refund_id = :r", "r", razorpayRefundId)
                .ifPresent(id -> {
                    if (!locked(id).status.equals("PROCESSING")) return;
                    if (success) complete(id);
                    else fail(id, "Razorpay reported the refund as failed");
                }));
    }

    /** Repeats requests whose answer was lost, and asks about refunds whose webhook never came. */
    void retryUnfinished() {
        for (Row r : db.sql(SELECT + "r.status = 'PROCESSING' and p.method = 'RAZORPAY' and r.created_at < now() - interval '2 minutes'")
                .query(Row.class).list()) {
            try {
                if (r.razorpayRefundId == null) {
                    send(r.id);
                } else {
                    String status = gateway.refundStatus(r.razorpayRefundId);
                    if (status.equals("processed") || status.equals("failed")) finished(r.razorpayRefundId, status.equals("processed"));
                }
            } catch (RuntimeException e) {
                log.warn("Refund {} could not be checked: {}", r.id, e.toString());
            }
        }
    }

    private void complete(UUID id) {
        db.update("update ecr.refunds set status = 'PROCESSED', processed_at = now() where id = :id", "id", id);
        Row r = get(id);
        notifier.refundProcessed(bookings.get(r.bookingId), r.amount);
    }

    private void fail(UUID id, String error) {
        db.update("update ecr.refunds set status = 'FAILED', last_error = :e where id = :id", "e", error, "id", id);
        Booking b = bookings.get(get(id).bookingId);
        notifier.staff(b.propertyId(), "REFUND_FAILED", "Refund failed for " + b.reference(), "Open the booking to retry it.", b.id());
    }

    private Row get(UUID id) {
        return db.one(Row.class, SELECT + "r.id = :id", "id", id).orElseThrow(() -> ApiException.notFound("Refund"));
    }

    private Row locked(UUID id) {
        db.sql("select id from ecr.refunds where id = :id for update", "id", id).query(UUID.class).optional()
                .orElseThrow(() -> ApiException.notFound("Refund"));
        return get(id);
    }
}
