package com.ecrbeachstays;

import com.ecrbeachstays.common.Db;
import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jose.jwk.*;
import com.nimbusds.jose.jwk.gen.ECKeyGenerator;
import com.nimbusds.jwt.*;
import com.sun.net.httpserver.*;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;

/**
 * The whole backend on this computer with nothing real behind it: a temporary Postgres, a stand-in for Supabase login
 * and a stand-in for Razorpay. Used by the browser tests and for trying the website. It never reads or writes the live
 * database: every setting that backend/.env could supply is overridden here. All data is gone when it stops.
 *
 * With -Drazorpay.keys=.env.razorpay-test payments go to Razorpay's own test mode instead: its real window, test cards, no real
 * money. The file holds RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET; only rzp_test_ keys are taken.
 *
 * API on 8080, login on 54321. Accounts: owner@example.com and guest@example.com, password "password123".
 */
public class LocalStack {
    static final int API = Integer.getInteger("api.port", 8080), AUTH = Integer.getInteger("auth.port", 54321);
    static final String PASSWORD = "password123";

    @TestConfiguration
    static class Fakes {
        @Bean @Primary ApiTest.FakeRazorpay fakeRazorpay() { return new ApiTest.FakeRazorpay(); }
    }

    static final class User {
        final String id = UUID.randomUUID().toString();
        String email, password, name;
        boolean confirmed = true;
    }

    private static final JsonMapper json = JsonMapper.builder().build();
    private static final Map<String, User> users = new ConcurrentHashMap<>();
    private static final Map<String, User> refreshTokens = new ConcurrentHashMap<>();
    private record Stored(String type, byte[] bytes) {}
    private static final Map<String, Stored> files = new ConcurrentHashMap<>();
    private static final List<JsonNode> whatsapp = Collections.synchronizedList(new ArrayList<>()), sms = Collections.synchronizedList(new ArrayList<>());
    private static ECKey key;
    private static ApiTest.FakeRazorpay razorpay;
    private static Db db;

    public static void main(String[] args) throws Exception {
        key = new ECKeyGenerator(Curve.P_256).keyID("local").algorithm(JWSAlgorithm.ES256).generate();
        String issuer = "http://localhost:" + AUTH;
        HttpServer auth = HttpServer.create(new InetSocketAddress("localhost", AUTH), 0);
        auth.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        auth.createContext("/", LocalStack::handle);
        auth.start();

        boolean payments = !Boolean.getBoolean("no.payments");
        Properties keys = new Properties();
        keys.putAll(Map.of("RAZORPAY_KEY_ID", payments ? "rzp_test_local" : "", "RAZORPAY_KEY_SECRET", payments ? "secret" : "", "RAZORPAY_WEBHOOK_SECRET", "hook"));
        String file = System.getProperty("razorpay.keys");
        if (file != null) {
            try (var in = java.nio.file.Files.newBufferedReader(java.nio.file.Path.of(file))) { keys.load(in); }
            if (!keys.getProperty("RAZORPAY_KEY_ID").startsWith("rzp_test_")) throw new IllegalStateException("Only Razorpay test keys here");
        }
        Class<?>[] parts = file == null ? new Class<?>[]{EcrApplication.class, Fakes.class} : new Class<?>[]{EcrApplication.class};
        ConfigurableApplicationContext app = new SpringApplicationBuilder(parts).run(
                "--server.port=" + API,
                "--spring.datasource.url=" + ApiTest.PG.getJdbcUrl("postgres", "postgres"),
                "--spring.datasource.username=postgres", "--spring.datasource.password=postgres",
                "--app.supabase-url=" + issuer, "--app.frontend-url=http://localhost:3000",
                "--app.cors-origins=http://localhost:3000,http://localhost:4173",
                "--app.razorpay.key-id=" + keys.getProperty("RAZORPAY_KEY_ID"), "--app.razorpay.key-secret=" + keys.getProperty("RAZORPAY_KEY_SECRET"),
                "--app.razorpay.webhook-secret=" + keys.getProperty("RAZORPAY_WEBHOOK_SECRET"),
                "--app.r2.endpoint=", "--app.r2.bucket=", "--app.r2.access-key=", "--app.r2.secret-key=", "--app.r2.public-url=",
                "--app.mail.resend-key=", "--app.mail.from=",
                // Messages go to the stand-ins for WhatsApp and Fast2SMS below, never to a real phone
                "--app.whatsapp.url=" + issuer + "/whatsapp", "--app.whatsapp.token=local", "--app.whatsapp.phone-id=1", "--app.whatsapp.owner=910000000001",
                "--app.sms.url=" + issuer + "/sms", "--app.sms.key=local", "--app.sms.owner=0000000001");
        razorpay = app.getBeanProvider(ApiTest.FakeRazorpay.class).getIfAvailable();
        db = app.getBean(Db.class);
        seed(db);
        System.out.println("LOCAL STACK READY");
    }

