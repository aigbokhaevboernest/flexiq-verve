-- Request money between Flexiq Verve customers.
-- A customer asks another customer for money. The other customer sees the request, and if they accept
-- and enter their PIN the amount is taken from them and added to the requester, in one step.
-- All changes go through the functions below; nobody can write to the table directly.

create table if not exists public.payment_requests (
  id           uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  payer_id     uuid not null references public.profiles(id) on delete cascade,
  amount       numeric(14,2) not null check (amount > 0),
  currency     text not null,
  note         text,
  status       text not null default 'pending' check (status in ('pending','paid','declined','cancelled')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days',
  responded_at timestamptz,
  payer_tx_id  uuid,
  check (requester_id <> payer_id)
);
create index if not exists payment_requests_payer_idx     on public.payment_requests (payer_id, status, created_at desc);
create index if not exists payment_requests_requester_idx on public.payment_requests (requester_id, status, created_at desc);

alter table public.payment_requests enable row level security;
drop policy if exists "see own payment requests" on public.payment_requests;
create policy "see own payment requests" on public.payment_requests
  for select to authenticated
  using (requester_id = auth.uid() or payer_id = auth.uid() or public.is_admin_user());
revoke all on public.payment_requests from anon, authenticated;
grant select on public.payment_requests to authenticated;

-- Wrong-PIN counter kept in the database (a wrong PIN returns normally so the count is saved)
create table if not exists public.payment_pin_attempts (
  user_id      uuid primary key,
  fails        int not null default 0,
  locked_until timestamptz
);
alter table public.payment_pin_attempts enable row level security;
revoke all on public.payment_pin_attempts from anon, authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'payment_requests') then
    alter publication supabase_realtime add table public.payment_requests;
  end if;
exception when undefined_object then null;
end $$;

-- 1) Ask another customer (by account number) for money
create or replace function public.create_payment_request(p_account_number text, p_amount numeric, p_note text default null)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare
  me     uuid := auth.uid();
  r      public.profiles%rowtype;
  p      public.profiles%rowtype;
  v_amt  numeric(14,2);
  v_note text := nullif(left(trim(coalesce(p_note, '')), 80), '');
  v_id   uuid;
  v_name text;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if not public.is_approved(me) then raise exception 'Your account has not been approved yet'; end if;

  select * into r from public.profiles where id = me;
  if not found then raise exception 'Account not found'; end if;
  if coalesce(r.frozen, false) then raise exception 'Your account is frozen'; end if;

  v_amt := round(coalesce(p_amount, 0), 2);
  if v_amt < 0.01 or v_amt > 1000000 then raise exception 'Enter an amount between 0.01 and 1,000,000'; end if;

  select * into p from public.profiles where account_number = trim(coalesce(p_account_number, '')) and id <> me;
  if not found then raise exception 'We couldn''t find that account'; end if;
  if coalesce(r.currency, 'USD') is distinct from coalesce(p.currency, 'USD') then
    raise exception 'That account uses a different currency, so you can''t request money from it here';
  end if;

  if (select count(*) from public.payment_requests where requester_id = me and status = 'pending') >= 10 then
    raise exception 'You have too many open requests. Cancel some first';
  end if;
  if (select count(*) from public.payment_requests where requester_id = me and payer_id = p.id and status = 'pending') >= 3 then
    raise exception 'You already have open requests to this person';
  end if;

  insert into public.payment_requests (requester_id, payer_id, amount, currency, note)
  values (me, p.id, v_amt, coalesce(r.currency, 'USD'), v_note)
  returning id into v_id;

  v_name := coalesce(nullif(trim(coalesce(r.first_name, '') || ' ' || coalesce(r.last_name, '')), ''), 'A Flexiq Verve customer');
  insert into public.notifications (user_id, title, body, read)
  values (p.id, 'Payment request',
          v_name || ' is requesting ' || to_char(v_amt, 'FM999,999,990.00') || ' ' || coalesce(r.currency, 'USD')
          || coalesce(' for "' || v_note || '"', '') || '. Open Request money to pay or decline.',
          false);

  return jsonb_build_object(
    'id', v_id,
    'payer_name', nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
    'payer_email', p.email,
    'requester_name', v_name
  );
end $$;

