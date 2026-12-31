-- The owner can also hear about each online payment by normal SMS. It waits in the same list as the WhatsApp messages;
-- `words` then holds one entry, the whole text.
alter table ecr.whatsapp_outbox rename to owner_messages;
alter table ecr.owner_messages add column channel text not null default 'WHATSAPP' check (channel in ('WHATSAPP','SMS'));