    private static void seed(Db db) {
        for (String who : List.of("owner", "guest")) {
            User u = add(who + "@example.com", PASSWORD, who.equals("owner") ? "Local Owner" : "Asha Guest", true);
            db.update("insert into ecr.profiles (id, email, full_name, role) values (:id, :e, :n, :r)", "id", UUID.fromString(u.id), "e", u.email,
                    "n", u.name, "r", who.equals("owner") ? "OWNER" : "CUSTOMER");
        }
        // Example figures only. Row Villa 35 is left out on purpose: the website must cope with a villa that is not open yet.
        String[][] villas = {{"white-villa", "White Villa"}, {"moon-view-resorts", "Moon View Resorts"}, {"anu-garden", "Anu Garden"},
                {"chess-villa", "Chess Villa"}, {"sky-heaven", "Sky Heaven"}, {"vnct-28", "VNCT Villa 28"}};
        for (String[] v : villas) {
            UUID id = db.sql("""
                    insert into ecr.properties (slug, name, city, address, amenities, status, max_guests, base_guests, weekday_price, weekend_price,
                      extra_adult_price, extra_child_price, advance_percent, tax_percent, max_nights, cancellation_policy, house_rules)
                    values (:s, :n, 'Chennai', 'East Coast Road', '{Wi-Fi,Parking}', 'ACTIVE', 10, 6, 1200000, 1500000, 50000, 20000, 25, 12, 20,
                      '[]', 'No loud music after 10 pm.') returning id""",
                    "s", v[0], "n", v[1]).query(UUID.class).single();
            for (int i = 1; i <= 3; i++) {
                db.update("""
                        insert into ecr.rooms (property_id, name, description, capacity, base_guests, weekday_price, weekend_price, sort_order)
                        values (:p, :n, 'Air conditioning and Wi-Fi', 3, 2, 150000, 200000, :o)""", "p", id, "n", "Room " + i, "o", i);
            }
            db.update("insert into ecr.addons (property_id, name, price, charge_type) values (:p, 'Breakfast', 25000, 'PER_GUEST_NIGHT')", "p", id);
        }
        // One villa as the owner sells them: whole only, own prices for single nights, and rooms by the day
        db.update("""
                update ecr.properties set room_booking_enabled = false, base_guests = 10, max_guests = 20, extra_child_price = 50000, weekday_price = 800000, weekend_price = 1000000, weekend_days = '{6}',
                  night_rates = '[{"night":5,"price":900000,"guests":null},{"night":6,"price":null,"guests":15}]', tax_percent = 0,
                  day_price = 150000, day_advance = 50000, day_from = '06:00', day_until = '22:00', amenities = '{Pool access,Kitchen,Wi-Fi,TV}'
                where slug = 'vnct-28'""");
        db.update("update ecr.rooms set capacity = 4 where property_id = (select id from ecr.properties where slug = 'vnct-28')");
    }

