-- Crypto foundation: admin-controlled balances only (no blockchain integration yet).

create table if not exists public.crypto_assets (
  symbol text primary key,
  name text not null,
  network text not null,
  decimals int not null default 8,
  price_usd numeric(20,8) not null default 0,
  enabled boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

insert into public.crypto_assets (symbol, name, network, decimals, price_usd, sort) values
  ('BTC','Bitcoin','Bitcoin',8,0,1),
  ('ETH','Ethereum','ERC20',8,0,2),
  ('USDT','Tether','TRC20',6,1,3),
  ('USDC','USD Coin','ERC20',6,1,4)
on conflict (symbol) do nothing;

create table if not exists public.crypto_wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null references public.crypto_assets(symbol) on update cascade,
  balance numeric(28,8) not null default 0 check (balance >= 0),
  deposit_address text,
  created_at timestamptz not null default now(),
  unique (user_id, symbol)
);

create table if not exists public.crypto_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null,
  type text not null check (type in ('credit','debit')),
  amount numeric(28,8) not null check (amount > 0),
  status text not null default 'completed',
  description text,
  reference text,
  created_at timestamptz not null default now()
);
create index if not exists crypto_transactions_user_idx on public.crypto_transactions (user_id, symbol, created_at desc);

alter table public.crypto_assets enable row level security;
alter table public.crypto_wallets enable row level security;
alter table public.crypto_transactions enable row level security;

drop policy if exists "crypto assets readable" on public.crypto_assets;
create policy "crypto assets readable" on public.crypto_assets for select using (true);
drop policy if exists "crypto assets admin write" on public.crypto_assets;
create policy "crypto assets admin write" on public.crypto_assets for all
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "crypto wallets own read" on public.crypto_wallets;
create policy "crypto wallets own read" on public.crypto_wallets for select
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'));
drop policy if exists "crypto wallets admin write" on public.crypto_wallets;
create policy "crypto wallets admin write" on public.crypto_wallets for all
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "crypto tx own read" on public.crypto_transactions;
create policy "crypto tx own read" on public.crypto_transactions for select
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'));
drop policy if exists "crypto tx admin write" on public.crypto_transactions;
create policy "crypto tx admin write" on public.crypto_transactions for all
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- Admin credit/debit in one atomic step: creates the wallet if needed, moves the balance, logs the row.
create or replace function public.admin_adjust_crypto_wallet(
  p_user uuid, p_symbol text, p_amount numeric, p_direction text, p_description text default null
) returns numeric
language plpgsql security definer set search_path = public as $$
declare
  new_balance numeric;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Not allowed';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be positive';
  end if;
  if p_direction not in ('credit','debit') then
    raise exception 'Direction must be credit or debit';
  end if;

  insert into public.crypto_wallets (user_id, symbol) values (p_user, p_symbol)
    on conflict (user_id, symbol) do nothing;

  update public.crypto_wallets
     set balance = balance + case when p_direction = 'credit' then p_amount else -p_amount end
   where user_id = p_user and symbol = p_symbol
   returning balance into new_balance;  -- the check constraint rejects a negative result

  insert into public.crypto_transactions (user_id, symbol, type, amount, description, reference)
  values (p_user, p_symbol, p_direction, p_amount,
          coalesce(p_description, initcap(p_direction)),
          'CRY-' || extract(epoch from now())::bigint || '-' || upper(substr(md5(random()::text), 1, 4)));

  return new_balance;
end $$;

grant execute on function public.admin_adjust_crypto_wallet(uuid, text, numeric, text, text) to authenticated;
