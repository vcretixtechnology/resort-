package com.ecrbeachstays.payment;

import com.ecrbeachstays.auth.Access;
import com.ecrbeachstays.auth.Permission;
import com.ecrbeachstays.auth.Profile;
import com.ecrbeachstays.booking.BookingService;
import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.common.Db;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.web.bind.annotation.*;

import java.time.YearMonth;
import java.util.*;

@RestController
class PaymentController {
    record Start(boolean advanceOnly) {}
    record Verify(@NotBlank String orderId, @NotBlank String paymentId, @NotBlank String signature) {}
    record Manual(@NotNull @Pattern(regexp = "CASH|UPI|BANK_TRANSFER") String method, @Min(1) long amount, @Size(max = 200) String reference) {}
    record RefundIn(@Min(1) long amount, @NotBlank @Size(max = 500) String reason) {}
    record Approve(@Size(max = 200) String reference) {}
    record Reject(@NotBlank @Size(max = 500) String reason) {}

    private final PaymentService payments;
    private final RefundService refunds;
    private final BookingService bookings;
    private final PaymentGateway gateway;
    private final Access access;
    private final Db db;

    PaymentController(PaymentService payments, RefundService refunds, BookingService bookings, PaymentGateway gateway, Access access, Db db) {
        this.payments = payments;
        this.refunds = refunds;
        this.bookings = bookings;
        this.gateway = gateway;
        this.access = access;
        this.db = db;
    }

    // ----- Customer -----

    @PostMapping("/api/bookings/{id}/checkout")
    PaymentService.Checkout checkout(@PathVariable UUID id, @RequestBody Start in) {
        requireOwn(id);
        return payments.startCheckout(id, in.advanceOnly());
    }

    @PostMapping("/api/bookings/{id}/checkout/verify")
    Map<String, Object> verify(@PathVariable UUID id, @Valid @RequestBody Verify in) {
        requireOwn(id);
        payments.confirmFromBrowser(id, in.orderId(), in.paymentId(), in.signature());
        return Map.of("status", bookings.get(id).status());
    }

    private void requireOwn(UUID id) {
        if (!access.me().id().equals(bookings.get(id).customerId())) throw ApiException.notFound("Booking");
    }

    @PostMapping("/api/webhooks/razorpay")
    void webhook(@RequestBody byte[] body, @RequestHeader(name = "X-Razorpay-Signature", required = false) String signature) {
        payments.webhook(body, signature);
    }

    // ----- Admin -----

    @PostMapping("/api/admin/bookings/{id}/payments")
    void manual(@PathVariable UUID id, @Valid @RequestBody Manual in) {
        Profile staff = access.require(Permission.RECORD_PAYMENTS, bookings.get(id).propertyId());
        payments.recordManual(id, in.method(), in.amount(), in.reference(), staff);
    }

    @PostMapping("/api/admin/bookings/{id}/refunds")
    void refund(@PathVariable UUID id, @Valid @RequestBody RefundIn in) {
        Profile staff = access.require(Permission.APPROVE_REFUNDS, bookings.get(id).propertyId());
        refunds.request(id, in.amount(), in.reason(), staff);
    }

    @PostMapping("/api/admin/refunds/{id}/approve")
    void approve(@PathVariable UUID id, @Valid @RequestBody Approve in) {
        refunds.approve(id, in.reference(), access.require(Permission.APPROVE_REFUNDS, refunds.propertyOf(id)));
    }

    @PostMapping("/api/admin/refunds/{id}/reject")
    void reject(@PathVariable UUID id, @Valid @RequestBody Reject in) {
        refunds.reject(id, in.reason(), access.require(Permission.APPROVE_REFUNDS, refunds.propertyOf(id)));
    }

    @GetMapping("/api/admin/refunds")
    List<Map<String, Object>> refunds(@RequestParam(required = false) String status) {
        return db.rows("""
                select r.id, r.booking_id, b.reference, b.guest_name, b.property_name, r.amount, r.status, r.reason, p.method,
                       r.razorpay_refund_id, r.external_reference, r.last_error, r.created_at, r.processed_at
                from ecr.refunds r join ecr.booking_overview b on b.id = r.booking_id join ecr.payments p on p.id = r.payment_id
                where (:scope::text is null or b.property_id = any(string_to_array(:scope, ',')::uuid[]))
                  and (:status::text is null or r.status = :status)
                order by r.created_at desc limit 500""", "scope", access.scope(Permission.VIEW_FINANCE), "status", status);
    }

    @GetMapping("/api/admin/payments")
    List<Map<String, Object>> payments(@RequestParam(required = false) UUID propertyId, @RequestParam(required = false) String method,
                                       @RequestParam(required = false) Boolean settled) {
        return db.rows("""
                select p.id, p.booking_id, b.reference, b.guest_name, b.property_name, p.method, p.purpose, p.status, p.amount, p.gateway_fee,
                       p.razorpay_order_id, p.razorpay_payment_id, p.settlement_id, p.settled_at, p.external_reference, p.last_error,
                       p.created_at, p.captured_at
                from ecr.payments p join ecr.booking_overview b on b.id = p.booking_id
                where (:scope::text is null or b.property_id = any(string_to_array(:scope, ',')::uuid[]))
                  and (:property::uuid is null or b.property_id = :property) and (:method::text is null or p.method = :method)
                  and (:settled::boolean is null or (p.method = 'RAZORPAY' and p.status = 'CAPTURED' and (p.settled_at is not null) = :settled))
                order by p.created_at desc limit 500""", "scope", access.scope(Permission.VIEW_FINANCE), "property", propertyId,
                "method", method, "settled", settled);
    }

    /** Marks which payments Razorpay has already sent to the bank. */
    @PostMapping("/api/admin/payments/sync-settlements")
    Map<String, Object> sync(@RequestParam YearMonth month) {
        access.require(Permission.MANAGE_EXPENSES);
        int matched = 0;
        for (PaymentGateway.SettledPayment s : gateway.settledPayments(month)) {
            matched += db.update("""
                    update ecr.payments set settlement_id = :s, settled_at = :at::timestamptz, gateway_fee = :fee where razorpay_payment_id = :p""",
                    "s", s.settlementId(), "at", s.settledAt().toString(), "fee", s.fee(), "p", s.paymentId());
        }
        return Map.of("matched", matched);
    }
}
