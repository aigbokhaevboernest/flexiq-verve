import { supabase } from "@/integrations/supabase/client";

// The daily sending limit is enforced in the database (see
// supabase/migrations/20261215180000_daily_send_limit.sql). These helpers only let the
// screens tell the customer BEFORE they type a PIN or a code. Even if a check here is
// skipped, the database still refuses an over-limit send.

export type DailyLimitInfo = {
  ok: boolean;
  tier: number;
  currency: string;
  limit: number;
  used: number;
  remaining: number;
  requested: number;
  // The same numbers in the currency being sent (the limit is set in the account currency)
  requested_currency?: string;
  limit_in_requested?: number;
  remaining_in_requested?: number;
  rate_known?: boolean;
  message: string | null;
};

// Asks the server to refresh the stored exchange rates (at most once an hour, and only if the
// refresh-fx-rates function is deployed). Runs once per page load, waits at most 2.5 seconds,
// and never blocks a send if it fails.
let ratesPing: Promise<unknown> | null = null;
const refreshRates = () => {
  if (!ratesPing) {
    const call = (supabase as any).functions.invoke("refresh-fx-rates").catch(() => null);
    ratesPing = Promise.race([call, new Promise((r) => setTimeout(r, 2500))]);
  }
  return ratesPing;
};

// Returns null when the check can't be done (offline, migration not applied yet). Callers
// then let the send continue and the database makes the final call.
export const fetchDailyLimit = async (amount = 0, currency?: string | null): Promise<DailyLimitInfo | null> => {
  try {
    await refreshRates();
    const { data, error } = await (supabase as any).rpc("daily_send_check", {
      _amount: Number.isFinite(amount) ? amount : 0,
      _currency: currency || null,
    });
    if (error || !data) return null;
    return data as DailyLimitInfo;
  } catch {
    return null;
  }
};

// Ready-made toast for a refused send
export const dailyLimitToast = (lim: DailyLimitInfo) => ({
  title: "Daily sending limit reached",
  description:
    lim.message ||
    `Your daily limit is ${lim.limit.toLocaleString()} ${lim.currency}. You can send up to ${lim.remaining.toLocaleString()} ${lim.currency} more today.`,
  variant: "destructive" as const,
});S
