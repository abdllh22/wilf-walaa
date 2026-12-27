-- 1) Staff accounts with per-person permissions. 2) Automatic one-month trial on approval.
alter table public.organization_members
  add column if not exists display_name text,
  add column if not exists phone text,
  add column if not exists can_redeem boolean not null default false,
  add column if not exists can_view_customers boolean not null default false,
  add column if not exists branch_id uuid;
alter table public.organization_members
  add constraint organization_members_display_name_check check (display_name is null or char_length(display_name) between 2 and 80),
  add constraint organization_members_branch_fkey foreign key (branch_id, organization_id) references public.branches (id, organization_id);

-- A suspended store must lock out its staff too, not only its owner.
create or replace function private.is_org_member(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_org and m.user_id = (select auth.uid())
      and m.status = 'active' and o.status = 'active'
  );
$$;
create or replace function private.is_org_manager(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_org_member(p_org) and exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin', 'manager')
  );
$$;
create or replace function private.staff_can(p_org uuid, p_permission text, p_branch uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_org_manager(p_org) or (private.is_org_member(p_org) and exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.user_id = (select auth.uid())
      and (p_branch is null or m.branch_id is null or m.branch_id = p_branch)
      and case p_permission when 'stamp' then true when 'redeem' then m.can_redeem
                            when 'customers' then m.can_view_customers else false end
  ));
$$;
revoke all on function private.is_org_manager(uuid), private.staff_can(uuid, text, uuid) from public;
grant execute on function private.is_org_manager(uuid), private.staff_can(uuid, text, uuid) to authenticated;

-- Before this, any active member could edit everything. Only managers may write or see store-wide data.
alter policy "members insert own branches" on public.branches with check (private.is_org_manager(organization_id));
alter policy "members update own branches" on public.branches using (private.is_org_manager(organization_id)) with check (private.is_org_manager(organization_id));
alter policy "members insert own card design" on public.card_designs with check (private.is_org_manager(organization_id));
alter policy "members update own card design" on public.card_designs using (private.is_org_manager(organization_id)) with check (private.is_org_manager(organization_id));
alter policy "members insert own programs" on public.loyalty_programs with check (private.is_org_manager(organization_id));
alter policy "members update own programs" on public.loyalty_programs using (private.is_org_manager(organization_id)) with check (private.is_org_manager(organization_id));
alter policy "members insert own rewards" on public.rewards with check (private.is_org_manager(organization_id));
alter policy "members update own rewards" on public.rewards using (private.is_org_manager(organization_id)) with check (private.is_org_manager(organization_id));
alter policy "members insert own customers" on public.customers with check (private.is_org_manager(organization_id));
alter policy "members update own customers" on public.customers using (private.is_org_manager(organization_id)) with check (private.is_org_manager(organization_id));
alter policy "members read own customers" on public.customers using (private.staff_can(organization_id, 'customers'));
alter policy "members read own cards" on public.loyalty_cards using (private.staff_can(organization_id, 'customers'));
alter policy "members read own subscription" on public.org_subscriptions using (private.is_org_manager(organization_id));
alter policy "members read own stamp transactions" on public.stamp_transactions
  using (private.is_org_manager(organization_id) or (private.is_org_member(organization_id) and staff_user_id = (select auth.uid())));
alter policy "members read own redemptions" on public.reward_redemptions
  using (private.is_org_manager(organization_id) or (private.is_org_member(organization_id) and staff_user_id = (select auth.uid())));
create policy "managers read store members" on public.organization_members
  for select to authenticated using (private.is_org_manager(organization_id));

