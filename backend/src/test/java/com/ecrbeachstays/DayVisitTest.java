package com.ecrbeachstays;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;

import static org.assertj.core.api.Assertions.*;

/** Rooms by the day. A visit from morning to evening fits neither before an arrival nor after a departure of the same date. */
class DayVisitTest extends ApiTest {
    private Villa open(int rooms) {
        Villa v = villa(rooms);
        var p = prices();
        p.put("dayPrice", 150_000);
        call("PUT", "/api/admin/properties/" + v.id() + "/prices", p, OWNER).ok();
        return v;
    }

    private Res visitBy(Villa v, int room, LocalDate day, UUID who) {
        return book(visit(v, List.of(v.rooms().get(room)), day), 150_000, who);
    }

    @Test
    void nightsAndVisitsShareTheRoomsWithoutOverlap() {
        Villa v = open(2);
        LocalDate tue = monday.plusDays(1), wed = monday.plusDays(2), thu = monday.plusDays(3);
        book(stay(v, null, tue, 2), 2_000_000, UUID.randomUUID()).ok(); // Tuesday to Thursday
        for (LocalDate d : List.of(tue, wed, thu)) visitBy(v, 0, d, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        visitBy(v, 0, monday, UUID.randomUUID()).ok();
        visitBy(v, 0, monday, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        visitBy(v, 1, monday, UUID.randomUUID()).ok(); // the other room, the same day
        visitBy(v, 0, thu.plusDays(1), UUID.randomUUID()).ok();
        visitBy(v, 0, thu.plusDays(2), UUID.randomUUID()).ok(); // days in a row
        // The nights before and after a visit are gone, the night the others leave is free
        book(stay(v, null, monday, 1), 1_000_000, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        book(stay(v, null, monday.minusDays(1), 1), 1_000_000, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        book(stay(v, null, thu, 1), 1_000_000, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        book(stay(v, List.of(v.rooms().get(1)), thu, 1), 300_000, UUID.randomUUID()).ok();
    }

    private long advance(Map<String, Object> stay) {
        return call("POST", "/api/public/quote", stay, null).ok().body().path("quote").path("advanceDue").asLong();
    }

    @Test
    void theAdvanceIsFixedForEachRoomByTheDayAndAPartOfThePriceForNights() {
        Villa v = open(2);
        LocalDate wed = monday.plusDays(2);
        // Without an own advance a visit follows the percentage of the villa
        assertThat(advance(visit(v, List.of(v.rooms().get(0)), monday))).isEqualTo(37_500);
        var p = prices();
        p.put("dayPrice", 150_000);
        p.put("advancePercent", 50);
        p.put("dayAdvance", 99);
        call("PUT", "/api/admin/properties/" + v.id() + "/prices", p, OWNER).fails(400, "VALIDATION_FAILED");
        p.put("dayAdvance", 50_000);
        call("PUT", "/api/admin/properties/" + v.id() + "/prices", p, OWNER).ok();
        assertThat(advance(visit(v, List.of(v.rooms().get(0)), monday))).isEqualTo(50_000);
        assertThat(advance(visit(v, v.rooms(), monday))).isEqualTo(100_000);
        assertThat(advance(stay(v, null, wed, 1))).isEqualTo(500_000);
        // It is what the guest then really pays first
        UUID guest = UUID.randomUUID();
        String id = visitBy(v, 0, monday, guest).ok().str("id");
        assertThat(call("POST", "/api/bookings/" + id + "/checkout", Map.of("advanceOnly", true), guest).ok().body().path("amount").asLong()).isEqualTo(50_000);
        // Never more than the visit costs
        p.put("dayAdvance", 200_000);
        call("PUT", "/api/admin/properties/" + v.id() + "/prices", p, OWNER).ok();
        assertThat(advance(visit(v, List.of(v.rooms().get(1)), monday))).isEqualTo(150_000);
    }

    @Test
    void theCalendarSaysTheSameAsTheBooking() {
        Villa v = open(2);
        visitBy(v, 0, monday.plusDays(1), UUID.randomUUID()).ok();
        book(stay(v, null, monday.plusDays(3), 1), 1_000_000, UUID.randomUUID()).ok(); // Thursday to Friday
        var days = call("GET", "/api/public/properties/" + v.id() + "/availability?from=" + monday + "&to=" + monday.plusDays(5), null, null).ok().body();
        List<Integer> nights = new ArrayList<>(), visits = new ArrayList<>();
        days.forEach(d -> {
            nights.add(d.path("freeRoomIds").size());
            visits.add(d.path("dayRoomIds").size());
        });
        assertThat(nights).containsExactly(1, 1, 2, 0, 2, 2);
        assertThat(visits).containsExactly(2, 1, 2, 0, 0, 2);
        assertThat(days.get(0).path("wholeAvailable").asBoolean()).isFalse();
        // Asked for one date only, the visit of the next day still counts
        var one = call("GET", "/api/public/properties/" + v.id() + "/availability?from=" + monday + "&to=" + monday, null, null).ok().body();
        assertThat(one.get(0).path("freeRoomIds").size()).isEqualTo(1);
    }

    @Test
    void aVillaThatIsOnlyBookedWholeHasNoFreeNightWhenOneRoomIsTaken() {
        Villa v = open(2);
        var d = details(v.slug());
        d.put("roomBookingEnabled", false);
        call("PUT", "/api/admin/properties/" + v.id(), d, OWNER).ok();
        visitBy(v, 0, monday, UUID.randomUUID()).ok();
        var day = call("GET", "/api/public/properties/" + v.id() + "/availability?from=" + monday + "&to=" + monday, null, null).ok().body().get(0);
        assertThat(day.path("bookable").asBoolean()).isFalse();
        assertThat(day.path("dayRoomIds").size()).isEqualTo(1);
    }

    @Test
    void closedDatesStopVisitsUntilTheyOpenAgain() {
        Villa v = open(1);
        call("POST", "/api/admin/properties/" + v.id() + "/blocks", Map.of("roomIds", List.of(), "startDate", monday, "endDate", monday.plusDays(1), "reason", "Paint"), OWNER).ok();
        visitBy(v, 0, monday, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        visitBy(v, 0, monday.plusDays(1), UUID.randomUUID()).ok();
        book(stay(v, null, monday.minusDays(2), 1), 1_000_000, UUID.randomUUID()).fails(409, "PRICE_CHANGED"); // a Saturday night
        book(stay(v, null, monday.minusDays(1), 1), 1_000_000, UUID.randomUUID()).ok(); // leaves on the day it closes
    }

    @Test
    void visitsAndNightsAtTheSameMomentNeverShareARoom() throws Exception {
        Villa v = open(2);
        CyclicBarrier start = new CyclicBarrier(12);
        List<Res> all = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(12)) {
            List<Future<Res>> waiting = new ArrayList<>();
            for (int i = 0; i < 12; i++) {
                int k = i;
                waiting.add(pool.submit(() -> {
                    start.await(20, TimeUnit.SECONDS);
                    LocalDate d = monday.plusDays(k % 3);
                    return k % 2 == 0 ? visitBy(v, k / 2 % 2, d, UUID.randomUUID()) : book(stay(v, null, d, 1), 1_000_000, UUID.randomUUID());
                }));
            }
            for (Future<Res> f : waiting) all.add(f.get(60, TimeUnit.SECONDS));
        }
        assertThat(all).anySatisfy(r -> assertThat(r.status()).isEqualTo(201));
        all.stream().filter(r -> r.status() != 201).forEach(r -> r.fails(409, "DATES_UNAVAILABLE"));
        // Counted from the bookings themselves, not from the column the guard uses
        assertThat(db.sql("""
                select count(*) from ecr.bookings a join ecr.bookings b on a.id < b.id and a.property_id = b.property_id
                where a.property_id = :p and (a.mode <> b.mode and a.check_in <= b.check_out and b.check_in <= a.check_out
                   or a.mode = 'WHOLE' and b.mode = 'WHOLE' and a.check_in < b.check_out and b.check_in < a.check_out
                   or a.mode = 'DAY' and b.mode = 'DAY' and a.check_in = b.check_in
                      and exists (select 1 from ecr.room_occupancy x join ecr.room_occupancy y on x.room_id = y.room_id where x.booking_id = a.id and y.booking_id = b.id))""",
                "p", v.id()).query(Long.class).single()).isZero();
    }

    @Test
    void theDatabaseItselfRefusesAVisitDuringAStay() {
        Villa v = open(1);
        String id = book(stay(v, null, monday, 2), 2_000_000, UUID.randomUUID()).ok().str("id");
        assertThatThrownBy(() -> db.update("""
                insert into ecr.room_occupancy (property_id, room_id, stay, kind, booking_id)
                select property_id, room_id, daterange(upper(stay), upper(stay) + 1), 'DAY', booking_id from ecr.room_occupancy where booking_id = :b""",
                "b", UUID.fromString(id))).hasMessageContaining("room_not_double_booked");
        assertThatThrownBy(() -> db.update("update ecr.bookings set check_out = check_in where id = :b", "b", UUID.fromString(id)))
                .hasMessageContaining("bookings_dates_check");
    }

    @Test
    void wrongVisitsAreRefused() {
        Villa v = open(1), without = villa(1);
        var twoDays = visit(v, v.rooms(), monday);
        twoDays.put("checkOut", monday.plusDays(1));
        call("POST", "/api/public/quote", twoDays, null).fails(422, "INVALID_DATES");
        call("POST", "/api/public/quote", visit(v, List.of(), monday), null).fails(422, "NO_ROOMS");
        call("POST", "/api/public/quote", visit(v, v.rooms(), today.minusDays(1)), null).fails(422, "PAST_DATE");
        call("POST", "/api/public/quote", visit(without, without.rooms(), monday), null).fails(422, "NOT_OFFERED");
        var noNight = stay(v, null, monday, 1);
        noNight.put("checkOut", monday);
        call("POST", "/api/public/quote", noNight, null).fails(422, "INVALID_DATES");
        // Today is possible until the visiting hours end
        db.update("update ecr.properties set day_from = '00:00', day_until = '00:01' where id = :p", "p", v.id());
        var late = call("POST", "/api/public/quote", visit(v, v.rooms(), today), null);
        if (java.time.LocalTime.now(java.time.ZoneId.of("Asia/Kolkata")).isAfter(java.time.LocalTime.of(0, 2))) late.fails(422, "PAST_DATE");
    }

    @Test
    void aVisitFromPaymentToCheckOut() {
        Villa v = open(2);
        // The visit is today, and this test also runs in the evening, when the usual hours are over
        db.update("update ecr.properties set day_until = '23:59' where id = :p", "p", v.id());
        UUID guest = UUID.randomUUID();
        String id = visitBy(v, 0, today, guest).ok().str("id");
        Res paid = pay(id, false, guest);
        assertThat(paid.str("status")).isEqualTo("CONFIRMED");
        assertThat(paid.str("checkOut")).isEqualTo(today.toString());
        assertThat(paid.str("dayFrom")).startsWith("09:00");
        assertThat(call("GET", "/api/bookings/" + id + "/voucher.pdf", null, guest).status()).isEqualTo(200);
        var list = call("GET", "/api/admin/bookings?propertyId=" + v.id() + "&stayFrom=" + today + "&stayTo=" + today, null, OWNER).ok().body();
        assertThat(list.path("items").size()).isEqualTo(1);
        call("POST", "/api/admin/bookings/" + id + "/check-in", null, OWNER).ok();
        call("POST", "/api/admin/bookings/" + id + "/check-out", null, OWNER).ok();
        assertThat(booking(id).str("status")).isEqualTo("CHECKED_OUT");
        // It earns money and is not a night sold
        var report = db.sql("""
                select coalesce(sum(least(upper(o.stay), b.check_out) - lower(o.stay)), 0) from ecr.room_occupancy o
                join ecr.bookings b on b.id = o.booking_id where b.id = :b""", "b", UUID.fromString(id)).query(Long.class).single();
        assertThat(report).isZero();
    }

    @Test
    void ownerSetsNightPricesAndVisitingHours() {
        Villa v = villa(1);
        String url = "/api/admin/properties/" + v.id() + "/prices";
        var p = prices();
        p.put("nightRates", List.of(Map.of("night", 1, "price", 700_000), Map.of("night", 2, "guests", 12)));
        call("PUT", url, p, OWNER).ok();
        assertThat(call("POST", "/api/public/quote", stay(v, null, monday, 2), null).ok().body().path("quote").path("total").asLong())
                .isEqualTo(700_000 + 1_000_000);
        var many = stay(v, null, monday.plusDays(1), 1); // Tuesday includes twelve
        many.put("adults", 12);
        assertThat(call("POST", "/api/public/quote", many, null).ok().body().path("quote").path("total").asLong()).isEqualTo(1_000_000);
        // Monday includes six of the eight, so two pay extra for Monday only
        var both = stay(v, null, monday, 2);
        both.put("adults", 8);
        assertThat(call("POST", "/api/public/quote", both, null).ok().body().path("quote").path("total").asLong()).isEqualTo(1_700_000 + 2 * 50_000);
        // A season beats the price of the night
        call("POST", "/api/admin/properties/" + v.id() + "/price-rules", Map.of("name", "Festival", "startDate", monday, "endDate", monday,
                "weekdayPrice", 900_000, "weekendPrice", 900_000, "minNights", 1, "priority", 0), OWNER).ok();
        assertThat(call("POST", "/api/public/quote", stay(v, null, monday, 1), null).ok().body().path("quote").path("total").asLong()).isEqualTo(900_000);

        p.put("nightRates", List.of(Map.of("night", 1, "price", 1), Map.of("night", 1, "price", 2)));
        call("PUT", url, p, OWNER).fails(422, "DUPLICATE_NIGHT");
        p.put("nightRates", List.of(Map.of("night", 8, "price", 1)));
        call("PUT", url, p, OWNER).fails(400, "VALIDATION_FAILED");
        p.put("nightRates", List.of());
        p.put("dayUntil", "05:00");
        call("PUT", url, p, OWNER).fails(422, "INVALID_HOURS");
    }

    @Test
    void aRequestOfASignedInGuestStaysInTheirAccount() {
        UUID guest = UUID.randomUUID();
        Villa v = villa(1);
        var request = Map.of("propertyId", v.id(), "name", "Asha", "email", "asha@example.com", "subject", "Booking request", "message", "Two nights, please");
        call("POST", "/api/public/enquiries", request, guest).ok();
        call("POST", "/api/public/enquiries", request, null).ok();
        var mine = call("GET", "/api/enquiries", null, guest).ok().body();
        assertThat(mine.size()).isEqualTo(1);
        String id = mine.get(0).path("id").asString();
        call("POST", "/api/admin/enquiries/" + id + "/reply", Map.of("message", "It is free"), OWNER).ok();
        assertThat(call("GET", "/api/enquiries", null, guest).ok().body().get(0).path("messages").size()).isEqualTo(2);
        assertThat(call("GET", "/api/enquiries", null, UUID.randomUUID()).ok().body().size()).isZero();
    }
}
