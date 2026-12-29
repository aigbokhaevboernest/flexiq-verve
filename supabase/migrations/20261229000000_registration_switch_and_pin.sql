-- Sign-up now only creates a registration (no profile). The PIN chosen while waiting is kept
-- in a table nobody can read, and copied to the profile on approval.
create table public.registration_pins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin text not null check (pin ~ '^[0-9]{4}$')
);
alter table public.registration_pins enable row level security;
revoke all on public.registration_pins from anon, authenticated;

create or replace function public.set_registration_pin(_pin text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if _pin !~ '^[0-9]{4}$' or not exists (
       select 1 from pending_registrations where user_id = auth.uid() and status = 'pending')
     or exists (select 1 from profiles where id = auth.uid()) then
    raise exception 'The PIN could not be saved' using errcode = '42501';
  end if;
  insert into registration_pins (user_id, pin) values (auth.uid(), _pin)
  on conflict (user_id) do update set pin = excluded.pin;
end $$;
revoke execute on function public.set_registration_pin(text) from public, anon;
grant execute on function public.set_registration_pin(text) to authenticated;

create or replace function public.apply_registration_pin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.pin := coalesce((select pin from registration_pins where user_id = new.id), new.pin);
  delete from registration_pins where user_id = new.id;
  return new;
end $$;
create trigger apply_registration_pin before insert on public.profiles
  for each row execute function public.apply_registration_pin();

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
      false),
    'has_pin', exists (select 1 from profiles where id = auth.uid() and coalesce(pin,'') <> '')
      or exists (select 1 from registration_pins where user_id = auth.uid()));
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
        uname text := nullif(trim(m->>'username'), '');
begin
  if uname is not null and exists (select 1 from profiles where lower(username) = lower(uname)) then
    raise exception 'That User ID is already taken';
  end if;
  insert into pending_registrations (user_id, email, first_name, last_name, username, phone, country,
    currency, account_type, address, city, postal_code, date_of_birth)
  values (new.id, new.email, m->>'first_name', m->>'last_name', uname, m->>'phone', m->>'country',
    coalesce(nullif(m->>'currency',''), 'USD'), coalesce(nullif(m->>'account_type',''), 'savings'),
    m->>'address', m->>'city', m->>'postal_code', m->>'date_of_birth');
  return new;
end $$;

