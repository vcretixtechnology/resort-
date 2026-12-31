package com.ecrbeachstays;

import com.ecrbeachstays.common.Db;
import com.ecrbeachstays.payment.PaymentGateway;
import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.*;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.sql.Connection;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.ConcurrentHashMap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;

/** Runs the real app against a real Postgres laid out like Supabase. Only Razorpay is faked. */
@SpringBootTest(properties = {"app.jobs-enabled=false", "app.supabase-url=https://test.supabase.co", "app.razorpay.key-id=rzp_test",
        "app.razorpay.key-secret=secret", "app.razorpay.webhook-secret=hook", "app.r2.endpoint=https://acc.r2.cloudflarestorage.com",
        "app.r2.bucket=media", "app.r2.access-key=ak", "app.r2.secret-key=sk", "app.r2.public-url=https://cdn.example.com"})
@AutoConfigureMockMvc
abstract class ApiTest {
    static final EmbeddedPostgres PG = start();

    static EmbeddedPostgres start() {
        try {
            EmbeddedPostgres pg = EmbeddedPostgres.builder().start();
            try (Connection c = pg.getPostgresDatabase().getConnection()) {
                c.createStatement().execute("create schema extensions; create extension btree_gist schema extensions");
            }
            return pg;
        } catch (IOException | java.sql.SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        r.add("spring.datasource.url", () -> PG.getJdbcUrl("postgres", "postgres"));
        r.add("spring.datasource.username", () -> "postgres");
        r.add("spring.datasource.password", () -> "postgres");
    }

    static class FakeRazorpay implements PaymentGateway {
        final Map<String, GatewayPayment> payments = new ConcurrentHashMap<>();
        final Map<String, Long> refunds = new ConcurrentHashMap<>();
        volatile boolean refundTimesOut;
        volatile RuntimeException noOrders;
        private static final AtomicInteger orders = new AtomicInteger(); // shared: test classes with their own setup use the same database

        public synchronized String createOrder(long amount, String receipt, Map<String, String> notes) {
            if (noOrders != null) throw noOrders;
            return "order_" + orders.incrementAndGet();
        }
        public GatewayPayment payment(String id) { return payments.get(id); }
        public List<GatewayPayment> paymentsForOrder(String o) { return payments.values().stream().filter(p -> p.orderId().equals(o)).toList(); }
        public GatewayPayment capture(String id, long amount) {
            return payments.compute(id, (k, p) -> new GatewayPayment(id, p.orderId(), "captured", amount, amount / 50));
        }
        public GatewayRefund refund(String paymentId, long amount, String key) {
            refunds.put(key, amount); // same key, same refund
            if (refundTimesOut) throw new IllegalStateException("timeout");
            return new GatewayRefund("rfnd_" + key, "processed");
        }
        public String refundStatus(String id) { return "processed"; }
        public List<SettledPayment> settledPayments(YearMonth m) {
            return payments.values().stream().map(p -> new SettledPayment(p.id(), "setl_1", Instant.now(), p.fee())).toList();
        }
        GatewayPayment paid(String orderId, long amount) {
            GatewayPayment p = new GatewayPayment("pay_" + orderId, orderId, "captured", amount, amount / 50);
            payments.put(p.id(), p);
            return p;
        }
    }

    @TestConfiguration
    static class Fakes {
        @Bean @Primary FakeRazorpay fakeRazorpay() { return new FakeRazorpay(); }
    }

    record Res(int status, JsonNode body, MockHttpServletResponse raw) {
        Res ok() { assertThat(status).as("%s", body).isBetween(200, 299); return this; }
        Res fails(int expected, String code) {
            assertThat(status).as("%s", body).isEqualTo(expected);
            assertThat(body.path("code").asString()).isEqualTo(code);
            return this;
        }
        String str(String f) { return body.path(f).asString(); }
        long num(String f) { return body.path(f).asLong(); }
    }

    @Autowired MockMvc mvc;
    @Autowired JsonMapper json;
    @Autowired Db db;
    @Autowired FakeRazorpay razorpay;
    /** Address of the visitor. The backend limits how often one address may ask for a price. */
    volatile String address = "127.0.0.1";

    static final UUID OWNER = UUID.randomUUID();
    final LocalDate today = LocalDate.now(ZoneId.of("Asia/Kolkata"));
    /** A Monday far enough away for the full refund rule. */
    final LocalDate monday = today.plusDays(30).with(java.time.temporal.TemporalAdjusters.next(DayOfWeek.MONDAY));

    @BeforeEach
    void owner() {
        razorpay.refundTimesOut = false;
        call("GET", "/api/me", null, OWNER).ok();
        db.update("update ecr.profiles set role = 'OWNER' where id = :id", "id", OWNER);
    }

    Res call(String method, String url, Object body, UUID user) {
        try {
            MockHttpServletRequestBuilder r = MockMvcRequestBuilders.request(org.springframework.http.HttpMethod.valueOf(method), java.net.URI.create(url));
            r.with(q -> { q.setRemoteAddr(address); return q; });
            if (body != null) r.contentType(MediaType.APPLICATION_JSON).content(body instanceof String s ? s : json.writeValueAsString(body));
            if (user != null) r.with(jwt().jwt(j -> j.subject(user.toString()).claim("email", user + "@example.com")));
            MockHttpServletResponse res = mvc.perform(r).andReturn().getResponse();
            String type = String.valueOf(res.getContentType());
            JsonNode node = type.contains("json") && !res.getContentAsString().isEmpty() ? json.readTree(res.getContentAsString()) : json.createObjectNode();
            return new Res(res.getStatus(), node, res);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    Res webhook(String event, String entity, Object payload) {
        String body = json.writeValueAsString(Map.of("event", event, "payload", Map.of(entity, Map.of("entity", payload))));
        try {
            MockHttpServletResponse res = mvc.perform(MockMvcRequestBuilders.post("/api/webhooks/razorpay").content(body)
                    .contentType(MediaType.APPLICATION_JSON).header("X-Razorpay-Signature", sign(body, "hook"))).andReturn().getResponse();
            return new Res(res.getStatus(), json.createObjectNode(), res);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    static String sign(String message, String secret) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(message.getBytes()));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // ----- Building blocks -----

    static Map<String, Object> details(String slug) {
        return new HashMap<>(Map.ofEntries(Map.entry("name", "Villa " + slug), Map.entry("slug", slug), Map.entry("description", ""),
                Map.entry("address", "ECR"), Map.entry("city", "Chennai"), Map.entry("amenities", List.of("Pool", "Wi-Fi")), Map.entry("houseRules", ""),
                Map.entry("wholeBookingEnabled", true), Map.entry("roomBookingEnabled", true), Map.entry("checkInTime", "14:00"), Map.entry("checkOutTime", "11:00"),
                Map.entry("sameDayTurnover", true), Map.entry("maxGuests", 10), Map.entry("baseGuests", 6), Map.entry("minNights", 1), Map.entry("maxNights", 20),
                Map.entry("cancellationPolicy", List.of(Map.of("daysBefore", 7, "refundPercent", 100), Map.of("daysBefore", 2, "refundPercent", 50)))));
    }

    static Map<String, Object> prices() {
        Map<String, Object> p = new HashMap<>(Map.of("weekdayPrice", 1_000_000, "weekendPrice", 1_500_000, "weekendDays", List.of(5, 6), "extraAdultPrice", 50_000,
                "extraChildPrice", 20_000, "advancePercent", 25, "taxPercent", 0, "securityDeposit", 0, "nonRefundableDiscountPercent", 0));
        p.putAll(Map.of("nightRates", List.of(), "dayFrom", "09:00", "dayUntil", "18:00", "dayGuests", 2));
        return p;
    }

    record Villa(UUID id, String slug, List<UUID> rooms) {}

    /** Open for bookings, with rooms for 2 guests each at 3000 / 4000 rupees. */
    Villa villa(int rooms) {
        String slug = "v-" + UUID.randomUUID().toString().substring(0, 8);
        UUID id = UUID.fromString(call("POST", "/api/admin/properties", Map.of("details", details(slug), "prices", prices()), OWNER).ok().str("id"));
        List<UUID> ids = new ArrayList<>();
        for (int i = 1; i <= rooms; i++) ids.add(addRoom(id, "Room " + i));
        call("PUT", "/api/admin/properties/" + id + "/status", Map.of("status", "ACTIVE"), OWNER).ok();
        return new Villa(id, slug, ids);
    }

    UUID addRoom(UUID villa, String name) {
        return UUID.fromString(call("POST", "/api/admin/properties/" + villa + "/rooms", Map.of(
                "details", Map.of("name", name, "description", "", "amenities", List.of(), "capacity", 3, "baseGuests", 2, "sortOrder", 0),
                "prices", Map.of("weekdayPrice", 300_000, "weekendPrice", 400_000)), OWNER).ok().str("id"));
    }

    Map<String, Object> stay(Villa v, List<UUID> rooms, LocalDate in, int nights) {
        Map<String, Object> s = new HashMap<>(Map.of("propertyId", v.id, "mode", rooms == null ? "WHOLE" : "ROOMS", "checkIn", in,
                "checkOut", in.plusDays(nights), "adults", 2, "children", 0, "nonRefundable", false));
        if (rooms != null) s.put("roomIds", rooms);
        return s;
    }

    /** Rooms by the day, for two. */
    Map<String, Object> visit(Villa v, List<UUID> rooms, LocalDate day) {
        Map<String, Object> s = stay(v, rooms, day, 0);
        s.put("mode", "DAY");
        return s;
    }

    Res book(Map<String, Object> stay, long expected, UUID user) {
        return call("POST", "/api/bookings", Map.of("stay", stay, "guestName", "Asha", "expectedTotal", expected), user);
    }

    /** Pays through the browser route and returns the booking. */
    Res pay(String bookingId, boolean advance, UUID user) {
        Res c = call("POST", "/api/bookings/" + bookingId + "/checkout", Map.of("advanceOnly", advance), user).ok();
        var p = razorpay.paid(c.str("orderId"), c.num("amount"));
        call("POST", "/api/bookings/" + bookingId + "/checkout/verify", Map.of("orderId", p.orderId(), "paymentId", p.id(),
                "signature", sign(p.orderId() + "|" + p.id(), "secret")), user).ok();
        return booking(bookingId);
    }

    Res booking(String id) {
        return call("GET", "/api/admin/bookings/" + id, null, OWNER).ok();
    }
}
