-- Prices and guest limits for single nights of the week, and day visits: a room for some hours, without a night.

alter table ecr.properties
  -- For the entire villa: [{"night":6,"price":2000000,"guests":15}, ...], 1 = Monday ... 7 = Sunday.
  -- No price or no guests in an entry means "as on other nights".
  add column night_rates jsonb not null default '[]' check (jsonb_typeof(night_rates) = 'array'),
  add column day_price   bigint check (day_price >= 0),        -- per room; null = no day visits
  add column day_from    time not null default '09:00',
  add column day_until   time not null default '18:00',
  add column day_guests  int not null default 2 check (day_guests > 0), -- per room
  add constraint properties_day_hours_check check (day_until > day_from);

-- A day visit starts and ends on the same date
alter table ecr.bookings drop constraint bookings_mode_check, drop constraint bookings_check;
alter table ecr.bookings
  add constraint bookings_mode_check check (mode in ('WHOLE','ROOMS','DAY')),
  add constraint bookings_dates_check check (case when mode = 'DAY' then check_out = check_in else check_out > check_in end);

-- Every date has two halves, morning (2n) and evening (2n + 1). A stay takes the evening it arrives up to the morning it
-- leaves, so the next guests can arrive that evening. A day visit takes both halves of its date, so it fits neither before
-- an arrival nor after a departure. Closed dates (to_date is the first open one) leave the morning before them free.
create function ecr.halves(from_date date, to_date date, kind text) returns int4range
language sql immutable parallel safe set search_path = ''
as $$
  select pg_catalog.int4range((from_date - date '2000-01-01') * 2 + case when kind = 'DAY' then 0 else 1 end,
                              (to_date - date '2000-01-01') * 2 + case when kind = 'STAY' then 1 else 0 end)
$$;

alter table ecr.room_occupancy add column kind text not null default 'STAY' check (kind in ('STAY','DAY','CLOSED'));
update ecr.room_occupancy set kind = 'CLOSED' where block_id is not null;
alter table ecr.room_occupancy
  add column halves int4range not null generated always as (ecr.halves(lower(stay), upper(stay), kind)) stored;

-- The double-booking guard now compares halves of days instead of nights
set local search_path = ecr, public, extensions;
alter table ecr.room_occupancy drop constraint room_not_double_booked;
alter table ecr.room_occupancy
  add constraint room_not_double_booked exclude using gist (room_id with =, halves with &&) where (active);
