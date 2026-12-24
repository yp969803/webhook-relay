# Architecture

## Path of an event
```
sender --POST /in/<token>--> receiver: find sender, check signature
                              one transaction: event + one delivery per app
                              reply 200 (only after commit)
                                   |
             database timer ---> worker: claim due deliveries (lease 30s)
                                   |        send, record the attempt
                                   v
                     delivered | retry later | needs you
                                   |
                  5 failures in a row: pause app, open outage, alert,
                  probe one delivery at a time, on success release the backlog slowly
```

## Data model
- `sources` 1—n `routes` n—1 `destinations`
- `events` 1—n `deliveries` (one per app) 1—n `attempts`
- `incidents` group the deliveries held up by one outage
- `alerts` is an outbox: saved in the same transaction as the change, sent afterwards

## Crash in the middle of a delivery
Claiming sets a lease and writes the attempt before sending. If the worker dies, the lease expires and another worker sends it again. A late result from the old worker is ignored.

## Can an app get an event twice?
Yes: after a crash, a lost reply or a manual resend. Every request carries the same `x-relay-event-id`; the app should record handled IDs and skip repeats. A sender repeating itself is saved once, by the sender's own event ID.

## One slow app
A retry deadline starts at an event's first try, so time spent queued behind a slow app never counts against it. Only a paused app's untried events expire from arrival. Each app has its own in-flight limit and timeout. The limit holds across workers because the app's row is locked while claiming. Requests are not awaited as a batch.

## At 100 times the traffic
The database goes first: several writes per event, plus the worker's queries. Next steps: batch the claim writes, move delivery jobs to a real queue, move old bodies to object storage, run workers as long-lived processes, and keep counts instead of counting rows on each page.

## Noticing our own downtime
The timer calls the worker every minute, and accepted webhooks count too. Each call refreshes one heartbeat row. If the row is more than 3 minutes old when the next call arrives, that window is recorded as a gap, alerted and shown with advice for each sender. This works without an outside service, but only after we are back, so an outside monitor is still needed to hear about it at the time.

## Staying up
No guarantee on free hosting. The promise is only that an event answered with 200 is saved. `/api/health` reports a missing database or stalled delivery to an outside monitor.
