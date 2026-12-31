package com.ecrbeachstays.finance;

import com.ecrbeachstays.auth.Access;
import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.common.Db;
import com.ecrbeachstays.config.AppProperties;
import org.springframework.stereotype.Service;

import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Figures for the dashboard and reports. Booking counts and values use the day the booking was made;
 * cash figures use the day the money moved. Unpaid holds never count.
 */
@Service
class ReportService {
    private static final String REAL = " b.status not in ('HELD','EXPIRED') ";

    private final Db db;
    private final AppProperties app;
    private final Clock clock;

    ReportService(Db db, AppProperties app, Clock clock) {
        this.db = db;
        this.app = app;
        this.clock = clock;
    }

    record Filter(LocalDate from, LocalDate to, UUID propertyId, String scope) {
        Filter {
            if (to.isBefore(from) || ChronoUnit.DAYS.between(from, to) > 3700) throw ApiException.invalid("INVALID_DATES", "Please check the date range");
        }

        /** The equally long period just before this one. */
        Filter previous() {
            long days = ChronoUnit.DAYS.between(from, to) + 1;
            return new Filter(from.minusDays(days), from.minusDays(1), propertyId, scope);
        }
    }

    private static String property(String column) {
        return " and (:property::uuid is null or " + column + " = :property) and" + Access.scoped(column);
    }

    private static String on(String column) {
        return " (" + column + " at time zone :tz)::date between :from and :to ";
    }

    private List<Map<String, Object>> rows(Filter f, String sql, Object... more) {
        List<Object> params = new ArrayList<>(List.of("tz", app.timezone().getId(), "from", f.from, "to", f.to));
        params.addAll(Arrays.asList("property", f.propertyId, "scope", f.scope));
        params.addAll(Arrays.asList(more));
        return db.rows(sql, params.toArray());
    }

    Map<String, Object> dashboard(Filter f, String group) {
        if (!List.of("day", "week", "month", "year").contains(group)) throw ApiException.invalid("INVALID_GROUP", "Use day, week, month or year");
        LocalDate today = LocalDate.now(clock.withZone(app.timezone()));
        Map<String, Object> now = rows(f, """
                select (select count(*) from ecr.properties p where p.status <> 'ARCHIVED'""" + property("p.id") + """
                       ) as properties,
                       (select count(*) from ecr.enquiries e where e.status = 'NEW' and e.type <> 'QUERY'""" + property("e.property_id") + """
                       ) as new_requests,
                       (select count(*) from ecr.enquiries e where e.status = 'NEW' and e.type = 'QUERY'""" + property("e.property_id") + """
                       ) as new_queries,
                       count(*) filter (where b.status = 'CHECKED_IN' and b.check_out <= :today) as leaving_today,
                       count(*) filter (where (b.created_at at time zone :tz)::date = :today) as booked_today,
                       count(*) filter (where b.status = 'CONFIRMED' and b.check_in >= :today) as upcoming_check_ins,
                       count(*) filter (where b.status = 'CONFIRMED' and b.check_in = :today) as arriving_today,
                       count(*) filter (where b.status = 'CHECKED_IN') as in_house,
                       coalesce(sum(b.balance) filter (where b.status in ('CONFIRMED','CHECKED_IN','CHECKED_OUT')), 0)::bigint as pending_balance
                from ecr.booking_overview b where""" + REAL + property("b.property_id"), "today", today).getFirst();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("now", now);
        out.put("period", totals(f));
        out.put("previousPeriod", totals(f.previous()));
        out.put("trend", rows(f, """
                select s::date as start,
                  (select count(*) from ecr.bookings b where""" + REAL + "and date_trunc(:g, b.created_at at time zone :tz) = s and" + on("b.created_at") + property("b.property_id") + """
                  ) as bookings,
                  (select coalesce(sum(p.amount), 0)::bigint from ecr.payments p join ecr.bookings b on b.id = p.booking_id
                   where p.status = 'CAPTURED' and date_trunc(:g, p.captured_at at time zone :tz) = s and""" + on("p.captured_at") + property("b.property_id") + """
                  ) as received
                from generate_series(date_trunc(:g, :from::timestamp), :to::timestamp, ('1 ' || :g)::interval) s order by s""", "g", group));
        out.put("cashFlow", cashFlow(f));
        return out;
    }

    private Map<String, Object> totals(Filter f) {
        Map<String, Object> t = rows(f, """
                select count(*) as bookings, count(*) filter (where b.status = 'CANCELLED') as cancelled,
                       coalesce(sum(b.total) filter (where b.status <> 'CANCELLED'), 0)::bigint as booking_value,
                       coalesce(sum(b.discount_total) filter (where b.status <> 'CANCELLED'), 0)::bigint as discounts
                from ecr.bookings b where""" + REAL + "and" + on("b.created_at") + property("b.property_id")).getFirst();
        List<Map<String, Object>> cash = cashFlow(f);
        for (String key : List.of("received", "refunds", "expenses", "net")) {
            t.put(key, cash.stream().mapToLong(r -> (Long) r.get(key)).sum());
        }
        return t;
    }

