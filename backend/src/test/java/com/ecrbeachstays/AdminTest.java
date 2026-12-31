package com.ecrbeachstays;

import org.junit.jupiter.api.Test;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

class AdminTest extends ApiTest {
    @org.springframework.beans.factory.annotation.Autowired org.springframework.beans.factory.config.AutowireCapableBeanFactory beans;

    private UUID staff(String role, UUID... properties) {
        UUID id = UUID.randomUUID();
        call("GET", "/api/me", null, id).ok();
        call("PUT", "/api/admin/staff/" + id, Map.of("role", role, "propertyIds", List.of(properties), "canEditPrices", false,
                "canApproveRefunds", false, "active", true), OWNER).ok();
        return id;
    }

    private String walkIn(Villa v, java.time.LocalDate in, int nights, UUID by) {
        return call("POST", "/api/admin/bookings", Map.of("stay", stay(v, null, in, nights), "source", "WALK_IN", "guestName", "Ravi",
                "guestEmail", "ravi@example.com"), by).ok().str("id");
    }

    @Test
    void strangersAndCustomersStayOut() {
        assertThat(call("GET", "/api/bookings", null, null).status()).isEqualTo(401);
        assertThat(call("GET", "/api/admin/bookings", null, null).status()).isEqualTo(401);
        UUID customer = UUID.randomUUID();
        for (String url : List.of("bookings", "properties", "staff", "customers", "payments", "refunds", "discounts", "enquiries", "queries", "activity", "reviews",
                "calendar?from=2027-01-01&to=2027-01-05", "dashboard?from=2027-01-01&to=2027-01-05")) {
            call("GET", "/api/admin/" + url, null, customer).fails(403, "FORBIDDEN");
        }
        Villa v = villa(1);
        String id = book(stay(v, null, monday, 1), 1_000_000, UUID.randomUUID()).ok().str("id");
        call("GET", "/api/bookings/" + id, null, customer).fails(404, "NOT_FOUND");
        call("POST", "/api/bookings/" + id + "/cancel", Map.of("reason", "x", "expectedRefund", 0), customer).fails(404, "NOT_FOUND");
        call("POST", "/api/bookings/" + id + "/checkout", Map.of("advanceOnly", false), customer).fails(404, "NOT_FOUND");
    }

    @Test
    void staffSeeOnlyTheirPropertiesAndRights() {
        Villa mine = villa(1), other = villa(1);
        UUID desk = staff("RECEPTIONIST", mine.id()), manager = staff("MANAGER", mine.id()), accountant = staff("ACCOUNTANT");
        String otherBooking = walkIn(other, monday, 1, OWNER);
        String myBooking = walkIn(mine, monday, 1, desk);
        var list = call("GET", "/api/admin/bookings", null, desk).ok().body().path("items");
        assertThat(list.size()).isEqualTo(1);
        assertThat(list.get(0).path("id").asString()).isEqualTo(myBooking);
        call("GET", "/api/admin/bookings/" + otherBooking, null, desk).fails(403, "FORBIDDEN");
        call("PUT", "/api/admin/properties/" + mine.id() + "/prices", prices(), desk).fails(403, "FORBIDDEN");
        call("PUT", "/api/admin/properties/" + mine.id() + "/prices", prices(), manager).fails(403, "FORBIDDEN");
        call("PUT", "/api/admin/properties/" + mine.id(), details(mine.slug()), manager).ok();
        call("GET", "/api/admin/payments", null, desk).fails(403, "FORBIDDEN");
        call("GET", "/api/admin/payments", null, accountant).ok();
        call("POST", "/api/admin/bookings/" + myBooking + "/check-in", null, accountant).fails(403, "FORBIDDEN");
        call("PUT", "/api/admin/staff/" + desk, Map.of("role", "OWNER", "propertyIds", List.of(), "canEditPrices", true, "canApproveRefunds", true,
                "active", true), manager).fails(403, "FORBIDDEN");
        var cash = call("GET", "/api/admin/reports/cash-flow?from=" + today + "&to=" + today, null, manager).ok().body();
        assertThat(cash.size()).isEqualTo(1);
    }

