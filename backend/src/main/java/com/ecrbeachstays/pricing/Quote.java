package com.ecrbeachstays.pricing;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** A full price breakdown in paise. Saved with the booking so the agreed price never changes. */
public record Quote(int nights, List<Night> nightly, List<Line> lines,
                    long subtotal, long addonTotal, long discountTotal, long taxTotal, long total,
                    long advanceDue, long securityDeposit, UUID discountId, String discountName, boolean nonRefundable) {

    public record Night(LocalDate date, boolean weekend, String season, long price) {}

    public record Line(String label, long amount) {}
}
