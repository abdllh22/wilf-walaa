-- Reminder to customers who have not visited for 30 days, sent as a browser (web push) notification.
-- Customers stay anonymous: a subscription belongs to a card, never to a name or a phone number.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table private.push_config (
  singleton boolean primary key default true check (singleton),
  vapid_public text, vapid_private text,
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into private.push_config default values;

create table private.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.loyalty_cards(id) on delete cascade,
  endpoint text not null, p256dh text not null, auth text not null,
  created_at timestamptz not null default now(),
  unique (card_id, endpoint)
);

-- No row for a store means: on, with the default message.
create table private.absent_reminder_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  enabled boolean not null default true,
  message text not null check (char_length(message) between 3 and 160),
  updated_at timestamptz not null default now()
);

-- One row per absence, so a customer gets one reminder until the next visit.
create table private.absent_reminders (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.loyalty_cards(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  last_visit_at timestamptz not null,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  attempts integer not null default 1,
  updated_at timestamptz not null default now(),
  unique (card_id, last_visit_at)
);
create index absent_reminders_org on private.absent_reminders (organization_id, status);
create index if not exists stamp_transactions_card_visit on public.stamp_transactions (card_id, created_at desc);

alter table private.push_config enable row level security;
alter table private.push_subscriptions enable row level security;
alter table private.absent_reminder_settings enable row level security;
alter table private.absent_reminders enable row level security;
revoke all on private.push_config, private.push_subscriptions, private.absent_reminder_settings, private.absent_reminders
  from public, anon, authenticated;

create function private.default_absent_message() returns text language sql immutable set search_path = '' as
$$ select 'اشتقنا لك! مر علينا وكمّل أختام بطاقتك.'::text $$;
revoke all on function private.default_absent_message() from public;

-- Customer side ------------------------------------------------------------
create function public.save_push_subscription(p_card_token text, p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_card uuid;
begin
  select c.id into v_card from public.loyalty_cards c
   where c.status = 'active' and c.qr_token_hash = encode(extensions.digest(p_card_token, 'sha256'), 'hex') for update;
  if v_card is null then raise exception 'card not found'; end if;
  -- Only the browsers' own push services, so the sender can never be pointed at another address.
  if coalesce(char_length(p_endpoint), 0) not between 20 and 1000 or p_endpoint !~
     '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/[!-~]+$'
     or coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{87}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'invalid subscription';
  end if;
  insert into private.push_subscriptions (card_id, endpoint, p256dh, auth) values (v_card, p_endpoint, p_p256dh, p_auth)
  on conflict (card_id, endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, created_at = clock_timestamp();
  delete from private.push_subscriptions s where s.card_id = v_card and s.id not in
    (select k.id from private.push_subscriptions k where k.card_id = v_card order by k.created_at desc limit 5);
end; $$;

create function public.remove_push_subscription(p_card_token text, p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from private.push_subscriptions s using public.loyalty_cards c
   where c.id = s.card_id and s.endpoint = p_endpoint
     and c.qr_token_hash = encode(extensions.digest(p_card_token, 'sha256'), 'hex');
$$;

-- Merchant side ------------------------------------------------------------
create function public.get_absent_reminder(p_org uuid)
returns table(enabled boolean, message text, subscribers bigint, sent bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_manager(p_org) then raise exception 'غير مسموح'; end if;
  return query select coalesce(s.enabled, true), coalesce(s.message, private.default_absent_message()),
    (select count(distinct p.card_id) from private.push_subscriptions p join public.loyalty_cards c on c.id = p.card_id where c.organization_id = p_org),
    (select count(*) from private.absent_reminders r where r.organization_id = p_org and r.status = 'sent')
  from (select 1) one left join private.absent_reminder_settings s on s.organization_id = p_org;
end; $$;

create function public.save_absent_reminder(p_org uuid, p_enabled boolean, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_org_manager(p_org) then raise exception 'غير مسموح'; end if;
  if coalesce(char_length(trim(p_message)), 0) not between 3 and 160 then raise exception 'اكتب رسالة من 3 إلى 160 حرف'; end if;
  insert into private.absent_reminder_settings (organization_id, enabled, message)
  values (p_org, coalesce(p_enabled, false), trim(p_message))
  on conflict (organization_id) do update set enabled = excluded.enabled, message = excluded.message, updated_at = now();
end; $$;

-- Sender side (edge function, service role only) ---------------------------
create function public.push_keys(p_public text default null, p_private text default null)
returns table(vapid_public text, vapid_private text, cron_secret text)
language plpgsql security definer set search_path = '' as $$
begin
  if p_public is not null and p_private is not null then
    update private.push_config c set vapid_public = p_public, vapid_private = p_private where c.vapid_public is null;
  end if;
  return query select c.vapid_public, c.vapid_private, c.cron_secret from private.push_config c;
end; $$;

create function public.claim_absent_reminders(p_limit integer default 100)
returns table(reminder_id uuid, store_name text, message text, join_code text, subscriptions jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with due as (
    select c.id card_id, c.organization_id, v.last_visit_at
    from public.loyalty_cards c
    join public.organizations o on o.id = c.organization_id and o.status = 'active'
    left join private.absent_reminder_settings s on s.organization_id = o.id
    cross join lateral (select coalesce(max(t.created_at), c.issued_at) last_visit_at from public.stamp_transactions t
                        where t.card_id = c.id and t.transaction_type in ('earn', 'redeem')) v
    where c.status = 'active' and coalesce(s.enabled, true)
      and v.last_visit_at < now() - interval '30 days'
      and exists (select 1 from private.push_subscriptions p where p.card_id = c.id)
      and not exists (select 1 from private.absent_reminders r where r.card_id = c.id and r.last_visit_at = v.last_visit_at
            and (r.status = 'sent' or r.attempts >= 3 or r.updated_at > now() - interval '20 hours'))
    order by v.last_visit_at limit least(greatest(p_limit, 1), 200)
  ), claimed as (
    insert into private.absent_reminders as r (card_id, organization_id, last_visit_at)
    select d.card_id, d.organization_id, d.last_visit_at from due d
    on conflict (card_id, last_visit_at) do update set status = 'sending', attempts = r.attempts + 1, updated_at = now()
      where r.status <> 'sent' and r.attempts < 3 and r.updated_at <= now() - interval '20 hours'
    returning r.id, r.card_id, r.organization_id
  )
  select k.id, coalesce(nullif(trim(d.display_name), ''), o.name), coalesce(s.message, private.default_absent_message()), o.join_code,
    (select jsonb_agg(jsonb_build_object('id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth))
       from private.push_subscriptions p where p.card_id = k.card_id)
  from claimed k join public.organizations o on o.id = k.organization_id
  left join public.card_designs d on d.organization_id = o.id
  left join private.absent_reminder_settings s on s.organization_id = o.id;
end; $$;

create function public.finish_absent_reminder(p_id uuid, p_sent boolean, p_gone uuid[] default '{}')
returns void language sql security definer set search_path = '' as $$
  delete from private.push_subscriptions where id = any(p_gone);
  update private.absent_reminders set status = case when p_sent then 'sent' else 'failed' end, updated_at = now() where id = p_id;
$$;

revoke all on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text, text),
  public.get_absent_reminder(uuid), public.save_absent_reminder(uuid, boolean, text), public.push_keys(text, text),
  public.claim_absent_reminders(integer), public.finish_absent_reminder(uuid, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text, text) to anon, authenticated;
grant execute on function public.get_absent_reminder(uuid), public.save_absent_reminder(uuid, boolean, text) to authenticated;
grant execute on function public.push_keys(text, text), public.claim_absent_reminders(integer),
  public.finish_absent_reminder(uuid, boolean, uuid[]) to service_role;

-- Every day between 4 and 6 pm Riyadh time, a batch every 10 minutes.
select cron.schedule('absent-reminders', '*/10 13-14 * * *', $job$
  select net.http_post(
    url := 'https://afymnkgvypiwdncqfxkx.supabase.co/functions/v1/absent-reminders',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)),
    body := '{"action":"run"}'::jsonb, timeout_milliseconds := 60000);
$job$);
