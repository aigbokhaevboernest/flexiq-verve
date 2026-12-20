-- Credits a Flexiq Verve account from an outside app (Tesla Equity withdrawals).
-- Only the service role (the external-credit edge function) can run it.
-- Idempotent: the same p_ref never credits twice.

create unique index if not exists transactions_external_ref_uniq
  on public.transactions ((metadata->>'external_ref'))
  where metadata ? 'external_ref';

create or replace function public.external_credit(
  p_ref text,
  p_account text,
  p_amount numeric,
  p_from_currency text,
  p_sender text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  prof record;
  existing record;
  from_rate numeric := 1;
  to_rate numeric := 1;
  converted numeric;
  tx_id uuid;
begin
  if p_ref is null or length(p_ref) < 8 then raise exception 'bad reference'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'bad amount'; end if;

  -- Already credited for this reference: report it, never credit again.
  select id, amount, currency, user_id into existing
    from public.transactions where metadata->>'external_ref' = p_ref limit 1;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'amount', existing.amount, 'currency', existing.currency);
  end if;

  select id, email, first_name, currency, balance, coalesce(frozen, false) as frozen into prof
    from public.profiles where account_number = p_account for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'error', 'Flexiq Verve account not found');
  end if;
  if prof.frozen then
    return jsonb_build_object('ok', false, 'code', 'frozen', 'error', 'This Flexiq Verve account cannot receive funds');
  end if;

  -- FX: fx_rates is USD -> currency. Same currency needs no conversion.
  if upper(coalesce(p_from_currency, 'USD')) <> upper(coalesce(prof.currency, 'USD')) then
    if upper(p_from_currency) <> 'USD' then
      select rate into from_rate from public.fx_rates
        where base_currency = 'USD' and quote_currency = upper(p_from_currency);
      if from_rate is null then
        return jsonb_build_object('ok', false, 'code', 'no_rate', 'error', 'No exchange rate for ' || p_from_currency);
      end if;
    end if;
    if upper(prof.currency) <> 'USD' then
      select rate into to_rate from public.fx_rates
        where base_currency = 'USD' and quote_currency = upper(prof.currency);
      if to_rate is null then
        return jsonb_build_object('ok', false, 'code', 'no_rate', 'error', 'No exchange rate for ' || prof.currency);
      end if;
    end if;
    converted := round(p_amount / from_rate * to_rate, 2);
  else
    converted := round(p_amount, 2);
  end if;

  update public.profiles set balance = coalesce(balance, 0) + converted where id = prof.id;

  insert into public.transactions
    (user_id, type, status, amount, currency, description, metadata)
  values
    (prof.id, 'transfer_in', 'completed', converted, prof.currency,
     'Credit from Tesla Equity' || case when p_sender is null then '' else ' (' || p_sender || ')' end,
     jsonb_build_object(
       'external_ref', p_ref, 'source', 'tesla_equity',
       'original_amount', p_amount, 'original_currency', upper(coalesce(p_from_currency, 'USD'))))
  returning id into tx_id;

  return jsonb_build_object('ok', true, 'duplicate', false, 'amount', converted, 'currency', prof.currency,
                            'email', prof.email, 'first_name', prof.first_name, 'tx_id', tx_id);
end $$;

revoke all on function public.external_credit(text, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.external_credit(text, text, numeric, text, text) to service_role;
