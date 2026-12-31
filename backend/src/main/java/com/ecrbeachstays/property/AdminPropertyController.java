package com.ecrbeachstays.property;

import com.ecrbeachstays.auth.*;
import com.ecrbeachstays.booking.AvailabilityService;
import com.ecrbeachstays.common.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.*;
import java.util.*;

/** Properties, rooms, photos, prices, extras and blocked dates. Nothing here is ever hard-deleted if bookings use it. */
@RestController
@RequestMapping("/api/admin")
class AdminPropertyController {
    record Details(@NotBlank @Size(max = 120) String name,
                   @NotNull @Pattern(regexp = "[a-z0-9]+(-[a-z0-9]+)*", message = "use small letters, numbers and dashes") @Size(max = 80) String slug,
                   @NotNull @Size(max = 10000) String description, @NotNull @Size(max = 500) String address, @NotNull @Size(max = 100) String city,
                   @DecimalMin("-90") @DecimalMax("90") Double latitude, @DecimalMin("-180") @DecimalMax("180") Double longitude,
                   @NotNull @Size(max = 100) List<@NotBlank @Size(max = 60) String> amenities, @NotNull @Size(max = 10000) String houseRules,
                   boolean wholeBookingEnabled, boolean roomBookingEnabled, @NotNull LocalTime checkInTime, @NotNull LocalTime checkOutTime,
                   boolean sameDayTurnover, @Min(1) int maxGuests, @Min(1) int baseGuests, @Min(1) int minNights, @Min(1) @Max(365) int maxNights,
                   @NotNull @Size(max = 10) List<@Valid @NotNull PolicyRule> cancellationPolicy) {}
    record PolicyRule(@Min(0) @Max(365) int daysBefore, @Min(0) @Max(100) int refundPercent) {}
    record Prices(@Min(0) long weekdayPrice, @Min(0) long weekendPrice, @NotNull List<@NotNull @Min(1) @Max(7) Integer> weekendDays,
                  @Min(0) long extraAdultPrice, @Min(0) long extraChildPrice, @Min(1) @Max(100) int advancePercent,
                  @NotNull @DecimalMin("0") @DecimalMax("100") BigDecimal taxPercent, @Min(0) long securityDeposit,
                  @Min(0) @Max(90) int nonRefundableDiscountPercent, @NotNull @Size(max = 7) List<@Valid @NotNull NightRate> nightRates,
                  @Min(0) Long dayPrice, @NotNull LocalTime dayFrom, @NotNull LocalTime dayUntil, @Min(1) @Max(20) int dayGuests,
                  @Min(100) Long dayAdvance) {}
    record NightRate(@Min(1) @Max(7) int night, @Min(0) Long price, @Min(1) @Max(200) Integer guests) {}
    record NewProperty(@NotNull @Valid Details details, @NotNull @Valid Prices prices) {}
    record StatusIn(@NotNull @Pattern(regexp = "ACTIVE|DISABLED|ARCHIVED") String status) {}
    record RoomDetails(@NotBlank @Size(max = 120) String name, @NotNull @Size(max = 5000) String description,
                       @NotNull @Size(max = 50) List<@NotBlank @Size(max = 60) String> amenities,
                       @Min(1) int capacity, @Min(1) int baseGuests, int sortOrder) {}
    record RoomPrices(@Min(0) long weekdayPrice, @Min(0) long weekendPrice) {}
    record NewRoom(@NotNull @Valid RoomDetails details, @NotNull @Valid RoomPrices prices) {}
    record Housekeeping(@NotNull @Pattern(regexp = "AVAILABLE|OCCUPIED|CLEANING|MAINTENANCE") String status) {}
    record PriceRule(UUID roomId, @NotBlank @Size(max = 80) String name, @NotNull LocalDate startDate, @NotNull LocalDate endDate,
                     @Min(0) long weekdayPrice, @Min(0) long weekendPrice, @Min(1) int minNights, int priority) {}
    record Addon(@NotBlank @Size(max = 80) String name, @NotNull @Size(max = 500) String description, @Min(0) long price,
                 @NotNull @Pattern(regexp = "PER_STAY|PER_NIGHT|PER_GUEST|PER_GUEST_NIGHT") String chargeType, boolean active) {}
    record Block(List<@NotNull UUID> roomIds, @NotNull LocalDate startDate, @NotNull LocalDate endDate, @NotNull @Size(max = 300) String reason) {}
    record UploadIn(@NotBlank String contentType, @Min(1) long size) {}
    record MediaIn(@NotBlank String key, String previewKey, UUID roomId, @NotNull @Size(max = 200) String altText,
                   @NotNull @Size(max = 60) String category, @Min(1) @Max(20000) Integer width, @Min(1) @Max(20000) Integer height) {}

