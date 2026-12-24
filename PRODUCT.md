# Product

## Riya's real problem

The events are not really lost at Stripe or Shopify. What is lost is her knowledge of what her app missed. After an outage she cannot say which events failed, which customers are affected, or what is safe to send again.

**The most important thing she needs to do:** find out what was affected and get it delivered, without doing it twice.

## How people solve this today

- Search logs, then resend one by one in each sender's dashboard.
- Rely on the sender's retries, which all differ. Stripe retries for up to three days. Shopify retries eight times in four hours, then can remove the subscription. GitHub does not retry at all.
- Build their own queue and background job.
- Use a webhook gateway such as Hookdeck or Svix. Hookdeck already saves, retries and bulk-replays. Its free plan keeps history for three days.

## What we do differently

- The first screen answers "is anything wrong?" in one sentence, before any table.
- Failures are grouped into one outage with a plain summary, including payments and their total value.
- Words describe her shop ("who sends", "which app receives", "needs you"), not our internals.
- Waiting events are sent gradually after recovery, behind new ones, so the app is not knocked over again.

This is not a new category. Existing products solve delivery well. Our bet is on making the bad morning easier to understand.

## What we added, and how we chose it

**The outage report:** how long the app was down, what was affected, what recovered by itself, what still needs her, and one resend button. We chose it because it answers the question she actually has, which a list of hundreds of failed requests does not.

**Rejected**
- **Silence alert** (a usually busy sender goes quiet): useful, but a quiet hour in a small shop is often normal, so false alarms are likely.
- **Business impact view** as its own screen: the payment count and total went into the outage report instead.
- **Fetching missed events from senders:** valuable, but each sender needs its own access and code.
- **Accounts, teams, billing, payload transformation, charts:** none help her recover. One demo passcode stands in for logins.

**Left out for time** (useful, but the core had to work first)
- **Editing or deleting a sender or app:** she can add them, and add or remove the rules between them.
- **Rate limit on the receiving address:** someone who has the secret address could flood it.
- **Resending more than 1,000 at once:** she repeats it in batches using filters.
- **A queue and file storage for heavy traffic:** not needed at a small shop's size.

## Look and feel

A paper logbook: warm off-white, dark ink, thin ruled lines, and a monospace face for anything a machine said. Red is used only for problems, and every status has words as well as colour. It should feel calm when things are broken.

**Changed from the first version**
- The outage count skipped events that were queued but not yet tried (it said 13 when 80 were stuck).
- On a phone, the filters pushed the first event off the screen, so they now sit in one row.
- Long event names broke mid-word on a phone, so they now get the full width.
- The default black "not found" page was replaced with one that matches and says what to do.

## What we would build next

1. **Catch up after our own downtime:** ask Stripe and GitHub what they sent while we were unreachable.
2. **Name the customer:** link a failed payment to its order, so she can message the right people.

**How we would know it worked**
- She learns of an outage from our alert, not from a customer.
- Time from the app recovering to every affected event being delivered is minutes, not hours.
- After an outage she does not need to open the senders' dashboards or her logs.
- No duplicate orders come from resending.
