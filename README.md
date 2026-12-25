# Relay

Receives webhooks for a small shop, saves each one, delivers it to one or more apps, and after an outage says what was affected.

## Live demo
https://webhook-relay-eight-mu.vercel.app (passcode: `mango-river`). All data there is made up.

Demo video: https://www.veed.io/view/50a66a1d-54ab-45bb-811c-888b9eb621df?panel=share

## Run locally
Needs Node 20.9+ and Docker.

```sh
npm install
docker run -d --name relay-pg -e POSTGRES_PASSWORD=relay -e POSTGRES_DB=relay -p 5439:5432 postgres:17-alpine
cp .env.example .env
npm run migrate          # tables and made-up demo senders and apps
npm run dev              # in one terminal
npm run ticker           # in another: the local stand-in for the database timer
npm test
```

## Deploy (Supabase and Vercel)
1. Create a Supabase project. Copy the **transaction pooler** connection string.
2. `DATABASE_URL=... npm run migrate`
3. Import the repo into Vercel and set the variables below.
4. In the Supabase SQL editor, run `scripts/timer.sql` with your app address and worker secret filled in.
5. Point an outside uptime monitor at `/api/health`.

## Environment variables
| Name | Needed | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection |
| `APP_URL` | yes | This app's public address |
| `WORKER_SECRET` | yes | Protects `/api/worker` |
| `DEMO_PASSCODE` | for a public demo | Protects the screens. Empty means open |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | for email alerts | Sending account |
| `NEXT_PUBLIC_TIME_ZONE` | no | Defaults to `Asia/Kolkata` |

## Try it
Playground: set a test app to **Fails**, send 100 events, watch **Today**. Set it back to **Succeeds**. The demo uses fast retries (about 90 seconds before an event "needs you").

## Known problems and limits
- While Relay itself is down it cannot accept events. Stripe and Shopify retry; GitHub does not.
- Delivery is at least once. Apps should ignore an `x-relay-event-id` they have handled.
- The sender's original headers are forwarded. Stripe's signature expires after 5 minutes, so apps should check `x-relay-signature` for delayed events.
- App addresses are checked for private networks before each request, but a DNS answer could change between the check and the call.
- No rate limit on the receiving address.
- Bodies over 256 KB are refused. "Resend all" handles 1,000 at a time.
- After Relay's own downtime, Today shows the window and what to check. It only notices silences over 3 minutes, needs the timer running, and a stopped timer looks the same as an outage. It cannot fetch the missed events.
- Not yet verified: the Supabase timer, the Vercel deployment, and real Slack or Gmail delivery.
- Working from `/mnt/c` in WSL: restart `npm run dev` after edits, file changes are not detected.
