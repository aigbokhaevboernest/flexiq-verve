-- Live prices: crypto-prices edge function refreshes price_usd; live_price = false keeps a manual price.
alter table public.crypto_assets add column if not exists live_price boolean not null default true;
alter table public.crypto_assets add column if not exists price_updated_at timestamptz;