    private final Db db;
    private final Access access;
    private final Audit audit;
    private final PropertyStore properties;
    private final AvailabilityService availability;
    private final MediaStorage media;
    private final Clock clock;

    AdminPropertyController(Db db, Access access, Audit audit, PropertyStore properties, AvailabilityService availability,
                            MediaStorage media, Clock clock) {
        this.db = db;
        this.access = access;
        this.audit = audit;
        this.properties = properties;
        this.availability = availability;
        this.media = media;
        this.clock = clock;
    }

    // ----- Properties -----

    @GetMapping("/properties")
    List<Map<String, Object>> list() {
        return db.rows("""
                select p.id, p.slug, p.name, p.city, p.status, p.weekday_price, p.weekend_price, p.max_guests,
                       (select count(*) from ecr.rooms r where r.property_id = p.id and r.status <> 'ARCHIVED') as room_count
                from ecr.properties p where""" + Access.scoped("p.id") + "order by p.status, p.name", "scope", access.scope(Permission.VIEW_BOOKINGS));
    }

    @GetMapping("/properties/{id}")
    Map<String, Object> get(@PathVariable UUID id) {
        access.require(Permission.VIEW_BOOKINGS, id);
        Map<String, Object> p = db.row("select * from ecr.properties where id = :id", "id", id).orElseThrow(() -> ApiException.notFound("Property"));
        p.put("rooms", db.rows("select * from ecr.rooms where property_id = :p and status <> 'ARCHIVED' order by sort_order, name", "p", id));
        p.put("priceRules", db.rows("select * from ecr.price_rules where property_id = :p order by start_date", "p", id));
        p.put("addons", db.rows("select * from ecr.addons where property_id = :p order by name", "p", id));
        p.put("blocks", db.rows("""
                select b.*, (select array_agg(room_id) from ecr.room_occupancy o where o.block_id = b.id) as room_ids
                from ecr.blocks b where property_id = :p and end_date >= current_date order by start_date""", "p", id));
        p.put("media", media.list(id));
        return p;
    }

    /** Starts disabled. Add rooms and photos, then set it to ACTIVE. */
    @PostMapping("/properties")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> create(@Valid @RequestBody NewProperty in) {
        Profile me = access.require(Permission.OWNER_ONLY);
        Details d = in.details();
        Prices x = in.prices();
        UUID id = db.sql("""
                insert into ecr.properties (slug, name, max_guests, base_guests, weekday_price, weekend_price)
                values (:slug, :name, :max, :base, :wd, :we) returning id""", "slug", d.slug(), "name", d.name(), "max", d.maxGuests(),
                "base", d.baseGuests(), "wd", x.weekdayPrice(), "we", x.weekendPrice()).query(UUID.class).single();
        saveDetails(id, d);
        savePrices(id, x);
        audit.log(me.id(), "CREATE", "property", id, id, in);
        return Map.of("id", id);
    }

    @PutMapping("/properties/{id}")
    @Transactional
    public void update(@PathVariable UUID id, @Valid @RequestBody Details in) {
        Profile me = access.require(Permission.EDIT_PROPERTY, id);
        properties.lock(id);
        saveDetails(id, in);
        audit.log(me.id(), "UPDATE", "property", id, id, in);
    }

    /** Applies to new bookings only. Existing bookings keep the price they agreed. */
    @PutMapping("/properties/{id}/prices")
    @Transactional
    public void prices(@PathVariable UUID id, @Valid @RequestBody Prices in) {
        Profile me = access.require(Permission.EDIT_PRICES, id);
        Property old = properties.lock(id);
        savePrices(id, in);
        audit.log(me.id(), "PRICE_CHANGE", "property", id, id, Map.of("before", old, "after", in));
    }

