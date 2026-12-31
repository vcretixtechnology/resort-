-- ECR Beach Stays schema. All money is stored in paise (1 rupee = 100 paise).
-- Lives in its own "ecr" schema so Supabase's public REST API never exposes it.
create schema if not exists ecr;
-- Supabase may already have btree_gist in its "extensions" schema, so look there too.
set local search_path = ecr, public, extensions;
create extension if not exists btree_gist;

-- ---------- People ----------
create table ecr.profiles (
  id                  uuid primary key,              -- same id as Supabase auth.users
  email               text not null,
  full_name           text not null default '',
  phone               text,                          -- optional, never used for login
  role                text not null default 'CUSTOMER'
                      check (role in ('CUSTOMER','RECEPTIONIST','MANAGER','ACCOUNTANT','OWNER')),
  can_edit_prices     boolean not null default false, -- optional extra for managers
  can_approve_refunds boolean not null default false, -- optional extra for managers
  active              boolean not null default true,
  created_at          timestamptz not null default now()
);
create index on ecr.profiles (lower(email));

-- ---------- Catalogue ----------
create table ecr.properties (
  id                      uuid primary key default gen_random_uuid(),
  slug                    text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name                    text not null,
  description             text not null default '',
  address                 text not null default '',
  city                    text not null default '',
  latitude                double precision,
  longitude               double precision,
  amenities               text[] not null default '{}',
  house_rules             text not null default '',
  status                  text not null default 'DISABLED' check (status in ('ACTIVE','DISABLED','ARCHIVED')),
  whole_booking_enabled   boolean not null default true,
  room_booking_enabled    boolean not null default true,
  timezone                text not null default 'Asia/Kolkata',
  check_in_time           time not null default '14:00',
  check_out_time          time not null default '11:00',
  same_day_turnover       boolean not null default true,
  -- whole-property pricing
  max_guests              int not null check (max_guests > 0),
  base_guests             int not null check (base_guests > 0),
  weekday_price           bigint not null check (weekday_price >= 0),
  weekend_price           bigint not null check (weekend_price >= 0),
  -- shared pricing rules
  weekend_days            int[] not null default '{5,6}', -- ISO nights: 5 = Friday, 6 = Saturday
  extra_adult_price       bigint not null default 0 check (extra_adult_price >= 0),
  extra_child_price       bigint not null default 0 check (extra_child_price >= 0),
  advance_percent         int not null default 100 check (advance_percent between 1 and 100),
  tax_percent             numeric(5,2) not null default 0 check (tax_percent between 0 and 100),
  security_deposit        bigint not null default 0 check (security_deposit >= 0),
  non_refundable_discount_percent int not null default 0 check (non_refundable_discount_percent between 0 and 90),
  min_nights              int not null default 1 check (min_nights >= 1),
  max_nights              int not null default 30,
  -- [{"daysBefore":7,"refundPercent":100}, ...] - the largest daysBefore that still applies wins
  cancellation_policy     jsonb not null default '[]',
  created_at              timestamptz not null default now(),
  check (max_nights >= min_nights),
  check (base_guests <= max_guests)
);

create table ecr.rooms (
  id                  uuid primary key default gen_random_uuid(),
  property_id         uuid not null references ecr.properties,
  name                text not null,
  description         text not null default '',
  amenities           text[] not null default '{}',
  capacity            int not null check (capacity > 0),
  base_guests         int not null check (base_guests > 0),
  weekday_price       bigint not null check (weekday_price >= 0),
  weekend_price       bigint not null check (weekend_price >= 0),
  status              text not null default 'ACTIVE' check (status in ('ACTIVE','DISABLED','ARCHIVED')),
  housekeeping_status text not null default 'AVAILABLE'
                      check (housekeeping_status in ('AVAILABLE','OCCUPIED','CLEANING','MAINTENANCE')),
  sort_order          int not null default 0,
  check (base_guests <= capacity)
);
create index on ecr.rooms (property_id);

create table ecr.staff_properties (
  user_id     uuid not null references ecr.profiles on delete cascade,
  property_id uuid not null references ecr.properties on delete cascade,
  primary key (user_id, property_id)
);

