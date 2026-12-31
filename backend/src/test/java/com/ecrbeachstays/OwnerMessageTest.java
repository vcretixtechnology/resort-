package com.ecrbeachstays;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.AutowireCapableBeanFactory;
import org.springframework.test.context.*;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.JsonNode;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** The messages to the owner for each online payment, against stand-ins for WhatsApp and Fast2SMS. The second number is written badly on purpose. */
@TestPropertySource(properties = {"app.whatsapp.token=key", "app.whatsapp.phone-id=55", "app.whatsapp.owner=+91 90000 00001,not a number",
        "app.sms.key=smskey", "app.sms.owner=+91 90000 00002"})
class OwnerMessageTest extends ApiTest {
    private static final List<JsonNode> sent = Collections.synchronizedList(new ArrayList<>()), texts = Collections.synchronizedList(new ArrayList<>());
    private static volatile int answer = 200;
    private static volatile boolean taken = true;
    private static HttpServer server;
    @Autowired AutowireCapableBeanFactory beans;

    @DynamicPropertySource
    static void services(DynamicPropertyRegistry r) throws IOException {
        server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        server.createContext("/55/messages", x -> {
            byte[] body = x.getRequestBody().readAllBytes();
            boolean known = "Bearer key".equals(x.getRequestHeaders().getFirst("Authorization"));
            if (known && answer == 200) sent.add(tools.jackson.databind.json.JsonMapper.shared().readTree(body));
            x.sendResponseHeaders(known ? answer : 401, -1);
            x.close();
        });
        server.createContext("/dev/bulkV2", x -> {
            byte[] body = x.getRequestBody().readAllBytes();
            boolean ok = taken && "smskey".equals(x.getRequestHeaders().getFirst("Authorization"));
            if (ok) texts.add(tools.jackson.databind.json.JsonMapper.shared().readTree(body));
            byte[] out = ("{\"return\":" + ok + ",\"message\":[\"" + (ok ? "Message sent successfully" : "Low balance") + "\"]}").getBytes();
            x.sendResponseHeaders(200, out.length);
            x.getResponseBody().write(out);
            x.close();
        });
        server.start();
        for (String service : List.of("whatsapp", "sms")) r.add("app." + service + ".url", () -> "http://localhost:" + server.getAddress().getPort());
    }

    @AfterAll
    static void stop() {
        server.stop(0);
    }

    @BeforeEach
    void empty() {
        db.update("delete from ecr.owner_messages");
        sent.clear();
        texts.clear();
        answer = 200;
        taken = true;
    }

    private void send() throws Exception {
        db.update("update ecr.owner_messages set next_attempt_at = now() where status = 'PENDING'");
        // As when an old and a new backend overlap during an update: several at the same moment
        Object[] jobs = new Object[4];
        for (int i = 0; i < jobs.length; i++) {
            jobs[i] = beans.autowire(Class.forName("com.ecrbeachstays.notify.NotifyJobs"), AutowireCapableBeanFactory.AUTOWIRE_CONSTRUCTOR, false);
        }
        Arrays.stream(jobs).parallel().forEach(job -> ReflectionTestUtils.invokeMethod(job, "sendToOwner"));
    }

    private List<JsonNode> toOwner() {
        return sent.stream().filter(m -> m.path("to").asString().equals("919000000001")).toList();
    }

    @Test
    void theOwnerHearsOnceAboutEachOnlinePayment() throws Exception {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String id = call("POST", "/api/bookings", Map.of("stay", stay(v, null, monday, 2), "guestName", "Asha\n  Rao", "guestPhone", "9876543210",
                "expectedTotal", 2_000_000), guest).ok().str("id");
        Res c = call("POST", "/api/bookings/" + id + "/checkout", Map.of("advanceOnly", true), guest).ok();
        String order = c.str("orderId");
        // The webhook alone, five times: the guest closed the browser right after paying
        for (int i = 0; i < 5; i++) {
            webhook("payment.captured", "payment", Map.of("id", "pay_" + order, "order_id", order, "status", "captured", "amount", 500_000, "fee", 1)).ok();
        }
        assertThat(booking(id).str("status")).isEqualTo("CONFIRMED");
        send();
        send();
        assertThat(toOwner()).hasSize(1);
        JsonNode t = toOwner().getFirst().path("template");
        assertThat(t.path("name").asString()).isEqualTo("payment_received");
        List<String> words = new ArrayList<>();
        for (JsonNode w : t.path("components").get(0).path("parameters")) words.add(w.path("text").asString());
        assertThat(words).containsExactly("₹5,000", booking(id).str("reference"), "Asha Rao 9876543210",
                "Villa " + v.slug() + ", " + monday + " to " + monday.plusDays(2), "₹15,000");

        pay(id, false, guest);
        send();
        assertThat(toOwner()).hasSize(2);
        assertThat(toOwner().get(1).path("template").path("components").get(0).path("parameters").get(4).path("text").asString()).isEqualTo("₹0");

        // The same two payments by SMS: plain letters, one SMS long, nothing about the guest
        assertThat(texts).hasSize(2).allSatisfy(m -> {
            assertThat(m.path("route").asString()).isEqualTo("q");
            assertThat(m.path("numbers").asString()).isEqualTo("9000000002");
            assertThat(m.path("message").asString()).matches("[ -~]{1,160}").doesNotContain("Asha", "9876543210");
        });
        assertThat(texts.getFirst().path("message").asString()).isEqualTo("ECR Beach Stays: Rs 5,000 received for booking " + booking(id).str("reference")
                + ". Villa " + v.slug() + ", " + monday + " to " + monday.plusDays(2) + ". Balance Rs 15,000.");
    }

    @Test
    void whenWhatsAppIsDownThePaymentCountsAndTheMessageFollows() throws Exception {
        Villa v = villa(1);
        UUID guest = UUID.randomUUID();
        String id = book(stay(v, null, monday, 1), 1_000_000, guest).ok().str("id");
        answer = 500;
        assertThat(pay(id, false, guest).str("status")).isEqualTo("CONFIRMED");
        send();
        assertThat(toOwner()).isEmpty();
        assertThat(db.exists("select 1 from ecr.owner_messages where status = 'PENDING' and attempts = 1 and last_error like '%500%'")).isTrue();
        answer = 200;
        send();
        assertThat(toOwner()).hasSize(1);
    }

    @Test
    void whenTheSmsIsRefusedItIsTriedAgain() throws Exception {
        UUID guest = UUID.randomUUID();
        String id = book(stay(villa(1), null, monday, 1), 1_000_000, guest).ok().str("id");
        taken = false;
        assertThat(pay(id, false, guest).str("status")).isEqualTo("CONFIRMED");
        send();
        assertThat(db.exists("select 1 from ecr.owner_messages where channel = 'SMS' and status = 'PENDING' and attempts = 1 and last_error like '%Low balance%'")).isTrue();
        taken = true;
        send();
        send();
        assertThat(texts).hasSize(1);
    }

    @Test
    void cashTakenByTheOwnerSendsNothing() throws Exception {
        String id = call("POST", "/api/admin/bookings", Map.of("stay", stay(villa(1), null, monday, 1), "source", "WALK_IN", "guestName", "Ravi",
                "guestEmail", "ravi@example.com"), OWNER).ok().str("id");
        call("POST", "/api/admin/bookings/" + id + "/payments", Map.of("method", "CASH", "amount", 100_000), OWNER).ok();
        send();
        assertThat(db.exists("select 1 from ecr.owner_messages")).isFalse();
    }
}
