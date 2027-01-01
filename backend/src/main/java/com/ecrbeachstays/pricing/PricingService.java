package com.ecrbeachstays.pricing;

import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.common.Db;
import com.ecrbeachstays.property.Property;
import com.ecrbeachstays.property.PropertyStore;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;

import static com.ecrbeachstays.common.ApiException.invalid;

/** Validates a requested stay and works out its price. Does not check availability. */
@Service
public class PricingService {
    private static final int MAX_DAYS_AHEAD = 540;

    record Rule(UUID roomId, String name, LocalDate startDate, LocalDate endDate, long weekdayPrice, long weekendPrice, int minNights) {
        boolean covers(LocalDate d) { return !d.isBefore(startDate) && !d.isAfter(endDate); }
    }
    record Addon(UUID id, String name, long price, String chargeType) {}
    record Discount(UUID id, String name, String code, String type, long value, Long maxDiscount) {
        long on(long amount) {
            long off = type.equals("PERCENT") ? percent(amount, BigDecimal.valueOf(value)) : value;
            if (maxDiscount != null) off = Math.min(off, maxDiscount);
            return Math.min(off, amount);
        }
    }

    private final Db db;
    private final PropertyStore properties;
    private final Clock clock;

    PricingService(Db db, PropertyStore properties, Clock clock) {
        this.db = db;
        this.properties = properties;
        this.clock = clock;
    }

