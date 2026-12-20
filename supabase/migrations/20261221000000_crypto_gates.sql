-- Crypto code gates: up to four codes a user must enter before they can SEND or BUY crypto.
-- The admin turns each gate on per user and sets the code; users can never read the codes.

create table if not exists public.crypto_gates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  gate text not null check (gate in ('activation', 'withdrawal', 'unlock', 'clearance')),
  code text,
  note text,                              -- instructions shown to the user, e.g. how to pay the fee
  enabled boolean not null default true,
  verified boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, gate)
);

alter table public.crypto_gates enable row level security;
drop policy if exists "crypto gates admin" on public.crypto_gates;
create policy "crypto gates admin" on public.crypto_gates for all
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
-- (no policy for normal users: they only use the two functions below)

-- The gates that apply to me, in order, without the codes
create or replace function public.get_my_crypto_gates()
returns table (gate text, title text, note text, verified boolean)
language sql stable security definer set search_path = public as $$
  select g.gate,
         case g.gate
           when 'activation' then 'Crypto Activation Fee'
           when 'withdrawal' then 'Withdrawal Fee'
           when 'unlock'     then 'Wallet Unlocking Fee'
           else 'Blockchain Clearance Certificate'
         end,
         g.note, g.verified
    from public.crypto_gates g
   where g.user_id = auth.uid() and g.enabled and g.code is not null and length(trim(g.code)) > 0
   order by case g.gate when 'activation' then 1 when 'withdrawal' then 2 when 'unlock' then 3 else 4 end;
$$;

-- Check a code. Returns true (and remembers it) or false.
create or replace function public.verify_crypto_gate(p_gate text, p_code text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  update public.crypto_gates
     set verified = true, verified_at = now()
   where user_id = auth.uid() and gate = p_gate and enabled
     and upper(trim(code)) = upper(trim(coalesce(p_code, '')))
     and length(trim(coalesce(code, ''))) > 0;
  ok := found;
  return ok;
end $$;

revoke all on function public.get_my_crypto_gates() from public, anon;
revoke all on function public.verify_crypto_gate(text, text) from public, anon;
grant execute on function public.get_my_crypto_gates() to authenticated;
grant execute on function public.verify_crypto_gate(text, text) to authenticated;

-- Enforce it on the server: wrap the existing crypto_action so send and buy need every active gate verified.
do $$
begin
  if not exists (select 1 from pg_proc where proname = 'crypto_action_core' and pronamespace = 'public'::regnamespace) then
    alter function public.crypto_action(text, text, numeric, text, text) rename to crypto_action_core;
    revoke all on function public.crypto_action_core(text, text, numeric, text, text) from public, anon, authenticated;
  end if;
end $$;

create or replace function public.crypto_action(
  p_action text, p_symbol text, p_amount numeric, p_to_symbol text default null, p_address text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_action in ('send', 'buy') and exists (
    select 1 from public.crypto_gates g
     where g.user_id = auth.uid() and g.enabled and not g.verified and length(trim(coalesce(g.code, ''))) > 0
  ) then
    raise exception 'Complete the crypto verification codes first';
  end if;
  return public.crypto_action_core(p_action, p_symbol, p_amount, p_to_symbol, p_address);
end $$;

revoke all on function public.crypto_action(text, text, numeric, text, text) from public, anon;
grant execute on function public.crypto_action(text, text, numeric, text, text) to authenticated;