create table ecr.media (
  id           uuid primary key default gen_random_uuid(),
  property_id  uuid not null references ecr.properties,
  room_id      uuid references ecr.rooms,
  kind         text not null check (kind in ('IMAGE','VIDEO')),
  storage_key  text not null unique,
  alt_text     text not null default '',
  category     text not null default '',
  sort_order   int not null default 0,
  created_at   timestamptz not null default now()
);
create index on ecr.media (property_id, sort_order);

-- Seasonal / festival prices. room_id null = whole-property price.
create table ecr.price_rules (
  id            uuid primary key default gen_random_uuid(),
  property_id   uuid not null references ecr.properties,
  room_id       uuid references ecr.rooms,
  name          text not null,
  start_date    date not null,
  end_date      date not null,                       -- inclusive
  weekday_price bigint not null check (weekday_price >= 0),
  weekend_price bigint not null check (weekend_price >= 0),
  min_nights    int not null default 1 check (min_nights >= 1),
  priority      int not null default 0,
  check (end_date >= start_date)
);
create index on ecr.price_rules (property_id, start_date);

create table ecr.addons (
  id           uuid primary key default gen_random_uuid(),
  property_id  uuid not null references ecr.properties,
  name         text not null,
  description  text not null default '',
  price        bigint not null check (price >= 0),
  charge_type  text not null check (charge_type in ('PER_STAY','PER_NIGHT','PER_GUEST','PER_GUEST_NIGHT')),
  active       boolean not null default true
);
create index on ecr.addons (property_id);

create table ecr.discounts (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  code               text,                           -- null = automatic offer
  property_id        uuid references ecr.properties, -- null = all properties
  type               text not null check (type in ('PERCENT','FIXED')),
  value              bigint not null check (value > 0), -- percent, or paise
  max_discount       bigint check (max_discount > 0),
  min_nights         int not null default 1,
  min_amount         bigint not null default 0,
  valid_from         date,                           -- when the booking is made
  valid_until        date,
  stay_from          date,                           -- when the guest stays
  stay_until         date,
  within_days        int,                            -- last-minute: check-in at most N days away
  usage_limit        int,
  per_customer_limit int,
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  check (type <> 'PERCENT' or value <= 100)
);
create unique index discounts_code_key on ecr.discounts (upper(code)) where code is not null;

-- ---------- Bookings ----------
create sequence ecr.booking_ref_seq start 1001;

create table ecr.bookings (
  id                  uuid primary key default gen_random_uuid(),
  reference           text not null unique default ('ECR' || nextval('ecr.booking_ref_seq')),
  property_id         uuid not null references ecr.properties,
  customer_id         uuid references ecr.profiles,
  guest_name          text not null,
  guest_email         text,
  guest_phone         text,
  mode                text not null check (mode in ('WHOLE','ROOMS')),
  check_in            date not null,
  check_out           date not null,
  adults              int not null check (adults >= 1),
  children            int not null default 0 check (children >= 0),
  status              text not null check (status in
                      ('HELD','CONFIRMED','CHECKED_IN','CHECKED_OUT','CANCELLED','EXPIRED','NO_SHOW')),
  source              text not null default 'WEBSITE' check (source in ('WEBSITE','WALK_IN','PHONE','EXTERNAL')),
  hold_expires_at     timestamptz,
  -- Price agreed at booking time. Later price edits never touch these.
  subtotal            bigint not null,
  addon_total         bigint not null default 0,
  discount_total      bigint not null default 0,
  tax_total           bigint not null default 0,
  total               bigint not null check (total >= 0),
  advance_due         bigint not null,
  security_deposit    bigint not null default 0,
  discount_id         uuid references ecr.discounts,
  non_refundable      boolean not null default false,
  price_breakdown     jsonb not null,
  cancellation_policy jsonb not null default '[]',
  special_requests    text not null default '',
  voucher_token       uuid not null unique default gen_random_uuid(),
  cancel_reason       text,
  cancelled_at        timestamptz,
  checked_in_at       timestamptz,
  checked_out_at      timestamptz,
  created_by          uuid references ecr.profiles,
  created_at          timestamptz not null default now(),
  check (check_out > check_in)
);
create index on ecr.bookings (customer_id);
create index on ecr.bookings (property_id, check_in);
create index on ecr.bookings (created_at);
create index on ecr.bookings (hold_expires_at) where status = 'HELD';

