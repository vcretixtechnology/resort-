package com.ecrbeachstays.payment;

import java.time.Instant;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;

/** What we need from Razorpay. An interface so tests can run without the real service. */
public interface PaymentGateway {
    record GatewayPayment(String id, String orderId, String status, long amount, long fee) {
        boolean captured() { return "captured".equals(status) || "refunded".equals(status); }
    }
    record GatewayRefund(String id, String status) {}
    record SettledPayment(String paymentId, String settlementId, Instant settledAt, long fee) {}

    /** The request was refused, so trying the same thing again will not help. */
    class Rejected extends RuntimeException {
        public Rejected(String message) { super(message); }
    }

    String createOrder(long amount, String receipt, Map<String, String> notes);
    GatewayPayment payment(String paymentId);
    List<GatewayPayment> paymentsForOrder(String orderId);
    GatewayPayment capture(String paymentId, long amount);
    /** Repeating a call with the same key never refunds twice. */
    GatewayRefund refund(String paymentId, long amount, String idempotencyKey);
    String refundStatus(String refundId);
    List<SettledPayment> settledPayments(YearMonth month);
}
