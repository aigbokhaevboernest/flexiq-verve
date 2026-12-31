-- Virtual cards: a customer fills in an application form, an admin approves it, and only then is
-- the card issued. The card created at sign-up starts "pending" and becomes active when an admin
-- activates it. Customers can no longer create cards or edit a card's status/number/CVV/expiry.

create table if not exists public.card_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null,
  phone text not null,
  address text not null,
  city text not null,
  postal_code text not null,
  country text not null,
  purpose text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  card_id uuid,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists card_applications_user_idx on public.card_applications (user_id, created_at desc);
create index if not exists card_applications_status_idx on public.card_applications (status, created_at);

alter table public.card_applications enable row level security;
drop policy if exists "card applications select own or admin" on public.card_applications;
create policy "card applications select own or admin" on public.card_applications
  for select to authenticated using (user_id = auth.uid() or public.is_admin_user());
revoke all on public.card_applications from anon, authenticated;
grant select on public.card_applications to authenticated;

-- Customer submits the form.
create or replace function public.apply_virtual_card(
  p_full_name text, p_phone text, p_address text, p_city text,
  p_postal_code text, p_country text, p_purpose text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); new_id uuid; n int;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  if coalesce(trim(p_full_name),'') = '' or coalesce(trim(p_phone),'') = ''
     or coalesce(trim(p_address),'') = '' or coalesce(trim(p_city),'') = ''
     or coalesce(trim(p_postal_code),'') = '' or coalesce(trim(p_country),'') = ''
     or coalesce(trim(p_purpose),'') = '' then
    raise exception 'Please fill in every field';
  end if;
  if length(p_full_name) > 120 or length(p_purpose) > 500 or length(p_address) > 250 then
    raise exception 'One of the answers is too long';
  end if;
  if exists (select 1 from profiles where id = uid and coalesce(frozen,false)) then
    raise exception 'Your account is frozen. Contact support.';
  end if;
  if exists (select 1 from card_applications where user_id = uid and status = 'pending') then
    raise exception 'You already have a card request waiting for review';
  end if;
  select count(*) into n from cards where user_id = uid and coalesce(status,'') <> 'deleted';
  if n >= 5 then raise exception 'You have reached the maximum number of cards'; end if;

  insert into card_applications (user_id, full_name, phone, address, city, postal_code, country, purpose)
  values (uid, trim(p_full_name), trim(p_phone), trim(p_address), trim(p_city), trim(p_postal_code),
          trim(p_country), trim(p_purpose))
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.apply_virtual_card(text,text,text,text,text,text,text) from public, anon;
grant execute on function public.apply_virtual_card(text,text,text,text,text,text,text) to authenticated;

-- Admin approves (issues the card) or rejects.
create or replace function public.review_card_application(p_id uuid, p_approve boolean, p_note text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare a card_applications; cid uuid; num text;
begin
  if not public.is_admin_user() then raise exception 'Only an administrator can review card requests' using errcode = '42501'; end if;
  select * into a from card_applications where id = p_id for update;
  if not found then raise exception 'Request not found'; end if;
  if a.status <> 'pending' then raise exception 'This request was already reviewed'; end if;

  if p_approve then
    loop
      num := '4' || lpad(floor(random() * 999999999999999)::bigint::text, 15, '0');
      exit when not exists (select 1 from cards where card_number = num);
    end loop;
    insert into cards (user_id, card_number, cvv, expiry, card_holder, card_type, status)
    values (a.user_id, num, lpad(floor(random() * 900 + 100)::text, 3, '0'),
            to_char(now() + interval '4 years', 'MM/YY'), upper(a.full_name), 'virtual', 'active')
    returning id into cid;
    update card_applications set status='approved', card_id=cid, admin_note=nullif(trim(coalesce(p_note,'')),''),
      reviewed_by=auth.uid(), reviewed_at=now() where id = p_id;
    insert into notifications (user_id, title, body)
    values (a.user_id, 'Virtual card approved', 'Your virtual card request was approved. Your new card ending in ' || right(num,4) || ' is ready on the Cards page.');
  else
    update card_applications set status='rejected', admin_note=nullif(trim(coalesce(p_note,'')),''),
      reviewed_by=auth.uid(), reviewed_at=now() where id = p_id;
    insert into notifications (user_id, title, body)
    values (a.user_id, 'Virtual card request declined',
      'Your virtual card request was not approved.' || case when nullif(trim(coalesce(p_note,'')),'') is null then '' else ' Reason: ' || trim(p_note) end);
  end if;
  return cid;
end $$;
revoke all on function public.review_card_application(uuid,boolean,text) from public, anon;
grant execute on function public.review_card_application(uuid,boolean,text) to authenticated;

-- Admin activates the card created at sign-up.
create or replace function public.activate_card(p_card_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c cards;
begin
  if not public.is_admin_user() then raise exception 'Only an administrator can activate cards' using errcode = '42501'; end if;
  select * into c from cards where id = p_card_id for update;
  if not found then raise exception 'Card not found'; end if;
  if c.status <> 'pending' then raise exception 'This card is not waiting for activation'; end if;
  update cards set status = 'active' where id = p_card_id;
  insert into notifications (user_id, title, body)
  values (c.user_id, 'Card activated', 'Your card ending in ' || right(c.card_number,4) || ' is now active and ready to use.');
end $$;
revoke all on function public.activate_card(uuid) from public, anon;
grant execute on function public.activate_card(uuid) to authenticated;

-- Customers may only change their own card's controls, never its status or details.
create or replace function public.guard_card_user_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin_user() then return new; end if;
  if new.user_id is distinct from old.user_id
     or new.status is distinct from old.status
     or new.card_number is distinct from old.card_number
     or new.cvv is distinct from old.cvv
     or new.expiry is distinct from old.expiry
     or new.card_type is distinct from old.card_type then
    raise exception 'Card details can only be changed by an administrator' using errcode = '42501';
  end if;
  if old.status = 'pending' and (new.frozen is distinct from old.frozen) then
    raise exception 'This card is waiting for activation' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_card_user_update on public.cards;
create trigger guard_card_user_update before update on public.cards
  for each row execute function public.guard_card_user_update();

-- Customers can no longer insert cards themselves; they apply instead.
drop policy if exists "users insert own virtual cards" on public.cards;
drop policy if exists "users insert own cards" on public.cards;

-- Sign-up card: created pending, activated by an admin. Also covers customers whose profile already
-- existed when approved (they previously got no card at all).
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
  end if;
  if not exists (select 1 from cards where user_id = r.user_id) then
    insert into cards (user_id, card_number, cvv, expiry, card_holder, card_type, status)
    values (r.user_id, '4' || lpad(floor(random() * 999999999999999)::bigint::text, 15, '0'),
      lpad(floor(random() * 900 + 100)::text, 3, '0'),
      to_char(now() + interval '4 years', 'MM/YY'), upper(holder), 'Virtual', 'pending');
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
