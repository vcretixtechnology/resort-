package com.ecrbeachstays.payment;

import com.ecrbeachstays.auth.Profile;
import com.ecrbeachstays.booking.Booking;
import com.ecrbeachstays.booking.BookingService;
import com.ecrbeachstays.common.*;
import com.ecrbeachstays.config.AppProperties;
import com.ecrbeachstays.notify.Notifier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClientException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.util.*;

import static com.ecrbeachstays.common.ApiException.conflict;
import static com.ecrbeachstays.common.ApiException.invalid;

/**
 * Money coming in. The browser, the webhook and the background check can all report the same payment,
 * in any order and more than once; they all end in {@link #settle}, which records it exactly once.
 * Razorpay is never called while a database transaction is open.
 */
@Service
public class PaymentService {
    private static final Logger log = LoggerFactory.getLogger(PaymentService.class);

    public record Checkout(String keyId, String orderId, long amount, String currency, String reference) {}

    record Row(UUID id, UUID bookingId, String status, long amount, String razorpayPaymentId) {}

    private final Db db;
    private final PaymentGateway gateway;
    private final BookingService bookings;
    private final RefundService refunds;
    private final Notifier notifier;
    private final Audit audit;
    private final AppProperties app;
    private final TransactionTemplate tx;
    private final JsonMapper json;
    private final Clock clock;

    PaymentService(Db db, PaymentGateway gateway, BookingService bookings, RefundService refunds, Notifier notifier,
                   Audit audit, AppProperties app, TransactionTemplate tx, JsonMapper json, Clock clock) {
        this.db = db;
        this.gateway = gateway;
        this.bookings = bookings;
        this.refunds = refunds;
        this.notifier = notifier;
        this.audit = audit;
        this.app = app;
        this.tx = tx;
        this.json = json;
        this.clock = clock;
    }

    /** @param advanceOnly pay the advance now and the rest later; ignored once the booking is confirmed */
    public Checkout startCheckout(UUID bookingId, boolean advanceOnly) {
        Booking b = bookings.get(bookingId);
        long amount;
        String purpose;
        if (b.is("HELD")) {
            if (!b.holdExpiresAt().isAfter(clock.instant())) throw conflict("HOLD_EXPIRED", "Your reservation time ran out. Please book again.");
            boolean advance = advanceOnly && b.advanceDue() < b.total();
            amount = advance ? b.advanceDue() : b.total();
            purpose = advance ? "ADVANCE" : "FULL";
        } else if (b.is("CONFIRMED", "CHECKED_IN", "CHECKED_OUT") && b.balance() > 0) {
            amount = b.balance();
            purpose = "BALANCE";
        } else {
            throw conflict("NOTHING_TO_PAY", "There is nothing to pay on this booking");
        }
        if (amount < 100) throw invalid("AMOUNT_TOO_SMALL", "Amounts under one rupee cannot be paid online");
        String orderId = openOrder(bookingId, amount, purpose);
        if (orderId == null) {
            String created = newOrder(amount, b.reference());
            // Two clicks may both get here. The first row wins; the other order is never shown to the guest.
            int added = db.update("""
                    insert into ecr.payments (booking_id, method, purpose, status, amount, razorpay_order_id)
                    values (:b, 'RAZORPAY', :p, 'CREATED', :a, :o) on conflict do nothing""", "b", bookingId, "p", purpose, "a", amount, "o", created);
            orderId = added > 0 ? created : openOrder(bookingId, amount, purpose);
            if (orderId == null) throw conflict("NOTHING_TO_PAY", "This payment has already been made");
        }
        return new Checkout(app.razorpay().keyId(), orderId, amount, "INR", b.reference());
    }