    @Test
    void frontDeskDay() {
        Villa v = villa(2);
        String id = walkIn(v, today, 2, OWNER);
        long total = booking(id).num("total");
        call("POST", "/api/admin/bookings/" + id + "/payments", Map.of("method", "CASH", "amount", total + 1), OWNER).fails(422, "TOO_MUCH");
        call("POST", "/api/admin/bookings/" + id + "/payments", Map.of("method", "UPI", "amount", total, "reference", "UTR1"), OWNER).ok();
        call("PUT", "/api/admin/bookings/" + id + "/deposit", Map.of("collected", 200_000, "deducted", 50_000, "reason", "Broken glass", "status", "HELD"), OWNER).ok();
        String token = booking(id).str("voucherToken");
        assertThat(call("GET", "/api/admin/bookings/by-voucher/" + token, null, OWNER).ok().str("id")).isEqualTo(id);
        call("POST", "/api/admin/bookings/" + id + "/check-in", null, OWNER).ok();
        assertThat(db.exists("select 1 from ecr.rooms where property_id = :p and housekeeping_status <> 'OCCUPIED'", "p", v.id())).isFalse();

        // A goodwill refund lowers what the guest paid without creating a new debt
        call("POST", "/api/admin/bookings/" + id + "/refunds", Map.of("amount", 100_000, "reason", "No hot water"), OWNER).ok();
        String refund = booking(id).body().path("refunds").get(0).path("id").asString();
        call("POST", "/api/admin/refunds/" + refund + "/approve", Map.of(), OWNER).fails(422, "REFERENCE_REQUIRED");
        call("POST", "/api/admin/refunds/" + refund + "/approve", Map.of("reference", "UPI 991"), OWNER).ok();
        Res b = booking(id);
        assertThat(b.num("balance")).isZero();
        assertThat(b.str("paymentStatus")).isEqualTo("PAID");
        assertThat(b.body().path("history").size()).isGreaterThan(3);

        call("POST", "/api/admin/bookings/" + id + "/check-out", null, OWNER).ok(); // a night early, so tomorrow opens up
        walkIn(v, today.plusDays(1), 1, OWNER);
    }

    @Test
    void changingABookingRepricesAndTurnsOverpaymentIntoARefund() {
        Villa v = villa(1);
        String id = walkIn(v, monday, 3, OWNER);
        walkIn(v, monday.plusDays(5), 1, OWNER);
        call("POST", "/api/admin/bookings/" + id + "/payments", Map.of("method", "CASH", "amount", 3_000_000), OWNER).ok();
        call("PUT", "/api/admin/bookings/" + id, Map.of("stay", stay(v, null, monday.plusDays(4), 2), "reason", "Moved"), OWNER).fails(409, "DATES_UNAVAILABLE");
        assertThat(booking(id).str("checkIn")).isEqualTo(monday.toString());
        call("PUT", "/api/admin/bookings/" + id, Map.of("stay", stay(v, null, monday.plusDays(1), 2), "reason", "Shorter"), OWNER).ok();
        assertThat(booking(id).num("total")).isEqualTo(2_000_000);
        call("POST", "/api/admin/bookings/" + id + "/refunds", Map.of("amount", 1_500_000, "reason", "x"), OWNER).fails(422, "REFUND_OVERPAYMENT_FIRST");
        call("POST", "/api/admin/bookings/" + id + "/refunds", Map.of("amount", 1_000_000, "reason", "x"), OWNER).ok();
        String refund = booking(id).body().path("refunds").get(0).path("id").asString();
        call("POST", "/api/admin/refunds/" + refund + "/approve", Map.of("reference", "cash"), OWNER).ok();
        assertThat(booking(id).num("balance")).isZero();
        assertThat(booking(id).str("paymentStatus")).isEqualTo("PAID");
    }

