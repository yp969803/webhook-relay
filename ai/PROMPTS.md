
> Design a webhook relay for a three-person online shop. Shopify, Stripe and delivery providers send events; we save each one before replying, then deliver it to one or more apps. A failing or slow app must not affect the others. We have about 11 hours and free hosting. Propose the data model, retry rules and what we should cut, and check the host's limits on scheduled work before choosing it.


> Shopify already records every order. After a 20 minute outage, what can Riya still not find out or do with Shopify alone? Compare it with Stripe and GitHub, using their own documentation, and tell me when she would not need our product.


> Assume an app answers correctly but takes 8 seconds. Send it 100 events and work through what happens to each: timeouts, retries, deadlines and the other apps. Write a test for anything wrong before fixing it.


> Where does Hookdeck fall short for Riya? Separate limits stated on its pricing and documentation pages from your own guesses, and say which ones a paid plan removes.


> Alerts are required, not optional. Send Slack and email when an app goes down, when it recovers and when something needs Riya. One alert per outage, never one per event. An alert must not be lost if Slack or email is down.


> Our relay can also go down. Say what is lost at each stage and what we can truthfully promise. After we recover, show Riya the window we may have missed and what each sender will and will not retry. Make it possible to try this without taking the server down.


> Senders retry, so the same event can reach us twice. Show how each sender identifies an event, where we enforce it, and what happens if both copies arrive at the same moment. List the cases we would miss, and what an app must do about deliveries we repeat.


> One order must reach both the orders app and the warehouse app. Show how to set that up, then prove that while one is failing or slow, the other receives on time. Give me steps I can repeat in the demo.


> Explain where delivery actually runs on our hosting: what starts it, how long it may run, and what stops two copies sending the same event. What does this cost us compared with an always-running worker, and at what traffic would you change it?


> Walk through a crash at every step, from receiving an event to recording the app's reply. For each, say whether the event is lost, delayed or sent twice, which test proves it, and which cases we have only reasoned about.


> Compare what we planned with what exists. Separate what we cut on purpose, what is missing and what is untested. For each, say what it costs Riya, and name the one a reviewer would notice first.