create table ecr.blocks (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid not null references ecr.properties,
  start_date  date not null,
  end_date    date not null,                         -- first day available again
  whole       boolean not null,                      -- the entire property, including rooms added later
  reason      text not null default '',
  created_by  uuid references ecr.profiles,
  created_at  timestamptz not null default now(),
  check (end_date > start_date)
);

-- The double-booking guard. Every booking or block takes one row PER ROOM (a whole-property
-- booking takes all of them), and Postgres itself refuses two active rows that overlap.
create table ecr.room_occupancy (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid not null references ecr.properties,
  room_id     uuid not null references ecr.rooms,
  stay        daterange not null check (not isempty(stay)),
  booking_id  uuid references ecr.bookings,
  block_id    uuid references ecr.blocks on delete cascade,
  active      boolean not null default true,
  check (num_nonnulls(booking_id, block_id) = 1),
  constraint room_not_double_booked exclude using gist (room_id with =, stay with &&) where (active)
);
create index on ecr.room_occupancy (booking_id);
create index on ecr.room_occupancy using gist (property_id, stay) where (active);

-- ---------- Money ----------
create table ecr.payments (
  id                  uuid primary key default gen_random_uuid(),
  booking_id          uuid not null references ecr.bookings,
  method              text not null check (method in ('RAZORPAY','CASH','UPI','BANK_TRANSFER')),
  purpose             text not null check (purpose in ('ADVANCE','FULL','BALANCE')),
  status              text not null check (status in ('CREATED','CAPTURED')),
  amount              bigint not null check (amount > 0),
  razorpay_order_id   text unique,
  razorpay_payment_id text unique,
  gateway_fee         bigint not null default 0,     -- includes GST on the fee
  settlement_id       text,
  settled_at          timestamptz,
  external_reference  text,
  last_error          text,
  recorded_by         uuid references ecr.profiles,
  created_at          timestamptz not null default now(),
  captured_at         timestamptz
);
create index on ecr.payments (booking_id);
create index on ecr.payments (captured_at);

create table ecr.refunds (
  id                 uuid primary key default gen_random_uuid(),
  booking_id         uuid not null references ecr.bookings,
  payment_id         uuid not null references ecr.payments,
  amount             bigint not null check (amount > 0),
  status             text not null check (status in ('REQUESTED','PROCESSING','PROCESSED','FAILED','REJECTED')),
  reason             text not null default '',
  goodwill           boolean not null default false, -- money back on a stay that still stands: lowers what is owed
  razorpay_refund_id text unique,
  attempt            int not null default 1,         -- goes up when the owner retries a failed refund
  external_reference text,
  requested_by       uuid references ecr.profiles,
  decided_by         uuid references ecr.profiles,
  last_error         text,
  created_at         timestamptz not null default now(),
  processed_at       timestamptz
);
create index on ecr.refunds (booking_id);

create table ecr.security_deposits (
  booking_id  uuid primary key references ecr.bookings,
  collected   bigint not null check (collected >= 0),
  deducted    bigint not null default 0 check (deducted >= 0),
  reason      text not null default '',
  status      text not null default 'HELD' check (status in ('HELD','RETURNED')),
  updated_by  uuid references ecr.profiles,
  updated_at  timestamptz not null default now(),
  check (deducted <= collected)
);

create table ecr.expenses (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid references ecr.properties,        -- null = general business expense
  category    text not null check (category in ('MAINTENANCE','ELECTRICITY','STAFF','CLEANING','SUPPLIES','MARKETING','OTHER')),
  amount      bigint not null check (amount > 0),
  spent_on    date not null,
  note        text not null default '',
  created_by  uuid references ecr.profiles,
  created_at  timestamptz not null default now()
);
create index on ecr.expenses (spent_on);

