-- Apply ONLY after the website with the approval flow is live (then move into migrations/).
-- New sign-ups stop creating a profile; approve_registration() creates it.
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

