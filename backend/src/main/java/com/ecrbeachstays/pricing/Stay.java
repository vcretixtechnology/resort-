package com.ecrbeachstays.pricing;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

/** What the guest wants to book. */
public record Stay(@NotNull UUID propertyId,
                   @NotNull Mode mode,
                   @Size(max = 50) List<@NotNull UUID> roomIds,
                   @NotNull LocalDate checkIn,
                   @NotNull LocalDate checkOut,
                   @Min(1) @Max(200) int adults,
                   @Min(0) @Max(200) int children,
                   @Size(max = 30) List<@Valid @NotNull AddonChoice> addons,
                   @Size(max = 40) String couponCode,
                   boolean nonRefundable) {

    /** DAY is a visit without a night: rooms for some hours of one date, so check-in and check-out are the same date. */
    public enum Mode { WHOLE, ROOMS, DAY }

    public record AddonChoice(@NotNull UUID id, @Min(1) @Max(50) int quantity) {}

    public Stay {
        roomIds = roomIds == null ? List.of() : roomIds.stream().distinct().toList();
        addons = addons == null ? List.of() : List.copyOf(addons);
        couponCode = couponCode == null || couponCode.isBlank() ? null : couponCode.trim();
    }

    public int nights() {
        return (int) ChronoUnit.DAYS.between(checkIn, checkOut);
    }

    public int guests() {
        return adults + children;
    }
}
