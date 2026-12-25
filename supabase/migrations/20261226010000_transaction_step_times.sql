-- When each transaction moved to processing, completed, or failed/cancelled.
alter table public.transactions
  add column processing_at timestamptz,
  add column completed_at timestamptz,
  add column ended_at timestamptz;

create or replace function public.stamp_transaction_steps()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    -- Never trust times sent by the client. A row created already finished took no time.
    new.processing_at := case when new.status = 'processing' then new.created_at end;
    new.completed_at  := case when new.status = 'completed' then new.created_at end;
    new.ended_at      := case when new.status in ('failed','cancelled') then new.created_at end;
  elsif new.status is distinct from old.status then
    if new.status = 'processing' then
      new.processing_at := now(); new.completed_at := null; new.ended_at := null;
    elsif new.status = 'completed' then
      new.completed_at := now(); new.ended_at := null;
    elsif new.status in ('failed','cancelled') then
      new.ended_at := now(); new.completed_at := null;
    else
      new.processing_at := null; new.completed_at := null; new.ended_at := null;
    end if;
  end if;
  return new;
end $$;

create trigger stamp_transaction_steps
  before insert or update on public.transactions
  for each row execute function public.stamp_transaction_steps();
