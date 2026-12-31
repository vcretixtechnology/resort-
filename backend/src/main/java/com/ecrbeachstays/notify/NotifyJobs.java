package com.ecrbeachstays.notify;

import com.ecrbeachstays.booking.BookingService;
import com.ecrbeachstays.common.Db;
import com.ecrbeachstays.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.json.JsonMapper;

import java.time.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/** Sends queued emails and the messages to the owner, and creates the daily reminders. */
@Component
@ConditionalOnBooleanProperty("app.jobs-enabled")
class NotifyJobs {
    private static final Logger log = LoggerFactory.getLogger(NotifyJobs.class);
    private static final int MAX_ATTEMPTS = 6;

    record Mail(UUID id, String recipient, String subject, String html, int attempts) {}

    record OwnerMessage(UUID id, String channel, String recipient, String words, int attempts) {}

    private final Db db;
    private final Notifier notifier;
    private final BookingService bookings;
    private final AppProperties app;
    private final Clock clock;
    private final RestClient http, whatsapp, sms;
    private final JsonMapper json;

    NotifyJobs(Db db, Notifier notifier, BookingService bookings, AppProperties app, Clock clock, RestClient.Builder builder, JsonMapper json) {
        this.db = db;
        this.notifier = notifier;
        this.bookings = bookings;
        this.app = app;
        this.clock = clock;
        var requests = new JdkClientHttpRequestFactory();
        requests.setReadTimeout(Duration.ofSeconds(15));
        this.http = builder.clone().requestFactory(requests).baseUrl("https://api.resend.com").build();
        this.whatsapp = builder.clone().requestFactory(requests).baseUrl(app.whatsapp().url()).build();
        this.sms = builder.clone().requestFactory(requests).baseUrl(app.sms().url()).build();
        this.json = json;
    }

    @Scheduled(fixedDelay = 15, timeUnit = TimeUnit.SECONDS)
    void sendEmails() {
        if (!app.mail().configured()) return;
        // Anything older than two days is no longer useful, for example mail queued before Resend was set up
        db.update("update ecr.email_outbox set status = 'FAILED', last_error = 'Too old' where status = 'PENDING' and created_at < now() - interval '2 days'");
        for (Mail m : db.sql("""
                select id, recipient, subject, html, attempts from ecr.email_outbox
                where status = 'PENDING' and next_attempt_at <= now() order by created_at limit 20""").query(Mail.class).list()) {
            try {
                http.post().uri("/emails").header("Authorization", "Bearer " + app.mail().resendKey())
                        .header("Idempotency-Key", m.id.toString())
                        .body(Map.of("from", app.mail().from(), "to", List.of(m.recipient), "subject", m.subject, "html", m.html))
                        .retrieve().toBodilessEntity();
                db.update("update ecr.email_outbox set status = 'SENT', attempts = attempts + 1 where id = :id", "id", m.id);
            } catch (RuntimeException e) {
                log.warn("Email {} not sent: {}", m.id, e.getMessage());
                db.update("""
                        update ecr.email_outbox set attempts = attempts + 1, last_error = :e, status = :s,
                          next_attempt_at = now() + make_interval(mins => :mins) where id = :id""",
                        "e", String.valueOf(e.getMessage()), "s", m.attempts + 1 >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
                        "mins", 1 << m.attempts, "id", m.id);
            }
        }
    }

    @Scheduled(fixedDelay = 10, timeUnit = TimeUnit.SECONDS)
    void sendToOwner() {
        // Neither service recognises a repeated message, so each one is claimed before it is sent: two backends never send the same
        for (OwnerMessage m : db.sql("""
                update ecr.owner_messages set attempts = attempts + 1, next_attempt_at = now() + interval '5 minutes'
                where id in (select id from ecr.owner_messages where status = 'PENDING' and next_attempt_at <= now()
                               and (channel = 'SMS' and :sms or channel = 'WHATSAPP' and :whatsapp)
                             order by created_at limit 20 for update skip locked)
                returning id, channel, recipient, words::text as words, attempts""",
                "sms", app.sms().configured(), "whatsapp", app.whatsapp().configured()).query(OwnerMessage.class).list()) {
            try {
                List<String> words = new ArrayList<>();
                for (var w : json.readTree(m.words)) words.add(w.asString());
                if (m.channel.equals("SMS")) sendSms(m.recipient, words.getFirst());
                else sendWhatsApp(m.recipient, words);
                db.update("update ecr.owner_messages set status = 'SENT', last_error = null where id = :id", "id", m.id);
            } catch (RuntimeException e) {
                log.warn("{} message {} not sent: {}", m.channel, m.id, e.getMessage());
                db.update("""
                        update ecr.owner_messages set last_error = :e, status = :s, next_attempt_at = now() + make_interval(mins => :mins)
                        where id = :id""", "e", String.valueOf(e.getMessage()), "s", m.attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
                        "mins", 1 << (m.attempts - 1), "id", m.id);
            }
        }
    }