    @PutMapping("/properties/{id}/status")
    @Transactional
    public void status(@PathVariable UUID id, @Valid @RequestBody StatusIn in) {
        Profile me = access.require(in.status().equals("ARCHIVED") ? Permission.OWNER_ONLY : Permission.EDIT_PROPERTY, id);
        Property p = properties.lock(id);
        if (in.status().equals("ACTIVE") && properties.rooms(id).stream().noneMatch(Property.Room::active)) {
            throw ApiException.conflict("NO_ROOMS", "Add at least one room before opening this property");
        }
        if (in.status().equals("ARCHIVED")) requireNoUpcoming("o.property_id = :id", id, p);
        db.update("update ecr.properties set status = :s where id = :id", "s", in.status(), "id", id);
        audit.log(me.id(), "STATUS", "property", id, id, Map.of("from", p.status(), "to", in.status()));
    }

    private void saveDetails(UUID id, Details d) {
        if (d.baseGuests() > d.maxGuests()) throw ApiException.invalid("INVALID_CAPACITY", "Included guests cannot exceed the maximum");
        if (d.minNights() > d.maxNights()) throw ApiException.invalid("INVALID_STAY_LIMITS", "Minimum nights cannot exceed maximum nights");
        db.update("""
                update ecr.properties set name = :name, slug = :slug, description = :description, address = :address, city = :city,
                  latitude = :lat, longitude = :lng, amenities = array(select jsonb_array_elements_text(:amenities::jsonb)), house_rules = :rules,
                  whole_booking_enabled = :whole, room_booking_enabled = :rooms, check_in_time = :in, check_out_time = :out,
                  same_day_turnover = :turnover, max_guests = :max, base_guests = :base, min_nights = :minN, max_nights = :maxN,
                  cancellation_policy = :policy::jsonb where id = :id""",
                "name", d.name().trim(), "slug", d.slug(), "description", d.description(), "address", d.address(), "city", d.city(),
                "lat", d.latitude(), "lng", d.longitude(), "amenities", db.json(d.amenities()), "rules", d.houseRules(),
                "whole", d.wholeBookingEnabled(), "rooms", d.roomBookingEnabled(), "in", d.checkInTime(), "out", d.checkOutTime(),
                "turnover", d.sameDayTurnover(), "max", d.maxGuests(), "base", d.baseGuests(), "minN", d.minNights(), "maxN", d.maxNights(),
                "policy", db.json(d.cancellationPolicy()), "id", id);
    }

    private void savePrices(UUID id, Prices x) {
        if (x.nightRates().stream().map(NightRate::night).distinct().count() < x.nightRates().size()) {
            throw ApiException.invalid("DUPLICATE_NIGHT", "Each night of the week can have one price");
        }
        if (!x.dayUntil().isAfter(x.dayFrom())) throw ApiException.invalid("INVALID_HOURS", "A day visit must end after it starts");
        db.update("""
                update ecr.properties set weekday_price = :wd, weekend_price = :we,
                  weekend_days = array(select jsonb_array_elements_text(:days::jsonb)::int), extra_adult_price = :ea, extra_child_price = :ec,
                  advance_percent = :adv, tax_percent = :tax, security_deposit = :dep, non_refundable_discount_percent = :nr,
                  night_rates = :rates::jsonb, day_price = :day, day_from = :dayFrom, day_until = :dayUntil, day_guests = :dayGuests,
                  day_advance = :dayAdvance where id = :id""",
                "wd", x.weekdayPrice(), "we", x.weekendPrice(), "days", db.json(x.weekendDays()), "ea", x.extraAdultPrice(), "ec", x.extraChildPrice(),
                "adv", x.advancePercent(), "tax", x.taxPercent(), "dep", x.securityDeposit(), "nr", x.nonRefundableDiscountPercent(),
                "rates", db.json(x.nightRates()), "day", x.dayPrice(), "dayFrom", x.dayFrom(), "dayUntil", x.dayUntil(), "dayGuests", x.dayGuests(),
                "dayAdvance", x.dayAdvance(), "id", id);
    }

    private void requireNoUpcoming(String where, UUID id, Property p) {
        if (db.exists("select 1 from ecr.room_occupancy o where o.active and o.booking_id is not null and upper(o.stay) > :today and " + where,
                "today", p.today(clock), "id", id)) {
            throw ApiException.conflict("HAS_BOOKINGS", "There are upcoming bookings. Disable it for new bookings instead, and archive it later.");
        }
    }

    // ----- Rooms -----

