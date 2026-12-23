-- Made-up senders and two built-in receiving apps, so the product can be tried without a server.
insert into sources (name, kind, token, signing_secret)
select name, kind,
       replace(gen_random_uuid()::text, '-', ''),
       case when kind = 'courier' then null else replace(gen_random_uuid()::text, '-', '') end
from (values ('Shopify', 'shopify'), ('Stripe', 'stripe'), ('GitHub', 'github'),
             ('Razorpay', 'razorpay'), ('Courier', 'courier')) as s(name, kind);

insert into destinations (name, url, probe_every_seconds, signing_secret)
values ('Orders app', 'sim://orders', 5, replace(gen_random_uuid()::text, '-', '')),
       ('Warehouse app', 'sim://warehouse', 5, replace(gen_random_uuid()::text, '-', ''));

insert into routes (source_id, destination_id, retry_preset)
select s.id, d.id, 'fast'
from sources s
join destinations d on
  (d.url = 'sim://orders' and s.kind in ('shopify','stripe','razorpay','courier')) or
  (d.url = 'sim://warehouse' and s.kind in ('shopify','github','courier'));

insert into sim_apps (slug) values ('orders'), ('warehouse');