    /** One row per property, plus general expenses that belong to none. Security deposits are not income and stay out. */
    List<Map<String, Object>> cashFlow(Filter f) {
        List<Map<String, Object>> rows = rows(f, """
                select p.id as property_id, p.name as property, x.*, x.online + x.offline as received,
                       x.online + x.offline - x.gateway_fees - x.refunds - x.expenses as net
                from ecr.properties p cross join lateral (select
                  (select coalesce(sum(y.amount) filter (where y.method = 'RAZORPAY'), 0)::bigint from ecr.payments y join ecr.bookings b on b.id = y.booking_id
                    where b.property_id = p.id and y.status = 'CAPTURED' and""" + on("y.captured_at") + """
                  ) as online,
                  (select coalesce(sum(y.amount) filter (where y.method <> 'RAZORPAY'), 0)::bigint from ecr.payments y join ecr.bookings b on b.id = y.booking_id
                    where b.property_id = p.id and y.status = 'CAPTURED' and""" + on("y.captured_at") + """
                  ) as offline,
                  (select coalesce(sum(y.gateway_fee), 0)::bigint from ecr.payments y join ecr.bookings b on b.id = y.booking_id
                    where b.property_id = p.id and y.status = 'CAPTURED' and""" + on("y.captured_at") + """
                  ) as gateway_fees,
                  (select coalesce(sum(r.amount), 0)::bigint from ecr.refunds r join ecr.bookings b on b.id = r.booking_id
                    where b.property_id = p.id and r.status = 'PROCESSED' and""" + on("r.processed_at") + """
                  ) as refunds,
                  (select coalesce(sum(e.amount), 0)::bigint from ecr.expenses e where e.property_id = p.id and e.spent_on between :from and :to) as expenses
                ) x where true""" + property("p.id") + "order by p.name");
        if (f.scope == null && f.propertyId == null) {
            long general = db.sql("select coalesce(sum(amount), 0)::bigint from ecr.expenses where property_id is null and spent_on between :from and :to",
                    "from", f.from, "to", f.to).query(Long.class).single();
            if (general > 0) {
                Map<String, Object> r = new LinkedHashMap<>();
                r.put("propertyId", null);
                r.put("property", "General expenses");
                for (String k : List.of("online", "offline", "gatewayFees", "refunds")) r.put(k, 0L);
                r.put("expenses", general);
                r.put("received", 0L);
                r.put("net", -general);
                rows.add(r);
            }
        }
        return rows;
    }

    Map<String, Object> performance(Filter f) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("properties", rows(f, """
                select p.id as property_id, p.name as property, x.rooms * (:to::date - :from::date + 1) as room_nights, x.sold,
                       round(100.0 * x.sold / nullif(x.rooms * (:to::date - :from::date + 1), 0), 1) as occupancy_percent, x.bookings, x.cancelled,
                       round(100.0 * x.cancelled / nullif(x.bookings, 0), 1) as cancellation_percent, x.value
                from ecr.properties p cross join lateral (select
                  (select count(*) from ecr.rooms r where r.property_id = p.id and r.status <> 'ARCHIVED') as rooms,
                  (select coalesce(sum(least(upper(o.stay), b.check_out, :to::date + 1) - greatest(lower(o.stay), :from::date)), 0)::bigint
                     from ecr.room_occupancy o join ecr.bookings b on b.id = o.booking_id
                    where o.property_id = p.id and o.active and b.status in ('CONFIRMED','CHECKED_IN','CHECKED_OUT')
                      and lower(o.stay) <= :to and least(upper(o.stay), b.check_out) > :from) as sold,
                  (select count(*) from ecr.bookings b where b.property_id = p.id and""" + REAL + "and" + on("b.created_at") + """
                  ) as bookings,
                  (select count(*) from ecr.bookings b where b.property_id = p.id and b.status = 'CANCELLED' and""" + on("b.created_at") + """
                  ) as cancelled,
                  (select coalesce(sum(b.total), 0)::bigint from ecr.bookings b where b.property_id = p.id and b.status <> 'CANCELLED' and""" + REAL + "and" + on("b.created_at") + """
                  ) as value
                ) x where p.status <> 'ARCHIVED'""" + property("p.id") + "order by x.value desc, p.name"));
        out.put("sources", rows(f, "select b.source, count(*) as bookings, coalesce(sum(b.total) filter (where b.status <> 'CANCELLED'), 0)::bigint as value from ecr.bookings b where"
                + REAL + "and" + on("b.created_at") + property("b.property_id") + "group by b.source order by value desc"));
        out.put("discounts", rows(f, """
                select coalesce(d.name, 'Other reductions') as name, d.code, count(*) as bookings, sum(b.discount_total)::bigint as given
                from ecr.bookings b left join ecr.discounts d on d.id = b.discount_id where b.discount_total > 0 and b.status <> 'CANCELLED' and"""
                + REAL + "and" + on("b.created_at") + property("b.property_id") + "group by d.id, d.name, d.code order by given desc"));
        out.put("customers", rows(f, """
                select count(*) filter (where not seen_before) as new_customers, count(*) filter (where seen_before) as returning_customers from (
                  select b.customer_id, exists(select 1 from ecr.bookings e where e.customer_id = b.customer_id
                      and e.status not in ('HELD','EXPIRED','CANCELLED') and (e.created_at at time zone :tz)::date < :from) as seen_before
                  from ecr.bookings b where b.customer_id is not null and""" + REAL + "and" + on("b.created_at") + property("b.property_id") + "group by b.customer_id) c").getFirst());
        out.put("expenses", rows(f, "select e.category, sum(e.amount)::bigint as amount from ecr.expenses e where e.spent_on between :from and :to and :tz <> ''"
                + property("e.property_id") + "group by e.category order by amount desc"));
        return out;
    }

    List<Map<String, Object>> bookings(Filter f) {
        return rows(f, """
                select reference, guest_name, property_name, check_in, check_out, status, source, total, discount_total, paid, refunded, balance, payment_status
                from ecr.booking_overview b where""" + REAL + "and" + on("b.created_at") + property("b.property_id") + "order by b.created_at");
    }
}
