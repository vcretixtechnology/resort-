package com.ecrbeachstays.booking;

import com.ecrbeachstays.common.ApiException;
import com.ecrbeachstays.common.Db;
import com.ecrbeachstays.pricing.Stay;
import com.ecrbeachstays.property.Property;
import com.ecrbeachstays.property.PropertyStore;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Reads and writes room_occupancy, the single source of truth for what is free. */
@Service
public class AvailabilityService {
    public enum State { AVAILABLE, PARTIAL, BOOKED, HELD, BLOCKED }

    public record RoomState(UUID roomId, String room, State state, UUID bookingId, UUID blockId) {}

    /** `freeRoomIds` are free for the night that starts on the date, `dayRoomIds` for a day visit on the date. */
    public record Day(LocalDate date, State state, boolean past, boolean wholeAvailable, List<UUID> freeRoomIds, List<UUID> dayRoomIds,
                      List<RoomState> rooms) {}

    /** In halves of days, as ecr.halves() counts them: 2n is the morning of a date, 2n + 1 its evening. */
    record Taken(UUID roomId, int from, int until, UUID bookingId, UUID blockId, boolean held) {
        boolean meets(int start, int end) { return from < end && start < until; }
    }
    private static final LocalDate FIRST = LocalDate.of(2000, 1, 1);

    /** What a stay takes of its rooms, ready for ecr.halves(). */
    private record Span(LocalDate from, LocalDate until, String kind) {
        static Span of(Property p, Stay s) {
            return s.mode() == Stay.Mode.DAY ? new Span(s.checkIn(), s.checkIn().plusDays(1), "DAY")
                    : new Span(s.checkIn(), p.occupiedUntil(s.checkOut()), "STAY");
        }
    }

    private final Db db;
    private final PropertyStore properties;
    private final Clock clock;

    AvailabilityService(Db db, PropertyStore properties, Clock clock) {
        this.db = db;
        this.properties = properties;
        this.clock = clock;
    }

    /** Rooms that are free for the whole of this stay. */
    public Set<UUID> freeRooms(Property p, Stay stay) {
        Span span = Span.of(p, stay);
        return new HashSet<>(db.sql("""
                select r.id from ecr.rooms r where r.property_id = :p and r.status = 'ACTIVE' and not exists (
                  select 1 from ecr.room_occupancy o where o.room_id = r.id and o.active and o.halves && ecr.halves(:from, :until, :kind))""",
                "p", p.id(), "from", span.from, "until", span.until, "kind", span.kind).query(UUID.class).list());
    }

    public void requireFree(Property p, List<Property.Room> rooms, Stay stay) {
        Set<UUID> free = freeRooms(p, stay);
        if (!rooms.stream().allMatch(r -> free.contains(r.id()))) {
            throw ApiException.conflict("DATES_UNAVAILABLE", "Those dates are not available. Please choose other dates.");
        }
    }

    void occupy(UUID bookingId, Property p, List<Property.Room> rooms, Stay stay) {
        Span span = Span.of(p, stay);
        for (Property.Room r : rooms) {
            db.update("""
                    insert into ecr.room_occupancy (property_id, room_id, stay, kind, booking_id)
                    values (:p, :r, daterange(:from, :until), :kind, :b)""",
                    "p", p.id(), "r", r.id(), "from", span.from, "until", span.until, "kind", span.kind, "b", bookingId);
        }
    }

    void release(UUID bookingId) {
        db.update("update ecr.room_occupancy set active = false where booking_id = :b", "b", bookingId);
    }

    /** After a late payment: take the rooms back if nobody else has them. Caller must hold the property lock. */
    boolean reacquire(UUID bookingId) {
        boolean taken = db.exists("""
                select 1 from ecr.room_occupancy mine join ecr.room_occupancy other
                  on other.room_id = mine.room_id and other.active and other.halves && mine.halves and other.id <> mine.id
                where mine.booking_id = :b""", "b", bookingId);
        boolean roomsOpen = !db.exists("""
                select 1 from ecr.room_occupancy o join ecr.rooms r on r.id = o.room_id join ecr.properties p on p.id = r.property_id
                where o.booking_id = :b and (r.status <> 'ACTIVE' or p.status <> 'ACTIVE')""", "b", bookingId);
        if (taken || !roomsOpen) return false;
        return db.update("update ecr.room_occupancy set active = true where booking_id = :b", "b", bookingId) > 0;
    }

