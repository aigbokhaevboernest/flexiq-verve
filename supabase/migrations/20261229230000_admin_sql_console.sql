-- Admin SQL console: unlock sessions (emailed code), an append-only log, and the runner function.
-- Nothing here is reachable by app users: only the admin-sql edge function (service role) can call the runner.

create table if not exists public.admin_sql_sessions (
  id                uuid primary key default gen_random_uuid(),
  admin_id          uuid not null,
  code_hash         text not null,
  code_expires_at   timestamptz not null,
  attempts          int not null default 0,
  unlock_hash       text,
  unlock_expires_at timestamptz,
  preview_hash      text,
  preview_rows      bigint,
  created_at        timestamptz not null default now()
);
alter table public.admin_sql_sessions enable row level security; -- no policies: service role only
revoke all on public.admin_sql_sessions from anon, authenticated;

create table if not exists public.admin_sql_log (
  id            uuid primary key default gen_random_uuid(),
  admin_id      uuid not null,
  admin_email   text,
  mode          text not null,
  query         text not null,
  status        text not null,
  rows_affected bigint,
  error         text,
  ip            text,
  created_at    timestamptz not null default now()
);
alter table public.admin_sql_log enable row level security;
drop policy if exists "admins read sql log" on public.admin_sql_log;
create policy "admins read sql log" on public.admin_sql_log for select using (public.is_admin_user());
revoke all on public.admin_sql_log from anon, authenticated;
grant select on public.admin_sql_log to authenticated;
create index if not exists admin_sql_log_created_idx on public.admin_sql_log (created_at desc);

-- The log can only grow: nobody can edit, delete or truncate it (not even through the console)
create or replace function public.admin_sql_log_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'The SQL log cannot be changed';
end $$;
drop trigger if exists admin_sql_log_no_change on public.admin_sql_log;
create trigger admin_sql_log_no_change before update or delete on public.admin_sql_log
  for each row execute function public.admin_sql_log_immutable();
drop trigger if exists admin_sql_log_no_truncate on public.admin_sql_log;
create trigger admin_sql_log_no_truncate before truncate on public.admin_sql_log
  for each statement execute function public.admin_sql_log_immutable();

-- Runs ONE already-checked statement.
--   p_kind 'rows'    : SELECT-like, returns up to 500 rows as JSON
--   p_kind 'command' : INSERT / UPDATE / DELETE, returns the row count
--   p_mode 'read'    : the transaction is read-only
--   p_mode 'dry_run' : runs the command, then rolls everything back and reports the row count
--   p_mode 'execute' : runs the command for real
-- SECURITY INVOKER on purpose: only service_role can call it, so the statement runs with service_role's
-- rights (a definer function is not allowed to switch roles). 15 second limit.
create or replace function public.admin_run_sql(p_sql text, p_mode text, p_kind text)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_rows  jsonb;
  v_count bigint := 0;
  v_trunc boolean := false;
begin
  if p_mode not in ('read', 'dry_run', 'execute') then raise exception 'bad mode'; end if;
  if p_kind not in ('rows', 'command') then raise exception 'bad kind'; end if;
  if p_sql is null or length(trim(p_sql)) = 0 or length(p_sql) > 20000 then raise exception 'bad query'; end if;
  if p_kind = 'rows' and p_mode <> 'read' then raise exception 'row queries run in read mode'; end if;
  if p_kind = 'command' and p_mode = 'read' then raise exception 'changes need preview or execute'; end if;

  perform set_config('statement_timeout', '15000', true);
  perform set_config('lock_timeout', '5000', true);
  if p_mode = 'read' then perform set_config('transaction_read_only', 'on', true); end if;

  if p_kind = 'rows' then
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(q)), ''[]''::jsonb) from (select * from (%s' || E'\n' || ') as inner_q limit 501) q',
      p_sql
    ) into v_rows;
    v_trunc := jsonb_array_length(v_rows) > 500;
    if v_trunc then v_rows := jsonb_path_query_array(v_rows, '$[0 to 499]'); end if;
    return jsonb_build_object('rows', v_rows, 'truncated', v_trunc);
  end if;

  execute p_sql;
  get diagnostics v_count = row_count;

  if p_mode = 'dry_run' then
    -- undo everything this statement did; the count travels in the error message
    raise exception 'DRYRUN:%', v_count;
  end if;

  return jsonb_build_object('rows_affected', v_count);
end $$;

revoke all on function public.admin_run_sql(text, text, text) from public, anon, authenticated;
grant execute on function public.admin_run_sql(text, text, text) to service_role;
