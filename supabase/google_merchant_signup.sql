-- Lets a merchant who signed in with Google submit store details.
-- Mirrors private.handle_new_merchant_signup(): the store is approved right away.
create or replace function public.complete_merchant_signup(
  p_owner_full_name text, p_store_name text, p_phone text,
  p_category_code text, p_subcategory_code text, p_city text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_owner text := trim(p_owner_full_name);
  v_store text := trim(p_store_name);
  v_phone text := trim(p_phone);
  v_org uuid;
begin
  select lower(u.email) into v_email from auth.users u
   where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'سجّل دخولك أولاً'; end if;

  -- user_id has no unique constraint, so serialize double submits.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  if exists (select 1 from public.merchant_registration_requests r where r.user_id = v_uid)
     or exists (select 1 from public.organization_members m where m.user_id = v_uid) then
    raise exception 'هذا الحساب له طلب أو متجر مسجل من قبل';
  end if;

  if coalesce(char_length(v_owner), 0) not between 2 and 160
     or coalesce(char_length(v_store), 0) not between 2 and 160
     or coalesce(v_phone, '') !~ '^05[0-9]{8}$' then
    raise exception 'بيانات تسجيل التاجر غير مكتملة أو غير صحيحة';
  end if;
  if not exists (
    select 1 from public.activity_categories c
    join public.activity_subcategories s on s.category_code = c.code
    where c.code = p_category_code and s.code = p_subcategory_code and c.is_active and s.is_active
  ) then raise exception 'نشاط المتجر المحدد غير متاح'; end if;

  insert into public.organizations
    (name, slug, status, contact_email, contact_phone, activity_category_code, activity_subcategory_code)
  values (v_store, 'merchant-' || replace(v_uid::text, '-', ''), 'pending', v_email, v_phone, p_category_code, p_subcategory_code)
  returning id into v_org;
  insert into public.organization_members (organization_id, user_id, role, status)
  values (v_org, v_uid, 'owner', 'invited');
  insert into public.merchant_registration_requests
    (user_id, owner_full_name, store_name, phone, email, activity_category_code, activity_subcategory_code, form_data, status)
  values (v_uid, v_owner, v_store, v_phone, v_email, p_category_code, p_subcategory_code,
          jsonb_build_object('city', nullif(trim(p_city), '')), 'pending');
  -- The update fires private.sync_merchant_approval(), which activates the store and its free month.
  update public.merchant_registration_requests set status = 'approved', reviewed_at = now() where user_id = v_uid;
end;
$$;
revoke all on function public.complete_merchant_signup(text, text, text, text, text, text) from public, anon;
grant execute on function public.complete_merchant_signup(text, text, text, text, text, text) to authenticated;
