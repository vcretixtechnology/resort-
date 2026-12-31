package com.ecrbeachstays;

import com.ecrbeachstays.booking.BookingService;
import com.ecrbeachstays.payment.PaymentGateway;
import com.ecrbeachstays.payment.PaymentService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.ResourceAccessException;

import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;

import static org.assertj.core.api.Assertions.assertThat;

class BookingFlowTest extends ApiTest {
    @Autowired PaymentService payments;
    @Autowired BookingService bookings;

    @Test
    void onlyOneOfManySimultaneousGuestsGetsTheRoom() throws Exception {
        Villa v = villa(2);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            List<Future<Res>> all = new ArrayList<>();
            for (int i = 0; i < 16; i++) {
                boolean whole = i % 2 == 0; // whole-villa and single-room requests compete for the same nights
                all.add(pool.submit(() -> book(stay(v, whole ? null : List.of(v.rooms().getFirst()), monday, 2), whole ? 2_000_000 : 600_000, UUID.randomUUID())));
            }
            int won = 0;
            for (Future<Res> f : all) {
                Res r = f.get();
                if (r.status() == 201) won++;
                else r.fails(409, "DATES_UNAVAILABLE");
            }
            assertThat(won).isEqualTo(1);
        }
    }

    @Test
    void databaseItselfRefusesOverlaps() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String id = book(stay(v, null, monday, 2), 2_000_000, guest).ok().str("id");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> db.update("""
                insert into ecr.room_occupancy (property_id, room_id, stay, booking_id) select property_id, room_id, stay, booking_id
                from ecr.room_occupancy where booking_id = :b""", "b", UUID.fromString(id))).hasMessageContaining("room_not_double_booked");
    }

    @Test
    void roomAndWholeVillaBookingsBlockEachOther() {
        Villa v = villa(3);
        book(stay(v, List.of(v.rooms().getFirst()), monday, 2), 600_000, UUID.randomUUID()).ok();
        book(stay(v, null, monday.plusDays(1), 2), 2_000_000, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        book(stay(v, List.of(v.rooms().get(1)), monday, 2), 600_000, UUID.randomUUID()).ok();
        book(stay(v, null, monday.plusDays(2), 1), 1_000_000, UUID.randomUUID()).ok(); // starts the day the others leave

        var days = call("GET", "/api/public/properties/" + v.id() + "/availability?from=" + monday + "&to=" + monday.plusDays(3), null, null).ok().body();
        assertThat(days.get(0).path("state").asString()).isEqualTo("PARTIAL");
        assertThat(days.get(0).path("wholeAvailable").asBoolean()).isFalse();
        assertThat(days.get(0).path("freeRoomIds").size()).isEqualTo(1);
        assertThat(days.get(2).path("state").asString()).isEqualTo("HELD");
        assertThat(days.get(3).path("state").asString()).isEqualTo("AVAILABLE");
    }

    @Test
    void cleaningGapIsKeptWhenSameDayTurnoverIsOff() {
        Villa v = villa(1);
        var d = details(v.slug());
        d.put("sameDayTurnover", false);
        call("PUT", "/api/admin/properties/" + v.id(), d, OWNER).ok();
        book(stay(v, null, monday, 2), 2_000_000, UUID.randomUUID()).ok();
        book(stay(v, null, monday.plusDays(2), 1), 1_000_000, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        book(stay(v, null, monday.minusDays(1), 1), 1_000_000, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        book(stay(v, null, monday.plusDays(3), 1), 1_000_000, UUID.randomUUID()).ok();
    }

    @Test
    void pricesWeekendsSeasonsExtrasAndCoupons() {
        Villa v = villa(2);
        var s = stay(v, null, monday.plusDays(3), 3); // Thu, Fri, Sat
        s.put("adults", 8);
        assertThat(quote(s)).isEqualTo(1_000_000 + 2 * 1_500_000 + 2 * 50_000 * 3);

        call("POST", "/api/admin/properties/" + v.id() + "/price-rules", Map.of("name", "Festival", "startDate", monday.plusDays(4), "endDate", monday.plusDays(4),
                "weekdayPrice", 2_000_000, "weekendPrice", 3_000_000, "minNights", 1, "priority", 1), OWNER).ok();
        assertThat(quote(s)).isEqualTo(1_000_000 + 3_000_000 + 1_500_000 + 300_000);

        String code = "C" + UUID.randomUUID().toString().substring(0, 6);
        call("POST", "/api/admin/discounts", Map.of("name", "Ten", "code", code, "propertyId", v.id(), "type", "PERCENT", "value", 10,
                "minNights", 1, "minAmount", 0, "usageLimit", 1, "active", true), OWNER).ok();
        s.put("couponCode", code.toLowerCase());
        long total = quote(s);
        assertThat(total).isEqualTo(5_800_000 - 580_000);
        book(s, total, UUID.randomUUID()).ok();
        s.put("checkIn", monday.plusDays(10));
        s.put("checkOut", monday.plusDays(11));
        call("POST", "/api/public/quote", s, null).fails(422, "COUPON_INVALID"); // used up
    }

    private long quote(Map<String, Object> s) {
        return call("POST", "/api/public/quote", s, null).ok().body().path("quote").path("total").asLong();
    }

    @Test
    void rejectsBadDatesAndGuests() {
        Villa v = villa(2);
        call("POST", "/api/public/quote", stay(v, null, today.minusDays(1), 2), null).fails(422, "PAST_DATE");
        call("POST", "/api/public/quote", stay(v, null, monday, 0), null).fails(422, "INVALID_DATES");
        call("POST", "/api/public/quote", stay(v, null, monday, 25), null).fails(422, "MAX_STAY");
        call("POST", "/api/public/quote", stay(v, List.of(), monday, 1), null).fails(422, "NO_ROOMS");
        call("POST", "/api/public/quote", stay(v, List.of(UUID.randomUUID()), monday, 1), null).fails(422, "ROOM_UNAVAILABLE");
        var many = stay(v, List.of(v.rooms().getFirst()), monday, 1);
        many.put("adults", 4);
        call("POST", "/api/public/quote", many, null).fails(422, "OVER_CAPACITY");
        many.put("adults", 0);
        call("POST", "/api/public/quote", many, null).fails(400, "VALIDATION_FAILED");
        book(stay(v, null, monday, 1), 1, UUID.randomUUID()).fails(409, "PRICE_CHANGED");
    }

    @Test
    void advanceThenBalanceAndDuplicateReportsCountOnce() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String id = book(stay(v, null, monday, 2), 2_000_000, guest).ok().str("id");
        Res b = pay(id, true, guest);
        assertThat(b.str("status")).isEqualTo("CONFIRMED");
        assertThat(b.str("paymentStatus")).isEqualTo("ADVANCE");
        assertThat(b.num("paid")).isEqualTo(500_000);
        assertThat(b.num("balance")).isEqualTo(1_500_000);

        String order = b.body().path("payments").get(0).path("razorpayPaymentId").asString().substring(4);
        for (int i = 0; i < 3; i++) {
            webhook("payment.captured", "payment", Map.of("id", "pay_" + order, "order_id", order, "status", "captured", "amount", 500_000, "fee", 1)).ok();
        }
        assertThat(booking(id).num("paid")).isEqualTo(500_000);

        // The agreed price survives a later price change
        var p = prices();
        p.put("weekdayPrice", 9_000_000);
        call("PUT", "/api/admin/properties/" + v.id() + "/prices", p, OWNER).ok();
        assertThat(pay(id, false, guest).str("paymentStatus")).isEqualTo("PAID");
        assertThat(booking(id).num("total")).isEqualTo(2_000_000);
        call("POST", "/api/bookings/" + id + "/checkout", Map.of("advanceOnly", false), guest).fails(409, "NOTHING_TO_PAY");
    }

    /** A wrong or switched-off key, a refused amount, or no connection: the guest learns that nothing was paid. */
    @Test
    void whenRazorpayGivesNoOrderTheGuestIsToldAndCanTryAgain() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String id = book(stay(v, null, monday, 1), 1_000_000, guest).ok().str("id");
        try {
            for (RuntimeException e : List.of(new PaymentGateway.Rejected("no"), new ResourceAccessException("no connection"),
                    HttpClientErrorException.create(HttpStatus.UNAUTHORIZED, "Unauthorized", HttpHeaders.EMPTY, new byte[0], null))) {
                razorpay.noOrders = e;
                Res r = call("POST", "/api/bookings/" + id + "/checkout", Map.of("advanceOnly", false), guest);
                r.fails(503, "PAYMENT_UNAVAILABLE");
                assertThat(r.str("detail")).contains("Nothing has been paid", "contact the owner");
            }
        } finally {
            razorpay.noOrders = null;
        }
        assertThat(booking(id).str("status")).isEqualTo("HELD");
        assertThat(pay(id, false, guest).str("status")).isEqualTo("CONFIRMED");
    }

    @Test
    void forgedPaymentsAreRejected() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String id = book(stay(v, null, monday, 1), 1_000_000, guest).ok().str("id");
        Res c = call("POST", "/api/bookings/" + id + "/checkout", Map.of("advanceOnly", false), guest).ok();
        call("POST", "/api/bookings/" + id + "/checkout/verify", Map.of("orderId", c.str("orderId"), "paymentId", "pay_x", "signature", "bad"), guest)
                .fails(422, "PAYMENT_NOT_VERIFIED");
        call("POST", "/api/webhooks/razorpay", "{\"event\":\"payment.captured\"}", null).fails(401, "BAD_SIGNATURE");
        assertThat(booking(id).str("status")).isEqualTo("HELD");
    }

    private void letHoldRunOut(String id) {
        db.update("update ecr.bookings set hold_expires_at = now() - interval '1 minute' where id = :id", "id", UUID.fromString(id));
    }

    @Test
    void unpaidHoldIsReleasedButAPaidOneIsKept() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String unpaid = book(stay(v, null, monday, 1), 1_000_000, guest).ok().str("id");
        letHoldRunOut(unpaid);
        payments.expire(bookings.get(UUID.fromString(unpaid)));
        assertThat(booking(unpaid).str("status")).isEqualTo("EXPIRED");

        String paid = book(stay(v, null, monday, 1), 1_000_000, guest).ok().str("id");
        Res c = call("POST", "/api/bookings/" + paid + "/checkout", Map.of("advanceOnly", false), guest).ok();
        razorpay.paid(c.str("orderId"), c.num("amount")); // paid, but the browser closed and no webhook came
        letHoldRunOut(paid);
        payments.expire(bookings.get(UUID.fromString(paid)));
        assertThat(booking(paid).str("status")).isEqualTo("CONFIRMED");
    }

    @Test
    void latePaymentGetsTheRoomBackOrIsRefunded() {
        Villa v = villa(1);
        UUID a = UUID.randomUUID();
        String first = book(stay(v, null, monday, 1), 1_000_000, a).ok().str("id");
        String order = call("POST", "/api/bookings/" + first + "/checkout", Map.of("advanceOnly", false), a).ok().str("orderId");
        letHoldRunOut(first);
        bookings.expireHold(UUID.fromString(first));

        String second = book(stay(v, null, monday, 1), 1_000_000, UUID.randomUUID()).ok().str("id");
        webhook("payment.captured", "payment", Map.of("id", "pay_late1", "order_id", order, "status", "captured", "amount", 1_000_000)).ok();
        Res b = booking(first);
        assertThat(b.str("status")).isEqualTo("EXPIRED");
        assertThat(b.str("paymentStatus")).isEqualTo("REFUNDED");

        // Same thing, but this time nobody else took the dates
        letHoldRunOut(second);
        bookings.expireHold(UUID.fromString(second));
        String third = book(stay(v, null, monday, 1), 1_000_000, a).ok().str("id");
        String order3 = call("POST", "/api/bookings/" + third + "/checkout", Map.of("advanceOnly", false), a).ok().str("orderId");
        letHoldRunOut(third);
        bookings.expireHold(UUID.fromString(third));
        webhook("payment.captured", "payment", Map.of("id", "pay_late3", "order_id", order3, "status", "captured", "amount", 1_000_000)).ok();
        assertThat(booking(third).str("status")).isEqualTo("CONFIRMED");
        book(stay(v, null, monday, 1), 1_000_000, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
    }

    @Test
    void cancellationFollowsThePolicyAndWaitsForApproval() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        LocalDate soon = today.plusDays(3);
        long total = quote(stay(v, null, soon, 1));
        String id = book(stay(v, null, soon, 1), total, guest).ok().str("id");
        pay(id, false, guest);
        Res mine = call("GET", "/api/bookings/" + id, null, guest).ok();
        assertThat(mine.body().path("cancellation").path("refund").asLong()).isEqualTo(total / 2);
        call("POST", "/api/bookings/" + id + "/cancel", Map.of("reason", "x", "expectedRefund", total), guest).fails(409, "REFUND_CHANGED");
        call("POST", "/api/bookings/" + id + "/cancel", Map.of("reason", "Plans changed", "expectedRefund", total / 2), guest).ok();
        String refund = booking(id).body().path("refunds").get(0).path("id").asString();
        assertThat(booking(id).num("refunded")).isZero();

        razorpay.refundTimesOut = true; // the answer is lost: must not be sent twice
        call("POST", "/api/admin/refunds/" + refund + "/approve", Map.of(), OWNER).ok();
        assertThat(booking(id).body().path("refunds").get(0).path("status").asString()).isEqualTo("PROCESSING");
        call("POST", "/api/admin/refunds/" + refund + "/approve", Map.of(), OWNER).fails(409, "WRONG_STATUS");
        razorpay.refundTimesOut = false;
        db.update("update ecr.refunds set created_at = now() - interval '5 minutes' where id = :id", "id", UUID.fromString(refund));
        org.springframework.test.util.ReflectionTestUtils.invokeMethod(
                org.springframework.test.util.ReflectionTestUtils.getField(payments, "refunds"), "retryUnfinished");
        assertThat(razorpay.refunds.keySet().stream().filter(k -> k.startsWith(refund))).hasSize(1);
        assertThat(booking(id).num("refunded")).isEqualTo(total / 2);
        assertThat(booking(id).str("paymentStatus")).isEqualTo("PARTIALLY_REFUNDED");
        book(stay(v, null, soon, 1), total, UUID.randomUUID()).ok(); // dates are free again
    }
}
