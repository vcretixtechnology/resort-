-- WhatsApp messages to the owner, one for each online payment. Written with the payment and sent afterwards, like the emails.
-- `words` are the values of the approved template, in order.
create table ecr.whatsapp_outbox (
  id              uuid primary key default gen_random_uuid(),
  recipient       text not null,
  words           jsonb not null,
  dedupe_key      text not null unique,
  status          text not null default 'PENDING' check (status in ('PENDING','SENT','FAILED')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error      text,
  created_at      timestamptz not null default now()
);
create index on ecr.whatsapp_outbox (next_attempt_at) where status = 'PENDING';
alter table ecr.whatsapp_outbox enable row level security;