-- Paid / balance / payment status are always calculated, so they cannot drift from the ledger.
create view ecr.booking_overview as
select b.*, p.name as property_name, p.slug as property_slug,
       m.paid, m.refunded,
       case when b.status in ('CANCELLED','EXPIRED') then 0
            else greatest(b.total - m.goodwill - m.paid + m.refunded, 0) end as balance,
       case when m.paid = 0 then 'PENDING'
            when m.refunded >= m.paid then 'REFUNDED'
            when m.refunded > 0 and b.status in ('CANCELLED','EXPIRED') then 'PARTIALLY_REFUNDED'
            when m.paid - m.refunded >= b.total - m.goodwill then 'PAID'
            else 'ADVANCE' end as payment_status,
       (select coalesce(array_agg(r.name order by r.sort_order, r.name), '{}')
          from ecr.room_occupancy o join ecr.rooms r on r.id = o.room_id
         where o.booking_id = b.id) as room_names
from ecr.bookings b
join ecr.properties p on p.id = b.property_id
cross join lateral (
  select coalesce((select sum(amount) from ecr.payments where booking_id = b.id and status = 'CAPTURED'), 0)::bigint as paid,
         coalesce((select sum(amount) from ecr.refunds where booking_id = b.id and status = 'PROCESSED'), 0)::bigint as refunded,
         coalesce((select sum(amount) from ecr.refunds where booking_id = b.id and status = 'PROCESSED' and goodwill), 0)::bigint as goodwill
) m;

-- ---------- Customers talking to us ----------
create table ecr.enquiries (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid references ecr.properties,
  booking_id  uuid references ecr.bookings,
  customer_id uuid references ecr.profiles,
  type        text not null default 'GENERAL' check (type in ('GENERAL','MODIFICATION','CANCELLATION')),
  name        text not null,
  email       text not null,
  subject     text not null,
  status      text not null default 'NEW' check (status in ('NEW','IN_PROGRESS','RESOLVED')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table ecr.enquiry_messages (
  id         uuid primary key default gen_random_uuid(),
  enquiry_id uuid not null references ecr.enquiries on delete cascade,
  from_staff boolean not null,
  author_id  uuid references ecr.profiles,
  body       text not null,
  created_at timestamptz not null default now()
);
create index on ecr.enquiry_messages (enquiry_id);

create table ecr.reviews (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null unique references ecr.bookings, -- one review per completed stay
  property_id uuid not null references ecr.properties,
  customer_id uuid not null references ecr.profiles,
  rating      int not null check (rating between 1 and 5),
  comment     text not null default '',
  reply       text,
  visible     boolean not null default true,
  created_at  timestamptz not null default now()
);
create index on ecr.reviews (property_id);

create table ecr.wishlist (
  customer_id uuid not null references ecr.profiles on delete cascade,
  property_id uuid not null references ecr.properties on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (customer_id, property_id)
);

-- ---------- System ----------
create table ecr.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references ecr.profiles on delete cascade,
  type       text not null,
  title      text not null,
  body       text not null default '',
  booking_id uuid references ecr.bookings,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index on ecr.notifications (user_id, created_at desc);

-- Emails are saved with the business change, then sent by a background job with retries.
create table ecr.email_outbox (
  id              uuid primary key default gen_random_uuid(),
  recipient       text not null,
  subject         text not null,
  html            text not null,
  dedupe_key      text unique,
  status          text not null default 'PENDING' check (status in ('PENDING','SENT','FAILED')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error      text,
  created_at      timestamptz not null default now()
);
create index on ecr.email_outbox (next_attempt_at) where status = 'PENDING';

create table ecr.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  action      text not null,
  entity      text not null,
  entity_id   text,
  property_id uuid,
  details     jsonb,
  created_at  timestamptz not null default now()
);
create index on ecr.audit_log (created_at desc);

create table ecr.site_content (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- Second lock on the door: with RLS on and no policies, Supabase's anon/authenticated
-- keys can read nothing even if this schema is ever exposed. The backend owns the tables.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'ecr' and tablename <> 'flyway_schema_history' loop
    execute format('alter table ecr.%I enable row level security', t);
  end loop;
end $$;
