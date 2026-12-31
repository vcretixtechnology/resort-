package com.ecrbeachstays.customer;

import com.ecrbeachstays.auth.*;
import com.ecrbeachstays.common.*;
import com.ecrbeachstays.notify.Notifier;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api")
class EnquiryController {
    record New(UUID propertyId, @NotBlank @Size(max = 120) String name, @NotBlank @Email @Size(max = 200) String email,
               @NotBlank @Size(max = 200) String subject, @NotBlank @Size(max = 3000) String message) {}
    record Query(UUID propertyId, @NotBlank @Size(max = 120) String name, @NotBlank @Pattern(regexp = "\\+?[0-9 \\-]{7,20}") String phone,
                 @NotBlank @Size(max = 3000) String message) {}
    record Reply(@NotBlank @Size(max = 5000) String message) {}
    record StatusIn(@NotNull @Pattern(regexp = "NEW|IN_PROGRESS|RESOLVED") String status) {}

    private final Db db;
    private final Access access;
    private final Notifier notifier;
    private final Audit audit;

    EnquiryController(Db db, Access access, Notifier notifier, Audit audit) {
        this.db = db;
        this.access = access;
        this.notifier = notifier;
        this.audit = audit;
    }

    /** Contact form and booking requests; no login needed. Someone who is signed in finds the message and the answer in their account. */
    @PostMapping("/public/enquiries")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public void create(@Valid @RequestBody New in) {
        UUID id = db.sql("insert into ecr.enquiries (property_id, customer_id, name, email, subject) values (:p, :c, :n, :e, :s) returning id",
                "p", in.propertyId(), "c", Access.visitorId() == null ? null : access.me().id(), "n", in.name(), "e", in.email(), "s", in.subject()).query(UUID.class).single();
        message(id, false, null, in.message());
        notifier.staff(in.propertyId(), "ENQUIRY", "New enquiry: " + in.subject(), in.name(), null);
        notifier.owners("New enquiry: " + in.subject(), in.name() + " wrote: " + in.message(), "/admin#enquiries/" + id, null);
    }

    /** "Send your query" on the Contact page and in the chat. The owner answers by WhatsApp or phone, so there is no email to ask for. */
    @PostMapping("/public/queries")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public void query(@Valid @RequestBody Query in) {
        UUID id = db.sql("insert into ecr.enquiries (property_id, type, name, phone, subject) values (:p, 'QUERY', :n, :t, 'Query') returning id",
                "p", in.propertyId(), "n", in.name().trim(), "t", in.phone().trim()).query(UUID.class).single();
        message(id, false, null, in.message().trim());
        notifier.staff(in.propertyId(), "ENQUIRY", "New query from " + in.name(), in.message(), null);
        notifier.owners("New query from " + in.name(), in.name() + " (" + in.phone() + ") asks: " + in.message(), "/admin#queries", null);
    }

    @GetMapping("/admin/queries")
    List<Map<String, Object>> queries(@RequestParam(required = false) String status) {
        return db.rows("""
                select e.id, e.name, e.phone, e.status, e.subject, e.created_at, p.name as property_name,
                       (select m.body from ecr.enquiry_messages m where m.enquiry_id = e.id order by m.created_at limit 1) as message
                from ecr.enquiries e left join ecr.properties p on p.id = e.property_id where""" + Access.scoped("e.property_id") + """
                  and e.type = 'QUERY' and (:status::text is null or e.status = :status)
                order by e.created_at desc limit 300""", "scope", access.scope(Permission.MANAGE_BOOKINGS), "status", status);
    }

    @GetMapping("/enquiries")
    List<Map<String, Object>> mine() {
        List<Map<String, Object>> rows = db.rows("""
                select id, booking_id, type, subject, status, created_at from ecr.enquiries where customer_id = :c order by updated_at desc""", "c", access.me().id());
        rows.forEach(r -> r.put("messages", messages((UUID) r.get("id"))));
        return rows;
    }

