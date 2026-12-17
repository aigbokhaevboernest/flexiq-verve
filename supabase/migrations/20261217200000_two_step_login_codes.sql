-- Two-step verification: switch on the profile + one-time sign-in codes
alter table public.profiles
  add column if not exists two_step_enabled boolean not null default false;

-- Codes are written and checked ONLY by the edge functions (service role).
-- RLS is on with no policies, so the browser can never read or guess them.
create table if not exists public.login_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists login_codes_user_id_idx on public.login_codes (user_id, created_at desc);

alter table public.login_codes enable row level security;
