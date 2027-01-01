-- Locked funds: higher interest (per year). Locks already running keep the rate they were opened with
-- (each lock stores its own annual_rate); only new locks use these.
update public.lock_plans set annual_rate = 15 where duration_days = 30;
update public.lock_plans set annual_rate = 25 where duration_days = 90;
update public.lock_plans set annual_rate = 30 where duration_days = 180;
update public.lock_plans set annual_rate = 35 where duration_days = 365;
