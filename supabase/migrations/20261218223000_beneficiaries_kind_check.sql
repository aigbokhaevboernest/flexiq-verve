-- The app saves beneficiaries with kind: local, flexiq, digital, fx, wire.
-- The old check constraint rejected some of these ("beneficiaries_kind_check"), so saving failed.
alter table public.beneficiaries drop constraint if exists beneficiaries_kind_check;
alter table public.beneficiaries
  add constraint beneficiaries_kind_check
  check (kind in ('local', 'flexiq', 'digital', 'fx', 'wire'));
