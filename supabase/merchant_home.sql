-- Opening hours and the real numbers behind the merchant home page.
-- A "visit" is one card stamped on one Riyadh day, so two scans on the same day count once.
create table private.opening_hours (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  hours jsonb,                    -- null = the question was shown but not answered; {"0":["09:00","18:00"], ...} 0 = Sunday; same open and close = 24 hours
  updated_at timestamptz not null default now()
);
alter table private.opening_hours enable row level security;
revoke all on private.opening_hours from public, anon, authenticated;

create function public.save_opening_hours(p_org uuid, p_hours jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; n int := 0; c jsonb := '{}';
begin
  if not private.is_org_manager(p_org) then raise exception 'غير مسموح'; end if;
  -- Null records that the question was shown, so it never opens by itself again.
  if p_hours is null then
    insert into private.opening_hours (organization_id) values (p_org) on conflict do nothing;
    return;
  end if;
  if jsonb_typeof(p_hours) <> 'object' then raise exception 'أوقات العمل غير صحيحة'; end if;
  for k, v in select * from jsonb_each(p_hours) loop
    n := n + 1;
    if k !~ '^[0-6]$' or jsonb_typeof(v) <> 'array' or jsonb_array_length(v) <> 2
       or coalesce(v->>0, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(v->>1, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'أوقات العمل غير صحيحة';
    end if;
    c := c || jsonb_build_object(k, jsonb_build_array(v->>0, v->>1));
  end loop;
  if n = 0 then raise exception 'اختر يوم عمل واحد على الأقل'; end if;
  insert into private.opening_hours (organization_id, hours) values (p_org, c)
  on conflict (organization_id) do update set hours = excluded.hours, updated_at = now();
end; $$;

create function public.merchant_home(p_org uuid, p_days integer default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz; v_prev timestamptz; v jsonb;
begin
  if not private.is_org_manager(p_org) then raise exception 'غير مسموح'; end if;
  if p_days is not null and p_days not between 1 and 3660 then raise exception 'invalid period'; end if;
  v_from := coalesce(now() - make_interval(days => p_days), '-infinity');
  v_prev := case when p_days is null then null else now() - make_interval(days => p_days * 2) end;
  with cards as (
    select c.id, c.issued_at, c.stamp_balance, p.stamps_required from public.loyalty_cards c
    join public.loyalty_programs p on p.id = c.program_id where c.organization_id = p_org and c.status = 'active'
  ), visits as (
    select t.card_id, min(t.created_at) at_, row_number() over (partition by t.card_id order by min(t.created_at)) n
    from public.stamp_transactions t where t.organization_id = p_org and t.transaction_type = 'earn'
    group by t.card_id, (t.created_at at time zone 'Asia/Riyadh')::date
  ), life as (select card_id, max(at_) last_at, count(*) total from visits group by card_id),
  red as (select card_id, created_at from public.reward_redemptions where organization_id = p_org and status = 'completed'),
  cur as (select count(*) visits, count(distinct card_id) people, count(distinct card_id) filter (where n > 1) back, count(*) filter (where n > 1) repeats from visits where at_ >= v_from),
  joined as (select c.id, coalesce(l.total, 0) total from cards c left join life l on l.card_id = c.id where c.issued_at >= v_from)
  select jsonb_build_object(
    'new', (select count(*) from joined), 'visits', cur.visits, 'people', cur.people, 'back', cur.back, 'repeats', cur.repeats,
    'rewards', (select count(*) from red where created_at >= v_from),
    'prev', case when p_days is null then null else jsonb_build_object(
      'new', (select count(*) from cards where issued_at >= v_prev and issued_at < v_from),
      'visits', (select count(*) from visits where at_ >= v_prev and at_ < v_from),
      'rewards', (select count(*) from red where created_at >= v_prev and created_at < v_from)) end,
    'steps', (select jsonb_build_array(count(*) filter (where total >= 1), count(*) filter (where total >= 2),
       count(*) filter (where total >= 3), count(*) filter (where total >= 4)) from joined),
    'rewarded', (select count(*) from joined j where exists (select 1 from red r where r.card_id = j.id)),
    'cards', (select count(*) from cards),
    'active', (select count(*) from life l join cards c on c.id = l.card_id where l.last_at >= now() - interval '30 days'),
    'away', (select count(*) from life l join cards c on c.id = l.card_id where l.last_at < now() - interval '30 days'),
    'one_left', (select count(*) from cards where stamps_required - stamp_balance = 1),
    'ready', (select count(*) from cards where stamp_balance >= stamps_required),
    'stamped', exists (select 1 from visits),
    'heat', coalesce((select jsonb_agg(jsonb_build_array(d, h, c)) from (
       select extract(dow from at_ at time zone 'Asia/Riyadh')::int d, extract(hour from at_ at time zone 'Asia/Riyadh')::int h, count(*) c
       from visits where at_ >= now() - interval '90 days' group by 1, 2) q), '[]'::jsonb),
    'hours_asked', exists (select 1 from private.opening_hours where organization_id = p_org),
    'hours', (select hours from private.opening_hours where organization_id = p_org)
  ) into v from cur;
  return v;
end; $$;

revoke all on function public.save_opening_hours(uuid, jsonb), public.merchant_home(uuid, integer) from public, anon, authenticated;
grant execute on function public.save_opening_hours(uuid, jsonb), public.merchant_home(uuid, integer) to authenticated;
