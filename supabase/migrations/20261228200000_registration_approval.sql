-- Registration approval: sign-ups wait in pending_registrations; a profile is created on approval.

-- Anyone could insert any profile row (including an approved or admin one). Profiles are now
-- created only by approve_registration() and by admins (admin_insert_profile).
drop policy if exists "user_insert_profile" on public.profiles;
drop policy if exists "Allow insert on signup" on public.profiles;

create table public.pending_registrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  email text not null,
  first_name text, last_name text, username text, phone text, country text, currency text,
  account_type text, address text, city text, postal_code text, date_of_birth text,
  email_verified boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index pending_registrations_username_uniq
  on public.pending_registrations (lower(username)) where status = 'pending';
alter table public.pending_registrations enable row level security;
revoke all on public.pending_registrations from anon, authenticated;
grant select on public.pending_registrations to authenticated;  -- all writes go through functions
create policy "read own registration" on public.pending_registrations
  for select to authenticated using (user_id = auth.uid());
create policy "admins read registrations" on public.pending_registrations
  for select to authenticated using (public.has_role(auth.uid(), 'admin'::text));

-- Until the new website is live, sign-up still creates the profile (status pending) AND the
-- registration row. supabase/pending/registration_switch.sql removes the profile part.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into profiles (id, email, first_name, last_name, username, phone, country, currency,
    account_type, address, city, postal_code, full_name, account_number, balance, status, kyc_status,
    default_verification_code, cot_enabled, imf_enabled, tax_enabled, itc_enabled, role, user_id,
    pin, frozen)
  values (new.id, new.email, coalesce(m->>'first_name',''), coalesce(m->>'last_name',''),
    nullif(trim(m->>'username'),''), coalesce(m->>'phone',''), coalesce(m->>'country',''),
    coalesce(m->>'currency','USD'), coalesce(m->>'account_type','savings'), coalesce(m->>'address',''),
    coalesce(m->>'city',''), coalesce(m->>'postal_code',''),
    coalesce(m->>'first_name','') || ' ' || coalesce(m->>'last_name',''),
    lpad(floor(random() * 9000000000 + 1000000000)::text, 10, '0'), 0, 'active', 'pending',
    lpad(floor(random() * 900000 + 100000)::text, 6, '0'), false, false, false, false, 'user',
    new.id, '', false);
  insert into cards (user_id, card_number, cvv, expiry, card_holder, card_type, status)
  values (new.id, '4' || lpad(floor(random() * 999999999999999)::bigint::text, 15, '0'),
    lpad(floor(random() * 900 + 100)::text, 3, '0'), to_char(now() + interval '4 years', 'MM/YY'),
    coalesce(m->>'first_name','') || ' ' || coalesce(m->>'last_name',''), 'Virtual', 'active');
  insert into pending_registrations (user_id, email, first_name, last_name, username, phone, country,
    currency, account_type, address, city, postal_code, date_of_birth)
  values (new.id, new.email, m->>'first_name', m->>'last_name', nullif(trim(m->>'username'),''),
    m->>'phone', m->>'country', coalesce(nullif(m->>'currency',''), 'USD'),
    coalesce(nullif(m->>'account_type',''), 'savings'), m->>'address', m->>'city', m->>'postal_code',
    m->>'date_of_birth');
  return new;
end $$;

create or replace function public.sync_registration_email_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update pending_registrations set email_verified = new.email_verified where user_id = new.id;
  return new;
end $$;
create trigger sync_registration_email_verified after update of email_verified on public.profiles
  for each row execute function public.sync_registration_email_verified();

create or replace function public.get_email_by_username(_username text) returns text
language sql security definer set search_path = public as $$
  select email from (
    select email, 1 as o from profiles where lower(username) = lower(_username)
    union all
    select email, 2 from pending_registrations where lower(username) = lower(_username)
  ) x order by o limit 1;
$$;

-- Internal: may this account use banking features?
create or replace function public.is_approved(_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role(_uid, 'admin'::text)
      or exists (select 1 from profiles where id = _uid and application_status = 'approved');
$$;
revoke execute on function public.is_approved(uuid) from public, anon, authenticated;

-- What the website asks about the signed-in user (never about anyone else).
create or replace function public.my_account_state() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'status', case
      when public.is_approved(auth.uid()) then 'approved'
      when exists (select 1 from pending_registrations where user_id = auth.uid() and status = 'rejected')
        or exists (select 1 from profiles where id = auth.uid() and application_status = 'rejected') then 'rejected'
      else 'pending' end,
    'email_verified', coalesce(
      (select email_verified from profiles where id = auth.uid()),
      (select email_verified from pending_registrations where user_id = auth.uid()),
      false));
$$;
revoke execute on function public.my_account_state() from public, anon;
grant execute on function public.my_account_state() to authenticated;

