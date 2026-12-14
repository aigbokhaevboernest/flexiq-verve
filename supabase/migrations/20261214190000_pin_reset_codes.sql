-- PIN reset codes (email verification for forgot-PIN flow)
create table if not exists public.pin_reset_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists pin_reset_codes_user_id_idx on public.pin_reset_codes (user_id);
create index if not exists pin_reset_codes_code_idx on public.pin_reset_codes (user_id, code);

alter table public.pin_reset_codes enable row level security;

drop policy if exists "Users insert own pin reset codes" on public.pin_reset_codes;
create policy "Users insert own pin reset codes"
  on public.pin_reset_codes for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users select own pin reset codes" on public.pin_reset_codes;
create policy "Users select own pin reset codes"
  on public.pin_reset_codes for select
  using (auth.uid() = user_id);

drop policy if exists "Users update own pin reset codes" on public.pin_reset_codes;
create policy "Users update own pin reset codes"
  on public.pin_reset_codes for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
