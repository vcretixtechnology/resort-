package com.ecrbeachstays.booking;

import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.common.Db;
import org.springframework.stereotype.Component;

import java.util.*;

/** Everything shown on a booking page. */
@Component
class BookingViews {
    private final Db db;

    BookingViews(Db db) {
        this.db = db;
    }

    Map<String, Object> full(UUID id) {
        Map<String, Object> b = db.row("""
                select b.*, p.check_in_time, p.check_out_time, p.day_from, p.day_until
                from ecr.booking_overview b join ecr.properties p on p.id = b.property_id where b.id = :id""", "id", id)
                .orElseThrow(() -> ApiException.notFound("Booking"));
        b.put("payments", db.rows("""
                select id, method, purpose, status, amount, razorpay_payment_id, external_reference, last_error, created_at, captured_at
                from ecr.payments where booking_id = :b order by created_at""", "b", id));
        b.put("refunds", db.rows("""
                select id, amount, status, reason, external_reference, razorpay_refund_id, last_error, created_at, processed_at
                from ecr.refunds where booking_id = :b order by created_at""", "b", id));
        return b;
    }
}
