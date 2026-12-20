-- Crypto safety: KYC gate, send limits, and admin approval for large sends.

create table if not exists public.crypto_settings (
  id int primary key default 1 check (id = 1),
  kyc_required boolean not null default true,
  per_send_limit_usd numeric not null default 5000,
  daily_send_limit_usd numeric not null default 10000,
  approval_threshold_usd numeric not null default 2000
);
insert into public.crypto_settings (id) values (1) on conflict (id) do nothing;

alter table public.crypto_settings enable row level security;
drop policy if exists "crypto settings read" on public.crypto_settings;
create policy "crypto settings read" on public.crypto_settings for select using (auth.uid() is not null);
drop policy if exists "crypto settings admin write" on public.crypto_settings;
create policy "crypto settings admin write" on public.crypto_settings for all
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

alter table public.crypto_transactions add column if not exists usd_value numeric;
alter table public.crypto_transactions add column if not exists to_address text;
alter table public.crypto_transactions add column if not exists reviewed_at timestamptz;
alter table public.crypto_transactions add column if not exists review_note text;

create or replace function public.crypto_action(
  p_action text,
  p_symbol text,
  p_amount numeric,
  p_to_symbol text default null,
  p_address text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  prof record;
  st record;
  fx numeric := 1;
  px numeric;
  px_to numeric;
  ref text := 'CRY-' || extract(epoch from now())::bigint || '-' || upper(substr(md5(random()::text), 1, 4));
  usd numeric;
  fiat numeric;
  fee_usd numeric;
  out_amt numeric;
  got numeric;
  used_today numeric;
  kyc_ok boolean;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount'; end if;
  p_symbol := upper(p_symbol);

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Account not found'; end if;
  if coalesce(prof.frozen, false) then raise exception 'Your account is frozen'; end if;

  select * into st from public.crypto_settings where id = 1;

  -- KYC gate: sending, selling and swapping need an approved identity check
  if p_action in ('send', 'sell', 'swap') and coalesce(st.kyc_required, true) then
    kyc_ok := coalesce(prof.kyc_status, '') = 'approved'
      or exists (select 1 from public.id_verifications v where v.user_id = uid and v.status = 'approved');
    if not kyc_ok then
      raise exception 'Verify your identity (KYC) to send, sell or swap crypto';
    end if;
  end if;

  select price_usd into px from public.crypto_assets where symbol = p_symbol and enabled;
  if px is null then raise exception 'This coin isn''t available'; end if;

  if coalesce(prof.currency, 'USD') <> 'USD' then
    select rate into fx from public.fx_rates where base_currency = 'USD' and quote_currency = prof.currency;
    if fx is null or fx <= 0 then raise exception 'No exchange rate for your currency yet'; end if;
  end if;

  if p_action = 'send' then
    if p_address is null or length(trim(p_address)) < 14 then raise exception 'Enter a valid wallet address'; end if;
    if px <= 0 then raise exception 'Price not available yet'; end if;
    usd := p_amount * px;

    if usd > coalesce(st.per_send_limit_usd, 5000) then
      raise exception 'Limit per send is % USD', round(coalesce(st.per_send_limit_usd, 5000));
    end if;
    select coalesce(sum(usd_value), 0) into used_today from public.crypto_transactions
     where user_id = uid and type = 'debit' and to_address is not null
       and status in ('completed', 'pending') and created_at > now() - interval '24 hours';
    if used_today + usd > coalesce(st.daily_send_limit_usd, 10000) then
      raise exception 'Daily send limit reached. You can still send about % USD today',
        greatest(round(coalesce(st.daily_send_limit_usd, 10000) - used_today), 0);
    end if;

    update public.crypto_wallets set balance = balance - p_amount
     where user_id = uid and symbol = p_symbol and balance >= p_amount;
    if not found then raise exception 'Insufficient % balance', p_symbol; end if;

    if usd > coalesce(st.approval_threshold_usd, 2000) then
      -- large send: the coins are held and an admin must approve it
      insert into public.crypto_transactions (user_id, symbol, type, amount, status, description, reference, usd_value, to_address)
      values (uid, p_symbol, 'debit', p_amount, 'pending',
              'Send pending approval to ' || left(trim(p_address), 8) || '…' || right(trim(p_address), 6), ref, usd, trim(p_address));
      return jsonb_build_object('reference', ref, 'amount', p_amount, 'symbol', p_symbol, 'pending', true);
    end if;

    insert into public.crypto_transactions (user_id, symbol, type, amount, description, reference, usd_value, to_address)
    values (uid, p_symbol, 'debit', p_amount,
            'Sent to ' || left(trim(p_address), 8) || '…' || right(trim(p_address), 6), ref, usd, trim(p_address));
    return jsonb_build_object('reference', ref, 'amount', p_amount, 'symbol', p_symbol);

  elsif p_action = 'swap' then
    p_to_symbol := upper(coalesce(p_to_symbol, ''));
    if p_to_symbol = p_symbol then raise exception 'Pick two different coins'; end if;
    select price_usd into px_to from public.crypto_assets where symbol = p_to_symbol and enabled;
    if px_to is null then raise exception 'This coin isn''t available'; end if;
    if px <= 0 or px_to <= 0 then raise exception 'Price not available yet'; end if;
    out_amt := round(p_amount * px / px_to * (1 - 0.005), 8);
    if out_amt <= 0 then raise exception 'Amount too small'; end if;
    update public.crypto_wallets set balance = balance - p_amount
     where user_id = uid and symbol = p_symbol and balance >= p_amount;
    if not found then raise exception 'Insufficient % balance', p_symbol; end if;
    insert into public.crypto_wallets (user_id, symbol) values (uid, p_to_symbol) on conflict (user_id, symbol) do nothing;
    update public.crypto_wallets set balance = balance + out_amt where user_id = uid and symbol = p_to_symbol;
    insert into public.crypto_transactions (user_id, symbol, type, amount, description, reference) values
      (uid, p_symbol, 'debit', p_amount, 'Swapped to ' || p_to_symbol, ref),
      (uid, p_to_symbol, 'credit', out_amt, 'Swapped from ' || p_symbol, ref);
    return jsonb_build_object('reference', ref, 'amount', p_amount, 'symbol', p_symbol, 'to_symbol', p_to_symbol, 'to_amount', out_amt);

  elsif p_action = 'sell' then
    if px <= 0 then raise exception 'Price not available yet'; end if;
    usd := p_amount * px;
    fee_usd := usd * 0.01;
    fiat := round((usd - fee_usd) * fx, 2);
    if fiat <= 0 then raise exception 'Amount too small'; end if;
    update public.crypto_wallets set balance = balance - p_amount
     where user_id = uid and symbol = p_symbol and balance >= p_amount;
    if not found then raise exception 'Insufficient % balance', p_symbol; end if;
    update public.profiles set balance = coalesce(balance, 0) + fiat where id = uid;
    insert into public.crypto_transactions (user_id, symbol, type, amount, description, reference)
    values (uid, p_symbol, 'debit', p_amount, 'Sold for ' || fiat || ' ' || coalesce(prof.currency, 'USD'), ref);
    insert into public.transactions (user_id, type, status, amount, currency, description, reference)
    values (uid, 'deposit', 'completed', fiat, coalesce(prof.currency, 'USD'), 'Sold ' || p_amount || ' ' || p_symbol, ref);
    return jsonb_build_object('reference', ref, 'amount', p_amount, 'symbol', p_symbol, 'fiat', fiat, 'currency', coalesce(prof.currency, 'USD'));

  elsif p_action = 'buy' then
    if px <= 0 then raise exception 'Price not available yet'; end if;
    if coalesce(prof.balance, 0) < p_amount then raise exception 'Insufficient balance'; end if;
    usd := p_amount / fx;
    got := round(usd / px, 8);
    if got <= 0 then raise exception 'Amount too small'; end if;
    update public.profiles set balance = balance - p_amount where id = uid;
    insert into public.crypto_wallets (user_id, symbol) values (uid, p_symbol) on conflict (user_id, symbol) do nothing;
    update public.crypto_wallets set balance = balance + got where user_id = uid and symbol = p_symbol;
    insert into public.crypto_transactions (user_id, symbol, type, amount, description, reference)
    values (uid, p_symbol, 'credit', got, 'Bought with ' || p_amount || ' ' || coalesce(prof.currency, 'USD'), ref);
    insert into public.transactions (user_id, type, status, amount, currency, description, reference)
    values (uid, 'withdrawal', 'completed', p_amount, coalesce(prof.currency, 'USD'), 'Bought ' || got || ' ' || p_symbol, ref);
    return jsonb_build_object('reference', ref, 'amount', got, 'symbol', p_symbol, 'fiat', p_amount, 'currency', coalesce(prof.currency, 'USD'));
  end if;

  raise exception 'Unknown action';
end $$;

revoke all on function public.crypto_action(text, text, numeric, text, text) from public, anon;
grant execute on function public.crypto_action(text, text, numeric, text, text) to authenticated;

-- Admin approves or rejects a held send. Rejecting gives the coins back.
create or replace function public.admin_review_crypto_send(p_tx uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t record;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  select * into t from public.crypto_transactions where id = p_tx for update;
  if not found or t.status <> 'pending' or t.type <> 'debit' then raise exception 'This send is no longer pending'; end if;

  if p_approve then
    update public.crypto_transactions
       set status = 'completed', reviewed_at = now(), review_note = p_note,
           description = 'Sent to ' || left(coalesce(t.to_address, ''), 8) || '…' || right(coalesce(t.to_address, ''), 6)
     where id = p_tx;
  else
    update public.crypto_wallets set balance = balance + t.amount where user_id = t.user_id and symbol = t.symbol;
    update public.crypto_transactions
       set status = 'rejected', reviewed_at = now(), review_note = p_note,
           description = 'Send rejected, coins returned'
     where id = p_tx;
  end if;
  return jsonb_build_object('user_id', t.user_id, 'symbol', t.symbol, 'amount', t.amount, 'approved', p_approve);
end $$;

grant execute on function public.admin_review_crypto_send(uuid, boolean, text) to authenticated;
