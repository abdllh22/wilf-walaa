-- The merchant picks the stamp: a heart, a circle, or the store's own logo.
alter table public.card_designs add column stamp_shape text not null default 'heart' check (stamp_shape in ('heart', 'circle', 'logo'));
drop function public.store_card_look(text);
create function public.store_card_look(p_join_code text)
returns table(store_name text, background_color text, stamp_color text, show_shadow boolean, logo_path text,
              reward_description text, stamps_required integer, stamp_shape text)
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(trim(d.display_name), ''), o.name), d.background_color, d.stamp_color, coalesce(d.show_shadow, true),
         d.logo_path, p.reward_description, p.stamps_required, coalesce(d.stamp_shape, 'heart')
  from public.organizations o
  left join public.card_designs d on d.organization_id = o.id
  left join lateral (
    select lp.reward_description, lp.stamps_required from public.loyalty_programs lp
    where lp.organization_id = o.id and lp.status = 'active' order by lp.created_at limit 1
  ) p on true
  where o.join_code = p_join_code and o.status = 'active';
$$;
revoke all on function public.store_card_look(text) from public, anon, authenticated;
grant execute on function public.store_card_look(text) to anon, authenticated;