    /** Staff may go below the minimum stay and record a booking that started today or earlier this week. */
    public Quote quote(Stay stay, UUID customerId, boolean staff) {
        Property p = properties.get(stay.propertyId());
        List<Property.Room> rooms = selectedRooms(p, stay);
        List<Rule> rules = rules(p, stay.checkIn(), stay.checkOut());
        Map<Integer, Property.NightRate> rates = stay.mode() == Stay.Mode.WHOLE ? rates(p) : Map.of();
        validate(p, stay, rooms, rules, rates, staff);

        List<Quote.Night> nightly = new ArrayList<>();
        long stayPrice = 0;
        if (stay.mode() == Stay.Mode.DAY) {
            stayPrice = p.dayPrice() * rooms.size();
            nightly.add(new Quote.Night(stay.checkIn(), false, null, stayPrice));
        }
        for (LocalDate d = stay.checkIn(); d.isBefore(stay.checkOut()); d = d.plusDays(1)) {
            boolean weekend = p.isWeekend(d);
            long price = 0;
            String season = null;
            if (stay.mode() == Stay.Mode.WHOLE) {
                Rule r = ruleFor(rules, null, d);
                price = wholeNight(p, r, rates, d);
                season = r == null ? null : r.name;
            } else {
                for (Property.Room room : rooms) {
                    Rule r = ruleFor(rules, room.id(), d);
                    price += r != null ? (weekend ? r.weekendPrice : r.weekdayPrice) : (weekend ? room.weekendPrice() : room.weekdayPrice());
                    if (r != null) season = r.name;
                }
            }
            nightly.add(new Quote.Night(d, weekend, season, price));
            stayPrice += price;
        }

        int nights = stay.nights();
        List<Quote.Line> lines = new ArrayList<>();
        lines.add(new Quote.Line(stay.mode() == Stay.Mode.DAY ? "Day visit, " + rooms.size() + " room(s)"
                : (stay.mode() == Stay.Mode.WHOLE ? "Entire property" : rooms.size() + " room(s)") + " x " + nights + " night(s)", stayPrice));

        // Adults fill the included places first; everyone beyond that pays the extra-guest rate, night by night. A day visit counts once.
        List<Integer> places = switch (stay.mode()) {
            case WHOLE -> stay.checkIn().datesUntil(stay.checkOut()).map(d -> guestsOn(rates, d, p.baseGuests())).toList();
            case ROOMS -> Collections.nCopies(nights, rooms.stream().mapToInt(Property.Room::baseGuests).sum());
            case DAY -> List.of(p.dayGuests() * rooms.size());
        };
        int extraAdults = 0, extraChildren = 0, fuller = 0; // `fuller`: nights with extra guests
        long adultNights = 0, childNights = 0;
        for (int included : places) {
            int adults = Math.max(0, stay.adults() - included);
            int children = Math.max(0, stay.children() - Math.max(0, included - stay.adults()));
            extraAdults = Math.max(extraAdults, adults);
            extraChildren = Math.max(extraChildren, children);
            adultNights += adults;
            childNights += children;
            if (adults + children > 0) fuller++;
        }
        long subtotal = stayPrice;
        if (p.extraAdultPrice() == p.extraChildPrice()) {
            long amount = p.extraAdultPrice() * (adultNights + childNights);
            if (amount > 0) lines.add(new Quote.Line(extraLabel(extraAdults + extraChildren, "guest", adultNights + childNights, fuller, nights), amount));
            subtotal += amount;
        } else {
            long adults = p.extraAdultPrice() * adultNights, children = p.extraChildPrice() * childNights;
            if (adults > 0) lines.add(new Quote.Line(extraLabel(extraAdults, "adult", adultNights, fuller, nights), adults));
            if (children > 0) lines.add(new Quote.Line(extraLabel(extraChildren, "child", childNights, fuller, nights), children));
            subtotal += adults + children;
        }

        long addonTotal = 0;
        for (Stay.AddonChoice choice : stay.addons()) {
            Addon a = db.one(Addon.class, """
                    select id, name, price, charge_type from ecr.addons
                    where id = :id and property_id = :p and active""", "id", choice.id(), "p", p.id())
                    .orElseThrow(() -> invalid("ADDON_UNAVAILABLE", "One of the chosen extras is no longer offered"));
            long units = switch (a.chargeType) {
                case "PER_NIGHT" -> Math.max(1, nights); // a day visit counts once
                case "PER_GUEST" -> stay.guests();
                case "PER_GUEST_NIGHT" -> (long) stay.guests() * Math.max(1, nights);
                default -> 1;
            };
            long amount = a.price * units * choice.quantity();
            lines.add(new Quote.Line(a.name + (choice.quantity() > 1 ? " x " + choice.quantity() : ""), amount));
            addonTotal += amount;
        }

        // Offers never stack: the guest gets whichever single one saves the most.
        long discountTotal = 0;
        Discount best = bestDiscount(p, stay, subtotal, customerId);
        if (best != null) {
            discountTotal = best.on(subtotal);
            lines.add(new Quote.Line(best.name, -discountTotal));
        }
        if (stay.nonRefundable()) {
            if (p.nonRefundableDiscountPercent() == 0) throw invalid("NOT_OFFERED", "This property has no non-refundable rate");
            long off = percent(subtotal - discountTotal, BigDecimal.valueOf(p.nonRefundableDiscountPercent()));
            lines.add(new Quote.Line("Non-refundable rate", -off));
            discountTotal += off;
        }

        long beforeTax = subtotal + addonTotal - discountTotal;
        long tax = percent(beforeTax, p.taxPercent());
        if (tax > 0) lines.add(new Quote.Line("Taxes (" + p.taxPercent().stripTrailingZeros().toPlainString() + "%)", tax));
        long total = beforeTax + tax;
        // Rooms by the day can have a fixed advance each; everything else pays a part of the total
        long advance = stay.mode() == Stay.Mode.DAY && p.dayAdvance() != null
                ? Math.min(total, p.dayAdvance() * rooms.size()) : (total * p.advancePercent() + 99) / 100;
        // Razorpay cannot take less than one rupee
        if (total < 100) advance = total;
        else advance = Math.max(advance, 100);
        return new Quote(nights, nightly, lines, subtotal, addonTotal, discountTotal, tax, total, advance, p.securityDeposit(),
                best == null ? null : best.id, best == null ? null : best.name, stay.nonRefundable());
    }

    /** "3 extra guests x 2 nights"; without the nights for a day visit, or where the nights include different numbers of guests. */
    private static String extraLabel(int most, String who, long guestNights, int fuller, int nights) {
        String label = most + " extra " + (most == 1 ? who : who.equals("child") ? "children" : who + "s");
        if (nights == 0) return label;
        return guestNights == (long) most * fuller ? label + " x " + fuller + (fuller == 1 ? " night" : " nights") : "Up to " + label + ", night by night";
    }

