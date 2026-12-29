-- A store owner can cancel the subscription. The store keeps working until the period it has ends,
-- and 30 days after that everything belonging to it is deleted. The owner can change their mind until then.
create table private.store_closings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  requested_at timestamptz not null default now()
);
create table private.closed_stores (organization_id uuid primary key, closed_at timestamptz not null default now());

-- Worked out on demand, so renewing a store moves its date. An open-ended active subscription means no date.
create function private.store_delete_on(p_org uuid) returns date
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.org_subscriptions s where s.organization_id = p_org and s.status = 'active' and s.ends_at is null) then null
    else greatest((c.requested_at at time zone 'Asia/Riyadh')::date,
      (select max(s.ends_at) from public.org_subscriptions s where s.organization_id = p_org and s.status = 'active')) + 30 end
  from private.store_closings c where c.organization_id = p_org;
$$;

create function private.is_org_owner(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_org_member(p_org) and exists (select 1 from public.organization_members m
    where m.organization_id = p_org and m.user_id = (select auth.uid()) and m.role = 'owner');
$$;

create function public.store_closing(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_manager(p_org) then raise exception 'غير مسموح'; end if;
  return jsonb_build_object('owner', private.is_org_owner(p_org),
    'cancelled', exists (select 1 from private.store_closings where organization_id = p_org),
    'delete_on', private.store_delete_on(p_org));
end; $$;

create function public.set_store_closing(p_org uuid, p_cancel boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_org_owner(p_org) then raise exception 'صاحب المتجر بس يقدر يلغي الاشتراك'; end if;
  if p_cancel then insert into private.store_closings (organization_id) values (p_org) on conflict do nothing;
  else delete from private.store_closings where organization_id = p_org; end if;
  return public.store_closing(p_org);
end; $$;

create function public.due_store_closings() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select organization_id from private.store_closings
  where private.store_delete_on(organization_id) <= (now() at time zone 'Asia/Riyadh')::date;
$$;

create function public.purge_store(p_org uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_users uuid[]; v_code text;
begin
  perform 1 from private.store_closings where organization_id = p_org for update;
  if not found or coalesce(private.store_delete_on(p_org) > (now() at time zone 'Asia/Riyadh')::date, true) then return false; end if;
  select join_code into v_code from public.organizations where id = p_org for update;
  -- Logins that belong to this store only, never a platform account.
  select coalesce(array_agg(m.user_id), '{}') into v_users from public.organization_members m
  where m.organization_id = p_org
    and not exists (select 1 from public.organization_members x where x.user_id = m.user_id and x.organization_id <> p_org)
    and not exists (select 1 from public.platform_admins a where a.user_id = m.user_id)
    and not exists (select 1 from public.platform_staff s where s.user_id = m.user_id);
  delete from public.reward_redemptions where organization_id = p_org;
  delete from public.stamp_transactions where organization_id = p_org;
  delete from public.wallet_passes where organization_id = p_org;
  delete from public.loyalty_cards where organization_id = p_org;
  delete from public.rewards where organization_id = p_org;
  delete from public.pos_devices where organization_id = p_org;
  delete from public.audit_logs where organization_id = p_org;
  delete from public.organization_members where organization_id = p_org;
  delete from private.join_attempts where join_code = v_code;
  delete from public.organizations where id = p_org;
  delete from auth.users where id = any(v_users);
  insert into private.closed_stores (organization_id) values (p_org) on conflict do nothing;
  return true;
end; $$;

revoke all on function private.store_delete_on(uuid), private.is_org_owner(uuid) from public, anon, authenticated;
revoke all on function public.store_closing(uuid), public.set_store_closing(uuid, boolean), public.due_store_closings(), public.purge_store(uuid) from public, anon, authenticated;
grant execute on function public.store_closing(uuid), public.set_store_closing(uuid, boolean) to authenticated;
grant execute on function public.due_store_closings(), public.purge_store(uuid) to service_role;

select cron.schedule('close-stores', '20 1 * * *', $job$
  select net.http_post(
    url := 'https://afymnkgvypiwdncqfxkx.supabase.co/functions/v1/close-stores',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$job$);