-- Server-side block: pending and rejected accounts can't create or change banking records,
-- even through security-definer functions. (Server code has no user id and passes.)
create or replace function public.require_approved_caller() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role'
     and not public.is_approved(auth.uid()) then
    raise exception 'Your account has not been approved yet' using errcode = '42501';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['transactions','deposit_requests','wallet_deposit_requests','loans',
    'digital_payments','beneficiaries','currency_wallets','cards','crypto_wallets',
    'crypto_transactions','locked_savings','tier_upgrade_requests','id_verifications'] loop
    execute format('create trigger require_approved_caller before insert or update on public.%I
      for each row execute function public.require_approved_caller()', t);
  end loop;
end $$;

-- Approve: one transaction, row locked, so it can never create two accounts.
create or replace function public.approve_registration(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r pending_registrations; acct text; holder text;
begin
  if not public.has_role(auth.uid(), 'admin'::text) then
    raise exception 'Only an administrator can approve registrations' using errcode = '42501';
  end if;
  select * into r from pending_registrations where id = _id for update;
  if not found then raise exception 'Registration not found'; end if;
  if r.status = 'approved' then raise exception 'This registration is already approved'; end if;
  holder := trim(coalesce(r.first_name,'') || ' ' || coalesce(r.last_name,''));

  if exists (select 1 from profiles where id = r.user_id) then
    update profiles set application_status = 'approved' where id = r.user_id;
  else
    loop
      acct := lpad(floor(random() * 9000000000 + 1000000000)::text, 10, '0');
      exit when not exists (select 1 from profiles where account_number = acct);
    end loop;
    insert into profiles (id, email, first_name, last_name, username, phone, country, currency,
      account_type, address, city, postal_code, date_of_birth, full_name, account_number, balance,
      status, application_status, kyc_status, default_verification_code, cot_enabled, imf_enabled,
      tax_enabled, itc_enabled, role, user_id, pin, frozen, email_verified)
    values (r.user_id, r.email, coalesce(r.first_name,''), coalesce(r.last_name,''), r.username,
      coalesce(r.phone,''), coalesce(r.country,''), r.currency, r.account_type,
      coalesce(r.address,''), coalesce(r.city,''), coalesce(r.postal_code,''),
      nullif(r.date_of_birth,''), holder, acct, 0, 'active', 'approved', 'pending',
      lpad(floor(random() * 900000 + 100000)::text, 6, '0'), false, false, false, false,
      'user', r.user_id, '', false, r.email_verified);
    insert into cards (user_id, card_number, cvv, expiry, card_holder, card_type, status)
    values (r.user_id, '4' || lpad(floor(random() * 999999999999999)::bigint::text, 15, '0'),
      lpad(floor(random() * 900 + 100)::text, 3, '0'),
      to_char(now() + interval '4 years', 'MM/YY'), holder, 'Virtual', 'active');
  end if;
  if not exists (select 1 from profiles where id = r.user_id and application_status = 'approved') then
    raise exception 'The account could not be activated';
  end if;
  if not exists (select 1 from id_verifications where user_id = r.user_id) then
    insert into id_verifications (user_id, status, legal_first_name, legal_last_name, date_of_birth, document_country)
    values (r.user_id, 'not_started', r.first_name, r.last_name, nullif(r.date_of_birth,''), r.country);
  end if;
  update pending_registrations set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
    where id = _id;
end $$;

create or replace function public.reject_registration(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r pending_registrations;
begin
  if not public.has_role(auth.uid(), 'admin'::text) then
    raise exception 'Only an administrator can reject registrations' using errcode = '42501';
  end if;
  select * into r from pending_registrations where id = _id for update;
  if not found then raise exception 'Registration not found'; end if;
  if r.status <> 'pending' then raise exception 'This registration was already reviewed'; end if;
  update profiles set application_status = 'rejected' where id = r.user_id;
  update pending_registrations set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now()
    where id = _id;
end $$;

-- Delete: removes an unapproved sign-up completely, so the email can register again.
create or replace function public.delete_registration(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r pending_registrations;
begin
  if not public.has_role(auth.uid(), 'admin'::text) then
    raise exception 'Only an administrator can delete registrations' using errcode = '42501';
  end if;
  select * into r from pending_registrations where id = _id for update;
  if not found then raise exception 'Registration not found'; end if;
  if r.status = 'approved' or public.is_approved(r.user_id) then
    raise exception 'This account is approved. Manage it from the Users page.';
  end if;
  if exists (select 1 from transactions where user_id = r.user_id)
     or exists (select 1 from profiles where id = r.user_id and coalesce(balance,0) <> 0) then
    raise exception 'This account has money history and cannot be deleted here';
  end if;
  delete from profiles where id = r.user_id;
  delete from auth.users where id = r.user_id;  -- cascades to this registration
end $$;

revoke execute on function public.approve_registration(uuid), public.reject_registration(uuid),
  public.delete_registration(uuid) from public, anon;
grant execute on function public.approve_registration(uuid), public.reject_registration(uuid),
  public.delete_registration(uuid) to authenticated;

-- Accounts already waiting keep their profile row and also appear in the new list.
insert into public.pending_registrations (user_id, email, first_name, last_name, username, phone, country,
  currency, account_type, address, city, postal_code, date_of_birth, email_verified, status, created_at)
select p.id, coalesce(p.email, u.email), p.first_name, p.last_name, nullif(p.username,''), p.phone, p.country,
  coalesce(p.currency,'USD'), coalesce(p.account_type,'savings'), p.address, p.city, p.postal_code,
  p.date_of_birth, p.email_verified,
  case when p.application_status = 'rejected' then 'rejected' else 'pending' end, p.created_at
from public.profiles p join auth.users u on u.id = p.id
where p.application_status <> 'approved' and not public.has_role(p.id, 'admin'::text);
