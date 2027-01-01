-- The owner's rule of 2027-01-01: more guests than the price includes may come, each for Rs 500 a night, or for the day in a
-- couple room. Included stay 10 guests (15 on Saturday night in three villas) and 2 in a couple room. The most are 20 in an
-- entire villa and 4 in a couple room; the owner can change both in the admin panel.
update ecr.properties
set extra_adult_price = 50000, extra_child_price = 50000, max_guests = greatest(max_guests, 20)
where slug in ('chess-villa', 'anu-garden', 'white-villa', 'moon-view-resorts', 'sky-heaven', 'vnct-28', 'vnct-35');

update ecr.rooms r
set capacity = greatest(r.capacity, 4)
from ecr.properties p
where p.id = r.property_id and p.day_price is not null and p.slug in ('moon-view-resorts', 'sky-heaven', 'vnct-28', 'vnct-35');