    /** Closes rooms (or, with no rooms given, the entire property) for maintenance or private use. */
    @Transactional
    public UUID block(UUID propertyId, List<UUID> roomIds, LocalDate from, LocalDate until, String reason, UUID staff) {
        if (!until.isAfter(from)) throw ApiException.invalid("INVALID_DATES", "The end date must be after the start date");
        Property p = properties.lock(propertyId);
        boolean whole = roomIds == null || roomIds.isEmpty();
        List<Property.Room> rooms = properties.rooms(p.id()).stream().filter(r -> whole || roomIds.contains(r.id())).toList();
        if (rooms.isEmpty() || !whole && rooms.size() != new HashSet<>(roomIds).size()) throw ApiException.notFound("Room");
        UUID id = db.sql("""
                insert into ecr.blocks (property_id, start_date, end_date, whole, reason, created_by)
                values (:p, :from, :until, :whole, :reason, :by) returning id""",
                "p", p.id(), "from", from, "until", until, "whole", whole, "reason", reason, "by", staff).query(UUID.class).single();
        for (Property.Room r : rooms) {
            db.update("insert into ecr.room_occupancy (property_id, room_id, stay, kind, block_id) values (:p, :r, daterange(:from, :until), 'CLOSED', :b)",
                    "p", p.id(), "r", r.id(), "from", from, "until", until, "b", id);
        }
        return id;
    }

    /** One entry per night, for date pickers and the admin calendar. */
    public List<Day> calendar(Property p, LocalDate from, LocalDate to) {
        if (to.isBefore(from) || ChronoUnit.DAYS.between(from, to) > 400) {
            throw ApiException.invalid("INVALID_DATES", "Please choose a range of up to 400 days");
        }
        List<Property.Room> rooms = properties.rooms(p.id());
        List<Taken> taken = db.sql("""
                select o.room_id, lower(o.halves) as "from", upper(o.halves) as until, o.booking_id, o.block_id,
                       coalesce(b.status = 'HELD', false) as held
                from ecr.room_occupancy o left join ecr.bookings b on b.id = o.booking_id
                where o.property_id = :p and o.active and o.halves && ecr.halves(:from, :after, 'DAY')""",
                "p", p.id(), "from", from, "after", to.plusDays(2)).query(Taken.class).list();
        LocalDate today = p.today(clock);
        List<Day> days = new ArrayList<>();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            int morning = 2 * (int) ChronoUnit.DAYS.between(FIRST, d);
            List<RoomState> states = rooms.stream().map(r -> {
                Taken t = taken.stream().filter(x -> x.roomId.equals(r.id()) && x.meets(morning + 1, morning + 3)).findFirst().orElse(null);
                State s = t == null ? (r.active() ? State.AVAILABLE : State.BLOCKED)
                        : t.blockId != null ? State.BLOCKED : t.held ? State.HELD : State.BOOKED;
                return new RoomState(r.id(), r.name(), s, t == null ? null : t.bookingId, t == null ? null : t.blockId);
            }).toList();
            List<UUID> free = p.status().equals("ACTIVE")
                    ? states.stream().filter(s -> s.state == State.AVAILABLE).map(RoomState::roomId).toList() : List.of();
            List<UUID> dayFree = p.status().equals("ACTIVE") && p.dayPrice() != null
                    ? rooms.stream().filter(r -> r.active() && taken.stream().noneMatch(x -> x.roomId.equals(r.id()) && x.meets(morning, morning + 2)))
                            .map(Property.Room::id).toList() : List.of();
            State overall;
            if (!p.status().equals("ACTIVE") || rooms.isEmpty()) overall = State.BLOCKED;
            else if (free.size() == rooms.size()) overall = State.AVAILABLE;
            else if (!free.isEmpty()) overall = State.PARTIAL;
            else if (states.stream().anyMatch(s -> s.state == State.HELD)) overall = State.HELD;
            else if (states.stream().anyMatch(s -> s.state == State.BOOKED)) overall = State.BOOKED;
            else overall = State.BLOCKED;
            days.add(new Day(d, overall, d.isBefore(today),
                    !rooms.isEmpty() && free.size() == rooms.size(), free, dayFree, states));
        }
        return days;
    }
}