    private static User add(String email, String password, String name, boolean confirmed) {
        User u = new User();
        u.email = email.toLowerCase();
        u.password = password;
        u.name = name;
        u.confirmed = confirmed;
        users.put(u.email, u);
        return u;
    }

    // ----- Stand-in for Supabase Auth, only the calls the website makes -----

    private static void handle(HttpExchange x) throws IOException {
        try (x) {
            var h = x.getResponseHeaders();
            h.set("Access-Control-Allow-Origin", "*");
            h.set("Access-Control-Allow-Headers", "*, authorization");
            h.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
            if (x.getRequestMethod().equals("OPTIONS")) {
                x.sendResponseHeaders(204, -1);
                return;
            }
            String path = x.getRequestURI().getPath(), query = String.valueOf(x.getRequestURI().getQuery());
            byte[] raw = x.getRequestBody().readAllBytes();
            if (path.startsWith("/storage/v1/object/")) {
                storage(x, path.substring("/storage/v1/object/".length()), raw);
                return;
            }
            JsonNode in = raw.length == 0 ? json.createObjectNode() : json.readTree(raw);
            String email = in.path("email").asString("").toLowerCase();
            switch (path) {
                case "/auth/v1/.well-known/jwks.json" -> send(x, 200, new JWKSet(key.toPublicJWK()).toString());
                case "/auth/v1/signup" -> {
                    if (users.containsKey(email)) error(x, 422, "user_already_exists", "User already registered");
                    else {
                        boolean confirmed = !email.contains("+confirm");
                        User u = add(email, in.path("password").asString(""), in.path("data").path("full_name").asString(""), confirmed);
                        send(x, 200, json.writeValueAsString(confirmed ? session(u) : user(u)));
                    }
                }
                case "/auth/v1/token" -> {
                    User u = query.contains("refresh_token") ? refreshTokens.remove(in.path("refresh_token").asString("")) : users.get(email);
                    if (u == null || !query.contains("refresh_token") && !u.password.equals(in.path("password").asString("")))
                        error(x, 400, "invalid_credentials", "Invalid login credentials");
                    else if (!u.confirmed) error(x, 400, "email_not_confirmed", "Email not confirmed");
                    else send(x, 200, json.writeValueAsString(session(u)));
                }
                case "/auth/v1/user" -> {
                    User u = bearer(x);
                    if (u == null) error(x, 401, "bad_jwt", "invalid JWT");
                    else {
                        if (in.has("password")) u.password = in.path("password").asString();
                        send(x, 200, json.writeValueAsString(user(u)));
                    }
                }
                case "/auth/v1/logout" -> x.sendResponseHeaders(204, -1);
                case "/auth/v1/recover" -> send(x, 200, "{}");
                // Test helper: a session for someone who opened the link in a password reset email
                case "/local/recovery-link" -> send(x, 200, json.writeValueAsString(session(users.get(query.substring(query.indexOf('=') + 1)))));
                // Test helper: what Razorpay's own window does when the guest pays
                case "/local/pay" -> {
                    String order = in.path("order_id").asString();
                    var p = razorpay.paid(order, in.path("amount").asLong());
                    send(x, 200, json.writeValueAsString(Map.of("razorpay_order_id", order, "razorpay_payment_id", p.id(),
                            "razorpay_signature", ApiTest.sign(order + "|" + p.id(), "secret"))));
                }
                // Test helper: lets an unpaid reservation run out in `seconds` instead of 15 minutes
                case "/local/expire" -> {
                    db.update("update ecr.bookings set hold_expires_at = now() + make_interval(secs => :s) where id = :id and status = 'HELD'",
                            "s", in.path("seconds").asInt(), "id", UUID.fromString(in.path("booking").asString()));
                    send(x, 200, "{}");
                }
                // Stand-ins for WhatsApp and Fast2SMS, and test helpers that show what was sent
                case "/whatsapp/1/messages" -> {
                    whatsapp.add(in);
                    send(x, 200, "{}");
                }
                case "/sms/dev/bulkV2" -> {
                    sms.add(in);
                    send(x, 200, "{\"return\":true}");
                }
                case "/local/sms" -> send(x, 200, json.writeValueAsString(sms));
                case "/local/whatsapp" -> send(x, 200, json.writeValueAsString(whatsapp));
                // Stops everything, the temporary Postgres included
                case "/local/stop" -> {
                    send(x, 200, "{}");
                    Thread.ofPlatform().start(() -> System.exit(0));
                }
                default -> error(x, 404, "not_found", path);
            }
        } catch (JOSEException | java.text.ParseException e) {
            throw new IOException(e);
        }
    }

