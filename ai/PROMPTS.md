# Prompts that shaped the product

Each moment shows the question as a product design brief, followed by **my words as typed** so it can be found in `/ai/sessions`. The brief is a tidied summary, not what was typed.

## 1. The prompt that shaped the architecture

**Brief:** Design a service that collects webhook events from shops, payment and delivery providers, stores them, and delivers them to one or more destinations according to rules such as retries.

> so lets try to design the product -> there will different services which will send webhooks events shopify , stripe, delivery providers , we collect the events and store it, we will send the events to destination there are can be multiple rules such as retries, multilple destinations

This set the shape: receive, save, then deliver, with one delivery per destination and its own retry rule. The plan that followed chose Postgres as the queue and a timer to drive retries.

## 2. Questioning whether the product is needed

**Brief:** Shopify already records orders. What problem is left for us to solve?

> why we need this product, i guess shopify already has the event capture i person can see the event in shopify for the time the server is down

The answer changed the framing: the event is not lost at Shopify; what is lost is Riya's knowledge of what her app missed. That became the start of `PRODUCT.md`.

## 3. A time the AI was wrong

**Brief:** How should delivery behave when an app is slow rather than down?

> what if app takes time to respond

Answering this, the AI re-read its own design and found that the retry deadline counted time spent waiting in the queue, so a slow but working app would get events marked "Needs you" without being tried. Its tests had passed. It wrote two failing tests, fixed the rule and ran 60 events against the slow test app.

Also during the build: the outage report said 13 events were affected when 80 were stuck (found by checking it in the browser), and one commit went in with a failing timing test (fixed in the next).

## 4. A prompt that failed, and the rewrite

**Brief:** Find the weaknesses of the closest existing product, Hookdeck.

First try:
> limits in the product where it can fail or not effiecient

"The product" was ambiguous, so the AI listed weaknesses of our planned product. Rewritten with the name:
> limits in the hookdeck product where it can fail or not effiecient

## 5. A decision against the AI's suggestion

**Brief:** Alerts are essential. When something is wrong, Riya must be told by Slack or email.

> we have to send alerts when things are wrong, it can be slack alerts or mails

The AI's plan listed alert delivery among the things to cut if time ran short. I rejected the plan. Alerts became a required section: Slack and email, one alert per outage, saved before sending.

## 6. Designing for our own failure

**Brief:** What happens to events when our service is the one that goes down, and how would Riya know?

> how we can confirm that this service do not get down

> "We could not receive from 2:00 to 2:12" notice After our own outage, she has to check the monitor herself yes add this

This led to a health check, an honest statement of the limit, and a notice that shows the missed window and what to check at each sender.

## Setup, tools and models

- **Tool:** Claude Code in the Claude desktop app.
- **Model:** Claude Sonnet 5.6, with its subagents used to read provider and hosting documentation.
- **Agent setup:** no custom rules files or skills. I used plan mode to agree the design before any code, and two saved notes: run everything in WSL, and split commits by area.

## Paxel

_To be filled in after running Paxel: one thing in the report I disagree with, and why._