    @PostMapping("/enquiries/{id}/messages")
    @Transactional
    public void customerReply(@PathVariable UUID id, @Valid @RequestBody Reply in) {
        Profile me = access.me();
        Map<String, Object> e = get(id);
        if (!me.id().equals(e.get("customerId"))) throw ApiException.notFound("Enquiry");
        message(id, false, me.id(), in.message());
        db.update("update ecr.enquiries set status = 'IN_PROGRESS', updated_at = now() where id = :id", "id", id);
        notifier.staff((UUID) e.get("propertyId"), "ENQUIRY", "New reply: " + e.get("subject"), in.message(), (UUID) e.get("bookingId"));
    }

    @GetMapping("/admin/enquiries")
    List<Map<String, Object>> list(@RequestParam(required = false) String status, @RequestParam(required = false) UUID propertyId) {
        return db.rows("""
                select e.*, p.name as property_name, b.reference from ecr.enquiries e
                left join ecr.properties p on p.id = e.property_id left join ecr.bookings b on b.id = e.booking_id where""" + Access.scoped("e.property_id") + """
                  and e.type <> 'QUERY' and (:status::text is null or e.status = :status) and (:property::uuid is null or e.property_id = :property)
                order by e.updated_at desc limit 300""", "scope", access.scope(Permission.MANAGE_BOOKINGS), "status", status, "property", propertyId);
    }

    @GetMapping("/admin/enquiries/{id}")
    Map<String, Object> one(@PathVariable UUID id) {
        Map<String, Object> e = check(id);
        e.put("messages", messages(id));
        return e;
    }

    @PostMapping("/admin/enquiries/{id}/reply")
    @Transactional
    public void reply(@PathVariable UUID id, @Valid @RequestBody Reply in) {
        Map<String, Object> e = check(id);
        if (e.get("email") == null) throw ApiException.invalid("NO_EMAIL", "This query came with a phone number only. Please answer by WhatsApp or phone.");
        message(id, true, access.me().id(), in.message());
        db.update("update ecr.enquiries set status = case when status = 'NEW' then 'IN_PROGRESS' else status end, updated_at = now() where id = :id", "id", id);
        notifier.email((String) e.get("email"), "Re: " + e.get("subject"), "Hello " + e.get("name") + ",", in.message(), "", "/", null);
    }

    @PutMapping("/admin/enquiries/{id}/status")
    void status(@PathVariable UUID id, @Valid @RequestBody StatusIn in) {
        check(id);
        db.update("update ecr.enquiries set status = :s, updated_at = now() where id = :id", "s", in.status(), "id", id);
    }

    /** Takes a request or message away for good, with all its answers. The guest no longer sees it either. */
    @DeleteMapping("/admin/enquiries/{id}")
    @Transactional
    public void delete(@PathVariable UUID id) {
        Profile owner = access.require(Permission.OWNER_ONLY);
        Map<String, Object> e = get(id);
        db.update("delete from ecr.enquiries where id = :id", "id", id);
        audit.log(owner.id(), "DELETE", "enquiry", id, (UUID) e.get("propertyId"), Map.of("subject", e.get("subject"), "from", e.get("name")));
    }

    private Map<String, Object> check(UUID id) {
        Map<String, Object> e = get(id);
        access.require(Permission.MANAGE_BOOKINGS, (UUID) e.get("propertyId"));
        return e;
    }

    private Map<String, Object> get(UUID id) {
        return db.row("select * from ecr.enquiries where id = :id", "id", id).orElseThrow(() -> ApiException.notFound("Enquiry"));
    }

    private List<Map<String, Object>> messages(UUID id) {
        return db.rows("select from_staff, body, created_at from ecr.enquiry_messages where enquiry_id = :e order by created_at", "e", id);
    }

    private void message(UUID enquiry, boolean staff, UUID author, String body) {
        db.update("insert into ecr.enquiry_messages (enquiry_id, from_staff, author_id, body) values (:e, :s, :a, :b)",
                "e", enquiry, "s", staff, "a", author, "b", body);
    }
}
