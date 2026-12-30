-- The app reports unexpected errors here so admins can review them (Admin > App errors).
create table if not exists public.client_errors (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid,
  kind       text,
  message    text not null,
  stack      text,
  url        text,
  created_at timestamptz not null default now()
);
create index if not exists client_errors_created_idx on public.client_errors (created_at desc);

alter table public.client_errors enable row level security;
drop policy if exists "admins read client errors" on public.client_errors;
create policy "admins read client errors" on public.client_errors
  for select using (public.is_admin_user());

-- Throttled insert: at most 500 rows an hour overall and 30 an hour per signed-in user
create or replace function public.report_client_error(
  p_message text, p_stack text default null, p_url text default null, p_kind text default 'error'
) returns void
language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid();
begin
  if coalesce(trim(p_message), '') = '' then return; end if;
  if (select count(*) from public.client_errors where created_at > now() - interval '1 hour') >= 500 then return; end if;
  if uid is not null and
     (select count(*) from public.client_errors where user_id = uid and created_at > now() - interval '1 hour') >= 30 then
    return;
  end if;
  insert into public.client_errors (user_id, kind, message, stack, url)
  values (uid, left(coalesce(p_kind, 'error'), 20), left(p_message, 500), left(p_stack, 4000), left(p_url, 300));
end $$;

revoke all on function public.report_client_error(text, text, text, text) from public;
grant execute on function public.report_client_error(text, text, text, text) to anon, authenticated;

revoke all on public.client_errors from anon, authenticated;
grant select on public.client_errors to authenticated;
