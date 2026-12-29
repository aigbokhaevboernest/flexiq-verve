-- profiles is where the admin panel edits personal details. Carry those edits
-- to the login account and the other copies of the same data.

create or replace function public.sync_profile_identity(_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare p public.profiles; old_email text; new_email text;
begin
  select * into p from public.profiles where id = _id;
  if not found then return; end if;
  select email into old_email from auth.users where id = _id;
  new_email := lower(trim(p.email));

  update auth.users set
    email = coalesce(nullif(new_email, ''), email),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
      'first_name', p.first_name, 'last_name', p.last_name, 'phone', p.phone,
      'country', p.country, 'username', p.username)),
    updated_at = now()
  where id = _id;

  if nullif(new_email, '') is not null and new_email is distinct from lower(old_email) then
    update auth.identities
      set identity_data = identity_data || jsonb_build_object('email', new_email), updated_at = now()
      where user_id = _id and provider = 'email';
    update public.user_roles set email = new_email where lower(email) = lower(old_email);
    update public.user_role set email = new_email where lower(email) = lower(old_email);
    delete from public.password_reset_codes where lower(email) = lower(old_email);
  end if;

  update public.pending_registrations set
    email = coalesce(nullif(new_email, ''), email), first_name = p.first_name,
    last_name = p.last_name, phone = p.phone
  where user_id = _id;
end $$;
revoke all on function public.sync_profile_identity(uuid) from public, anon, authenticated;

create or replace function public.prepare_profile_identity()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.email is distinct from old.email then
    -- Only an admin or server code may change the sign-in email.
    if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
      new.email := old.email;
    else
      new.email := lower(trim(new.email));
      if coalesce(new.email, '') = '' then
        raise exception 'Email cannot be empty';
      end if;
      if exists (select 1 from auth.users where lower(email) = new.email and id <> new.id) then
        raise exception 'That email already belongs to another account';
      end if;
    end if;
  end if;
  -- Keep full_name and first/last name in step, whichever was edited.
  if (new.first_name, new.last_name) is distinct from (old.first_name, old.last_name) then
    new.full_name := trim(concat_ws(' ', trim(new.first_name), trim(new.last_name)));
  elsif new.full_name is distinct from old.full_name and trim(coalesce(new.full_name, '')) <> '' then
    new.first_name := split_part(trim(new.full_name), ' ', 1);
    new.last_name := trim(substr(trim(new.full_name), length(new.first_name) + 1));
  end if;
  return new;
end $$;

create or replace function public.apply_profile_identity()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if (new.email, new.first_name, new.last_name, new.phone, new.country, new.username)
     is distinct from (old.email, old.first_name, old.last_name, old.phone, old.country, old.username) then
    perform public.sync_profile_identity(new.id);
  end if;
  if new.full_name is distinct from old.full_name then
    update public.cards set card_holder = new.full_name where user_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists prepare_profile_identity on public.profiles;
create trigger prepare_profile_identity before update on public.profiles
  for each row execute function public.prepare_profile_identity();
drop trigger if exists apply_profile_identity on public.profiles;
create trigger apply_profile_identity after update on public.profiles
  for each row execute function public.apply_profile_identity();
