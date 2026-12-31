package com.ecrbeachstays.booking;

import com.ecrbeachstays.auth.*;
import com.ecrbeachstays.common.*;
import com.ecrbeachstays.notify.Notifier;
import com.ecrbeachstays.pricing.Stay;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/** My Bookings. Every method first checks that the booking belongs to the caller. */
@RestController
@RequestMapping("/api/bookings")
class CustomerBookingController {
    static final String PHONE = "^$|^\\+?[0-9 -]{7,20}$";

    record NewBooking(@NotNull @Valid Stay stay, @NotBlank @Size(max = 120) String guestName,
                      @Pattern(regexp = PHONE, message = "is not a valid phone number") String guestPhone,
                      @Size(max = 1000) String specialRequests, @Min(0) long expectedTotal, UUID requestId) {}
    record Cancel(@NotBlank @Size(max = 500) String reason, @Min(0) long expectedRefund) {}
    record Review(@Min(1) @Max(5) int rating, @NotNull @Size(max = 3000) String comment) {}
    record ChangeRequest(@NotNull @Pattern(regexp = "MODIFICATION|CANCELLATION") String type, @NotBlank @Size(max = 3000) String message) {}

    private final BookingService bookings;
    private final BookingViews views;
    private final BookingDocuments documents;
    private final Access access;
    private final Db db;
    private final Notifier notifier;

    CustomerBookingController(BookingService bookings, BookingViews views, BookingDocuments documents, Access access, Db db, Notifier notifier) {
        this.bookings = bookings;
        this.views = views;
        this.documents = documents;
        this.access = access;
        this.db = db;
        this.notifier = notifier;
    }

    /** Step 1 of checkout. Holds the rooms; pay with /checkout before holdExpiresAt. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Map<String, Object> create(@Valid @RequestBody NewBooking in) {
        Profile me = access.me();
        UUID id = bookings.hold(in.stay(), new BookingService.Guest(in.guestName(), me.email(), in.guestPhone(), in.specialRequests()), me, in.expectedTotal(), in.requestId());
        return views.full(id);
    }

    /** The website splits this list into upcoming and previous stays by date and status. */
    @GetMapping
    List<Map<String, Object>> mine() {
        return db.rows("""
                select id, reference, property_id, property_name, property_slug, room_names, mode, check_in, check_out, adults, children, status,
                       hold_expires_at, total, paid, refunded, balance, payment_status, created_at,
                       exists(select 1 from ecr.reviews r where r.booking_id = b.id) as reviewed
                from ecr.booking_overview b where customer_id = :c and status <> 'EXPIRED' order by check_in desc""", "c", access.me().id());
    }

    @GetMapping("/{id}")
    Map<String, Object> one(@PathVariable UUID id) {
        Booking b = own(id);
        Map<String, Object> view = views.full(id);
        if (b.is("HELD", "CONFIRMED")) view.put("cancellation", bookings.cancellationQuote(b));
        return view;
    }

    @PostMapping("/{id}/cancel")
    void cancel(@PathVariable UUID id, @Valid @RequestBody Cancel in) {
        own(id);
        bookings.cancel(id, in.reason(), null, in.expectedRefund(), true, access.me().id());
    }

    @GetMapping("/{id}/voucher.pdf")
    ResponseEntity<byte[]> voucher(@PathVariable UUID id) {
        if (!own(id).is("CONFIRMED", "CHECKED_IN")) throw ApiException.conflict("WRONG_STATUS", "The voucher is available once the booking is confirmed");
        return documents.response(id, true);
    }

    @GetMapping("/{id}/invoice.pdf")
    ResponseEntity<byte[]> invoice(@PathVariable UUID id) {
        if (own(id).is("HELD", "EXPIRED")) throw ApiException.conflict("WRONG_STATUS", "The invoice is available once the booking is confirmed");
        return documents.response(id, false);
    }

    @PostMapping("/{id}/review")
    @ResponseStatus(HttpStatus.CREATED)
    void review(@PathVariable UUID id, @Valid @RequestBody Review in) {
        Booking b = own(id);
        if (!b.is("CHECKED_OUT")) throw ApiException.conflict("WRONG_STATUS", "You can review a stay after check-out");
        db.update("insert into ecr.reviews (booking_id, property_id, customer_id, rating, comment) values (:b, :p, :c, :r, :t)",
                "b", id, "p", b.propertyId(), "c", b.customerId(), "r", in.rating(), "t", in.comment());
    }

    @PostMapping("/{id}/requests")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public void request(@PathVariable UUID id, @Valid @RequestBody ChangeRequest in) {
        Booking b = own(id);
        Profile me = access.me();
        UUID enquiry = db.sql("""
                insert into ecr.enquiries (property_id, booking_id, customer_id, type, name, email, subject)
                values (:p, :b, :c, :t, :n, :e, :s) returning id""", "p", b.propertyId(), "b", id, "c", me.id(), "t", in.type(),
                "n", b.guestName(), "e", me.email(), "s", (in.type().equals("MODIFICATION") ? "Change" : "Cancel") + " booking " + b.reference())
                .query(UUID.class).single();
        db.update("insert into ecr.enquiry_messages (enquiry_id, from_staff, author_id, body) values (:e, false, :a, :m)",
                "e", enquiry, "a", me.id(), "m", in.message());
        notifier.staff(b.propertyId(), "ENQUIRY", "Request for booking " + b.reference(), in.message(), id);
    }

    private Booking own(UUID id) {
        Booking b = bookings.get(id);
        if (!access.me().id().equals(b.customerId())) throw ApiException.notFound("Booking"); // do not reveal that it exists
        return b;
    }
}
