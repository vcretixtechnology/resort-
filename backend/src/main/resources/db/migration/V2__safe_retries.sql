-- Lets the website repeat a request safely when the answer was lost or a button was pressed twice.

-- The browser gives each booking attempt its own id. The same guest sending the same id gets the same booking back.
alter table ecr.bookings add column request_id uuid;
create unique index bookings_request_key on ecr.bookings (customer_id, request_id) where request_id is not null;

-- One open Razorpay order per booking, purpose and amount, so two clicks can never create two payable orders.
create unique index payments_open_order_key on ecr.payments (booking_id, purpose, amount) where status = 'CREATED';