    @PostMapping("/properties/{id}/rooms")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> addRoom(@PathVariable UUID id, @Valid @RequestBody NewRoom in) {
        Profile me = access.require(Permission.EDIT_PRICES, id);
        Property p = properties.lock(id);
        RoomDetails d = in.details();
        requireCapacity(d);
        UUID room = db.sql("""
                insert into ecr.rooms (property_id, name, description, amenities, capacity, base_guests, sort_order, weekday_price, weekend_price)
                values (:p, :n, :d, array(select jsonb_array_elements_text(:a::jsonb)), :c, :b, :s, :wd, :we) returning id""",
                "p", id, "n", d.name().trim(), "d", d.description(), "a", db.json(d.amenities()), "c", d.capacity(), "b", d.baseGuests(),
                "s", d.sortOrder(), "wd", in.prices().weekdayPrice(), "we", in.prices().weekendPrice()).query(UUID.class).single();
        // Guests who already booked the entire property get this room too, and closures of the entire property cover it
        db.update("""
                insert into ecr.room_occupancy (property_id, room_id, stay, kind, booking_id, block_id)
                select distinct o.property_id, :room::uuid, o.stay, o.kind, o.booking_id, o.block_id from ecr.room_occupancy o
                left join ecr.bookings b on b.id = o.booking_id left join ecr.blocks k on k.id = o.block_id
                where o.property_id = :p and o.active and upper(o.stay) > :today and (b.mode = 'WHOLE' or k.whole)""",
                "room", room, "p", id, "today", p.today(clock));
        audit.log(me.id(), "CREATE", "room", room, id, in);
        return Map.of("id", room);
    }

    @PutMapping("/rooms/{id}")
    @Transactional
    public void updateRoom(@PathVariable UUID id, @Valid @RequestBody RoomDetails d) {
        UUID property = propertyOf("rooms", id);
        Profile me = access.require(Permission.EDIT_PROPERTY, property);
        requireCapacity(d);
        db.update("""
                update ecr.rooms set name = :n, description = :d, amenities = array(select jsonb_array_elements_text(:a::jsonb)),
                  capacity = :c, base_guests = :b, sort_order = :s where id = :id""", "n", d.name().trim(), "d", d.description(),
                "a", db.json(d.amenities()), "c", d.capacity(), "b", d.baseGuests(), "s", d.sortOrder(), "id", id);
        audit.log(me.id(), "UPDATE", "room", id, property, d);
    }

    @PutMapping("/rooms/{id}/prices")
    @Transactional
    public void roomPrices(@PathVariable UUID id, @Valid @RequestBody RoomPrices in) {
        UUID property = propertyOf("rooms", id);
        Profile me = access.require(Permission.EDIT_PRICES, property);
        Object before = db.row("select weekday_price, weekend_price from ecr.rooms where id = :id", "id", id).orElseThrow();
        db.update("update ecr.rooms set weekday_price = :wd, weekend_price = :we where id = :id", "wd", in.weekdayPrice(), "we", in.weekendPrice(), "id", id);
        audit.log(me.id(), "PRICE_CHANGE", "room", id, property, Map.of("before", before, "after", in));
    }

    /** A disabled room also stops entire-property bookings. Archiving is permanent. */
    @PutMapping("/rooms/{id}/status")
    @Transactional
    public void roomStatus(@PathVariable UUID id, @Valid @RequestBody StatusIn in) {
        UUID property = propertyOf("rooms", id);
        Profile me = access.require(Permission.EDIT_PROPERTY, property);
        Property p = properties.lock(property);
        if (in.status().equals("ARCHIVED")) requireNoUpcoming("o.room_id = :id", id, p);
        if (db.update("update ecr.rooms set status = :s where id = :id and status <> 'ARCHIVED'", "s", in.status(), "id", id) == 0) {
            throw ApiException.conflict("ARCHIVED", "This room was removed. Add it as a new room instead.");
        }
        audit.log(me.id(), "STATUS", "room", id, property, in);
    }

    @PutMapping("/rooms/{id}/housekeeping")
    void housekeeping(@PathVariable UUID id, @Valid @RequestBody Housekeeping in) {
        access.require(Permission.MANAGE_BOOKINGS, propertyOf("rooms", id));
        db.update("update ecr.rooms set housekeeping_status = :s where id = :id", "s", in.status(), "id", id);
    }

