-- Messages the admin publishes; the website shows the newest live one.
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(message) between 1 and 300),
  tone text not null default 'info' check (tone in ('info','warning')),
  active boolean not null default true,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
grant select on public.announcements to anon, authenticated;
grant insert, update, delete on public.announcements to authenticated;
create policy "anyone reads live announcements" on public.announcements
  for select to anon, authenticated
  using (active and (ends_at is null or ends_at > now()));
create policy "admins manage announcements" on public.announcements
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin'::text))
  with check (public.has_role(auth.uid(), 'admin'::text));