create or replace function public.set_staff_access(
  p_member_id uuid, p_can_redeem boolean, p_can_view_customers boolean, p_branch_id uuid, p_active boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare v_member public.organization_members%rowtype;
begin
  select * into v_member from public.organization_members where id = p_member_id for update;
  if not found or v_member.role <> 'cashier' or not private.is_org_manager(v_member.organization_id) then
    raise exception 'غير مسموح';
  end if;
  update public.organization_members
     set can_redeem = coalesce(p_can_redeem, false), can_view_customers = coalesce(p_can_view_customers, false),
         branch_id = p_branch_id, status = case when p_active then 'active' else 'suspended' end
   where id = p_member_id;
end; $$;
revoke all on function public.set_staff_access(uuid, boolean, boolean, uuid, boolean) from public, anon;
grant execute on function public.set_staff_access(uuid, boolean, boolean, uuid, boolean) to authenticated;

create or replace function public.add_stamp(p_card_id uuid, p_branch_id uuid, p_idempotency_key text, p_count integer default 1)
returns table(stamp_balance integer, total_stamps integer, stamps_required integer, reward_ready boolean)
language plpgsql security definer set search_path to '' as $function$
declare
  v_org uuid;
  v_card public.loyalty_cards%rowtype;
  v_required int;
begin
  if p_count is null or p_count < 1 or p_count > 10 then
    raise exception 'invalid stamp count';
  end if;

  select * into v_card from public.loyalty_cards where id = p_card_id for update;
  if not found then raise exception 'card not found'; end if;
  v_org := v_card.organization_id;

  if not private.staff_can(v_org, 'stamp', p_branch_id) then raise exception 'not allowed'; end if;
  if p_count > 1 and not private.is_org_manager(v_org) then raise exception 'not allowed'; end if;
  if v_card.status <> 'active' then raise exception 'card not active'; end if;
  if not exists (select 1 from public.branches b where b.id = p_branch_id and b.organization_id = v_org) then
    raise exception 'invalid branch';
  end if;

  select p.stamps_required into v_required from public.loyalty_programs p where p.id = v_card.program_id;

  if not exists (select 1 from public.stamp_transactions t where t.organization_id = v_org and t.idempotency_key = p_idempotency_key) then
    insert into public.stamp_transactions (organization_id, card_id, branch_id, staff_user_id, transaction_type, stamps_change, idempotency_key)
    values (v_org, p_card_id, p_branch_id, (select auth.uid()), 'earn', p_count, p_idempotency_key);

    update public.loyalty_cards
      set stamp_balance = loyalty_cards.stamp_balance + p_count,
          total_stamps = loyalty_cards.total_stamps + p_count,
          updated_at = now()
      where id = p_card_id;
  end if;

  return query
    select c.stamp_balance, c.total_stamps, v_required, (c.stamp_balance >= v_required)
    from public.loyalty_cards c where c.id = p_card_id;
end;
$function$;

create or replace function public.redeem_reward(p_card_token text, p_branch_id uuid, p_reward_id uuid, p_idempotency_key text)
returns table(stamp_balance integer, redeemed boolean)
language plpgsql security definer set search_path to '' as $function$
declare
  v_card public.loyalty_cards%rowtype;
  v_reward public.rewards%rowtype;
begin
  select * into v_card from public.loyalty_cards c
  where c.qr_token_hash = encode(extensions.digest(p_card_token, 'sha256'), 'hex') for update;
  if not found then raise exception 'card not found'; end if;
  if not private.staff_can(v_card.organization_id, 'redeem', p_branch_id) then raise exception 'not allowed'; end if;
  if v_card.status <> 'active' then raise exception 'card not active'; end if;
  if not exists (select 1 from public.branches b where b.id = p_branch_id and b.organization_id = v_card.organization_id) then
    raise exception 'invalid branch';
  end if;

  select * into v_reward from public.rewards r
  where r.id = p_reward_id and r.organization_id = v_card.organization_id and r.program_id = v_card.program_id and r.status = 'active';
  if not found then raise exception 'reward not available'; end if;

  if exists (select 1 from public.reward_redemptions x where x.organization_id = v_card.organization_id and x.idempotency_key = p_idempotency_key) then
    return query select v_card.stamp_balance, false;
    return;
  end if;

  if v_card.stamp_balance < v_reward.stamps_cost then raise exception 'not enough stamps'; end if;

  insert into public.reward_redemptions (organization_id, card_id, reward_id, branch_id, staff_user_id, stamps_spent, idempotency_key)
  values (v_card.organization_id, v_card.id, v_reward.id, p_branch_id, (select auth.uid()), v_reward.stamps_cost, p_idempotency_key);

  insert into public.stamp_transactions (organization_id, card_id, branch_id, staff_user_id, transaction_type, stamps_change, idempotency_key)
  values (v_card.organization_id, v_card.id, p_branch_id, (select auth.uid()), 'redeem', -v_reward.stamps_cost, 'redeem-' || p_idempotency_key);

  update public.loyalty_cards set stamp_balance = loyalty_cards.stamp_balance - v_reward.stamps_cost, updated_at = now() where id = v_card.id;

  return query select c.stamp_balance, true from public.loyalty_cards c where c.id = v_card.id;
end;
$function$;

create or replace function private.sync_merchant_approval() returns trigger
language plpgsql security definer set search_path to '' as $function$
declare v_today date := (now() at time zone 'Asia/Riyadh')::date;
begin
  if new.status is distinct from old.status and new.status in ('approved','rejected') then
    update public.organizations
      set status = case when new.status = 'approved' then 'active' else 'suspended' end,
          updated_at = now()
    where id in (
      select m.organization_id from public.organization_members m
      where m.user_id = new.user_id and m.role = 'owner'
    );

    update public.organization_members
      set status = case when new.status = 'approved' then 'active' else 'suspended' end
    where user_id = new.user_id and role = 'owner';

    if new.status = 'approved' then
      insert into public.org_subscriptions (organization_id, plan_type, status, starts_at, ends_at)
      select m.organization_id, 'trial', 'active', v_today, (v_today + interval '1 month')::date
      from public.organization_members m
      where m.user_id = new.user_id and m.role = 'owner'
        and not exists (select 1 from public.org_subscriptions s where s.organization_id = m.organization_id);
    end if;
  end if;
  return new;
end;
$function$;

-- Stores approved before this change get their free month counted from the approval day.
insert into public.org_subscriptions (organization_id, plan_type, status, starts_at, ends_at)
select m.organization_id, 'trial', 'active', d.start_day, (d.start_day + interval '1 month')::date
from public.merchant_registration_requests r
join public.organization_members m on m.user_id = r.user_id and m.role = 'owner'
join public.organizations o on o.id = m.organization_id and o.status = 'active'
cross join lateral (select (coalesce(r.reviewed_at, now()) at time zone 'Asia/Riyadh')::date as start_day) d
where r.status = 'approved'
  and not exists (select 1 from public.org_subscriptions s where s.organization_id = m.organization_id);
