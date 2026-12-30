-- Stamping stops when a store's trial or subscription has ended. Off until payment is connected.
-- To turn it on:  update private.platform_settings set stop_unpaid_stores = true;
-- Customers can still redeem rewards they have already earned.
create table private.platform_settings (
  singleton boolean primary key default true check (singleton),
  stop_unpaid_stores boolean not null default false
);
insert into private.platform_settings default values;

create function private.can_stamp_now(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not coalesce((select s.stop_unpaid_stores from private.platform_settings s), false)
    or exists (select 1 from public.org_subscriptions s where s.organization_id = p_org and s.status = 'active'
      and (s.ends_at is null or s.ends_at >= (now() at time zone 'Asia/Riyadh')::date));
$$;
revoke all on function private.can_stamp_now(uuid) from public, anon, authenticated;

do $x$
declare d text := pg_get_functiondef('public.add_stamp(uuid,uuid,text,integer)'::regprocedure); n text;
begin
  if d like '%can_stamp_now%' then return; end if;
  n := replace(d, E'  if v_card.status <> ''active'' then raise exception ''card not active''; end if;\n',
    E'  if v_card.status <> ''active'' then raise exception ''card not active''; end if;\n  if not private.can_stamp_now(v_org) then raise exception ''انتهى اشتراك المحل. يرجع الختم بعد التجديد.''; end if;\n');
  if n = d then raise exception 'add_stamp has changed'; end if;
  execute n;
end $x$;
