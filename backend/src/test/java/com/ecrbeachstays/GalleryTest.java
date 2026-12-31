package com.ecrbeachstays;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

import java.nio.file.*;
import java.sql.*;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** Photos and videos in Supabase Storage, and what the owner sees of stays and payments. */
@TestPropertySource(properties = {"app.r2.endpoint=", "app.r2.bucket=", "app.r2.access-key=", "app.r2.secret-key=", "app.r2.public-url="})
class GalleryTest extends ApiTest {
    private UUID manager(UUID villa) {
        UUID id = UUID.randomUUID();
        call("GET", "/api/me", null, id).ok();
        call("PUT", "/api/admin/staff/" + id, Map.of("role", "MANAGER", "propertyIds", List.of(villa), "canEditPrices", false,
                "canApproveRefunds", false, "active", true), OWNER).ok();
        return id;
    }

    private Res place(Villa v, String type, long size, UUID who) {
        return call("POST", "/api/admin/properties/" + v.id() + "/media/upload-url", Map.of("contentType", type, "size", size), who);
    }

    @Test
    void ownerAddsAndDeletesPhotosAndVideos() {
        Villa v = villa(1), other = villa(1);
        Res film = place(v, "video/mp4", 40_000_000, OWNER).ok(), still = place(v, "image/webp", 90_000, OWNER).ok();
        assertThat(film.body().path("signIn").asBoolean()).isTrue();
        assertThat(film.str("url")).isEqualTo("https://test.supabase.co/storage/v1/object/gallery/" + film.str("key"));
        place(v, "video/mp4", 60_000_000, OWNER).fails(422, "FILE_TOO_LARGE");
        place(v, "application/pdf", 1000, OWNER).fails(422, "FILE_TYPE");
        place(v, "image/webp", 1000, UUID.randomUUID()).fails(403, "FORBIDDEN");
        place(v, "image/webp", 1000, manager(other.id())).fails(403, "FORBIDDEN");

        Map<String, Object> in = Map.of("key", film.str("key"), "previewKey", still.str("key"), "altText", "Pool from above", "category", "pool", "width", 1080, "height", 1920);
        call("POST", "/api/admin/properties/" + other.id() + "/media", in, OWNER).fails(422, "INVALID_KEY");
        String id = call("POST", "/api/admin/properties/" + v.id() + "/media", in, OWNER).ok().str("id");
        var item = item(id);
        assertThat(item.path("kind").asString()).isEqualTo("VIDEO");
        assertThat(item.path("villa").asString()).isEqualTo(v.slug());
        assertThat(item.path("url").asString()).isEqualTo("https://test.supabase.co/storage/v1/object/public/gallery/" + film.str("key"));
        assertThat(item.path("previewUrl").asString()).endsWith(still.str("key"));
        assertThat(item.path("width").asInt()).isEqualTo(1080);
        assertThat(call("GET", "/api/public/properties/" + v.slug(), null, null).ok().body().path("media").get(0).path("category").asString()).isEqualTo("pool");

        call("DELETE", "/api/admin/media/" + id, null, manager(other.id())).fails(403, "FORBIDDEN");
        assertThat(call("DELETE", "/api/admin/media/" + id, null, OWNER).ok().body().size()).isEqualTo(2);
        assertThat(item(id)).isNull();
    }

    private tools.jackson.databind.JsonNode item(String id) {
        for (var x : call("GET", "/api/public/gallery", null, null).ok().body().path("items")) if (x.path("id").asString().equals(id)) return x;
        return null;
    }

    @Test
    void builtInPhotosCanBeTakenOutAndPutBack() {
        String url = "/api/admin/gallery/built-in";
        for (String x : List.of("anu-garden/6949", "white-villa/7377", "anu-garden/6949")) call("PUT", url, Map.of("id", x, "hidden", true), OWNER).ok();
        assertThat(hidden()).containsExactlyInAnyOrder("anu-garden/6949", "white-villa/7377");
        call("PUT", url, Map.of("id", "anu-garden/6949", "hidden", false), OWNER).ok();
        assertThat(hidden()).containsExactly("white-villa/7377");
        call("PUT", url, Map.of("id", "white-villa/7377", "hidden", false), OWNER).ok();
        assertThat(hidden()).isEmpty();
        assertThat(call("PUT", url, Map.of("id", "../secret", "hidden", true), OWNER).status()).isBetween(400, 422);
        call("PUT", url, Map.of("id", "anu-garden/6949", "hidden", true), manager(villa(1).id())).fails(403, "FORBIDDEN");
    }

    private List<String> hidden() {
        List<String> out = new ArrayList<>();
        call("GET", "/api/public/gallery", null, null).ok().body().path("hidden").forEach(x -> out.add(x.asString()));
        return out;
    }