    /** Without an order no money can move, so the guest may simply try again. The log says what Razorpay answered. */
    private String newOrder(long amount, String reference) {
        try {
            return gateway.createOrder(amount, reference, Map.of("booking", reference));
        } catch (PaymentGateway.Rejected | RestClientException e) {
            log.error("Razorpay gave no order for {}. Are the Razorpay keys right? {}", reference, e.getMessage());
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "PAYMENT_UNAVAILABLE",
                    "Online payment does not work at the moment. Nothing has been paid. Please try again, or contact the owner.");
        }
    }

    private String openOrder(UUID bookingId, long amount, String purpose) {
        return db.one(String.class, """
                select razorpay_order_id from ecr.payments where booking_id = :b and status = 'CREATED' and amount = :a and purpose = :p""",
                "b", bookingId, "a", amount, "p", purpose).orElse(null);
    }

    /** The browser reports success. The signature proves it is genuine; Razorpay itself confirms the amount. */
    public void confirmFromBrowser(UUID bookingId, String orderId, String paymentId, String signature) {
        if (!signed(orderId + "|" + paymentId, signature, app.razorpay().keySecret())) {
            throw invalid("PAYMENT_NOT_VERIFIED", "We could not verify this payment");
        }
        if (!db.exists("select 1 from ecr.payments where razorpay_order_id = :o and booking_id = :b", "o", orderId, "b", bookingId)) {
            throw ApiException.notFound("Payment");
        }
        settle(gateway.payment(paymentId));
    }

    public void webhook(byte[] body, String signature) {
        if (!signed(new String(body, StandardCharsets.UTF_8), signature, app.razorpay().webhookSecret())) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "BAD_SIGNATURE", "Invalid signature");
        }
        JsonNode event = json.readTree(body);
        JsonNode payload = event.path("payload");
        switch (event.path("event").asString("")) {
            case "payment.authorized", "payment.captured" -> settle(RazorpayGateway.toPayment(payload.path("payment").path("entity")));
            case "payment.failed" -> failed(payload.path("payment").path("entity"));
            case "refund.processed" -> refunds.finished(payload.path("refund").path("entity").path("id").asString(""), true);
            case "refund.failed" -> refunds.finished(payload.path("refund").path("entity").path("id").asString(""), false);
            default -> { }
        }
    }

    /** Asks Razorpay whether an order was paid, for when neither the browser nor the webhook reached us. */
    public void checkOrder(String orderId) {
        for (PaymentGateway.GatewayPayment p : gateway.paymentsForOrder(orderId)) {
            if (p.captured() || p.status().equals("authorized")) settle(p);
        }
    }

    private void settle(PaymentGateway.GatewayPayment p) {
        if (find(p.orderId()) == null) {
            log.warn("Ignoring Razorpay payment {}: order {} is not ours", p.id(), p.orderId());
            return;
        }
        if (p.status().equals("authorized")) p = gateway.capture(p.id(), p.amount());
        if (!p.captured()) throw conflict("PAYMENT_PENDING", "This payment has not completed yet");
        PaymentGateway.GatewayPayment paid = p;
        UUID refundNow = tx.execute(s -> record(paid));
        if (refundNow != null) refunds.send(refundNow);
    }

    /** Returns a refund to send when the rooms are already gone. */
    private UUID record(PaymentGateway.GatewayPayment p) {
        Booking b = bookings.lock(find(p.orderId()).bookingId);
        Row row = find(p.orderId()); // read again now that we hold the lock
        if (row.status.equals("CAPTURED")) return null;
        if (row.amount != p.amount()) {
            throw new IllegalStateException("Razorpay payment " + p.id() + " is for " + p.amount() + ", expected " + row.amount);
        }
        db.update("""
                update ecr.payments set status = 'CAPTURED', razorpay_payment_id = :pid, gateway_fee = :fee, captured_at = now(), last_error = null
                where id = :id""", "pid", p.id(), "fee", p.fee(), "id", row.id);
        if (!bookings.onPaymentCaptured(b.id())) {
            notifier.latePaymentRefunded(b, p.amount());
            return db.sql("""
                    insert into ecr.refunds (booking_id, payment_id, amount, status, reason)
                    values (:b, :p, :a, 'PROCESSING', 'Paid after the booking had expired or been cancelled') returning id""",
                    "b", b.id(), "p", row.id, "a", p.amount()).query(UUID.class).single();
        }
        Booking now = bookings.get(b.id());
        notifier.paymentReceived(now, p.amount());
        notifier.onlinePayment(now, p.amount(), p.id());
        long over = refunds.overpaid(b.id());
        if (over > 0) {
            bookings.requestRefund(b.id(), Math.min(over, p.amount()), "Paid more than the total", null);
            notifier.staff(b.propertyId(), "REFUND_REQUESTED", "Overpayment on " + b.reference(), "A refund is waiting for approval.", b.id());
        }
        return null;
    }

    private void failed(JsonNode payment) {
        Row row = find(payment.path("order_id").asString(""));
        if (row == null || row.status.equals("CAPTURED")) return;
        String reason = payment.path("error_description").asString("Payment failed");
        db.update("update ecr.payments set last_error = :e where id = :id and status = 'CREATED'", "e", reason, "id", row.id);
        notifier.paymentFailed(bookings.get(row.bookingId), payment.path("id").asString());
    }

    /** Cash, UPI or bank transfer taken by staff. */
    @Transactional
    public void recordManual(UUID bookingId, String method, long amount, String reference, Profile staff) {
        Booking b = bookings.lock(bookingId);
        if (!b.is("CONFIRMED", "CHECKED_IN", "CHECKED_OUT")) throw conflict("WRONG_STATUS", "Payments can only be added to an active booking");
        if (amount > b.balance()) throw invalid("TOO_MUCH", "This is more than the balance due");
        String purpose = b.paid() > 0 ? "BALANCE" : amount == b.balance() ? "FULL" : "ADVANCE";
        db.update("""
                insert into ecr.payments (booking_id, method, purpose, status, amount, external_reference, recorded_by, captured_at)
                values (:b, :m, :p, 'CAPTURED', :a, :r, :by, now())""",
                "b", bookingId, "m", method, "p", purpose, "a", amount, "r", reference, "by", staff.id());
        audit.log(staff.id(), "PAYMENT", "booking", bookingId, b.propertyId(), Map.of("method", method, "amount", amount));
        notifier.paymentReceived(bookings.get(bookingId), amount);
    }

    private Row find(String orderId) {
        return db.one(Row.class, "select id, booking_id, status, amount, razorpay_payment_id from ecr.payments where razorpay_order_id = :o",
                "o", orderId).orElse(null);
    }

    /** Orders worth asking Razorpay about again. */
    List<String> openOrders(UUID bookingId) {
        return db.sql("select razorpay_order_id from ecr.payments where booking_id = :b and status = 'CREATED'", "b", bookingId)
                .query(String.class).list();
    }

    List<String> recentOpenOrders() {
        return db.sql("""
                select razorpay_order_id from ecr.payments where status = 'CREATED'
                  and created_at between now() - interval '2 days' and now() - interval '15 minutes'""").query(String.class).list();
    }

    /** Releases a hold whose time ran out, but only after making sure it was not paid. */
    public void expire(Booking b) {
        try {
            for (String order : openOrders(b.id())) checkOrder(order);
        } catch (RuntimeException e) {
            // Razorpay unreachable: wait a while, then release anyway. A late payment is still handled safely.
            if (b.holdExpiresAt().plus(Duration.ofMinutes(15)).isAfter(clock.instant())) {
                log.warn("Could not check payment for {}, will retry: {}", b.reference(), e.toString());
                return;
            }
        }
        bookings.expireHold(b.id());
    }

    static boolean signed(String message, String signature, String secret) {
        if (secret.isBlank()) throw ApiException.notConfigured("Online payment");
        if (signature == null) return false;
        return MessageDigest.isEqual(hmac(message, secret).getBytes(StandardCharsets.UTF_8), signature.getBytes(StandardCharsets.UTF_8));
    }

    static String hmac(String message, String secret) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(message.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
