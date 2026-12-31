package com.ecrbeachstays.notify;

import com.ecrbeachstays.booking.Booking;
import com.ecrbeachstays.common.Db;
import com.ecrbeachstays.config.AppProperties;
import org.springframework.stereotype.Component;
import org.springframework.web.util.HtmlUtils;
import tools.jackson.databind.json.JsonMapper;

import java.text.NumberFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Turns business events into dashboard notifications and emails. It only writes to the database, in the caller's
 * transaction, so a message exists if and only if the change it describes was saved.
 */
@Component
public class Notifier {
    private final Db db;
    private final AppProperties app;
    private final JsonMapper json;

    Notifier(Db db, AppProperties app, JsonMapper json) {
        this.db = db;
        this.app = app;
        this.json = json;
    }

    public static String rupees(long paise) {
        NumberFormat f = NumberFormat.getInstance(Locale.of("en", "IN"));
        f.setMinimumFractionDigits(paise % 100 == 0 ? 0 : 2);
        return "₹" + f.format(paise / 100.0);
    }

    public void bookingConfirmed(Booking b) {
        guest(b, "BOOKING_CONFIRMED", "Booking confirmed: " + b.reference(), "Your stay is confirmed. Total " + rupees(b.total())
                + ", paid " + rupees(b.paid()) + ", balance " + rupees(b.balance()) + ".", null);
        both(b, "BOOKING_CONFIRMED", "New booking " + b.reference(), b.guestName() + " booked " + stay(b) + " for " + rupees(b.total()) + ".");
    }

    public void bookingChanged(Booking b) {
        guest(b, "BOOKING_CHANGED", "Booking changed: " + b.reference(), "Your booking was updated. New total " + rupees(b.total())
                + ", balance " + rupees(b.balance()) + ".", null);
        staff(b.propertyId(), "BOOKING_CHANGED", "Booking changed " + b.reference(), stay(b), b.id());
    }

    public void bookingCancelled(Booking b, long refund) {
        guest(b, "BOOKING_CANCELLED", "Booking cancelled: " + b.reference(), "Your booking was cancelled. " + (refund > 0
                ? "A refund of " + rupees(refund) + " is awaiting approval." : "Cancelled bookings are not refunded."), null);
        both(b, "BOOKING_CANCELLED", "Booking cancelled " + b.reference(), stay(b) + "." + (refund > 0 ? " Refund to approve: " + rupees(refund) + "." : ""));
    }

    public void paymentReceived(Booking b, long amount) {
        guest(b, "PAYMENT_RECEIVED", "Payment received: " + b.reference(), "We received " + rupees(amount) + ". Balance " + rupees(b.balance()) + ".", null);
        both(b, "PAYMENT_RECEIVED", rupees(amount) + " received for " + b.reference(), stay(b) + ". Balance " + rupees(b.balance()) + ".");
    }

    /**
     * Tells the owner that Razorpay has received money, once for each payment, by WhatsApp and by SMS if they are set up.
     * WhatsApp: the words fill the template in this order: amount, booking, guest with phone, stay, balance. It refuses line breaks
     * and long gaps in them. SMS: one plain text without the guest's name or phone, and without the rupee sign, which would double its price.
     */
    public void onlinePayment(Booking b, long amount, String paymentId) {
        if (app.sms().configured()) {
            String text = "ECR Beach Stays: " + rupees(amount) + " received for booking " + b.reference() + ". " + stay(b) + ". Balance " + rupees(b.balance()) + ".";
            for (String to : app.sms().owner()) {
                toOwner("SMS", to.replaceAll("\\D", "").replaceFirst("^(91|0)(?=\\d{10}$)", ""), List.of(oneLine(text.replace("₹", "Rs "))), "sms-" + paymentId + "-" + to);
            }
        }
        if (!app.whatsapp().configured()) return;
        String phone = db.one(String.class, "select guest_phone from ecr.bookings where id = :id and guest_phone is not null", "id", b.id()).orElse("");
        List<String> words = List.of(rupees(amount), b.reference(), oneLine(b.guestName() + " " + phone), oneLine(stay(b)), rupees(b.balance()));
        for (String to : app.whatsapp().owner()) toOwner("WHATSAPP", to.replaceAll("\\D", ""), words, paymentId + "-" + to);
    }

    private void toOwner(String channel, String to, List<String> words, String dedupeKey) {
        db.update("""
                insert into ecr.owner_messages (channel, recipient, words, dedupe_key) values (:c, :to, :w::jsonb, :k)
                on conflict (dedupe_key) do nothing""", "c", channel, "to", to, "w", json.writeValueAsString(words), "k", dedupeKey);
    }

