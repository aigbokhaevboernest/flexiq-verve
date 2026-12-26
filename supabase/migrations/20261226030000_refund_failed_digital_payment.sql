-- Marking a digital payment "failed" returns the money to the wallet or balance it came from, once.

-- One row per refund. No policies: only the trigger below can touch it.
create table public.digital_payment_refunds (
  payment_id uuid primary key,
  transaction_id uuid not null unique,
  amount numeric not null,
  wallet_id uuid,
  created_at timestamptz not null default now()
);
alter table public.digital_payment_refunds enable row level security;
revoke all on public.digital_payment_refunds from anon, authenticated;

create or replace function public.sync_digital_payment_status()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  t public.transactions%rowtype;
  v_wallet uuid;
begin
  if new.status is not distinct from old.status then return new; end if;
  -- only admins and server code
  if auth.uid() is not null and not (public.is_admin_user() or public.is_admin()) then return new; end if;

  -- A refunded payment cannot be reopened, or the customer would get it for free
  if exists (select 1 from public.digital_payment_refunds r where r.payment_id = new.id) then
    raise exception 'This payment was already refunded. Ask the customer to send it again.';
  end if;

  select * into t
  from public.transactions x
  where x.user_id = new.user_id
    and x.type = 'digital_payment'
    and abs(x.amount) = new.amount
    and x.metadata->>'platform' = new.platform
    and x.created_at between new.created_at - interval '60 seconds' and new.created_at + interval '60 seconds'
  order by abs(extract(epoch from x.created_at - new.created_at))
  limit 1
  for update;

  -- No history row: we cannot tell where it was paid from, so nothing is refunded
  if t.id is null then return new; end if;

  -- If the history row already says failed, it was refunded by that change
  if new.status = 'failed' and t.status <> 'failed'
     and not exists (select 1 from public.digital_payment_refunds r where r.transaction_id = t.id) then
    if t.metadata->>'wallet_withdraw' = 'true' then
      update public.currency_wallets
         set balance = balance + new.amount
       where id = (t.metadata->>'wallet_id')::uuid and user_id = new.user_id and currency = t.currency
       returning id into v_wallet;
      if v_wallet is null then
        raise exception 'The wallet this was paid from no longer exists. Refund it by hand.';
      end if;
    else
      update public.profiles set balance = coalesce(balance, 0) + new.amount where id = new.user_id;
    end if;
    insert into public.digital_payment_refunds (payment_id, transaction_id, amount, wallet_id)
    values (new.id, t.id, new.amount, v_wallet);
  end if;

  perform set_config('app.status_sync', 'on', true);
  update public.transactions set status = new.status where id = t.id;
  perform set_config('app.status_sync', '', true);
  return new;
end $$;
