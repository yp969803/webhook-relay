# Architecture

## The pieces
```
+-----------+   webhook   +----------------------+        +-----------------+
| Shopify   | ----------> |  Vercel (serverless) | -----> | Riya's apps     |
| Stripe    |             |  receiver  /in/<tok> |  send  | (orders,        |
| GitHub    |             |  worker /api/worker  | <----- |  warehouse)     |
+-----------+             |  screens             |  reply +-----------------+
                          +----------------------+
                             |               ^
                 read, write |               | "something is due"
                             v               |
                          +----------------------+
                          |  Supabase            |
                          |  Postgres: data+queue|
                          |  timer (pg_cron)     |
                          +----------------------+
```

## Decision 1: save first, then reply
```
request -> check signature -> +-- one transaction -------+ -> reply 200
                              | 1 event                  |
                              | 1 delivery for EACH app  |
                              +--------------------------+
                              save fails -> error -> sender tries again
```
A 200 means "it is saved". Each app has its own delivery, so one can fail while another succeeds. A sender repeating itself is saved once, by the sender's own event ID.

## Decision 2: Postgres is also the queue
A separate queue would be one more service to run, and saving an event and queueing it could then disagree. Workers claim rows with `FOR UPDATE SKIP LOCKED` and a 30 second lease, so two never take the same delivery.

## Decision 3: a clock outside the app
Vercel only runs code when something calls it, and its free cron runs once a day.
```
new event ----------------------------> worker runs straight away
timer, every 10s, only if work is due -> POST /api/worker  (retries, probes, alerts)
timer, every minute --------------------> POST /api/worker  (heartbeat)
```
The timer only rings. All the logic is in the app. The cost: retries depend on Supabase, and short waits are rounded up to about 10 seconds. An always-running server would avoid this, but we would have to keep it up.

## Decision 4: stop hitting a broken app
```
            5 failures in a row
  WORKING ------------------------> DOWN: stop sending, open outage, one alert
     ^                                |
     |     one test delivery works    |  try ONE waiting event now and then
     +--------------------------------+  (about each minute)
     then send the rest, about 5 a second
```
One broken app never affects another: each has its own limit of 4 sends at once and a 10 second timeout.

## Decision 5: know when to give up
```
                  +-> 2xx ------------------------------> delivered
  send ----> reply+-> 5xx, timeout, 408/425/429 --retry-> time or tries used up --+
                  +-> other 4xx (refused) -----x3---------------------------------+-> needs you
```
A refusal says something is wrong with the request, so it does not count towards DOWN. "Needs you" is never resent automatically: the information may be old, so Riya decides. Retries run over 24 hours (90 seconds in the demo).

The deadline starts at the first try. Before, events queued behind a slow app used up their time without ever being sent. Only a down app's untried events expire from arrival.

## Decision 6: at least once, not exactly once
```
worker sends -> app does the work -> reply lost or worker dies -> lease ends -> sends again
```
The relay cannot know whether the app acted, so it sends again. Every copy carries the same `x-relay-event-id`; apps must skip IDs they have handled.

## Decision 7: signatures in both directions
```
sender --[sender's secret]--> relay --[x-relay-signature, app's secret]--> app
```
The second one does not expire, so a delayed Stripe event can still be verified.

## When the relay itself is down
It cannot receive. Stripe and Shopify retry; GitHub does not. Saved events are safe.
```
heartbeat older than 3 minutes on the next call
   -> record the gap -> show the window and what to check at each sender
```
This only works once we are back, so an outside monitor on `/api/health` is still needed. No uptime is promised on free hosting. The promise is that an event answered with 200 is saved.

## A problem found in production
100 events at once stalled: the database library pipelines queries, and Supabase's transaction pooler hung on that. Turning pipelining off fixed it (100 saved in about 5 seconds). The local tests could not show it, as they use a plain Postgres.

## Data model
`sources` 1-n `routes` n-1 `destinations` · `events` 1-n `deliveries` 1-n `attempts` · `incidents` group the deliveries held up by one outage · `alerts` is an outbox, saved with the change and sent afterwards.

## At 100 times the traffic
The database goes first: several writes per event, plus the worker's queries. Next: claim in batches, move jobs to a real queue, move old bodies to object storage, run long-lived workers, and keep counts instead of counting rows on each page.
