-- Rejected payments sent from a digital wallet refund to that wallet,
-- not to the primary balance. Everything else is unchanged.
CREATE OR REPLACE FUNCTION public.admin_fail_transfer(p_tx_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  t public.transactions%rowtype;
begin
  if not public.is_admin_user() then
    raise exception 'admin only';
  end if;

  select * into t from public.transactions where id = p_tx_id for update;
  if not found then raise exception 'transaction not found'; end if;
  if t.status = 'failed' then return; end if;

  -- Money already reached the receiver: don't silently claw it back
  if coalesce(t.metadata->>'credited', 'false') = 'true' then
    raise exception 'receiver already credited; reverse manually';
  end if;

  -- Refund only if the sender was debited (flag set by mark_tx_debited / admin action)
  if coalesce(t.metadata->>'debited', 'false') = 'true' then
    if coalesce(t.metadata->>'wallet_withdraw', 'false') = 'true'
       and (t.metadata->>'wallet_id') is not null then
      -- Sent from a digital wallet: put it back in that wallet
      update public.currency_wallets
         set balance = coalesce(balance, 0) + abs(t.amount)
       where id = (t.metadata->>'wallet_id')::uuid;
    else
      update public.profiles
         set balance = coalesce(balance, 0) + abs(t.amount)
       where id = t.user_id;
    end if;

    update public.transactions
       set metadata = coalesce(metadata, '{}'::jsonb)
                      || '{"debited": false, "refunded": true}'::jsonb
     where id = p_tx_id;
  end if;

  update public.transactions set status = 'failed' where id = p_tx_id;
end
$function$;