    private static String oneLine(String text) {
        return text.replaceAll("\\s+", " ").strip();
    }

    public void paymentFailed(Booking b, String paymentId) {
        guest(b, "PAYMENT_FAILED", "Payment not completed: " + b.reference(), "Your payment did not go through. You can try again from My Bookings.", "failed-" + paymentId);
        staff(b.propertyId(), "PAYMENT_FAILED", "Payment failed for " + b.reference(), b.guestName(), b.id());
    }

    public void latePaymentRefunded(Booking b, long amount) {
        guest(b, "LATE_PAYMENT", "Your payment is being refunded: " + b.reference(), "Your payment of " + rupees(amount)
                + " arrived after the reservation ended and the dates were no longer held. We are returning the full amount.", null);
        staff(b.propertyId(), "LATE_PAYMENT", "Late payment refunded for " + b.reference(), rupees(amount), b.id());
    }

    public void refundProcessed(Booking b, long amount) {
        guest(b, "REFUND_PROCESSED", "Refund sent: " + b.reference(), rupees(amount) + " has been returned to you.", null);
        both(b, "REFUND_PROCESSED", "Refund sent for " + b.reference(), rupees(amount) + " to " + b.guestName() + ".");
    }

    public void balanceReminder(Booking b) {
        guest(b, "BALANCE_REMINDER", "Balance due: " + b.reference(), rupees(b.balance()) + " is still due for your stay.", "balance-" + b.id());
    }

    public void checkInTomorrow(Booking b) {
        guest(b, "CHECK_IN_TOMORROW", "See you tomorrow at " + b.propertyName(), "Please keep your booking voucher ready for check-in.", "checkin-" + b.id());
    }

    public void reviewRequest(Booking b) {
        guest(b, "REVIEW_REQUEST", "How was your stay at " + b.propertyName() + "?", "We would love to hear about it. You can leave a review from My Bookings.", "review-" + b.id());
    }

    /** Email plus, for registered customers, a dashboard notification. */
    private void guest(Booking b, String type, String title, String text, String dedupeKey) {
        if (b.guestEmail() != null) {
            int queued = email(b.guestEmail(), title, "Hello " + b.guestName() + ",", text, stay(b), "/account#booking/" + b.id(), dedupeKey);
            if (queued == 0) return; // this reminder was already sent
        }
        if (b.customerId() != null) {
            db.update("insert into ecr.notifications (user_id, type, title, body, booking_id) values (:u, :t, :title, :body, :b)",
                    "u", b.customerId(), "t", type, "title", title, "body", text, "b", b.id());
        }
    }

    private void both(Booking b, String type, String title, String body) {
        staff(b.propertyId(), type, title, body, b.id());
        owners(title, body, "/admin#bookings/" + b.id(), null);
    }

    /** Dashboard notification for everyone who works with this property. */
    public void staff(UUID propertyId, String type, String title, String body, UUID bookingId) {
        db.update("""
                insert into ecr.notifications (user_id, type, title, body, booking_id)
                select id, :t, :title, :body, :b from ecr.profiles p where active and (role in ('OWNER','ACCOUNTANT')
                  or (role in ('MANAGER','RECEPTIONIST') and exists (select 1 from ecr.staff_properties s where s.user_id = p.id and s.property_id = :p)))""",
                "t", type, "title", title, "body", body, "b", bookingId, "p", propertyId);
    }

    public void owners(String subject, String text, String path, String dedupeKey) {
        for (String to : db.sql("select email from ecr.profiles where role = 'OWNER' and active").query(String.class).list()) {
            email(to, subject, "Hello,", text, "", path, dedupeKey == null ? null : dedupeKey + "-" + to);
        }
    }

    public int email(String to, String subject, String greeting, String text, String detail, String path, String dedupeKey) {
        String html = """
                <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1f2937">
                <h2 style="color:#0f766e">ECR Beach Stays</h2><p>%s</p><p>%s</p><p>%s</p>
                <p><a href="%s">Open</a></p></div>""".formatted(HtmlUtils.htmlEscape(greeting), HtmlUtils.htmlEscape(text),
                HtmlUtils.htmlEscape(detail), HtmlUtils.htmlEscape(app.frontendUrl() + path));
        return db.update("""
                insert into ecr.email_outbox (recipient, subject, html, dedupe_key) values (:to, :s, :h, :k)
                on conflict (dedupe_key) do nothing""", "to", to, "s", subject.replaceAll("[\\r\\n]", " "), "h", html, "k", dedupeKey);
    }

    private static String stay(Booking b) {
        return b.propertyName() + ", " + (b.mode().equals("DAY") ? "day visit on " + b.checkIn() : b.checkIn() + " to " + b.checkOut());
    }
}
