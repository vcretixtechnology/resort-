package com.ecrbeachstays.property;

import com.ecrbeachstays.auth.Access;
import com.ecrbeachstays.booking.AvailabilityService;
import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.common.Db;
import com.ecrbeachstays.config.AppProperties;
import com.ecrbeachstays.pricing.*;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.time.Clock;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/** The public website: search, property pages, date picker data and live prices. */
@RestController
@RequestMapping("/api/public")
class CatalogController {
    record Option(boolean available, String reason, Long total, Long perNight, List<UUID> roomIds) {}
    /**
     * `bookable`: this night can be booked in a way the villa offers. `dayRoomIds`: rooms for a day visit on this date.
     * `price`: the entire villa for this night, with tax; only when asked for with `prices=true`.
     */
    record PublicDay(LocalDate date, AvailabilityService.State state, boolean bookable, boolean wholeAvailable, List<UUID> freeRoomIds, List<UUID> dayRoomIds,
                     Long price) {}
    private record Options(Option whole, Option rooms) {}

    private final Db db;
    private final PropertyStore properties;
    private final PricingService pricing;
    private final AvailabilityService availability;
    private final MediaStorage media;
    private final AppProperties app;
    private final Clock clock;

    CatalogController(Db db, PropertyStore properties, PricingService pricing, AvailabilityService availability, MediaStorage media,
                      AppProperties app, Clock clock) {
        this.app = app;
        this.clock = clock;
        this.db = db;
        this.properties = properties;
        this.pricing = pricing;
        this.availability = availability;
        this.media = media;
    }

    /** What the website needs to know before a booking. "now" lets it count down correctly on a phone with a wrong clock. */
    @GetMapping("/config")
    Map<String, Object> config() {
        return Map.of("onlinePayments", app.razorpay().configured(), "holdMinutes", app.holdMinutes(), "now", clock.instant());
    }

