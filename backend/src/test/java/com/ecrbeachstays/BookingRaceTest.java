package com.ecrbeachstays;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.IntFunction;

import static org.assertj.core.api.Assertions.assertThat;

/** Things that go wrong only when two requests arrive at the same moment. */
class BookingRaceTest extends ApiTest {

    /** Starts every call at the same instant, so they really compete. */
    private static List<Res> together(int n, IntFunction<Res> call) throws Exception {
        CyclicBarrier start = new CyclicBarrier(n);
        try (ExecutorService pool = Executors.newFixedThreadPool(n)) {
            List<Future<Res>> all = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                int k = i;
                all.add(pool.submit(() -> {
                    start.await(20, TimeUnit.SECONDS);
                    return call.apply(k);
                }));
            }
            List<Res> out = new ArrayList<>();
            for (Future<Res> f : all) out.add(f.get(60, TimeUnit.SECONDS));
            return out;
        }
    }

    private Res book(Map<String, Object> stay, long expected, UUID user, UUID requestId) {
        return call("POST", "/api/bookings", Map.of("stay", stay, "guestName", "Asha", "expectedTotal", expected, "requestId", requestId), user);
    }

    private long count(String sql, Object... params) {
        return db.sql(sql, params).query(Long.class).single();
    }

    @Test
    void sameRequestSentManyTimesMakesOneBooking() throws Exception {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID(), request = UUID.randomUUID();
        call("GET", "/api/me", null, guest).ok();
        List<Res> all = together(6, i -> book(stay(v, null, monday, 2), 2_000_000, guest, request));
        assertThat(all).allSatisfy(r -> assertThat(r.status()).as("%s", r.body()).isEqualTo(201));
        assertThat(all.stream().map(r -> r.str("id")).distinct()).hasSize(1);
        assertThat(count("select count(*) from ecr.bookings where customer_id = :c", "c", guest)).isEqualTo(1);
    }

    @Test
    void aRequestIdBelongsToOneStayAndOneGuest() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID(), request = UUID.randomUUID();
        String id = book(stay(v, null, monday, 1), 1_000_000, guest, request).ok().str("id");
        book(stay(v, null, monday.plusDays(1), 1), 1_000_000, guest, request).fails(409, "REQUEST_REUSED");
        // Someone else using the same id must neither see nor block the first guest's booking
        String other = book(stay(v, null, monday.plusDays(1), 1), 1_000_000, UUID.randomUUID(), request).ok().str("id");
        assertThat(other).isNotEqualTo(id);
    }

    @Test
    void overlappingStaysNeverShareARoomWhoeverAsks() throws Exception {
        Villa v = villa(2);
        // Guests, staff and maintenance all go for overlapping nights of the same two rooms
        List<Res> all = together(12, i -> {
            LocalDate in = monday.plusDays(i % 3);
            List<UUID> rooms = i % 4 == 0 ? null : List.of(v.rooms().get(i % 2));
            long price = rooms == null ? 2_000_000 : 600_000;
            return switch (i % 3) {
                case 0 -> book(stay(v, rooms, in, 2), price, UUID.randomUUID());
                case 1 -> call("POST", "/api/admin/bookings", Map.of("stay", stay(v, rooms, in, 2), "source", "PHONE", "guestName", "Ravi"), OWNER);
                default -> call("POST", "/api/admin/properties/" + v.id() + "/blocks", Map.of("roomIds", rooms == null ? List.of() : rooms,
                        "startDate", in, "endDate", in.plusDays(2), "reason", "Painting"), OWNER);
            };
        });
        assertThat(all).anySatisfy(r -> assertThat(r.status()).isEqualTo(201));
        all.stream().filter(r -> r.status() != 201).forEach(r -> r.fails(409, "DATES_UNAVAILABLE"));
        assertThat(count("""
                select count(*) from ecr.room_occupancy a join ecr.room_occupancy b on a.room_id = b.room_id and a.id < b.id
                  and a.active and b.active and a.stay && b.stay where a.property_id = :p""", "p", v.id())).isZero();
        // Every refused request left nothing behind
        assertThat(count("select count(*) from ecr.bookings where property_id = :p", "p", v.id())
                + count("select count(*) from ecr.blocks where property_id = :p", "p", v.id()))
                .isEqualTo(all.stream().filter(r -> r.status() == 201).count());
    }

    @Test
    void oneGuestCannotHoldMoreThanTwoVillasAtOnce() throws Exception {
        List<Villa> villas = List.of(villa(1), villa(1), villa(1), villa(1), villa(1));
        UUID guest = UUID.randomUUID();
        call("GET", "/api/me", null, guest).ok();
        List<Res> all = together(5, i -> book(stay(villas.get(i), null, monday, 1), 1_000_000, guest));
        assertThat(all.stream().filter(r -> r.status() == 201)).hasSize(2);
        all.stream().filter(r -> r.status() != 201).forEach(r -> r.fails(409, "TOO_MANY_HOLDS"));
    }

    @Test
    void theLastCouponIsUsedOnce() throws Exception {
        List<Villa> villas = List.of(villa(1), villa(1), villa(1), villa(1));
        String code = "L" + UUID.randomUUID().toString().substring(0, 6);
        call("POST", "/api/admin/discounts", Map.of("name", "Last one", "code", code, "type", "PERCENT", "value", 10,
                "minNights", 1, "minAmount", 0, "usageLimit", 1, "active", true), OWNER).ok();
        List<Res> all = together(4, i -> {
            var s = stay(villas.get(i), null, monday, 1);
            s.put("couponCode", code);
            return book(s, 900_000, UUID.randomUUID());
        });
        assertThat(all.stream().filter(r -> r.status() == 201)).hasSize(1);
        all.stream().filter(r -> r.status() != 201).forEach(r -> r.fails(422, "COUPON_INVALID"));
    }

    @Test
    void doubleClickOnPayOpensOneOrder() throws Exception {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String id = book(stay(v, null, monday, 2), 2_000_000, guest).ok().str("id");
        List<Res> all = together(6, i -> call("POST", "/api/bookings/" + id + "/checkout", Map.of("advanceOnly", false), guest).ok());
        assertThat(all.stream().map(r -> r.str("orderId")).distinct()).hasSize(1);
        assertThat(count("select count(*) from ecr.payments where booking_id = :b", "b", UUID.fromString(id))).isEqualTo(1);
    }

    @Test
    void payingWhileCancellingNeverLosesTheMoney() throws Exception {
        for (int round = 0; round < 4; round++) {
            Villa v = villa(1);
            UUID guest = UUID.randomUUID();
            String id = book(stay(v, null, monday, 1), 1_000_000, guest).ok().str("id");
            Res c = call("POST", "/api/bookings/" + id + "/checkout", Map.of("advanceOnly", false), guest).ok();
            razorpay.paid(c.str("orderId"), 1_000_000);
            together(2, i -> i == 0
                    ? webhook("payment.captured", "payment", Map.of("id", "pay_" + c.str("orderId"), "order_id", c.str("orderId"),
                            "status", "captured", "amount", 1_000_000)).ok()
                    : call("POST", "/api/bookings/" + id + "/cancel", Map.of("reason", "Changed my mind", "expectedRefund", 0), guest));
            Res b = booking(id);
            if (b.str("status").equals("CONFIRMED")) {
                assertThat(b.str("paymentStatus")).isEqualTo("PAID");
            } else {
                assertThat(b.str("status")).isEqualTo("CANCELLED");
                assertThat(b.num("refunded")).isEqualTo(1_000_000);
            }
        }
    }

    @Test
    void priceShownToASignedInGuestIsThePriceTheyBookAt() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        call("POST", "/api/admin/discounts", Map.of("name", "First stay", "propertyId", v.id(), "type", "PERCENT", "value", 10,
                "minNights", 1, "minAmount", 0, "perCustomerLimit", 1, "active", true), OWNER).ok();
        book(stay(v, null, monday, 1), 900_000, guest).ok();
        var second = stay(v, null, monday.plusDays(1), 1);
        long shown = call("POST", "/api/public/quote", second, guest).ok().body().path("quote").path("total").asLong();
        assertThat(shown).isEqualTo(1_000_000);
        book(second, shown, guest).ok();
        assertThat(call("POST", "/api/public/quote", stay(v, null, monday.plusDays(2), 1), null).ok()
                .body().path("quote").path("total").asLong()).isEqualTo(900_000); // visitors still see the offer
    }

    @Test
    void websiteLearnsWhetherItCanTakePayments() {
        Res c = call("GET", "/api/public/config", null, null).ok();
        assertThat(c.body().path("onlinePayments").asBoolean()).isTrue();
        assertThat(c.num("holdMinutes")).isEqualTo(15);
        assertThat(java.time.Instant.parse(c.str("now"))).isBetween(java.time.Instant.now().minusSeconds(60), java.time.Instant.now().plusSeconds(60));
    }

    @Test
    void emailLinksOpenPagesThatExist() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String id = book(stay(v, null, monday, 1), 1_000_000, guest).ok().str("id");
        pay(id, false, guest);
        assertThat(count("select count(*) from ecr.email_outbox where html like :l", "l", "%/account#booking/" + id + "%")).isPositive();
        assertThat(count("select count(*) from ecr.email_outbox where html like :l", "l", "%/admin#bookings/" + id + "%")).isPositive();
    }
}
