-- Make sure the beneficiaries table has every column the app saves.
-- Safe to run more than once. Existing rows are kept.
alter table public.beneficiaries
  add column if not exists kind text not null default 'local',
  add column if not exists routing_number text,
  add column if not exists swift_bic text,
  add column if not exists iban text,
  add column if not exists account_name text,
  add column if not exists address text,
  add column if not exists zip_code text,
  add column if not exists bank_zip text,
  add column if not exists account_type text,
  add column if not exists platform text;
