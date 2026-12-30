-- 1) Merchants no longer wait for a manual review.
do $x$
declare d text := pg_get_functiondef('private.handle_new_merchant_signup()'::regprocedure); n text;
begin
  if d like '%No manual review%' then return; end if;
  n := replace(d, E'jsonb_build_object(''city'', city), ''pending'');\n', E'jsonb_build_object(''city'', city), ''pending'');\n\n  -- No manual review: the update fires private.sync_merchant_approval(), which activates the store and its free month.\n  update public.merchant_registration_requests set status = ''approved'', reviewed_at = now() where user_id = new.id;\n');
  if n = d then raise exception 'handle_new_merchant_signup has changed'; end if;
  execute n;
end $x$;

-- 2) Deleting a store: used by the 30-day closing job and by the general manager.
alter table private.closed_stores add column files_removed boolean not null default false;

create function private.delete_store_data(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_users uuid[]; v_code text;
begin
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
end; $$;

create or replace function public.purge_store(p_org uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from private.store_closings where organization_id = p_org for update;
  if not found or coalesce(private.store_delete_on(p_org) > (now() at time zone 'Asia/Riyadh')::date, true) then return false; end if;
  perform private.delete_store_data(p_org);
  return true;
end; $$;

create function public.admin_delete_store(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_count int;
begin
  if not exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid()) and a.role = 'super_admin') then
    raise exception 'غير مسموح';
  end if;
  select count(*), (array_agg(m.organization_id))[1] into v_count, v_org from public.merchant_registration_requests r
  join public.organization_members m on m.user_id = r.user_id and m.role = 'owner' where r.id = p_request;
  if v_count <> 1 then raise exception 'ما لقينا متجر واحد لهذا الحساب'; end if;
  perform private.delete_store_data(v_org);
end; $$;

-- The daily job removes the logo files of deleted stores, and tries again if that fails.
create function public.closed_store_files(p_done uuid default null) returns setof uuid
language plpgsql security definer set search_path = '' as $$
begin
  if p_done is not null then update private.closed_stores set files_removed = true where organization_id = p_done; return; end if;
  return query select c.organization_id from private.closed_stores c where not c.files_removed limit 200;
end; $$;

revoke all on function private.delete_store_data(uuid) from public, anon, authenticated;
revoke all on function public.admin_delete_store(uuid), public.closed_store_files(uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_store(uuid) to authenticated;
grant execute on function public.closed_store_files(uuid) to service_role;
