-- Money moves on the server only. Customers can no longer write balances from the browser:
--  * debit_primary / refund_primary_debit replace the client-side profiles.update(plan.patch)
--  * convert_funds does currency conversion atomically with the admin fx_rates
--  * credit_currency_wallet (which let anyone credit their own wallet) is no longer callable
--  * credit_internal_transfer only credits when the sender really was debited
--  * a trigger refuses direct balance edits from customers (admins and server code still work)
-- Also tightens support ticket creation.

create table if not exists public.money_debits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  source text not null check (source in ('primary','wallet')),
  wallet_id uuid,
  amount numeric(18,2) not null,
  currency text,
  deltas jsonb not null default '{}'::jsonb,
  refunded boolean not null default false,
  consumed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists money_debits_user_idx on public.money_debits (user_id, created_at desc);
alter table public.money_debits enable row level security;
revoke all on public.money_debits from anon, authenticated;

-- Same order as the app: main, checking, savings, retirement (only opened accounts count).
create or replace function public._debit_primary_internal(p_uid uuid, p_amount numeric, p_source text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  p profiles%rowtype; amt numeric := round(p_amount, 2);
  own numeric; chk numeric; sav numeric; ret numeric; total numeric;
  remaining numeric; take numeric; deltas jsonb := '{}'::jsonb; did uuid; col text; have numeric;
begin
  if amt is null or amt <= 0 then raise exception 'Invalid amount'; end if;
  select * into p from profiles where id = p_uid for update;
  if not found then raise exception 'Account not found'; end if;
  if coalesce(p.frozen, false) then raise exception 'Account frozen'; end if;

  own := coalesce(p.balance, 0);
  chk := case when p.checking_opened is true then coalesce(p.checking_balance, 0) else 0 end;
  sav := case when p.savings_opened is true then coalesce(p.savings_balance, 0) else 0 end;
  ret := case when p.retirement_opened is true then coalesce(p.retirement_balance, 0) else 0 end;

  if p_source is not null and p_source not in ('combined','primary') then
    -- a chosen account: the whole amount must come from it
    if p_source not in ('balance','checking_balance','savings_balance','retirement_balance') then
      raise exception 'Unknown account';
    end if;
    have := case p_source when 'balance' then greatest(own,0)
                          when 'checking_balance' then chk
                          when 'savings_balance' then sav
                          else ret end;
    if p_source <> 'balance' and have = 0 and not (
        (p_source = 'checking_balance' and p.checking_opened is true) or
        (p_source = 'savings_balance' and p.savings_opened is true) or
        (p_source = 'retirement_balance' and p.retirement_opened is true)) then
      raise exception 'Insufficient funds';
    end if;
    if amt > have + 0.000001 then raise exception 'Insufficient funds'; end if;
    deltas := jsonb_build_object(p_source, amt);
  else
    total := own + chk + sav + ret;
    if amt > total + 0.000001 then raise exception 'Insufficient funds'; end if;
    remaining := amt;
    for col, have in
      select * from (values ('balance', greatest(own,0)), ('checking_balance', chk),
                            ('savings_balance', sav), ('retirement_balance', ret)) v(c, a)
    loop
      exit when remaining <= 0;
      take := least(remaining, have);
      if take <= 0 then continue; end if;
      deltas := deltas || jsonb_build_object(col, round(take, 2));
      remaining := round(remaining - take, 2);
    end loop;
    if remaining > 0.005 then raise exception 'Insufficient funds'; end if;
  end if;

  update profiles set
    balance = coalesce(balance,0) - coalesce((deltas->>'balance')::numeric, 0),
    checking_balance = coalesce(checking_balance,0) - coalesce((deltas->>'checking_balance')::numeric, 0),
    savings_balance = coalesce(savings_balance,0) - coalesce((deltas->>'savings_balance')::numeric, 0),
    retirement_balance = coalesce(retirement_balance,0) - coalesce((deltas->>'retirement_balance')::numeric, 0)
  where id = p_uid;

  insert into money_debits (user_id, source, amount, currency, deltas)
  values (p_uid, 'primary', amt, p.currency, deltas) returning id into did;
  return did;
end $$;
revoke all on function public._debit_primary_internal(uuid, numeric, text) from public, anon, authenticated;

create or replace function public.debit_primary(p_amount numeric, p_source text default 'combined')
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  return public._debit_primary_internal(auth.uid(), p_amount, p_source);
end $$;
revoke all on function public.debit_primary(numeric, text) from public, anon;
grant execute on function public.debit_primary(numeric, text) to authenticated;

-- Undo a debit when the rest of a flow failed. Own debit, once, only while still unused, within 10 minutes.
create or replace function public.refund_primary_debit(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d money_debits%rowtype;
begin
  select * into d from money_debits where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Nothing to refund'; end if;
  if d.refunded or d.consumed then raise exception 'Already used'; end if;
  if d.created_at < now() - interval '10 minutes' then raise exception 'Too late to undo'; end if;
  update profiles set
    balance = coalesce(balance,0) + coalesce((d.deltas->>'balance')::numeric, 0),
    checking_balance = coalesce(checking_balance,0) + coalesce((d.deltas->>'checking_balance')::numeric, 0),
    savings_balance = coalesce(savings_balance,0) + coalesce((d.deltas->>'savings_balance')::numeric, 0),
    retirement_balance = coalesce(retirement_balance,0) + coalesce((d.deltas->>'retirement_balance')::numeric, 0)
  where id = d.user_id;
  update money_debits set refunded = true where id = d.id;
end $$;
revoke all on function public.refund_primary_debit(uuid) from public, anon;
grant execute on function public.refund_primary_debit(uuid) to authenticated;

-- Wallet debits are logged too (same behaviour and return value as before).
create or replace function public.debit_currency_wallet(p_wallet_id uuid, p_amount numeric)
returns numeric
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_bal numeric; v_new numeric; v_cur text;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Invalid amount'; end if;
  select balance, currency into v_bal, v_cur from currency_wallets
    where id = p_wallet_id and user_id = v_uid for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_bal < p_amount then raise exception 'Insufficient funds'; end if;
  v_new := round(v_bal - p_amount, 8);
  update currency_wallets set balance = v_new where id = p_wallet_id and user_id = v_uid;
  insert into money_debits (user_id, source, wallet_id, amount, currency)
    values (v_uid, 'wallet', p_wallet_id, round(p_amount, 2), v_cur);
  return v_new;
end $$;

-- Currency conversion between the customer's own balances, priced by the admin fx_rates.
-- p_src_wallet / p_dst_wallet null = the primary account.
create or replace function public.convert_funds(p_src_wallet uuid, p_dst_wallet uuid, p_amount numeric)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); amt numeric := round(p_amount, 2); p profiles%rowtype;
  from_c text; to_c text; r_from numeric; r_to numeric; rate numeric; received numeric; bal numeric;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  if amt is null or amt <= 0 then raise exception 'Invalid amount'; end if;
  if p_src_wallet is null and p_dst_wallet is null then raise exception 'Select two different balances'; end if;
  if p_src_wallet is not distinct from p_dst_wallet then raise exception 'Select two different balances'; end if;

  select * into p from profiles where id = uid for update;
  if not found then raise exception 'Account not found'; end if;
  if coalesce(p.frozen, false) then raise exception 'Account frozen'; end if;

  if p_src_wallet is null then from_c := upper(p.currency);
  else
    select upper(currency), balance into from_c, bal from currency_wallets where id = p_src_wallet and user_id = uid for update;
    if not found then raise exception 'Wallet not found'; end if;
  end if;
  if p_dst_wallet is null then to_c := upper(p.currency);
  else
    select upper(currency) into to_c from currency_wallets where id = p_dst_wallet and user_id = uid for update;
    if not found then raise exception 'Wallet not found'; end if;
  end if;
  if from_c = to_c then raise exception 'Select two different balances'; end if;

  r_from := public.daily_send_units_per_usd(from_c);
  r_to := public.daily_send_units_per_usd(to_c);
  if r_from is null or r_to is null then raise exception 'No exchange rate is available for % to %', from_c, to_c; end if;
  rate := r_to / r_from;
  received := round(amt * rate, 2);
  if received <= 0 then raise exception 'Amount is too small to convert'; end if;

  if p_src_wallet is null then
    perform public._debit_primary_internal(uid, amt, 'combined');
  else
    if bal < amt then raise exception 'Insufficient funds'; end if;
    update currency_wallets set balance = balance - amt where id = p_src_wallet and user_id = uid;
  end if;

  if p_dst_wallet is null then
    update profiles set balance = coalesce(balance,0) + received where id = uid;
  else
    update currency_wallets set balance = balance + received where id = p_dst_wallet and user_id = uid;
  end if;
  return jsonb_build_object('received', received, 'rate', rate, 'from', from_c, 'to', to_c);
end $$;
revoke all on function public.convert_funds(uuid, uuid, numeric) from public, anon;
grant execute on function public.convert_funds(uuid, uuid, numeric) to authenticated;

-- No more self-service wallet crediting.
revoke execute on function public.credit_currency_wallet(uuid, numeric) from public, anon, authenticated;

-- Internal transfers credit the receiver only when the sender was really debited for that amount.
create or replace function public.credit_internal_transfer(p_tx_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  t public.transactions%rowtype; v_receiver uuid; v_amt numeric; v_ccy text; v_receiver_ccy text;
  v_cross boolean; v_debit uuid;
begin
  select * into t from public.transactions where id = p_tx_id for update;
  if not found then raise exception 'transaction not found'; end if;
  if t.user_id <> auth.uid() and not public.is_admin_user() then raise exception 'not allowed'; end if;
  if coalesce(t.metadata->>'internal', 'false') <> 'true' then raise exception 'not an internal transfer'; end if;
  if coalesce(t.metadata->>'credited', 'false') = 'true' then return; end if;

  v_receiver := nullif(t.metadata->>'receiver_id', '')::uuid;
  if v_receiver is null then raise exception 'receiver not resolved'; end if;
  if v_receiver = t.user_id and not public.is_admin_user() then raise exception 'cannot send to yourself'; end if;

  v_cross := coalesce(t.metadata->>'cross_currency', 'false') = 'true';
  if v_cross then
    v_amt := (t.metadata->>'converted_amount')::numeric;
    v_ccy := t.metadata->>'converted_currency';
  else
    v_amt := abs(t.amount);
    v_ccy := t.currency;
  end if;
  if v_amt is null or v_amt <= 0 then raise exception 'invalid credit amount'; end if;

  -- Customers: prove the money left their account first (admins completing a transfer are trusted).
  if not public.is_admin_user() then
    select id into v_debit from money_debits
      where user_id = t.user_id and not refunded and not consumed
        and abs(amount - abs(t.amount)) < 0.005
        and upper(coalesce(currency,'')) = upper(coalesce(t.currency,''))
        and created_at > now() - interval '1 hour'
      order by created_at desc limit 1 for update;
    if v_debit is null then raise exception 'no matching debit for this transfer'; end if;
    update money_debits set consumed = true where id = v_debit;
  end if;

  select currency into v_receiver_ccy from public.profiles where id = v_receiver for update;
  if not found then raise exception 'receiver profile missing'; end if;
  if v_receiver_ccy is not null and v_receiver_ccy is distinct from v_ccy then
    raise exception 'receiver currency mismatch';
  end if;

  update public.profiles set balance = coalesce(balance, 0) + v_amt where id = v_receiver;

  insert into public.transactions
    (user_id, type, status, amount, currency, recipient_name, recipient_account, recipient_bank, description, metadata)
  values
    (v_receiver, 'transfer_in', 'completed', v_amt, v_ccy, t.recipient_name, t.recipient_account, 'Flexiq Verve',
     coalesce(t.description, 'Internal transfer received'),
     jsonb_build_object('internal', true, 'source_tx', t.id, 'sender_id', t.user_id)
     || case when v_cross then jsonb_build_object('cross_currency', true, 'sent_amount', abs(t.amount),
          'sent_currency', t.currency, 'fx_rate', t.metadata->'fx_rate') else '{}'::jsonb end);

  update public.transactions
  set status = 'completed', metadata = coalesce(metadata, '{}'::jsonb) || '{"credited": true}'::jsonb
  where id = p_tx_id;
end $$;

-- Customers cannot edit balances directly any more. Runs with the caller's rights, so code inside
-- SECURITY DEFINER functions (owner role) and the service role pass; browser requests do not.
create or replace function public.guard_profile_balances() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and not public.is_admin_user() then
    if new.balance is distinct from old.balance
       or new.checking_balance is distinct from old.checking_balance
       or new.savings_balance is distinct from old.savings_balance
       or new.retirement_balance is distinct from old.retirement_balance then
      raise exception 'Balances can only be changed by the bank' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_profile_balances on public.profiles;
create trigger guard_profile_balances before update on public.profiles
  for each row execute function public.guard_profile_balances();

-- Support tickets: customers create their own, open and unassigned.
drop policy if exists "tickets insert" on public.support_tickets;
drop policy if exists "users create own tickets" on public.support_tickets;
create policy "users create own tickets" on public.support_tickets
  for insert to authenticated
  with check (auth.uid() = user_id and coalesce(status,'open') = 'open' and assigned_to is null);