    /** What each single night costs for the entire property, with tax, for the usual number of guests. */
    public Map<LocalDate, Long> wholeNights(Property p, LocalDate from, LocalDate to) {
        List<Rule> rules = rules(p, from, to.plusDays(1));
        Map<Integer, Property.NightRate> rates = rates(p);
        Map<LocalDate, Long> out = new HashMap<>();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            long price = wholeNight(p, ruleFor(rules, null, d), rates, d);
            out.put(d, price + percent(price, p.taxPercent()));
        }
        return out;
    }

    private List<Rule> rules(Property p, LocalDate in, LocalDate out) {
        return db.sql("""
                select room_id, name, start_date, end_date, weekday_price, weekend_price, min_nights from ecr.price_rules
                where property_id = :p and start_date < :out and end_date >= :in
                order by priority desc, start_date desc, id""", "p", p.id(), "in", in, "out", out)
                .query(Rule.class).list();
    }

    private Map<Integer, Property.NightRate> rates(Property p) {
        Map<Integer, Property.NightRate> rates = new HashMap<>();
        for (Property.NightRate r : db.fromJson(p.nightRates(), Property.NightRate[].class)) rates.put(r.night(), r);
        return rates;
    }

    /** A season beats the price of that night of the week, which beats the weekday and weekend price. */
    private static long wholeNight(Property p, Rule season, Map<Integer, Property.NightRate> rates, LocalDate d) {
        boolean weekend = p.isWeekend(d);
        Property.NightRate rate = rates.get(d.getDayOfWeek().getValue());
        return season != null ? (weekend ? season.weekendPrice : season.weekdayPrice)
                : rate != null && rate.price() != null ? rate.price() : (weekend ? p.weekendPrice() : p.weekdayPrice());
    }

    /** For a whole-property stay this is every room, because all of them become occupied. */
    public List<Property.Room> selectedRooms(Property p, Stay stay) {
        if (!p.status().equals("ACTIVE")) throw invalid("PROPERTY_UNAVAILABLE", "This property is not taking bookings right now");
        List<Property.Room> all = properties.rooms(p.id());
        if (stay.mode() == Stay.Mode.WHOLE) {
            if (!p.wholeBookingEnabled()) throw invalid("NOT_OFFERED", "This property is booked room by room");
            if (all.isEmpty()) throw invalid("PROPERTY_UNAVAILABLE", "This property is not taking bookings right now");
            return all;
        }
        if (stay.mode() == Stay.Mode.DAY) {
            if (p.dayPrice() == null) throw invalid("NOT_OFFERED", "This property has no day visits");
        } else if (!p.roomBookingEnabled()) throw invalid("NOT_OFFERED", "This property can only be booked as a whole");
        if (stay.roomIds().isEmpty()) throw invalid("NO_ROOMS", "Please choose at least one room");
        List<Property.Room> chosen = all.stream().filter(r -> stay.roomIds().contains(r.id())).toList();
        if (chosen.size() != stay.roomIds().size()) throw invalid("ROOM_UNAVAILABLE", "One of the chosen rooms is not available");
        return chosen;
    }

    private void validate(Property p, Stay stay, List<Property.Room> rooms, List<Rule> rules, Map<Integer, Property.NightRate> rates, boolean staff) {
        LocalDate today = p.today(clock);
        boolean day = stay.mode() == Stay.Mode.DAY;
        if (day && !stay.checkOut().equals(stay.checkIn())) throw invalid("INVALID_DATES", "A day visit is for one date");
        if (!day && !stay.checkOut().isAfter(stay.checkIn())) throw invalid("INVALID_DATES", "Check-out must be after check-in");
        if (stay.checkIn().isBefore(staff ? today.minusDays(7) : today)) throw invalid("PAST_DATE", "Check-in cannot be in the past");
        if (ChronoUnit.DAYS.between(today, stay.checkOut()) > MAX_DAYS_AHEAD) throw invalid("TOO_FAR_AHEAD", "Those dates are not open for booking yet");
        if (day && !staff && !LocalDateTime.now(clock.withZone(ZoneId.of(p.timezone()))).isBefore(stay.checkIn().atTime(p.dayUntil()))) {
            throw invalid("PAST_DATE", "Today's visiting hours are over. Please choose another date.");
        }
        if (!staff && !day) {
            int min = Math.max(p.minNights(), rules.stream()
                    .filter(r -> r.covers(stay.checkIn()) && (stay.mode() == Stay.Mode.WHOLE ? r.roomId == null : stay.roomIds().contains(r.roomId)))
                    .mapToInt(Rule::minNights).max().orElse(1));
            if (stay.nights() < min) throw invalid("MIN_STAY", "These dates need a stay of at least " + min + " nights");
            if (stay.nights() > p.maxNights()) throw invalid("MAX_STAY", "The longest stay here is " + p.maxNights() + " nights");
        }
        int capacity = switch (stay.mode()) {
            // The night with the fewest places decides
            case WHOLE -> stay.checkIn().datesUntil(stay.checkOut()).mapToInt(d -> Math.max(p.maxGuests(), guestsOn(rates, d, 0))).min().orElseThrow();
            case ROOMS -> rooms.stream().mapToInt(Property.Room::capacity).sum();
            case DAY -> rooms.stream().mapToInt(r -> Math.max(p.dayGuests(), r.capacity())).sum();
        };
        if (stay.guests() > capacity) {
            throw invalid("OVER_CAPACITY", "This choice fits up to " + capacity + " guests. For a larger group, please "
                    + (stay.mode() == Stay.Mode.WHOLE ? "" : "choose one more room or ") + "contact us.");
        }
    }

    private static int guestsOn(Map<Integer, Property.NightRate> rates, LocalDate night, int usual) {
        Property.NightRate r = rates.get(night.getDayOfWeek().getValue());
        return r == null || r.guests() == null ? usual : r.guests();
    }

    private Discount bestDiscount(Property p, Stay stay, long subtotal, UUID customerId) {
        LocalDate today = p.today(clock);
        List<Discount> usable = db.sql("""
                select id, name, code, type, value, max_discount from ecr.discounts d
                where active and (property_id is null or property_id = :p)
                  and (code is null or upper(code) = upper(:code::text))
                  and min_nights <= :nights and min_amount <= :amount
                  and (valid_from is null or valid_from <= :today) and (valid_until is null or valid_until >= :today)
                  and (stay_from is null or stay_from <= :in) and (stay_until is null or stay_until >= :last)
                  and (within_days is null or :in::date - :today::date <= within_days)
                  and (usage_limit is null or usage_limit > (select count(*) from ecr.bookings b
                       where b.discount_id = d.id and b.status not in ('CANCELLED','EXPIRED')))
                  and (per_customer_limit is null or :customer::uuid is null or per_customer_limit > (select count(*) from ecr.bookings b
                       where b.discount_id = d.id and b.customer_id = :customer and b.status not in ('CANCELLED','EXPIRED')))""",
                "p", p.id(), "code", stay.couponCode(), "nights", stay.nights(), "amount", subtotal, "today", today,
                "in", stay.checkIn(), "last", stay.checkOut().minusDays(1), "customer", customerId)
                .query(Discount.class).list();
        if (stay.couponCode() != null && usable.stream().noneMatch(d -> d.code != null)) {
            throw invalid("COUPON_INVALID", "This coupon is not valid for the chosen stay");
        }
        return usable.stream().max(Comparator.comparingLong((Discount d) -> d.on(subtotal))
                .thenComparing(d -> d.code != null).thenComparing(d -> d.id)).orElse(null);
    }

    private static Rule ruleFor(List<Rule> rules, UUID roomId, LocalDate d) {
        return rules.stream().filter(r -> Objects.equals(r.roomId, roomId) && r.covers(d)).findFirst().orElse(null);
    }

    static long percent(long amount, BigDecimal percent) {
        return BigDecimal.valueOf(amount).multiply(percent).divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP).longValueExact();
    }
}
