create table sources (
  id             serial primary key,
  name           text not null,
  kind           text not null check (kind in ('shopify','stripe','github','razorpay','courier','generic')),
  token          text not null unique,
  signing_secret text,
  created_at     timestamptz not null default now()
);

create table destinations (
  id                   serial primary key,
  name                 text not null,
  url                  text not null,
  timeout_ms           int not null default 10000 check (timeout_ms between 500 and 15000),
  max_in_flight        int not null default 4 check (max_in_flight between 1 and 20),
  replay_per_second    int not null default 5 check (replay_per_second between 1 and 50),
  probe_every_seconds  int not null default 60,
  signing_secret       text not null,
  state                text not null default 'healthy' check (state in ('healthy','paused')),
  consecutive_failures int not null default 0,
  first_failure_at     timestamptz,
  next_probe_at        timestamptz,
  created_at           timestamptz not null default now()
);

create table routes (
  id             serial primary key,
  source_id      int not null references sources on delete cascade,
  destination_id int not null references destinations on delete cascade,
  event_type     text,
  retry_preset   text not null default 'standard' check (retry_preset in ('standard','fast')),
  unique (source_id, destination_id)
);

create table events (
  id           bigserial primary key,
  source_id    int not null references sources on delete cascade,
  external_id  text,
  event_type   text not null,
  amount_minor bigint,
  currency     text,
  headers      jsonb not null,
  body         text not null,
  received_at  timestamptz not null default now(),
  -- A sender that repeats itself is saved once. NULL ids never collide.
  unique (source_id, external_id)
);
create index events_received on events (received_at desc);

create table incidents (
  id             serial primary key,
  destination_id int not null references destinations on delete cascade,
  started_at     timestamptz not null,
  ended_at       timestamptz,
  last_error     text
);
create unique index one_open_incident on incidents (destination_id) where ended_at is null;

create table deliveries (
  id               bigserial primary key,
  event_id         bigint not null references events on delete cascade,
  destination_id   int not null references destinations on delete cascade,
  incident_id      int references incidents on delete set null,
  status           text not null default 'waiting'
                   check (status in ('waiting','sending','delivered','needs_you')),
  retry_preset     text not null default 'standard',
  attempt_count    int not null default 0,
  retry_base       int not null default 0,  -- attempt_count at the last manual resend
  next_attempt_at  timestamptz not null default now(),
  give_up_at       timestamptz not null,
  lease_until      timestamptz,
  priority         smallint not null default 0,  -- 0 new events, 1 resends and backlog
  last_status_code int,
  last_error       text,
  delivered_at     timestamptz,
  created_at       timestamptz not null default now(),
  unique (event_id, destination_id)
);
create index deliveries_open on deliveries (destination_id, priority, next_attempt_at)
  where status in ('waiting','sending');
create index deliveries_needs_you on deliveries (destination_id) where status = 'needs_you';
create index deliveries_incident on deliveries (incident_id);

create table attempts (
  id            bigserial primary key,
  delivery_id   bigint not null references deliveries on delete cascade,
  number        int not null,
  started_at    timestamptz not null default now(),
  duration_ms   int,
  status_code   int,
  response_body text,
  error         text
);
create index attempts_delivery on attempts (delivery_id, number);

create table alerts (
  id              bigserial primary key,
  channel         text not null check (channel in ('app','slack','email')),
  kind            text not null,
  incident_id     int references incidents on delete set null,
  dedupe_key      text not null,
  subject         text not null,
  message         text not null,
  status          text not null default 'waiting' check (status in ('waiting','sent','failed')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  error           text,
  created_at      timestamptz not null default now(),
  unique (dedupe_key, channel)
);

create table settings (
  key   text primary key,
  value text not null
);

create table rejections (
  id        bigserial primary key,
  source_id int not null references sources on delete cascade,
  reason    text not null,
  at        timestamptz not null default now()
);

create table sim_apps (
  slug text primary key,
  mode text not null default 'ok' check (mode in ('ok','fail','slow'))
);
