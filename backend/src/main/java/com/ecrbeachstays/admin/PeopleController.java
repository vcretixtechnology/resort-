package com.ecrbeachstays.admin;

import com.ecrbeachstays.auth.*;
import com.ecrbeachstays.common.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

import java.util.*;

/** Customers, staff roles, reviews, website content and activity history. */
@RestController
@RequestMapping("/api/admin")
class PeopleController {
    record StaffIn(@NotNull @Pattern(regexp = "CUSTOMER|RECEPTIONIST|MANAGER|ACCOUNTANT|OWNER") String role,
                   @NotNull List<@NotNull UUID> propertyIds, boolean canEditPrices, boolean canApproveRefunds, boolean active) {}
    record ReviewIn(@Size(max = 3000) String reply, boolean visible) {}
    record BuiltIn(@NotNull @Pattern(regexp = "[a-z0-9-]{1,60}/[A-Za-z0-9._-]{1,80}") String id, boolean hidden) {}

    private final Db db;
    private final Access access;
    private final Audit audit;

    PeopleController(Db db, Access access, Audit audit) {
        this.db = db;
        this.access = access;
        this.audit = audit;
    }

    /** Managers and receptionists only see people who booked at their properties. */
    @GetMapping("/customers")
    List<Map<String, Object>> customers(@RequestParam(required = false) String q) {
        return db.rows("""
                select c.id, c.full_name, c.email, c.phone, c.created_at, count(b.id) as bookings, max(b.check_in) as last_stay,
                       coalesce(sum(b.paid - b.refunded), 0)::bigint as spent
                from ecr.profiles c left join ecr.booking_overview b on b.customer_id = c.id and b.status not in ('HELD','EXPIRED') and""" + Access.scoped("b.property_id") + """
                where c.role = 'CUSTOMER' and (:q::text is null or position(lower(:q) in lower(concat_ws(' ', c.full_name, c.email, c.phone))) > 0)
                group by c.id having :scope::text is null or count(b.id) > 0 order by max(b.created_at) desc nulls last, c.created_at desc limit 300""",
                "scope", access.scope(Permission.VIEW_BOOKINGS), "q", q == null || q.isBlank() ? null : q.trim());
    }

    @GetMapping("/staff")
    List<Map<String, Object>> staff() {
        access.require(Permission.OWNER_ONLY);
        return db.rows("""
                select id, full_name, email, role, can_edit_prices, can_approve_refunds, active,
                       array(select property_id from ecr.staff_properties s where s.user_id = p.id) as property_ids
                from ecr.profiles p where role <> 'CUSTOMER' or not active order by role, full_name""");
    }

    /** The person registers on the website first; the owner then gives them a role here. */
    @PutMapping("/staff/{id}")
    @Transactional
    public void setRole(@PathVariable UUID id, @Valid @RequestBody StaffIn in) {
        Profile me = access.require(Permission.OWNER_ONLY);
        if (me.id().equals(id)) throw ApiException.conflict("OWN_ACCOUNT", "Ask another owner to change your own access");
        if (db.update("update ecr.profiles set role = :r, can_edit_prices = :e, can_approve_refunds = :a, active = :x where id = :id",
                "r", in.role(), "e", in.canEditPrices(), "a", in.canApproveRefunds(), "x", in.active(), "id", id) == 0) {
            throw ApiException.notFound("User");
        }
        db.update("delete from ecr.staff_properties where user_id = :u", "u", id);
        for (UUID p : new HashSet<>(in.propertyIds())) {
            db.update("insert into ecr.staff_properties (user_id, property_id) values (:u, :p)", "u", id, "p", p);
        }
        audit.log(me.id(), "ROLE_CHANGE", "profile", id, null, in);
    }

    @GetMapping("/reviews")
    List<Map<String, Object>> reviews() {
        return db.rows("""
                select v.*, p.name as property_name, c.full_name as guest from ecr.reviews v join ecr.properties p on p.id = v.property_id
                join ecr.profiles c on c.id = v.customer_id where""" + Access.scoped("v.property_id") + "order by v.created_at desc limit 300",
                "scope", access.scope(Permission.EDIT_PROPERTY));
    }

    @PutMapping("/reviews/{id}")
    @Transactional
    public void review(@PathVariable UUID id, @Valid @RequestBody ReviewIn in) {
        UUID property = db.one(UUID.class, "select property_id from ecr.reviews where id = :id", "id", id).orElseThrow(() -> ApiException.notFound("Review"));
        Profile me = access.require(Permission.EDIT_PROPERTY, property);
        db.update("update ecr.reviews set reply = :r, visible = :v where id = :id", "r", in.reply(), "v", in.visible(), "id", id);
        audit.log(me.id(), "UPDATE", "review", id, property, in);
    }

    /** Banners, FAQs, policies and business details, each stored as JSON under a key. */
    @PutMapping("/content/{key}")
    @Transactional
    public void content(@PathVariable @Pattern(regexp = "[a-z0-9-]{1,60}") String key, @RequestBody JsonNode value) {
        Profile me = access.require(Permission.OWNER_ONLY);
        db.update("insert into ecr.site_content (key, value) values (:k, :v::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()",
                "k", key, "v", value.toString());
        audit.log(me.id(), "UPDATE", "content", key, null, null);
    }

    /** Takes a photo or video that is built into the website out of the gallery, or puts it back. */
    @PutMapping("/gallery/built-in")
    @Transactional
    public void builtIn(@Valid @RequestBody BuiltIn in) {
        Profile me = access.require(Permission.OWNER_ONLY);
        db.update("""
                insert into ecr.site_content as c (key, value)
                values ('gallery', jsonb_build_object('hidden', case when :h then jsonb_build_array(:id::text) else '[]'::jsonb end))
                on conflict (key) do update set updated_at = now(), value = jsonb_build_object('hidden',
                  (coalesce(c.value -> 'hidden', '[]'::jsonb) - :id::text) || case when :h then jsonb_build_array(:id::text) else '[]'::jsonb end)""",
                "h", in.hidden(), "id", in.id());
        audit.log(me.id(), in.hidden() ? "REMOVE" : "RESTORE", "gallery", in.id(), null, null);
    }

    @GetMapping("/activity")
    List<Map<String, Object>> activity(@RequestParam(required = false) Long before) {
        access.require(Permission.OWNER_ONLY);
        return db.rows("""
                select a.*, p.full_name as actor from ecr.audit_log a left join ecr.profiles p on p.id = a.actor_id
                where :before::bigint is null or a.id < :before order by a.id desc limit 100""", "before", before);
    }
}
