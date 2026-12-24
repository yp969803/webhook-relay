-- When did we last prove we were up, and when were we not?
create table heartbeat (
  id      boolean primary key default true check (id),  -- a single row
  seen_at timestamptz not null
);

create table gaps (
  id         serial primary key,
  started_at timestamptz not null,
  ended_at   timestamptz not null,
  checked_at timestamptz  -- set once a person has checked the senders
);