    /** A guest without online payment sends a request; the desk books it, and the guest finds the booking in their account. */
    @Test
    void anAcceptedRequestBecomesTheGuestsBooking() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        call("GET", "/api/me", null, guest).ok();
        String request = ask(v, guest);
        Map<String, Object> body = Map.of("stay", stay(v, null, monday, 2), "source", "PHONE", "guestName", "Meera", "enquiryId", request);
        call("POST", "/api/admin/bookings", body, staff("RECEPTIONIST", villa(1).id())).fails(403, "FORBIDDEN");
        String id = call("POST", "/api/admin/bookings", body, OWNER).ok().str("id");
        var mine = call("GET", "/api/bookings", null, guest).ok().body();
        assertThat(mine.size()).isEqualTo(1);
        assertThat(mine.get(0).path("id").asString()).isEqualTo(id);
        var letter = call("GET", "/api/enquiries", null, guest).ok().body().get(0);
        assertThat(letter.path("status").asString()).isEqualTo("RESOLVED");
        assertThat(letter.path("bookingId").asString()).isEqualTo(id);
        call("POST", "/api/admin/bookings", body, OWNER).fails(409, "ALREADY_BOOKED");
    }

    @Test
    void theOwnerDeletesRequestsAndBookingsWithoutMoney() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID(), manager = staff("MANAGER", v.id());
        call("GET", "/api/me", null, guest).ok();
        String request = ask(v, guest);
        String id = call("POST", "/api/admin/bookings", Map.of("stay", stay(v, null, monday, 2), "source", "PHONE", "guestName", "Meera",
                "enquiryId", request), OWNER).ok().str("id");
        for (String url : List.of("bookings/" + id, "enquiries/" + request)) {
            call("DELETE", "/api/admin/" + url, null, guest).fails(403, "FORBIDDEN");
            call("DELETE", "/api/admin/" + url, null, manager).fails(403, "FORBIDDEN");
        }
        call("DELETE", "/api/admin/bookings/" + id, null, OWNER).ok();
        call("GET", "/api/admin/bookings/" + id, null, OWNER).fails(404, "NOT_FOUND");
        assertThat(call("GET", "/api/bookings", null, guest).ok().body().size()).isZero();
        call("DELETE", "/api/admin/enquiries/" + request, null, OWNER).ok();
        assertThat(call("GET", "/api/enquiries", null, guest).ok().body().size()).isZero();

        // The dates are free again, and money keeps a booking where it is
        String paid = walkIn(v, monday, 2, OWNER);
        call("POST", "/api/admin/bookings/" + paid + "/payments", Map.of("method", "CASH", "amount", 1000), OWNER).ok();
        call("DELETE", "/api/admin/bookings/" + paid, null, OWNER).fails(409, "MONEY_RECEIVED");
        // So does somebody who is paying at this moment
        String held = book(stay(v, null, monday.plusDays(7), 1), 1_000_000, guest).ok().str("id");
        call("DELETE", "/api/admin/bookings/" + held, null, OWNER).fails(409, "WRONG_STATUS");
        call("POST", "/api/bookings/" + held + "/checkout", Map.of("advanceOnly", false), guest).ok();
        call("POST", "/api/bookings/" + held + "/cancel", Map.of("reason", "x", "expectedRefund", 0), guest).ok();
        call("DELETE", "/api/admin/bookings/" + held, null, OWNER).fails(409, "PAYMENT_OPEN");
        db.update("update ecr.payments set created_at = now() - interval '2 days' where booking_id = :b", "b", UUID.fromString(held));
        call("DELETE", "/api/admin/bookings/" + held, null, OWNER).ok();
    }

    private String ask(Villa v, UUID guest) {
        call("POST", "/api/public/enquiries", Map.of("propertyId", v.id(), "name", "Meera", "email", "meera@example.com",
                "subject", "Booking request: Villa, " + monday, "message", "2 adults"), guest).ok();
        return call("GET", "/api/enquiries", null, guest).ok().body().get(0).path("id").asString();
    }

    @Test
    void maintenanceRoomsAndArchiving() {
        Villa v = villa(2);
        String block = call("POST", "/api/admin/properties/" + v.id() + "/blocks", Map.of("roomIds", List.of(v.rooms().getFirst()), "startDate", monday,
                "endDate", monday.plusDays(2), "reason", "Paint"), OWNER).ok().str("id");
        book(stay(v, null, monday, 1), 1_000_000, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");
        book(stay(v, List.of(v.rooms().get(1)), monday, 1), 300_000, UUID.randomUUID()).ok();
        var closed = call("GET", "/api/admin/blocks", null, staff("RECEPTIONIST", v.id())).ok().body().get(0);
        assertThat(closed.path("id").asString()).isEqualTo(block);
        assertThat(closed.path("whole").asBoolean()).isFalse();
        assertThat(closed.path("roomNames").size()).isEqualTo(1);
        assertThat(call("GET", "/api/admin/blocks", null, staff("RECEPTIONIST", villa(1).id())).ok().body().size()).isZero();
        call("DELETE", "/api/admin/blocks/" + block, null, OWNER).ok();
        book(stay(v, List.of(v.rooms().getFirst()), monday, 1), 300_000, UUID.randomUUID()).ok();

        // A room added later is part of an existing whole-villa booking
        walkIn(v, monday.plusDays(7), 2, OWNER);
        UUID extra = addRoom(v.id(), "New room");
        book(stay(v, List.of(extra), monday.plusDays(7), 1), 300_000, UUID.randomUUID()).fails(409, "DATES_UNAVAILABLE");

        call("PUT", "/api/admin/properties/" + v.id() + "/status", Map.of("status", "ARCHIVED"), OWNER).fails(409, "HAS_BOOKINGS");
        call("PUT", "/api/admin/properties/" + v.id() + "/status", Map.of("status", "DISABLED"), OWNER).ok();
        call("POST", "/api/public/quote", stay(v, null, monday.plusDays(20), 1), null).fails(422, "PROPERTY_UNAVAILABLE");
        call("GET", "/api/public/properties/" + v.slug(), null, null).fails(404, "NOT_FOUND");
    }

    @Test
    void moneyReportsAddUp() {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String online = book(stay(v, null, monday, 1), 1_000_000, guest).ok().str("id");
        pay(online, false, guest);
        String cash = walkIn(v, monday.plusDays(1), 1, OWNER);
        call("POST", "/api/admin/bookings/" + cash + "/payments", Map.of("method", "CASH", "amount", 400_000), OWNER).ok();
        call("POST", "/api/admin/expenses", Map.of("propertyId", v.id(), "category", "CLEANING", "amount", 50_000, "spentOn", today, "note", ""), OWNER).ok();
        String range = "?from=" + today + "&to=" + today + "&propertyId=" + v.id();
        var row = call("GET", "/api/admin/reports/cash-flow" + range, null, OWNER).ok().body().get(0);
        assertThat(row.path("online").asLong()).isEqualTo(1_000_000);
        assertThat(row.path("offline").asLong()).isEqualTo(400_000);
        assertThat(row.path("net").asLong()).isEqualTo(1_400_000 - 20_000 - 50_000);

        Res d = call("GET", "/api/admin/dashboard" + range + "&group=day", null, OWNER).ok();
        assertThat(d.body().path("now").path("pendingBalance").asLong()).isEqualTo(600_000);
        assertThat(d.body().path("now").path("properties").asLong()).isEqualTo(1);
        assertThat(d.body().path("period").path("bookingValue").asLong()).isEqualTo(2_000_000);
        assertThat(d.body().path("trend").get(0).path("received").asLong()).isEqualTo(1_400_000);
        for (String g : List.of("week", "month", "year")) {
            Res r = call("GET", "/api/admin/dashboard" + range + "&group=" + g, null, OWNER).ok();
            assertThat(r.body().path("trend").get(0).path("bookings").asLong()).isEqualTo(2);
        }
        var perf = call("GET", "/api/admin/reports/performance?from=" + monday + "&to=" + monday.plusDays(3) + "&propertyId=" + v.id(), null, OWNER).ok().body();
        assertThat(perf.path("properties").get(0).path("occupancyPercent").asDouble()).isEqualTo(50.0);

        for (String type : List.of("cash-flow", "bookings")) {
            assertThat(call("GET", "/api/admin/reports/" + type + ".xlsx" + range, null, OWNER).ok().raw().getContentAsByteArray()).startsWith('P', 'K');
            assertThat(call("GET", "/api/admin/reports/" + type + ".pdf" + range, null, OWNER).ok().raw().getContentAsByteArray()).startsWith('%', 'P', 'D', 'F');
        }
        assertThat(call("POST", "/api/admin/payments/sync-settlements?month=" + java.time.YearMonth.from(today), null, OWNER).ok().num("matched")).isPositive();
        assertThat(call("GET", "/api/admin/payments?settled=true&propertyId=" + v.id(), null, OWNER).ok().body().size()).isEqualTo(1);
    }

    @Test
    void customerSideFeatures() throws Exception {
        Villa v = villa(2);
        UUID guest = UUID.randomUUID();
        call("PUT", "/api/me", Map.of("fullName", "Asha Rao", "phone", ""), guest).ok();
        call("PUT", "/api/wishlist/" + v.id(), null, guest).ok();
        assertThat(call("GET", "/api/wishlist", null, guest).ok().body().size()).isEqualTo(1);

        String id = book(stay(v, null, monday, 1), 1_000_000, guest).ok().str("id");
        call("GET", "/api/bookings/" + id + "/voucher.pdf", null, guest).fails(409, "WRONG_STATUS");
        pay(id, true, guest);
        byte[] voucher = call("GET", "/api/bookings/" + id + "/voucher.pdf", null, guest).ok().raw().getContentAsByteArray();
        byte[] invoice = call("GET", "/api/bookings/" + id + "/invoice.pdf", null, guest).ok().raw().getContentAsByteArray();
        assertThat(voucher).startsWith('%', 'P', 'D', 'F');
        java.nio.file.Files.write(java.nio.file.Path.of("target/voucher.pdf"), voucher);
        java.nio.file.Files.write(java.nio.file.Path.of("target/invoice.pdf"), invoice);

        call("POST", "/api/bookings/" + id + "/requests", Map.of("type", "MODIFICATION", "message", "One more night?"), guest).ok();
        String enquiry = call("GET", "/api/enquiries", null, guest).ok().body().get(0).path("id").asString();
        call("POST", "/api/admin/enquiries/" + enquiry + "/reply", Map.of("message", "Sure"), OWNER).ok();
        call("POST", "/api/enquiries/" + enquiry + "/messages", Map.of("message", "Thanks"), guest).ok();
        assertThat(call("GET", "/api/admin/enquiries/" + enquiry, null, OWNER).ok().body().path("messages").size()).isEqualTo(3);
        call("POST", "/api/public/enquiries", Map.of("name", "<b>X</b>", "email", "x@example.com", "subject", "Hi", "message", "<script>"), null).ok();
        assertThat(db.exists("select 1 from ecr.email_outbox where html like '%<script>%'")).isFalse();

        call("POST", "/api/bookings/" + id + "/review", Map.of("rating", 5, "comment", "Lovely"), guest).fails(409, "WRONG_STATUS");
        db.update("update ecr.bookings set status = 'CHECKED_OUT' where id = :id", "id", UUID.fromString(id));
        call("POST", "/api/bookings/" + id + "/review", Map.of("rating", 5, "comment", "Lovely"), guest).ok();
        call("POST", "/api/bookings/" + id + "/review", Map.of("rating", 1, "comment", "Again"), guest).fails(409, "ALREADY_EXISTS");
        assertThat(call("GET", "/api/public/properties/" + v.id() + "/reviews", null, null).ok().body().get(0).path("guest").asString()).isEqualTo("Asha");
        assertThat(call("GET", "/api/me/notifications", null, guest).ok().body().size()).isPositive();
    }

    @Test
    void queriesComeWithAPhoneNumberAndStayApartFromEnquiries() {
        Villa v = villa(1);
        String count = "/api/admin/dashboard?from=" + today + "&to=" + today + "&propertyId=" + v.id();
        call("POST", "/api/public/queries", Map.of("name", "Ravi", "phone", "12", "message", "Pets?"), null).fails(400, "VALIDATION_FAILED");
        call("POST", "/api/public/queries", Map.of("name", " ", "phone", "98765 43210", "message", "Pets?"), null).fails(400, "VALIDATION_FAILED");
        call("POST", "/api/public/queries", Map.of("propertyId", v.id(), "name", "Ravi", "phone", "+91 98765 43210", "message", "<b>Pets?</b>"), null).ok();
        var mine = call("GET", "/api/admin/queries?status=NEW", null, OWNER).ok().body().get(0);
        assertThat(mine.path("name").asString()).isEqualTo("Ravi");
        assertThat(mine.path("phone").asString()).isEqualTo("+91 98765 43210");
        assertThat(mine.path("message").asString()).isEqualTo("<b>Pets?</b>");
        assertThat(mine.path("propertyName").asString()).isNotEmpty();
        String id = mine.path("id").asString();
        for (var e : call("GET", "/api/admin/enquiries", null, OWNER).ok().body()) assertThat(e.path("id").asString()).isNotEqualTo(id);
        var now = call("GET", count, null, OWNER).ok().body().path("now");
        assertThat(now.path("newQueries").asInt()).isEqualTo(1);
        assertThat(now.path("newRequests").asInt()).isZero();
        assertThat(db.exists("select 1 from ecr.email_outbox where html like '%<b>Pets%'")).isFalse();

        call("POST", "/api/admin/enquiries/" + id + "/reply", Map.of("message", "No"), OWNER).fails(422, "NO_EMAIL");
        call("PUT", "/api/admin/enquiries/" + id + "/status", Map.of("status", "RESOLVED"), OWNER).ok();
        assertThat(call("GET", count, null, OWNER).ok().body().path("now").path("newQueries").asInt()).isZero();
        call("DELETE", "/api/admin/enquiries/" + id, null, OWNER).ok();
        for (var q : call("GET", "/api/admin/queries", null, OWNER).ok().body()) assertThat(q.path("id").asString()).isNotEqualTo(id);
    }

    @Test
    void searchAndEveryAdminListWork() {
        Villa v = villa(2);
        String search = "/api/public/properties?q=" + v.slug() + "&amenity=Pool&adults=2&checkIn=" + monday + "&checkOut=" + monday.plusDays(1);
        var hit = call("GET", search, null, null).ok().body().get(0);
        assertThat(hit.path("available").asBoolean()).isTrue();
        assertThat(hit.path("rooms").path("total").asLong()).isEqualTo(300_000);
        assertThat(call("GET", search + "&maxPrice=100", null, null).ok().body().size()).isZero();
        walkIn(v, monday, 1, OWNER);
        assertThat(call("GET", search, null, null).ok().body().get(0).path("available").asBoolean()).isFalse();
        assertThat(call("GET", "/api/public/properties/" + v.slug(), null, null).ok().body().path("rooms").size()).isEqualTo(2);

        Res up = call("POST", "/api/admin/properties/" + v.id() + "/media/upload-url", Map.of("contentType", "image/jpeg", "size", 1000), OWNER).ok();
        assertThat(up.str("url")).startsWith("https://acc.r2.cloudflarestorage.com/media/properties/").contains("X-Amz-Signature").doesNotContain("checksum");
        call("POST", "/api/admin/properties/" + v.id() + "/media", Map.of("key", up.str("key"), "altText", "Pool", "category", "Pool"), OWNER).ok();
        call("POST", "/api/admin/properties/" + v.id() + "/media", Map.of("key", "other/file.jpg", "altText", "", "category", ""), OWNER).fails(422, "INVALID_KEY");
        assertThat(call("GET", search, null, null).ok().body().get(0).path("coverUrl").asString()).startsWith("https://cdn.example.com/properties/");

        call("PUT", "/api/admin/content/faq", List.of(Map.of("q", "Pets?", "a", "No")), OWNER).ok();
        assertThat(call("GET", "/api/public/content", null, null).ok().body().path("faq").size()).isEqualTo(1);
        for (String url : List.of("properties", "properties/" + v.id(), "staff", "customers", "customers?q=a", "payments", "refunds", "discounts", "enquiries", "queries", "activity",
                "reviews", "bookings?q=ravi&status=CONFIRMED&bookedFrom=" + today, "calendar?from=" + monday + "&to=" + monday.plusDays(6),
                "expenses?from=" + today + "&to=" + today, "dashboard?from=" + today + "&to=" + today)) {
            call("GET", "/api/admin/" + url, null, OWNER).ok();
        }
    }

    @Test
    void remindersGoOutOnceAndJobsRun() throws Exception {
        Villa v = villa(1);
        String id = walkIn(v, today.plusDays(1), 1, OWNER);
        call("POST", "/api/admin/properties/" + v.id() + "/blocks", Map.of("startDate", today.plusDays(5), "endDate", today.plusDays(6), "reason", "x"), OWNER).ok();
        for (String[] job : new String[][]{{"notify.NotifyJobs", "morningReminders"}, {"notify.NotifyJobs", "morningReminders"}, {"notify.NotifyJobs", "dailySummary"},
                {"notify.NotifyJobs", "sendEmails"}, {"payment.PaymentJobs", "releaseExpiredHolds"}, {"payment.PaymentJobs", "retryRefunds"}, {"payment.PaymentJobs", "findMissedPayments"}}) {
            Object bean = beans.createBean(Class.forName("com.ecrbeachstays." + job[0]));
            org.springframework.test.util.ReflectionTestUtils.invokeMethod(bean, job[1]);
        }
        assertThat(db.sql("select count(*) from ecr.email_outbox where dedupe_key = :k", "k", "checkin-" + id).query(Integer.class).single()).isEqualTo(1);
        assertThat(db.exists("select 1 from ecr.email_outbox where dedupe_key like 'summary-%'")).isTrue();
    }

    @Test
    void supabasePublicKeysCannotReadTheTables() {
        assertThat(db.sql("select count(*) from pg_tables where schemaname = 'ecr' and tablename <> 'flyway_schema_history' and not rowsecurity").query(Integer.class).single()).isZero();
        assertThat(db.exists("select 1 from information_schema.role_table_grants where table_schema = 'ecr' and grantee = 'PUBLIC'")).isFalse();
    }
}
