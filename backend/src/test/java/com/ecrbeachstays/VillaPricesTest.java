package com.ecrbeachstays;

import org.junit.jupiter.api.*;

import java.nio.file.*;
import java.sql.Connection;
import java.time.LocalDate;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** The owner's own price list: the same file that fills the live database, checked night by night. */
class VillaPricesTest extends ApiTest {
    /** Rupees for one night from Monday to Sunday. */
    private static final Map<String, List<Integer>> NIGHTS = Map.of(
            "chess-villa", List.of(10000, 10000, 10000, 10000, 13000, 20000, 10000),
            "anu-garden", List.of(10000, 10000, 10000, 10000, 13000, 20000, 10000),
            "white-villa", List.of(10000, 10000, 10000, 10000, 13000, 20000, 10000),
            "sky-heaven", List.of(10000, 10000, 10000, 10000, 13000, 18000, 13000),
            "moon-view-resorts", List.of(8000, 8000, 8000, 8000, 8000, 10000, 8000),
            "vnct-28", List.of(8000, 8000, 8000, 8000, 8000, 10000, 8000),
            "vnct-35", List.of(8000, 8000, 8000, 8000, 8000, 10000, 8000));
    private static final Map<String, Integer> DAY_VISIT = Map.of("sky-heaven", 2000, "moon-view-resorts", 1500, "vnct-28", 1500, "vnct-35", 1500);

    @BeforeEach
    void load() throws Exception {
        String file = Files.readString(Path.of("data/villas-2026-12-30.sql"));
        try (Connection c = PG.getPostgresDatabase().getConnection()) {
            c.createStatement().execute(file); // before every test, because running it again must change nothing
        }
    }

    private Villa own(String slug) {
        Res p = call("GET", "/api/public/properties/" + slug, null, null).ok();
        List<UUID> rooms = new ArrayList<>();
        p.body().path("rooms").forEach(r -> rooms.add(UUID.fromString(r.path("id").asString())));
        return new Villa(UUID.fromString(p.str("id")), slug, rooms);
    }

    private Map<String, Object> group(Villa v, LocalDate in, int nights, int adults) {
        var s = stay(v, null, in, nights);
        s.put("adults", adults);
        return s;
    }

    private static int visitors;

    private Res quote(Map<String, Object> stay) {
        address = "10.0." + ++visitors / 250 + "." + visitors % 250;
        return call("POST", "/api/public/quote", stay, null);
    }

    private static long total(Res r) {
        return r.ok().body().path("quote").path("total").asLong();
    }

    @Test
    void everyNightOfEveryVillaCostsWhatTheOwnerWrote() {
        assertThat(db.sql("select count(*) from ecr.properties where slug in (:s)", "s", NIGHTS.keySet()).query(Integer.class).single()).isEqualTo(7);
        NIGHTS.forEach((slug, prices) -> {
            Villa v = own(slug);
            assertThat(v.rooms()).as(slug).hasSize(Set.of("anu-garden", "sky-heaven").contains(slug) ? 4 : 3);
            for (int i = 0; i < 7; i++) {
                assertThat(total(quote(group(v, monday.plusDays(i), 1, 10)))).as(slug + " night " + (i + 1)).isEqualTo(prices.get(i) * 100L);
            }
            assertThat(total(quote(group(v, monday, 7, 10)))).as(slug + " week").isEqualTo(prices.stream().mapToLong(x -> x * 100L).sum());
        });
    }

