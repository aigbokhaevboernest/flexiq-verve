-- A default deposit address per coin (set by the admin). A user's own address, when set, wins.
alter table public.crypto_assets add column if not exists default_address text;
