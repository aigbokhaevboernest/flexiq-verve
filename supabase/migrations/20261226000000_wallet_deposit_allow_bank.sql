-- Bank transfers are sent as crypto = 'BANK'; the old check rejected them.
alter table public.wallet_deposit_requests drop constraint wallet_deposit_requests_crypto_check;
alter table public.wallet_deposit_requests add constraint wallet_deposit_requests_crypto_check
  check (crypto = any (array['BTC','ETH','USDT','BANK']));
