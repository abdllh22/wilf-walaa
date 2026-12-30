-- New stores no longer get a free month: approving a store activates it without creating a subscription.
-- Stores that already have their free month keep it.
create or replace function private.sync_merchant_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('approved','rejected') then
    update public.organizations
      set status = case when new.status = 'approved' then 'active' else 'suspended' end, updated_at = now()
    where id in (select m.organization_id from public.organization_members m where m.user_id = new.user_id and m.role = 'owner');
    update public.organization_members
      set status = case when new.status = 'approved' then 'active' else 'suspended' end
    where user_id = new.user_id and role = 'owner';
  end if;
  return new;
end; $$;