-- 2) Accept: check the PIN, take the money from the payer, give it to the requester
create or replace function public.pay_payment_request(p_request_id uuid, p_pin text)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare
  me     uuid := auth.uid();
  q      public.payment_requests%rowtype;
  p      public.profiles%rowtype;
  r      public.profiles%rowtype;
  a      public.payment_pin_attempts%rowtype;
  v_pin  text;
  v_own  numeric; v_chk numeric; v_sav numeric; v_ret numeric;
  t_own  numeric := 0; t_chk numeric := 0; t_sav numeric := 0; t_ret numeric := 0;
  v_left numeric;
  v_out  uuid;
  v_rname text; v_pname text; v_desc text;
begin
  if me is null then raise exception 'Not signed in'; end if;

  select * into q from public.payment_requests where id = p_request_id for update;
  if not found or q.payer_id <> me then raise exception 'Request not found'; end if;
  if q.status <> 'pending' then raise exception 'This request is no longer open'; end if;
  if q.expires_at < now() then raise exception 'This request has expired'; end if;

  select * into p from public.profiles where id = me for update;
  if not found then raise exception 'Account not found'; end if;
  if coalesce(p.frozen, false) then raise exception 'Your account is frozen'; end if;

  -- PIN check with a lock after 5 wrong tries
  insert into public.payment_pin_attempts (user_id) values (me) on conflict do nothing;
  select * into a from public.payment_pin_attempts where user_id = me for update;
  if a.locked_until is not null and a.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'locked',
                              'seconds', ceil(extract(epoch from (a.locked_until - now()))));
  end if;
  v_pin := coalesce(nullif(p.transaction_pin, ''), nullif(p.pin, ''));
  if v_pin is null then raise exception 'Set a PIN first in Settings'; end if;
  if p_pin is distinct from v_pin then
    update public.payment_pin_attempts
       set fails = case when a.fails + 1 >= 5 then 0 else a.fails + 1 end,
           locked_until = case when a.fails + 1 >= 5 then now() + interval '15 minutes' else null end
     where user_id = me;
    if a.fails + 1 >= 5 then
      return jsonb_build_object('ok', false, 'reason', 'locked', 'seconds', 900);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'wrong_pin', 'remaining', 5 - (a.fails + 1));
  end if;
  update public.payment_pin_attempts set fails = 0, locked_until = null where user_id = me;

  select * into r from public.profiles where id = q.requester_id for update;
  if not found then raise exception 'The requester''s account no longer exists'; end if;
  if coalesce(p.currency, 'USD') is distinct from q.currency or coalesce(r.currency, 'USD') is distinct from q.currency then
    raise exception 'The currencies no longer match for this request';
  end if;

  -- Same order as the app: main balance first, then checking, savings, retirement (opened accounts only)
  v_own := greatest(coalesce(p.balance, 0), 0);
  v_chk := case when p.checking_opened   is true then coalesce(p.checking_balance, 0)   else 0 end;
  v_sav := case when p.savings_opened    is true then coalesce(p.savings_balance, 0)    else 0 end;
  v_ret := case when p.retirement_opened is true then coalesce(p.retirement_balance, 0) else 0 end;
  if q.amount > v_own + v_chk + v_sav + v_ret + 0.000001 then raise exception 'Insufficient funds'; end if;

  v_left := q.amount;
  t_own := least(v_left, v_own); v_left := v_left - t_own;
  t_chk := least(v_left, v_chk); v_left := v_left - t_chk;
  t_sav := least(v_left, v_sav); v_left := v_left - t_sav;
  t_ret := least(v_left, v_ret); v_left := v_left - t_ret;
  if v_left > 0.005 then raise exception 'Insufficient funds'; end if;

  v_rname := coalesce(nullif(trim(coalesce(r.first_name, '') || ' ' || coalesce(r.last_name, '')), ''), 'Flexiq Verve customer');
  v_pname := coalesce(nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), 'Flexiq Verve customer');
  v_desc  := 'Payment request' || coalesce(': ' || q.note, '');

  -- The payer's leg first: the daily send limit is checked here and cancels everything if it is exceeded
  insert into public.transactions
    (user_id, type, status, amount, currency, recipient_name, recipient_account, recipient_bank, description, metadata)
  values
    (me, 'transfer_out', 'completed', -q.amount, q.currency, v_rname, r.account_number, 'Flexiq Verve', v_desc,
     jsonb_build_object('internal', true, 'debited', true, 'credited', true, 'receiver_id', r.id, 'payment_request', q.id))
  returning id into v_out;

  update public.profiles
     set balance            = coalesce(balance, 0)            - t_own,
         checking_balance   = coalesce(checking_balance, 0)   - t_chk,
         savings_balance    = coalesce(savings_balance, 0)    - t_sav,
         retirement_balance = coalesce(retirement_balance, 0) - t_ret
   where id = me;

  update public.profiles set balance = coalesce(balance, 0) + q.amount where id = r.id;

  insert into public.transactions
    (user_id, type, status, amount, currency, recipient_name, recipient_account, recipient_bank, description, metadata)
  values
    (r.id, 'transfer_in', 'completed', q.amount, q.currency, v_rname, r.account_number, 'Flexiq Verve', v_desc,
     jsonb_build_object('internal', true, 'source_tx', v_out, 'sender_id', me, 'sender_name', v_pname, 'payment_request', q.id));

  update public.payment_requests
     set status = 'paid', responded_at = now(), payer_tx_id = v_out
   where id = q.id;

  insert into public.notifications (user_id, title, body, read)
  values (r.id, 'Payment request paid',
          v_pname || ' paid your request of ' || to_char(q.amount, 'FM999,999,990.00') || ' ' || q.currency || '.', false);

  return jsonb_build_object('ok', true, 'tx_id', v_out);