    private static void requireCapacity(RoomDetails d) {
        if (d.baseGuests() > d.capacity()) throw ApiException.invalid("INVALID_CAPACITY", "Included guests cannot exceed the room's capacity");
    }

    // ----- Seasonal prices and extras -----

    @PostMapping("/properties/{id}/price-rules")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> addRule(@PathVariable UUID id, @Valid @RequestBody PriceRule r) {
        Profile me = access.require(Permission.EDIT_PRICES, id);
        if (r.endDate().isBefore(r.startDate())) throw ApiException.invalid("INVALID_DATES", "The end date is before the start date");
        if (r.roomId() != null && !propertyOf("rooms", r.roomId()).equals(id)) throw ApiException.notFound("Room");
        UUID rule = db.sql("""
                insert into ecr.price_rules (property_id, room_id, name, start_date, end_date, weekday_price, weekend_price, min_nights, priority)
                values (:p, :r, :n, :s, :e, :wd, :we, :m, :pr) returning id""", "p", id, "r", r.roomId(), "n", r.name(), "s", r.startDate(),
                "e", r.endDate(), "wd", r.weekdayPrice(), "we", r.weekendPrice(), "m", r.minNights(), "pr", r.priority()).query(UUID.class).single();
        audit.log(me.id(), "CREATE", "price_rule", rule, id, r);
        return Map.of("id", rule);
    }

    @DeleteMapping("/price-rules/{id}")
    @Transactional
    public void deleteRule(@PathVariable UUID id) {
        UUID property = propertyOf("price_rules", id);
        Profile me = access.require(Permission.EDIT_PRICES, property);
        Object old = db.row("select * from ecr.price_rules where id = :id", "id", id).orElseThrow();
        db.update("delete from ecr.price_rules where id = :id", "id", id);
        audit.log(me.id(), "DELETE", "price_rule", id, property, old);
    }

    @PostMapping("/properties/{id}/addons")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> addAddon(@PathVariable UUID id, @Valid @RequestBody Addon a) {
        Profile me = access.require(Permission.EDIT_PRICES, id);
        UUID addon = db.sql("""
                insert into ecr.addons (property_id, name, description, price, charge_type, active) values (:p, :n, :d, :x, :c, :a) returning id""",
                "p", id, "n", a.name(), "d", a.description(), "x", a.price(), "c", a.chargeType(), "a", a.active()).query(UUID.class).single();
        audit.log(me.id(), "CREATE", "addon", addon, id, a);
        return Map.of("id", addon);
    }

    @PutMapping("/addons/{id}")
    @Transactional
    public void updateAddon(@PathVariable UUID id, @Valid @RequestBody Addon a) {
        UUID property = propertyOf("addons", id);
        Profile me = access.require(Permission.EDIT_PRICES, property);
        db.update("update ecr.addons set name = :n, description = :d, price = :x, charge_type = :c, active = :a where id = :id",
                "n", a.name(), "d", a.description(), "x", a.price(), "c", a.chargeType(), "a", a.active(), "id", id);
        audit.log(me.id(), "UPDATE", "addon", id, property, a);
    }

    // ----- Calendar and blocked dates -----

    /** Every property the caller works with, one row each, one state per night. */
    @GetMapping("/calendar")
    List<Map<String, Object>> calendar(@RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam(required = false) UUID propertyId) {
        return db.sql("select p.id from ecr.properties p where p.status <> 'ARCHIVED' and (:one::uuid is null or p.id = :one) and" + Access.scoped("p.id")
                + "order by p.name", "one", propertyId, "scope", access.scope(Permission.VIEW_BOOKINGS)).query(UUID.class).list().stream().map(id -> {
            Property p = properties.get(id);
            return Map.<String, Object>of("propertyId", id, "property", p.name(), "status", p.status(),
                    "byRoom", p.roomBookingEnabled() || p.dayPrice() != null, "days", availability.calendar(p, from, to));
        }).toList();
    }

    /** The dates that are closed now or later, of all villas. `whole` is false when only the named rooms are closed. */
    @GetMapping("/blocks")
    List<Map<String, Object>> blocks() {
        return db.rows("""
                select b.id, b.property_id, p.name as property_name, b.start_date, b.end_date, b.whole, b.reason,
                       (select array_agg(r.name order by r.sort_order, r.name) from ecr.room_occupancy o join ecr.rooms r on r.id = o.room_id
                        where o.block_id = b.id) as room_names
                from ecr.blocks b join ecr.properties p on p.id = b.property_id
                where b.end_date > (now() at time zone 'Asia/Kolkata')::date and""" + Access.scoped("b.property_id")
                + "order by b.start_date, p.name", "scope", access.scope(Permission.VIEW_BOOKINGS));
    }

