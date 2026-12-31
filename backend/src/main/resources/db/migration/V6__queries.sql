-- Queries from the Contact page and the chat. They come with a phone number and are answered by WhatsApp or a call.
alter table ecr.enquiries add column phone text;
alter table ecr.enquiries alter column email drop not null;
alter table ecr.enquiries drop constraint enquiries_type_check;
alter table ecr.enquiries
  add constraint enquiries_type_check check (type in ('GENERAL','MODIFICATION','CANCELLATION','QUERY')),
  add constraint enquiries_reachable_check check (email is not null or phone is not null);
