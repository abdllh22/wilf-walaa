-- Store logo uploads, public card look for customers, card re-opening, and business settings.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('card-logos', 'card-logos', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create or replace function private.can_manage_logo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.user_id = (select auth.uid()) and m.organization_id::text = split_part(p_name, '/', 1)
      and private.is_org_manager(m.organization_id)
  );
$$;
revoke all on function private.can_manage_logo(text) from public;
grant execute on function private.can_manage_logo(text) to authenticated;
create policy "managers read own logos" on storage.objects for select to authenticated
  using (bucket_id = 'card-logos' and private.can_manage_logo(name));
create policy "managers upload own logos" on storage.objects for insert to authenticated
  with check (bucket_id = 'card-logos' and private.can_manage_logo(name));
create policy "managers delete own logos" on storage.objects for delete to authenticated
  using (bucket_id = 'card-logos' and private.can_manage_logo(name));

-- What a customer may see before joining: only the look of the card and the reward.
create or replace function public.store_card_look(p_join_code text)
returns table(store_name text, background_color text, stamp_color text, show_shadow boolean, logo_path text,
              reward_description text, stamps_required integer)
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(trim(d.display_name), ''), o.name), d.background_color, d.stamp_color, coalesce(d.show_shadow, true),
         d.logo_path, p.reward_description, p.stamps_required
  from public.organizations o
  left join public.card_designs d on d.organization_id = o.id
  left join lateral (
    select lp.reward_description, lp.stamps_required from public.loyalty_programs lp
    where lp.organization_id = o.id and lp.status = 'active' order by lp.created_at limit 1
  ) p on true
  where o.join_code = p_join_code and o.status = 'active';
$$;
-- The 48-character secret token is the customer's own card; it returns that card's balance only.
create or replace function public.my_card(p_card_token text)
returns table(stamp_balance integer, stamps_required integer)
language sql stable security definer set search_path = '' as $$
  select c.stamp_balance, p.stamps_required
  from public.loyalty_cards c
  join public.loyalty_programs p on p.id = c.program_id
  join public.organizations o on o.id = c.organization_id and o.status = 'active'
  where c.status = 'active' and c.qr_token_hash = encode(extensions.digest(p_card_token, 'sha256'), 'hex');
$$;
create or replace function public.update_business_settings(p_org uuid, p_name text, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_org_manager(p_org) then raise exception 'غير مسموح'; end if;
  if coalesce(char_length(trim(p_name)), 0) not between 2 and 160 then raise exception 'اكتب اسم المتجر'; end if;
  if coalesce(trim(p_phone), '') !~ '^05[0-9]{8}$' then raise exception 'رقم الجوال لازم يبدأ بـ05 ويكون 10 أرقام'; end if;
  update public.organizations set name = trim(p_name), contact_phone = trim(p_phone), updated_at = now() where id = p_org;
end; $$;
revoke all on function public.store_card_look(text), public.my_card(text), public.update_business_settings(uuid, text, text) from public, anon, authenticated;
grant execute on function public.store_card_look(text), public.my_card(text) to anon, authenticated;
grant execute on function public.update_business_settings(uuid, text, text) to authenticated;
