-- How many times visitors pressed the heart on the home page. One shared number, no visitor details.
create table private.heart_presses (singleton boolean primary key default true check (singleton), presses bigint not null default 0);
insert into private.heart_presses default values;
create function public.heart_presses(p_add boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  -- The API refuses an update without a where clause.
  if p_add then update private.heart_presses set presses = presses + 1 where singleton returning presses into v;
  else select presses into v from private.heart_presses; end if;
  return v;
end; $$;
revoke all on function public.heart_presses(boolean) from public;
grant execute on function public.heart_presses(boolean) to anon, authenticated;
