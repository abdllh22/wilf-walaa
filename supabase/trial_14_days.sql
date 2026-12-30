-- New stores get a 14-day free trial. Stores that already have a free month keep it.
create or replace function private.sync_merchant_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Riyadh')::date;
begin
  if new.status is distinct from old.status and new.status in ('approved','rejected') then
    update public.organizations
      set status = case when new.status = 'approved' then 'active' else 'suspended' end, updated_at = now()
    where id in (select m.organization_id from public.organization_members m where m.user_id = new.user_id and m.role = 'owner');
    update public.organization_members
      set status = case when new.status = 'approved' then 'active' else 'suspended' end
    where user_id = new.user_id and role = 'owner';
    if new.status = 'approved' then
      insert into public.org_subscriptions (organization_id, plan_type, status, starts_at, ends_at)
      select m.organization_id, 'trial', 'active', v_today, v_today + 14
      from public.organization_members m
      where m.user_id = new.user_id and m.role = 'owner'
        and not exists (select 1 from public.org_subscriptions s where s.organization_id = m.organization_id);
    end if;
  end if;
  return new;
end; $$;
