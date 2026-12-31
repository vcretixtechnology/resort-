-- What a guest pays in advance for one room by the day, in paise. Null: advance_percent of the total, as for the villa.
-- Razorpay cannot take less than one rupee.
alter table ecr.properties
  add column day_advance bigint check (day_advance >= 100);
