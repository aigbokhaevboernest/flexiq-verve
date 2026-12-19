-- Real crypto actions for the signed-in user: send, swap, sell (into the main balance) and
-- buy (from the main balance). Everything runs in one transaction, with prices read on the server.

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
  fx numeric := 1;
  px numeric;
  px_to numeric;
  ref text := 'CRY-' || extract(epoch from now())::bigint || '-' || upper(substr(md5(random()::text), 1, 4));
  usd numeric;
  fiat numeric;
  fee_usd numeric;
  out_amt numeric;
  got numeric;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount'; end if;
  p_symbol := upper(p_symbol);

  select * into prof from public.profiles where id = uid for update;
  if not found then raise exception 'Account not found'; end if;
  if coalesce(prof.frozen, false) then raise exception 'Your account is frozen'; end if;

  select price_usd into px from public.crypto_assets where symbol = p_symbol and enabled;
  if px is null then raise exception 'This coin isn''t available'; end if;

  -- fiat <-> USD rate for the account currency (1 USD = fx units)
  if coalesce(prof.currency, 'USD') <> 'USD' then
    select rate into fx from public.fx_rates where base_currency = 'USD' and quote_currency = prof.currency;
    if fx is null or fx <= 0 then raise exception 'No exchange rate for your currency yet'; end if;
  end if;

  if p_action = 'send' then
    if p_address is null or length(trim(p_address)) < 14 then raise exception 'Enter a valid wallet address'; end if;
    update public.crypto_wallets set balance = balance - p_amount
     where user_id = uid and symbol = p_symbol and balance >= p_amount;
    if not found then raise exception 'Insufficient % balance', p_symbol; end if;
    insert into public.crypto_transactions (user_id, symbol, type, amount, description, reference)
    values (uid, p_symbol, 'debit', p_amount, 'Sent to ' || left(trim(p_address), 8) || '…' || right(trim(p_address), 6), ref);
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
    -- p_amount is in the account currency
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
