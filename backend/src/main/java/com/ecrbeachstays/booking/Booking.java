package com.ecrbeachstays.booking;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

public record Booking(UUID id, String reference, UUID propertyId, String propertyName, UUID customerId, String guestName, String guestEmail,
                      String mode, LocalDate checkIn, LocalDate checkOut, int adults, int children, String status, Instant holdExpiresAt,
                      long total, long advanceDue, long paid, long refunded, long balance, boolean nonRefundable, String cancellationPolicy,
                      long securityDeposit) {
    static final String COLUMNS = """
            id, reference, property_id, property_name, customer_id, guest_name, guest_email, mode, check_in, check_out, adults, children,
            status, hold_expires_at, total, advance_due, paid, refunded, balance, non_refundable,
            cancellation_policy::text as cancellation_policy, security_deposit""";

    /** First date after the stay. A day visit ends on the date it starts. */
    LocalDate over() {
        return mode.equals("DAY") ? checkOut.plusDays(1) : checkOut;
    }

    public boolean is(String... statuses) {
        for (String s : statuses) if (s.equals(status)) return true;
        return false;
    }
}