end $$;

-- 3) Payer declines, or requester cancels, an open request
create or replace function public.respond_payment_request(p_request_id uuid, p_action text)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  me uuid := auth.uid();
  q  public.payment_requests%rowtype;
  v_who text;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if p_action not in ('decline', 'cancel') then raise exception 'Unknown action'; end if;

  select * into q from public.payment_requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if q.status <> 'pending' then raise exception 'This request is no longer open'; end if;

  if p_action = 'decline' then
    if q.payer_id <> me then raise exception 'Request not found'; end if;
    update public.payment_requests set status = 'declined', responded_at = now() where id = q.id;
    select coalesce(nullif(trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), ''), 'The customer')
      into v_who from public.profiles where id = me;
    insert into public.notifications (user_id, title, body, read)
    values (q.requester_id, 'Payment request declined',
            v_who || ' declined your request of ' || to_char(q.amount, 'FM999,999,990.00') || ' ' || q.currency || '.', false);
  else
    if q.requester_id <> me then raise exception 'Request not found'; end if;
    update public.payment_requests set status = 'cancelled', responded_at = now() where id = q.id;
  end if;
end $$;

revoke all on function public.create_payment_request(text, numeric, text) from public, anon;
revoke all on function public.pay_payment_request(uuid, text)            from public, anon;
revoke all on function public.respond_payment_request(uuid, text)        from public, anon;
grant execute on function public.create_payment_request(text, numeric, text) to authenticated;
grant execute on function public.pay_payment_request(uuid, text)            to authenticated;
grant execute on function public.respond_payment_request(uuid, text)        to authenticated;

-- 4) The customer's own requests (sent and received) with the other person's name
create or replace function public.list_payment_requests()
returns table (
  id uuid, direction text, counterpart_name text, amount numeric, currency text,
  note text, status text, created_at timestamptz, expires_at timestamptz, responded_at timestamptz
)
language sql stable security definer set search_path to 'public'
as $$
  select q.id,
         case when q.payer_id = auth.uid() then 'incoming' else 'outgoing' end,
         coalesce(nullif(trim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, '')), ''), 'Flexiq Verve customer'),
         q.amount, q.currency, q.note,
         case when q.status = 'pending' and q.expires_at < now() then 'expired' else q.status end,
         q.created_at, q.expires_at, q.responded_at
  from public.payment_requests q
  join public.profiles o on o.id = case when q.payer_id = auth.uid() then q.requester_id else q.payer_id end
  where auth.uid() is not null and (q.payer_id = auth.uid() or q.requester_id = auth.uid())
  order by q.created_at desc
  limit 100;
$$;
revoke all on function public.list_payment_requests() from public, anon;
grant execute on function public.list_payment_requests() to authenticated;