    @Test
    void theCalendarNamesTheSamePriceAsTheBooking() {
        Villa v = own("white-villa");
        String path = "/api/public/properties/" + v.id() + "/availability?from=" + monday + "&to=" + monday.plusDays(13);
        assertThat(call("GET", path, null, null).ok().body().get(0).path("price").isNull()).isTrue(); // only when asked for
        // Special dates over the first Thursday to Saturday, and a tax
        db.update("""
                insert into ecr.price_rules (property_id, name, start_date, end_date, weekday_price, weekend_price)
                values (:p, 'Festival', :from, :to, 1700050, 2500050)""", "p", v.id(), "from", monday.plusDays(3), "to", monday.plusDays(5));
        db.update("update ecr.properties set tax_percent = 12.5 where id = :p", "p", v.id());
        var days = call("GET", path + "&prices=true", null, null).ok().body();
        List<Long> booked = new ArrayList<>();
        for (int i = 0; i < 14; i++) booked.add(total(quote(group(v, monday.plusDays(i), 1, 2))));
        // The other tests expect the owner's own prices
        db.update("delete from ecr.price_rules where property_id = :p", "p", v.id());
        db.update("update ecr.properties set tax_percent = 0 where id = :p", "p", v.id());
        assertThat(days.size()).isEqualTo(14);
        for (int i = 0; i < 14; i++) {
            assertThat(days.get(i).path("price").asLong()).as("night " + i).isEqualTo(booked.get(i));
        }
        assertThat(days.get(3).path("price").asLong()).isEqualTo(1_912_556);
    }

    @Test
    void tenGuestsAndFifteenOnSaturdayNight() {
        for (String slug : NIGHTS.keySet()) {
            Villa v = own(slug);
            boolean fifteen = Set.of("chess-villa", "anu-garden", "white-villa").contains(slug);
            LocalDate saturday = monday.plusDays(5);
            quote(group(v, monday, 1, 11)).fails(422, "OVER_CAPACITY");
            assertThat(quote(group(v, saturday, 1, 11)).status()).as(slug).isEqualTo(fifteen ? 200 : 422);
            quote(group(v, saturday, 1, 16)).fails(422, "OVER_CAPACITY");
            // Friday and Sunday night take ten, so a longer stay does too
            quote(group(v, saturday.minusDays(1), 2, 11)).fails(422, "OVER_CAPACITY");
            quote(group(v, saturday, 2, 11)).fails(422, "OVER_CAPACITY");
        }
        assertThat(total(quote(group(own("chess-villa"), monday.plusDays(5), 1, 15)))).isEqualTo(2_000_000); // included, no extra charge
    }

    @Test
    void couplesByTheDay() {
        for (String slug : NIGHTS.keySet()) {
            Villa v = own(slug);
            quote(stay(v, v.rooms().subList(0, 1), monday, 1)).fails(422, "NOT_OFFERED"); // no single rooms by the night
            Integer price = DAY_VISIT.get(slug);
            if (price == null) {
                quote(visit(v, v.rooms().subList(0, 1), monday)).fails(422, "NOT_OFFERED");
                continue;
            }
            assertThat(total(quote(visit(v, v.rooms().subList(0, 1), monday.plusDays(5))))).as(slug).isEqualTo(price * 100L);
            var two = visit(v, v.rooms().subList(0, 2), monday);
            two.put("adults", 4);
            assertThat(total(quote(two))).as(slug).isEqualTo(price * 200L);
            two.put("adults", 5);
            quote(two).fails(422, "OVER_CAPACITY");
        }
    }

    @Test
    void theWebsiteGetsTimesPricesAndFacilities() {
        var p = call("GET", "/api/public/properties/moon-view-resorts", null, null).ok().body();
        assertThat(List.of(p.path("checkInTime").asString(), p.path("checkOutTime").asString(), p.path("dayFrom").asString(), p.path("dayUntil").asString()))
                .allSatisfy(t -> assertThat(t).matches("(14|12|06|22):00(:00)?"));
        assertThat(p.path("dayPrice").asLong()).isEqualTo(150_000);
        assertThat(p.path("dayAdvance").asLong()).isEqualTo(50_000);
        assertThat(p.path("advancePercent").asInt()).isEqualTo(50);
        assertThat(p.path("amenities").toString()).contains("Pool access", "Washing machine", "Badminton");
        var rates = call("GET", "/api/public/properties/chess-villa", null, null).ok().body().path("nightRates");
        assertThat(rates.get(0).path("price").asLong()).isEqualTo(1_300_000);
        assertThat(rates.get(1).path("guests").asInt()).isEqualTo(15);
        for (var row : call("GET", "/api/public/properties", null, null).ok().body()) {
            List<Integer> prices = NIGHTS.get(row.path("slug").asString());
            if (prices != null) assertThat(row.path("fromPrice").asLong()).isEqualTo(Collections.min(prices) * 100L);
        }
    }
}
