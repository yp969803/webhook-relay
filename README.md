# Relay

Receives webhooks for a small shop, saves each one, delivers it to one or more apps, and after an outage says what was affected.

## Live demo
https://webhook-relay-eight-mu.vercel.app (passcode: `mango-river`). All data there is made up.

Demo video: https://www.veed.io/view/50a66a1d-54ab-45bb-811c-888b9eb621df?panel=share

More: [PRODUCT.md](PRODUCT.md) (why), [ARCHITECTURE.md](ARCHITECTURE.md) (how), [ai/](ai/) (AI sessions and prompts).

## Try it
1. **Playground:** set the Orders app to **Fails** and send 10 events.
2. **Today:** the Orders app shows **Down**; the Warehouse app keeps receiving.
3. Set it back to **Succeeds** within about a minute. The waiting events are sent by themselves, and the outage report appears.

The demo apps use fast retries: after about 90 seconds an event shows **Need you** and has to be resent by hand.

## Connecting your app
Check `x-relay-signature`, not the sender's signature: it is an HMAC-SHA256 of the raw body, in hex, made with your app's secret (both the secret and a Node.js example are on **Setup**). It does not expire, so delayed events still pass, while a check such as Stripe's rejects anything older than 5 minutes. The sender's original headers are still forwarded.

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
1. Create a Supabase project. Under **Connect**, copy the **transaction pooler** string (port 6543), not the direct one. In the password, write special characters in URL form (`#` is `%23`).
2. `DATABASE_URL=... npm run migrate`
3. Import the repo into Vercel, set the variables below and deploy.
4. Set `APP_URL` to the address Vercel gives you, then **redeploy**.
5. In the Supabase SQL editor, run `scripts/timer.sql`, replacing `YOUR-APP` and `YOUR-WORKER-SECRET` (twice each). Do not save them into the file.
6. Check the timer after a minute: `select status_code from net._http_response order by created desc limit 1;` should give `200`. `401` means the two secrets differ.
7. Put the functions in the region nearest the database (Vercel: Settings, Functions).
8. Point an outside uptime monitor at `/api/health`.

## Environment variables
| Name | Needed | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection |
| `APP_URL` | yes | This app's public address |
| `WORKER_SECRET` | yes | Protects `/api/worker` |
| `DEMO_PASSCODE` | for a public demo | Protects the screens. Empty means open |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | for email alerts | Sending account |
| `NEXT_PUBLIC_TIME_ZONE` | no | Defaults to `Asia/Kolkata` |

## Known problems and limits
- While Relay itself is down it cannot accept events. Stripe and Shopify retry; GitHub does not.
- Delivery is at least once. Apps should ignore an `x-relay-event-id` they have handled.
- Senders and apps can be added but not edited or deleted from the screens. Rules can be removed.
- A sender added without a signing secret accepts anything sent to its address.
- App addresses are checked for private networks before each request, but a DNS answer could change between the check and the call.
- No rate limit on the receiving address.
- Bodies over 256 KB are refused. "Resend all" handles 1,000 at a time.
- After Relay's own downtime, Today shows the window and what to check. It only notices silences over 3 minutes, needs the timer running, and a stopped timer looks the same as an outage. It cannot fetch the missed events.
- On the live demo, the app runs in the US and the database in Ireland, so screens are slower than they need to be.
- Not yet verified: real Slack or email alerts, keyboard-only use, and killing the app in the middle of a delivery (only the expiry of its lease is tested). No outside uptime monitor is set up.
- Working from `/mnt/c` in WSL: restart `npm run dev` after edits, file changes are not detected.