    private void sendWhatsApp(String to, List<String> words) {
        var set = app.whatsapp();
        whatsapp.post().uri("/{id}/messages", set.phoneId()).header("Authorization", "Bearer " + set.token())
                .body(Map.of("messaging_product", "whatsapp", "to", to, "type", "template", "template", Map.of(
                        "name", set.template(), "language", Map.of("code", set.language()),
                        "components", List.of(Map.of("type", "body", "parameters", words.stream().map(w -> Map.of("type", "text", "text", w)).toList())))))
                .retrieve().toBodilessEntity();
    }

    /** Route "q" is Quick SMS: any text, no registration of the sender. The answer says in `return` whether the message was taken. */
    private void sendSms(String to, String text) {
        String answer = sms.post().uri("/dev/bulkV2").header("Authorization", app.sms().key())
                .body(Map.of("route", "q", "message", text, "numbers", to)).retrieve().body(String.class);
        if (answer == null || !json.readTree(answer).path("return").asBoolean(false)) throw new IllegalStateException("Refused: " + answer);
    }

    /** Safe to run more than once a day: each reminder carries a key that allows it only once. */
    @Scheduled(cron = "0 0 9 * * *", zone = "${app.timezone}")
    void morningReminders() {
        LocalDate today = LocalDate.now(clock.withZone(app.timezone()));
        each("status = 'CONFIRMED' and check_in = :d", today.plusDays(1), id -> notifier.checkInTomorrow(bookings.get(id)));
        each("status = 'CONFIRMED' and balance > 0 and check_in = :d", today.plusDays(3), id -> notifier.balanceReminder(bookings.get(id)));
        each("status = 'CHECKED_OUT' and customer_id is not null and check_out = :d", today.minusDays(1), id -> notifier.reviewRequest(bookings.get(id)));
        for (Map<String, Object> b : db.rows("""
                select b.id, b.property_id, b.reason, p.name from ecr.blocks b join ecr.properties p on p.id = b.property_id
                where b.start_date = :d""", "d", today.plusDays(1))) {
            notifier.staff((UUID) b.get("propertyId"), "MAINTENANCE", "Maintenance starts tomorrow at " + b.get("name"), (String) b.get("reason"), null);
        }
    }

    @Scheduled(cron = "0 0 21 * * *", zone = "${app.timezone}")
    void dailySummary() {
        LocalDate today = LocalDate.now(clock.withZone(app.timezone()));
        Map<String, Object> s = db.row("""
                select (select count(*) from ecr.bookings where status not in ('HELD','EXPIRED') and (created_at at time zone :tz)::date = :d) as bookings,
                       (select coalesce(sum(amount), 0)::bigint from ecr.payments where status = 'CAPTURED' and (captured_at at time zone :tz)::date = :d) as received,
                       (select count(*) from ecr.bookings where status = 'CONFIRMED' and check_in = :next) as arrivals""",
                "tz", app.timezone().getId(), "d", today, "next", today.plusDays(1)).orElseThrow();
        notifier.owners("Daily summary for " + today, s.get("bookings") + " new booking(s), " + Notifier.rupees((Long) s.get("received"))
                + " received, " + s.get("arrivals") + " arrival(s) tomorrow.", "/admin", "summary-" + today);
    }

    private void each(String where, LocalDate date, Consumer<UUID> action) {
        for (UUID id : db.sql("select id from ecr.booking_overview where " + where, "d", date).query(UUID.class).list()) {
            try {
                action.accept(id);
            } catch (RuntimeException e) {
                log.error("Reminder for booking {} failed", id, e);
            }
        }
    }
}