    /** With dates, each result says whether it is free and what it costs. Prices are per night, in paise. */
    @GetMapping("/properties")
    List<Map<String, Object>> search(@RequestParam(required = false) LocalDate checkIn, @RequestParam(required = false) LocalDate checkOut,
                                     @RequestParam(defaultValue = "1") int adults, @RequestParam(defaultValue = "0") int children,
                                     @RequestParam(required = false) String q, @RequestParam(required = false) List<String> amenity,
                                     @RequestParam(required = false) Long minPrice, @RequestParam(required = false) Long maxPrice) {
        if (adults < 1 || children < 0 || adults > 200 || children > 200) throw ApiException.invalid("INVALID_GUESTS", "Please check the number of guests");
        if ((checkIn == null) != (checkOut == null)) throw ApiException.invalid("INVALID_DATES", "Please choose both dates");
        if (checkIn != null && !checkOut.isAfter(checkIn)) throw ApiException.invalid("INVALID_DATES", "Check-out must be after check-in");
        List<Map<String, Object>> found = db.rows("""
                select p.id, p.slug, p.name, p.city, p.amenities, p.max_guests, p.base_guests, p.whole_booking_enabled, p.room_booking_enabled,
                       p.latitude, p.longitude, p.night_rates, p.day_price,
                       (select count(*) from ecr.rooms r where r.property_id = p.id and r.status <> 'ARCHIVED') as room_count,
                       (select round(avg(rating), 1) from ecr.reviews v where v.property_id = p.id and v.visible) as rating,
                       (select count(*) from ecr.reviews v where v.property_id = p.id and v.visible) as review_count,
                       (select storage_key from ecr.media m where m.property_id = p.id and m.kind = 'IMAGE' order by sort_order, created_at limit 1) as cover,
                       least(case when p.whole_booking_enabled then least(p.weekday_price,
                               (select min((r ->> 'price')::bigint) from jsonb_array_elements(p.night_rates) r)) end,
                             case when p.room_booking_enabled then (select min(weekday_price) from ecr.rooms r where r.property_id = p.id and r.status = 'ACTIVE') end) as from_price
                from ecr.properties p where p.status = 'ACTIVE'
                  and (:q::text is null or position(lower(:q) in lower(p.name || ' ' || p.city || ' ' || p.address)) > 0)
                  and p.amenities @> array(select jsonb_array_elements_text(:amenities::jsonb))
                order by p.name""", "q", q == null || q.isBlank() ? null : q.trim(), "amenities", db.json(amenity == null ? List.of() : amenity));
        Map<UUID, Options> options = checkIn == null ? Map.of()
                : options(found.stream().map(r -> (UUID) r.get("id")).toList(), checkIn, checkOut, adults, children);
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> row : found) {
            row.put("coverUrl", media.url((String) row.remove("cover")));
            Long price = (Long) row.get("fromPrice");
            if (checkIn != null) {
                Options o = options.get((UUID) row.get("id"));
                Option whole = o.whole, rooms = o.rooms;
                boolean available = whole != null && whole.available || rooms != null && rooms.available;
                row.put("available", available);
                row.put("whole", whole);
                row.put("rooms", rooms);
                price = available ? Math.min(whole != null && whole.available ? whole.perNight : Long.MAX_VALUE,
                        rooms != null && rooms.available ? rooms.perNight : Long.MAX_VALUE) : price;
            }
            if (price != null && (minPrice != null && price < minPrice || maxPrice != null && price > maxPrice)) continue;
            out.add(row);
        }
        out.sort(Comparator.comparing(r -> Boolean.FALSE.equals(r.get("available")))); // unavailable ones last
        return out;
    }

    /** Every property needs several questions to the database, so a few of them are looked up at the same time. */
    private Map<UUID, Options> options(List<UUID> ids, LocalDate in, LocalDate out, int adults, int children) {
        try (ExecutorService few = Executors.newFixedThreadPool(4, Thread.ofVirtual().factory())) {
            Map<UUID, Future<Options>> asked = new HashMap<>();
            for (UUID id : ids) asked.put(id, few.submit(() -> {
                Property p = properties.get(id);
                return new Options(p.wholeBookingEnabled() ? option(p, Stay.Mode.WHOLE, in, out, adults, children) : null,
                        p.roomBookingEnabled() ? option(p, Stay.Mode.ROOMS, in, out, adults, children) : null);
            }));
            Map<UUID, Options> found = new HashMap<>();
            for (var e : asked.entrySet()) found.put(e.getKey(), e.getValue().get());
            return found;
        } catch (ExecutionException e) {
            throw e.getCause() instanceof RuntimeException r ? r : new IllegalStateException(e.getCause());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    /** For rooms, suggests the fewest free rooms that fit the group. */
    private Option option(Property p, Stay.Mode mode, LocalDate in, LocalDate out, int adults, int children) {
        try {
            Set<UUID> free = availability.freeRooms(p, new Stay(p.id(), mode, null, in, out, adults, children, null, null, false));
            List<Property.Room> all = properties.rooms(p.id());
            List<UUID> chosen = new ArrayList<>();
            if (mode == Stay.Mode.ROOMS) {
                int places = 0;
                for (Property.Room r : all.stream().filter(r -> free.contains(r.id()))
                        .sorted(Comparator.comparingInt(Property.Room::capacity).reversed().thenComparingLong(Property.Room::weekdayPrice)).toList()) {
                    if (places >= adults + children) break;
                    chosen.add(r.id());
                    places += r.capacity();
                }
                if (places < adults + children) return new Option(false, "Not enough free rooms for these dates", null, null, List.of());
            } else if (free.size() < all.size()) {
                return new Option(false, "Not available for these dates", null, null, List.of());
            }
            Quote quote = pricing.quote(new Stay(p.id(), mode, chosen, in, out, adults, children, null, null, false), null, false);
            return new Option(true, null, quote.total(), quote.total() / quote.nights(), chosen);
        } catch (ApiException e) {
            return new Option(false, e.getMessage(), null, null, List.of());
        }
    }

    @GetMapping("/properties/{slug}")
    Map<String, Object> property(@PathVariable String slug) {
        Map<String, Object> p = db.row("""
                select id, slug, name, description, address, city, latitude, longitude, amenities, house_rules, whole_booking_enabled,
                       room_booking_enabled, check_in_time, check_out_time, max_guests, base_guests, weekday_price, weekend_price, weekend_days,
                       extra_adult_price, extra_child_price, advance_percent, tax_percent, security_deposit, non_refundable_discount_percent,
                       min_nights, max_nights, cancellation_policy, night_rates, day_price, day_from, day_until, day_guests, day_advance,
                       (select round(avg(rating), 1) from ecr.reviews v where v.property_id = p.id and v.visible) as rating,
                       (select count(*) from ecr.reviews v where v.property_id = p.id and v.visible) as review_count
                from ecr.properties p where slug = :s and status = 'ACTIVE'""", "s", slug).orElseThrow(() -> ApiException.notFound("Property"));
        Object id = p.get("id");
        p.put("rooms", db.rows("""
                select id, name, description, amenities, capacity, base_guests, weekday_price, weekend_price from ecr.rooms
                where property_id = :p and status = 'ACTIVE' order by sort_order, name""", "p", id));
        p.put("addons", db.rows("select id, name, description, price, charge_type from ecr.addons where property_id = :p and active order by name", "p", id));
        p.put("media", media.list((UUID) id));
        return p;
    }

    @GetMapping("/properties/{id}/availability")
    List<PublicDay> availability(@PathVariable UUID id, @RequestParam LocalDate from, @RequestParam LocalDate to,
                                 @RequestParam(defaultValue = "false") boolean prices) {
        Property p = properties.get(id);
        if (p.status().equals("ARCHIVED")) throw ApiException.notFound("Property");
        List<AvailabilityService.Day> days = availability.calendar(p, from, to);
        Map<LocalDate, Long> price = prices && p.wholeBookingEnabled() ? pricing.wholeNights(p, from, to) : Map.of();
        return days.stream().map(d -> {
            boolean whole = !d.past() && d.wholeAvailable() && p.wholeBookingEnabled();
            return new PublicDay(d.date(), d.state(), whole || !d.past() && p.roomBookingEnabled() && !d.freeRoomIds().isEmpty(), whole,
                    d.freeRoomIds(), d.past() ? List.of() : d.dayRoomIds(), price.get(d.date()));
        }).toList();
    }

    /** Call this whenever dates, rooms or guests change. Send the token of a signed-in guest, so per-guest offers match the booking. */
    @PostMapping("/quote")
    Map<String, Object> quote(@Valid @RequestBody Stay stay) {
        Quote quote = pricing.quote(stay, Access.visitorId(), false);
        Property p = properties.get(stay.propertyId());
        Set<UUID> free = availability.freeRooms(p, stay);
        boolean available = pricing.selectedRooms(p, stay).stream().allMatch(r -> free.contains(r.id()));
        return Map.of("available", available, "quote", quote);
    }

    @GetMapping("/properties/{id}/reviews")
    List<Map<String, Object>> reviews(@PathVariable UUID id) {
        return db.rows("""
                select v.id, split_part(c.full_name, ' ', 1) as guest, v.rating, v.comment, v.reply, v.created_at
                from ecr.reviews v join ecr.profiles c on c.id = v.customer_id
                where v.property_id = :p and v.visible order by v.created_at desc limit 100""", "p", id);
    }

    /** What the owner added to the gallery, newest first, and the names of the built-in photos and videos taken out of it. */
    @GetMapping("/gallery")
    Map<String, Object> gallery() {
        Object hidden = db.row("select value -> 'hidden' as hidden from ecr.site_content where key = 'gallery'").map(r -> r.get("hidden")).orElse(List.of());
        return Map.of("hidden", hidden, "items", media.withUrls(db.rows("""
                select m.id, m.kind, m.storage_key, m.preview_key, m.alt_text, m.category, m.width, m.height, p.slug as villa
                from ecr.media m join ecr.properties p on p.id = m.property_id where p.status <> 'ARCHIVED' order by m.created_at desc, m.id""")));
    }

    @GetMapping("/content")
    Map<String, Object> content() {
        Map<String, Object> out = new LinkedHashMap<>();
        db.rows("select key, value from ecr.site_content").forEach(r -> out.put((String) r.get("key"), r.get("value")));
        return out;
    }
}
