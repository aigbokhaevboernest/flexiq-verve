-- Admin changes the status on digital_payments; copy it to the matching row in transactions.
-- This only updates the history. It must not move money, so the automatic refund is skipped.
create or replace function public.refund_balance_on_failed()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.status_sync', true), '') = 'on' then
    return new;
  end if;
  if new.status = 'failed' and old.status != 'failed' then
    update profiles set balance = balance + abs(new.amount) where id = new.user_id;
  end if;
  return new;
end $$;

create or replace function public.sync_digital_payment_status()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_tx uuid;
begin
  if new.status is not distinct from old.status then return new; end if;
  -- only admins and server code
  if auth.uid() is not null and not (public.is_admin_user() or public.is_admin()) then return new; end if;

  select t.id into v_tx
  from public.transactions t
  where t.user_id = new.user_id
    and t.type = 'digital_payment'
    and abs(t.amount) = new.amount
    and t.metadata->>'platform' = new.platform
    and t.created_at between new.created_at - interval '60 seconds' and new.created_at + interval '60 seconds'
  order by abs(extract(epoch from t.created_at - new.created_at))
  limit 1;

  if v_tx is not null then
    perform set_config('app.status_sync', 'on', true);
    update public.transactions set status = new.status where id = v_tx;
    perform set_config('app.status_sync', '', true);
  end if;
  return new;
end $$;

create trigger sync_digital_payment_status
  after update of status on public.digital_payments
  for each row execute function public.sync_digital_payment_status();