    @Test
    void ownerSeesTimesAndWhatWasPaid() {
        Villa v = villa(2);
        String full = book(stay(v, List.of(v.rooms().get(0)), monday, 1), 300_000, UUID.randomUUID()).ok().str("id");
        String part = book(stay(v, List.of(v.rooms().get(1)), monday.plusDays(1), 1), 300_000, UUID.randomUUID()).ok().str("id");
        String view = "/api/admin/bookings?propertyId=" + v.id() + "&view=";
        assertThat(call("GET", view + "coming", null, OWNER).ok().num("total")).as("unpaid holds are not coming").isZero();
        assertThat(call("GET", view + "calendar", null, OWNER).ok().num("total")).isEqualTo(2);
        pay(part, true, UUID.fromString(db.sql("select customer_id::text from ecr.bookings where id = :id", "id", UUID.fromString(part)).query(String.class).single()));
        pay(full, false, UUID.fromString(db.sql("select customer_id::text from ecr.bookings where id = :id", "id", UUID.fromString(full)).query(String.class).single()));
        var rows = call("GET", view + "coming", null, OWNER).ok().body().path("items");
        assertThat(rows.size()).isEqualTo(2);
        assertThat(rows.get(0).path("id").asString()).as("first arrival first").isEqualTo(full);
        assertThat(rows.get(0).path("paymentStatus").asString()).isEqualTo("PAID");
        assertThat(rows.get(1).path("paymentStatus").asString()).isEqualTo("ADVANCE");
        assertThat(rows.get(1).path("paid").asLong()).isEqualTo(75_000);
        assertThat(rows.get(1).path("balance").asLong()).isEqualTo(225_000);
        assertThat(rows.get(0).path("paidBy").get(0).asString()).isEqualTo("RAZORPAY");
        assertThat(rows.get(0).path("paidAt").asString()).isNotEmpty();
        assertThat(rows.get(0).path("checkInTime").asString()).startsWith("14:00");
        assertThat(rows.get(0).path("checkOutTime").asString()).startsWith("11:00");
        var now = call("GET", "/api/admin/dashboard?from=" + today + "&to=" + today + "&propertyId=" + v.id(), null, OWNER).ok().body().path("now");
        assertThat(now.path("newRequests").asInt()).isZero();
        call("POST", "/api/public/enquiries", Map.of("propertyId", v.id(), "name", "Asha", "email", "asha@example.com", "subject", "Booking request", "message", "Two nights"), null).ok();
        assertThat(call("GET", "/api/admin/dashboard?from=" + today + "&to=" + today + "&propertyId=" + v.id(), null, OWNER).ok().body().path("now").path("newRequests").asInt()).isEqualTo(1);
    }

    /** The rules of data/storage-2026-12-30.sql against tables laid out like Supabase Storage. */
    @Test
    void onlyStaffOfTheVillaMayTouchFiles() throws Exception {
        Villa mine = villa(1), other = villa(1);
        UUID manager = manager(mine.id()), guest = UUID.randomUUID();
        call("GET", "/api/me", null, guest).ok();
        try (Connection c = PG.getPostgresDatabase().getConnection(); Statement s = c.createStatement()) {
            s.execute("""
                    create role authenticated; create schema auth; create schema storage;
                    grant usage on schema auth, storage to authenticated;
                    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user', true), '')::uuid $$;
                    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
                    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
                    alter table storage.objects enable row level security;
                    grant select, insert, delete on storage.objects to authenticated""");
            String rules = Files.readString(Path.of("data/storage-2026-12-30.sql"));
            s.execute(rules);
            s.execute(rules); // again, without harm
            s.execute("set role authenticated");
            assertThat(add(s, OWNER, other.id())).isTrue();
            assertThat(add(s, manager, mine.id())).isTrue();
            assertThat(add(s, manager, other.id())).as("a villa of somebody else").isFalse();
            assertThat(add(s, guest, mine.id())).as("a guest").isFalse();
            assertThat(add(s, null, mine.id())).as("nobody signed in").isFalse();
            assertThat(gone(s, guest)).isZero();
            assertThat(gone(s, manager)).isEqualTo(1);
            assertThat(gone(s, OWNER)).isEqualTo(1);
        }
    }

    private boolean add(Statement s, UUID who, UUID villa) throws SQLException {
        s.execute("select set_config('test.user', '" + (who == null ? "" : who) + "', false)");
        try {
            return s.executeUpdate("insert into storage.objects (bucket_id, name) values ('gallery', 'villas/" + villa + "/" + UUID.randomUUID() + ".webp')") == 1;
        } catch (SQLException e) {
            assertThat(e.getSQLState()).isEqualTo("42501");
            return false;
        }
    }

    private int gone(Statement s, UUID who) throws SQLException {
        s.execute("select set_config('test.user', '" + who + "', false)");
        return s.executeUpdate("delete from storage.objects");
    }
}
