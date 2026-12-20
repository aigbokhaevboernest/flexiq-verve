-- Lets a signed-in user fetch ONLY the profile photo URL of the account they are about to pay.
create or replace function public.get_recipient_avatar(p_account_number text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select avatar_url from public.profiles
  where account_number = trim(p_account_number) and auth.uid() is not null
  limit 1;
$$;
revoke all on function public.get_recipient_avatar(text) from public, anon;
grant execute on function public.get_recipient_avatar(text) to authenticated;
