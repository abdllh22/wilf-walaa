-- The platform's own social accounts, shown in the home page footer.
-- The table already lets everyone read the active ones; this adds WhatsApp and lets
-- the platform admin add, change, hide and remove them from the admin page.

alter table public.platform_social_accounts drop constraint platform_social_accounts_platform_check;
alter table public.platform_social_accounts add constraint platform_social_accounts_platform_check
  check (platform in ('instagram','snapchat','tiktok','x','whatsapp','facebook','youtube','linkedin','other'));

alter table public.platform_social_accounts drop constraint platform_social_accounts_url_check;
alter table public.platform_social_accounts add constraint platform_social_accounts_url_check
  check (account_url ~ '^https://[^[:space:]<>"'']+$' and length(account_url) <= 300);

alter table public.platform_social_accounts add constraint platform_social_accounts_platform_key unique (platform);

grant insert, update, delete on public.platform_social_accounts to authenticated;

create policy "Platform admins can view all social accounts" on public.platform_social_accounts
  for select to authenticated using ((select private.is_platform_admin()));
create policy "Platform admins can add social accounts" on public.platform_social_accounts
  for insert to authenticated with check ((select private.is_platform_admin()));
create policy "Platform admins can change social accounts" on public.platform_social_accounts
  for update to authenticated using ((select private.is_platform_admin())) with check ((select private.is_platform_admin()));
create policy "Platform admins can remove social accounts" on public.platform_social_accounts
  for delete to authenticated using ((select private.is_platform_admin()));

-- An icon can be shown before its account is added: it is then a plain icon, not a link.
alter table public.platform_social_accounts alter column account_url drop not null;
insert into public.platform_social_accounts (platform, display_name, account_url, is_active, sort_order) values
  ('x','',null,true,0),('snapchat','',null,true,1),('instagram','',null,true,2),('tiktok','',null,true,3),('whatsapp','',null,true,4)
on conflict (platform) do nothing;