    @PostMapping("/properties/{id}/blocks")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> block(@PathVariable UUID id, @Valid @RequestBody Block in) {
        Profile me = access.require(Permission.MANAGE_BOOKINGS, id);
        UUID block = availability.block(id, in.roomIds(), in.startDate(), in.endDate(), in.reason(), me.id());
        audit.log(me.id(), "CREATE", "block", block, id, in);
        return Map.of("id", block);
    }

    @DeleteMapping("/blocks/{id}")
    @Transactional
    public void unblock(@PathVariable UUID id) {
        UUID property = propertyOf("blocks", id);
        Profile me = access.require(Permission.MANAGE_BOOKINGS, property);
        db.update("delete from ecr.blocks where id = :id", "id", id);
        audit.log(me.id(), "DELETE", "block", id, property, null);
    }

    // ----- Photos and videos -----

    @PostMapping("/properties/{id}/media/upload-url")
    MediaStorage.Upload uploadUrl(@PathVariable UUID id, @Valid @RequestBody UploadIn in) {
        access.require(Permission.EDIT_PROPERTY, id);
        return media.prepareUpload(id, in.contentType(), in.size());
    }

    /** Call after the upload has finished. The preview is a small picture, for a video a still of it. */
    @PostMapping("/properties/{id}/media")
    @ResponseStatus(HttpStatus.CREATED)
    Map<String, Object> addMedia(@PathVariable UUID id, @Valid @RequestBody MediaIn in) {
        access.require(Permission.EDIT_PROPERTY, id);
        String own = "(properties|villas)/" + id + "/[0-9a-f-]{36}\\.[a-z0-9]+";
        if (!in.key().matches(own) || in.previewKey() != null && !in.previewKey().matches(own)) throw ApiException.invalid("INVALID_KEY", "Unknown upload");
        if (in.roomId() != null && !propertyOf("rooms", in.roomId()).equals(id)) throw ApiException.notFound("Room");
        boolean video = in.key().matches(".*\\.(mp4|webm|mov)");
        return Map.of("id", db.sql("""
                insert into ecr.media (property_id, room_id, kind, storage_key, preview_key, alt_text, category, width, height, sort_order)
                values (:p, :r, :k, :key, :preview, :alt, :cat, :w, :h, (select coalesce(max(sort_order), 0) + 1 from ecr.media where property_id = :p)) returning id""",
                "p", id, "r", in.roomId(), "k", video ? "VIDEO" : "IMAGE", "key", in.key(), "preview", in.previewKey(),
                "alt", in.altText(), "cat", in.category(), "w", in.width(), "h", in.height())
                .query(UUID.class).single());
    }

    /** The first photo is the cover. */
    @PutMapping("/properties/{id}/media/order")
    @Transactional
    public void orderMedia(@PathVariable UUID id, @RequestBody List<UUID> ids) {
        access.require(Permission.EDIT_PROPERTY, id);
        for (int i = 0; i < ids.size(); i++) {
            db.update("update ecr.media set sort_order = :o where id = :id and property_id = :p", "o", i + 1, "id", ids.get(i), "p", id);
        }
    }

    /** Answers with the addresses the browser still has to delete itself. */
    @DeleteMapping("/media/{id}")
    List<String> deleteMedia(@PathVariable UUID id) {
        UUID property = propertyOf("media", id);
        Profile me = access.require(Permission.EDIT_PROPERTY, property);
        Map<String, Object> gone = db.row("delete from ecr.media where id = :id returning storage_key, preview_key", "id", id).orElseThrow(() -> ApiException.notFound("Item"));
        audit.log(me.id(), "DELETE", "media", id, property, Map.of("key", gone.get("storageKey")));
        return media.delete(gone.values().stream().filter(Objects::nonNull).map(Object::toString).toList());
    }

    /** Table names here are constants from this class, never user input. */
    private UUID propertyOf(String table, UUID id) {
        return db.one(UUID.class, "select property_id from ecr." + table + " where id = :id", "id", id)
                .orElseThrow(() -> ApiException.notFound("Item"));
    }
}
