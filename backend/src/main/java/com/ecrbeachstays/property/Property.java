package com.ecrbeachstays.property;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

/** The property fields that booking and pricing rules depend on. */
public record Property(UUID id, String slug, String name, String status, boolean wholeBookingEnabled, boolean roomBookingEnabled,
                       String timezone, boolean sameDayTurnover, int maxGuests, int baseGuests,
                       long weekdayPrice, long weekendPrice, String weekendDays, long extraAdultPrice, long extraChildPrice,
                       int advancePercent, BigDecimal taxPercent, long securityDeposit, int nonRefundableDiscountPercent,
                       int minNights, int maxNights, String cancellationPolicy,
                       String nightRates, Long dayPrice, LocalTime dayFrom, LocalTime dayUntil, int dayGuests, Long dayAdvance) {

    public static final String COLUMNS = """
            id, slug, name, status, whole_booking_enabled, room_booking_enabled, timezone, same_day_turnover,
            max_guests, base_guests, weekday_price, weekend_price, array_to_string(weekend_days, ',') as weekend_days,
            extra_adult_price, extra_child_price, advance_percent, tax_percent, security_deposit,
            non_refundable_discount_percent, min_nights, max_nights, cancellation_policy::text as cancellation_policy,
            night_rates::text as night_rates, day_price, day_from, day_until, day_guests, day_advance""";

    public boolean isWeekend(LocalDate night) {
        return Stream.of(weekendDays.split(",")).anyMatch(d -> d.equals(String.valueOf(night.getDayOfWeek().getValue())));
    }

    public LocalDate today(java.time.Clock clock) {
        return LocalDate.now(clock.withZone(ZoneId.of(timezone)));
    }

    /** Last date (exclusive) that a stay blocks. Without same-day turnover, one extra night is kept for cleaning. */
    public LocalDate occupiedUntil(LocalDate checkOut) {
        return sameDayTurnover ? checkOut : checkOut.plusDays(1);
    }

    /** What one night of the week (1 = Monday) costs for the entire villa and how many guests it includes. Null: as on other nights. */
    public record NightRate(int night, Long price, Integer guests) {}

    public record Room(UUID id, String name, int capacity, int baseGuests, long weekdayPrice, long weekendPrice, String status) {
        public static final String COLUMNS = "id, name, capacity, base_guests, weekday_price, weekend_price, status";
        public boolean active() { return status.equals("ACTIVE"); }
    }

    public record WithRooms(Property property, List<Room> rooms) {}
}
