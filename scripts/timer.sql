-- Run once in the Supabase SQL editor after deploying. Replace the two placeholders there;
-- do not commit them.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Every 10 seconds, wake the worker only if something is waiting.
select cron.schedule('relay-worker', '10 seconds', $$
  select net.http_post(
    url := 'https://YOUR-APP.vercel.app/api/worker',
    headers := jsonb_build_object('authorization', 'Bearer YOUR-WORKER-SECRET'),
    timeout_milliseconds := 55000
  )
  where exists (
    select 1 from deliveries d join destinations a on a.id = d.destination_id
    where (d.status = 'waiting' and (d.next_attempt_at <= now()
                                     or (a.state = 'paused' and (a.next_probe_at <= now() or d.give_up_at <= now()))))
       or (d.status = 'sending' and d.lease_until <= now())
  ) or exists (select 1 from alerts where status = 'waiting' and next_attempt_at <= now());
$$);

-- Every minute, due or not: a missed run of these is how we notice we were unreachable.
select cron.schedule('relay-heartbeat', '* * * * *', $$
  select net.http_post(
    url := 'https://YOUR-APP.vercel.app/api/worker',
    headers := jsonb_build_object('authorization', 'Bearer YOUR-WORKER-SECRET'),
    timeout_milliseconds := 55000
  );
$$);

-- Keep 30 days.
select cron.schedule('relay-cleanup', '15 3 * * *', $$
  delete from events where received_at < now() - interval '30 days';
  delete from gaps where ended_at < now() - interval '30 days';
  delete from rejections where at < now() - interval '1 day';
  delete from alerts where created_at < now() - interval '30 days';
$$);
