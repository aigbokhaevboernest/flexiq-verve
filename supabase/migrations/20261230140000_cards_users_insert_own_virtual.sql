-- Users can create their own virtual card (the app inserts it directly). Admins keep their own insert rule.
drop policy if exists "users insert own virtual cards" on public.cards;
create policy "users insert own virtual cards" on public.cards
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and card_type = 'virtual'
    and status = 'active'
    and coalesce(frozen, false) = false
  );
