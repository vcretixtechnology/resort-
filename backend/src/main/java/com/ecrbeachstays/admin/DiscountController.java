package com.ecrbeachstays.admin;

import com.ecrbeachstays.auth.*;
import com.ecrbeachstays.common.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.*;

/** Coupons (with a code) and automatic offers (without one). */
@RestController
@RequestMapping("/api/admin/discounts")
class DiscountController {
    record In(@NotBlank @Size(max = 80) String name, @Pattern(regexp = "[A-Za-z0-9_-]{3,30}", message = "use 3 to 30 letters and numbers") String code,
              UUID propertyId, @NotNull @Pattern(regexp = "PERCENT|FIXED") String type, @Min(1) long value, @Min(1) Long maxDiscount,
              @Min(1) int minNights, @Min(0) long minAmount, LocalDate validFrom, LocalDate validUntil, LocalDate stayFrom, LocalDate stayUntil,
              @Min(0) Integer withinDays, @Min(1) Integer usageLimit, @Min(1) Integer perCustomerLimit, boolean active) {}

    private final Db db;
    private final Access access;
    private final Audit audit;

    DiscountController(Db db, Access access, Audit audit) {
        this.db = db;
        this.access = access;
        this.audit = audit;
    }

    @GetMapping
    List<Map<String, Object>> list() {
        return db.rows("""
                select d.*, p.name as property_name, u.used, u.given from ecr.discounts d left join ecr.properties p on p.id = d.property_id
                cross join lateral (select count(*) as used, coalesce(sum(discount_total), 0)::bigint as given from ecr.bookings b
                                    where b.discount_id = d.id and b.status not in ('CANCELLED','EXPIRED')) u
                where""" + Access.scoped("d.property_id") + "order by d.active desc, d.created_at desc", "scope", access.scope(Permission.EDIT_PRICES));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> create(@Valid @RequestBody In in) {
        Profile me = access.require(Permission.EDIT_PRICES, in.propertyId());
        validate(in);
        UUID id = db.sql("insert into ecr.discounts (name, type, value) values (:n, :t, :v) returning id",
                "n", in.name(), "t", in.type(), "v", in.value()).query(UUID.class).single();
        save(id, in);
        audit.log(me.id(), "CREATE", "discount", id, in.propertyId(), in);
        return Map.of("id", id);
    }

    @PutMapping("/{id}")
    @Transactional
    public void update(@PathVariable UUID id, @Valid @RequestBody In in) {
        Map<String, Object> old = db.row("select * from ecr.discounts where id = :id for update", "id", id).orElseThrow(() -> ApiException.notFound("Discount"));
        access.require(Permission.EDIT_PRICES, (UUID) old.get("propertyId"));
        Profile me = access.require(Permission.EDIT_PRICES, in.propertyId());
        validate(in);
        save(id, in);
        audit.log(me.id(), "UPDATE", "discount", id, in.propertyId(), Map.of("before", old, "after", in));
    }

    private static void validate(In in) {
        if (in.type().equals("PERCENT") && in.value() > 100) throw ApiException.invalid("INVALID_PERCENT", "A percentage cannot be more than 100");
    }

    private void save(UUID id, In in) {
        db.update("""
                update ecr.discounts set name = :n, code = upper(:c::text), property_id = :p, type = :t, value = :v, max_discount = :max,
                  min_nights = :mn, min_amount = :ma, valid_from = :vf, valid_until = :vu, stay_from = :sf, stay_until = :su,
                  within_days = :wd, usage_limit = :ul, per_customer_limit = :pc, active = :a where id = :id""",
                "n", in.name(), "c", in.code(), "p", in.propertyId(), "t", in.type(), "v", in.value(), "max", in.maxDiscount(), "mn", in.minNights(),
                "ma", in.minAmount(), "vf", in.validFrom(), "vu", in.validUntil(), "sf", in.stayFrom(), "su", in.stayUntil(),
                "wd", in.withinDays(), "ul", in.usageLimit(), "pc", in.perCustomerLimit(), "a", in.active(), "id", id);
    }
}
