-- The seven villas with the owner's prices, times, guest numbers and facilities of 2026-12-30, and the advance of
-- 2026-12-31: half of the price for an entire villa, Rs 500 for each room by the day.
-- Run once in the Supabase SQL editor after the backend has started (it creates the tables). Running it again changes
-- nothing. From then on the owner changes everything in the admin panel, not here.
--
-- Money is in paise (1000000 = Rs 10,000). Nights: 1 = Monday ... 7 = Sunday, named after the evening the guests arrive.
-- weekend_price counts for Saturday night only; night_rates holds the other special nights and Saturday's 15 guests.
insert into ecr.properties
  (slug, name, status, whole_booking_enabled, room_booking_enabled, check_in_time, check_out_time, max_guests, base_guests,
   weekday_price, weekend_price, weekend_days, night_rates, day_price, day_from, day_until, day_guests, advance_percent, day_advance, amenities)
values
  ('chess-villa', 'Chess Villa', 'ACTIVE', true, false, '14:00', '12:00', 10, 10,
   1000000, 2000000, '{6}', '[{"night":5,"price":1300000,"guests":null},{"night":6,"price":null,"guests":15}]', null, '09:00', '18:00', 2, 50, null,
   array['3 bedrooms', '4 beds', 'Pool for adults', 'Pool for children', 'Kitchen', 'Fridge', 'Dining area', 'Sofa', 'Fully air-conditioned',
         'Wi-Fi', 'Car parking', 'Speakers', 'Carrom', 'Badminton', 'Bat and ball', 'CCTV', 'Couples welcome', 'Families welcome', 'Bachelors welcome']),
  ('anu-garden', 'Anu Garden', 'ACTIVE', true, false, '14:00', '12:00', 10, 10,
   1000000, 2000000, '{6}', '[{"night":5,"price":1300000,"guests":null},{"night":6,"price":null,"guests":15}]', null, '09:00', '18:00', 2, 50, null,
   array['Cottage with 2 bedrooms', 'Villa with 2 bedrooms', '4 beds', 'Pool for adults', 'Pool for children', 'Kitchen', 'Fridge', 'Sofa',
         'Fully air-conditioned', 'Projector in the chilling area', 'TV', 'Wi-Fi', 'Car parking', 'Speakers', 'Volleyball court', 'Carrom', 'Badminton',
         'Bat and ball', 'CCTV', 'Couples welcome', 'Families welcome', 'Bachelors welcome']),
  ('white-villa', 'White Villa', 'ACTIVE', true, false, '14:00', '12:00', 10, 10,
   1000000, 2000000, '{6}', '[{"night":5,"price":1300000,"guests":null},{"night":6,"price":null,"guests":15}]', null, '09:00', '18:00', 2, 50, null,
   array['3 bedrooms', 'Pool for adults', 'Pool for children', 'Kitchen', 'Fridge', 'Sofa', 'Fully air-conditioned',
         'Projector in the chilling area', 'TV', 'Wi-Fi', 'Car parking', 'Speakers', 'Volleyball', 'Carrom', 'Badminton', 'Bat and ball', 'CCTV',
         'Couples welcome', 'Families welcome', 'Bachelors welcome']),
  ('moon-view-resorts', 'Moon View Resorts', 'ACTIVE', true, false, '14:00', '12:00', 10, 10,
   800000, 1000000, '{6}', '[]', 150000, '06:00', '22:00', 2, 50, 50000,
   array['3 bedrooms', 'Pool access', 'Kitchen', 'Washing machine', 'TV', 'Wi-Fi', 'Car parking', 'Speakers', 'Chess', 'Carrom', 'Badminton',
         'Bat and ball', 'Couples welcome', 'Families welcome', 'Bachelors welcome']),
  ('sky-heaven', 'Sky Heaven', 'ACTIVE', true, false, '14:00', '12:00', 10, 10,
   1000000, 1800000, '{6}', '[{"night":5,"price":1300000,"guests":null},{"night":7,"price":1300000,"guests":null}]', 200000, '09:00', '18:00', 2, 50, 50000,
   array['4 bedrooms', 'Pool access', 'Kitchen', 'Dining area', 'Air conditioning', 'Washing machine', 'TV', 'Wi-Fi', 'Car parking', 'Speakers', 'Chess',
         'Carrom', 'Badminton', 'Bat and ball', 'Couples welcome', 'Families welcome', 'Bachelors welcome']),
  ('vnct-28', 'VNCT Villa 28', 'ACTIVE', true, false, '14:00', '12:00', 10, 10,
   800000, 1000000, '{6}', '[]', 150000, '06:00', '22:00', 2, 50, 50000,
   array['3 bedrooms', 'Pool access', 'Kitchen', 'Washing machine', 'TV', 'Wi-Fi', 'Car parking', 'Speakers', 'Chess', 'Carrom', 'Badminton',
         'Bat and ball', 'Couples welcome', 'Families welcome', 'Bachelors welcome']),
  ('vnct-35', 'Row Villa 35', 'ACTIVE', true, false, '14:00', '12:00', 10, 10,
   800000, 1000000, '{6}', '[]', 150000, '06:00', '22:00', 2, 50, 50000,
   array['3 bedrooms', 'Pool access', 'Kitchen', 'Washing machine', 'TV', 'Wi-Fi', 'Car parking', 'Speakers', 'Chess', 'Carrom', 'Badminton',
         'Bat and ball', 'Couples welcome', 'Families welcome', 'Bachelors welcome'])
on conflict (slug) do nothing;

-- Single rooms are not sold by the night. They carry the price of the whole villa, so that switching that on by mistake
-- in the admin panel can never sell a room for nothing.
insert into ecr.rooms (property_id, name, capacity, base_guests, weekday_price, weekend_price, sort_order)
select p.id, 'Bedroom ' || n, 2, 2, p.weekday_price, p.weekend_price, n
from ecr.properties p
join (values ('chess-villa', 3), ('anu-garden', 4), ('white-villa', 3), ('moon-view-resorts', 3), ('sky-heaven', 4), ('vnct-28', 3), ('vnct-35', 3))
  as house (slug, rooms) on house.slug = p.slug
cross join lateral generate_series(1, house.rooms) as n
where not exists (select 1 from ecr.rooms r where r.property_id = p.id);