    /** Stand-in for Supabase Storage with the rule of data/storage-2026-12-30.sql for the owner: others may only look. */
    private static void storage(HttpExchange x, String file, byte[] raw) throws IOException, java.text.ParseException {
        if (x.getRequestMethod().equals("GET")) {
            Stored s = files.get(file.replaceFirst("^public/", ""));
            if (s == null) {
                error(x, 404, "not_found", file);
                return;
            }
            x.getResponseHeaders().set("Content-Type", s.type);
            x.sendResponseHeaders(200, s.bytes.length);
            x.getResponseBody().write(s.bytes);
            return;
        }
        User u = x.getRequestHeaders().containsKey("Authorization") ? bearer(x) : null;
        boolean owner = u != null && db.exists("select 1 from ecr.profiles where id = :id and role = 'OWNER'", "id", UUID.fromString(u.id));
        if (!owner || !file.matches("gallery/villas/[0-9a-f-]{36}/[0-9a-f-]{36}\\.[a-z0-9]+")) error(x, 403, "AccessDenied", "new row violates row-level security policy");
        else if (x.getRequestMethod().equals("DELETE")) send(x, files.remove(file) == null ? 404 : 200, "{}");
        else {
            files.put(file, new Stored(x.getRequestHeaders().getFirst("Content-Type"), raw));
            send(x, 200, "{}");
        }
    }

    private static User bearer(HttpExchange x) throws java.text.ParseException {
        String token = String.valueOf(x.getRequestHeaders().getFirst("Authorization")).replace("Bearer ", "");
        String email = SignedJWT.parse(token).getJWTClaimsSet().getStringClaim("email");
        return users.get(email);
    }

    private static Map<String, Object> user(User u) {
        return Map.of("id", u.id, "aud", "authenticated", "role", "authenticated", "email", u.email,
                "user_metadata", Map.of("full_name", u.name), "app_metadata", Map.of(), "created_at", Instant.now().toString());
    }

    private static Map<String, Object> session(User u) throws JOSEException {
        Instant now = Instant.now();
        SignedJWT jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.ES256).keyID(key.getKeyID()).type(JOSEObjectType.JWT).build(),
                new JWTClaimsSet.Builder().issuer("http://localhost:" + AUTH + "/auth/v1").subject(u.id).audience("authenticated")
                        .claim("email", u.email).claim("is_anonymous", false).claim("role", "authenticated")
                        .claim("user_metadata", Map.of("full_name", u.name)).issueTime(Date.from(now)).expirationTime(Date.from(now.plusSeconds(3600))).build());
        jwt.sign(new ECDSASigner(key));
        String refresh = UUID.randomUUID().toString();
        refreshTokens.put(refresh, u);
        return Map.of("access_token", jwt.serialize(), "token_type", "bearer", "expires_in", 3600, "expires_at", now.getEpochSecond() + 3600,
                "refresh_token", refresh, "user", user(u));
    }

    private static void error(HttpExchange x, int status, String code, String message) throws IOException {
        send(x, status, json.writeValueAsString(Map.of("code", status, "error_code", code, "msg", message)));
    }

    private static void send(HttpExchange x, int status, String body) throws IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        x.getResponseHeaders().set("Content-Type", "application/json");
        x.sendResponseHeaders(status, b.length);
        x.getResponseBody().write(b);
    }
}
