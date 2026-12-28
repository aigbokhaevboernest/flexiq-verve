-- Announcements can target one user (user_id null = everyone) and carry a link.
alter table public.announcements
  add column user_id uuid references auth.users(id) on delete cascade,
  add column link_url text check (char_length(link_url) <= 500 and link_url ~ '^(https://[^[:space:]]+|/([^/\\[:space:]][^[:space:]]*)?)$'),
  add column link_label text check (char_length(link_label) between 1 and 40);
drop policy "anyone reads live announcements" on public.announcements;
create policy "anyone reads live announcements" on public.announcements
  for select to anon, authenticated
  using (active and (ends_at is null or ends_at > now()) and (user_id is null or user_id = auth.uid()));
