package com.ecrbeachstays.payment;

import com.ecrbeachstays.booking.BookingService;
import com.ecrbeachstays.common.Db;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.UUID;
import java.util.concurrent.TimeUnit;

@Component
@ConditionalOnBooleanProperty("app.jobs-enabled")
class PaymentJobs {
    private static final Logger log = LoggerFactory.getLogger(PaymentJobs.class);
    private final Db db;
    private final PaymentService payments;
    private final RefundService refunds;
    private final BookingService bookings;

    PaymentJobs(Db db, PaymentService payments, RefundService refunds, BookingService bookings) {
        this.db = db;
        this.payments = payments;
        this.refunds = refunds;
        this.bookings = bookings;
    }

    @Scheduled(fixedDelay = 30, timeUnit = TimeUnit.SECONDS)
    void releaseExpiredHolds() {
        for (UUID id : db.sql("select id from ecr.bookings where status = 'HELD' and hold_expires_at < now()").query(UUID.class).list()) {
            safely(() -> payments.expire(bookings.get(id)));
        }
    }

    @Scheduled(fixedDelay = 5, timeUnit = TimeUnit.MINUTES)
    void retryRefunds() {
        safely(refunds::retryUnfinished);
    }

    /** Catches payments whose webhook never arrived. */
    @Scheduled(initialDelay = 5, fixedDelay = 60, timeUnit = TimeUnit.MINUTES)
    void findMissedPayments() {
        for (String order : payments.recentOpenOrders()) safely(() -> payments.checkOrder(order));
    }

    private static void safely(Runnable r) {
        try {
            r.run();
        } catch (RuntimeException e) {
            log.error("Background payment job failed", e);
        }
    }
}
