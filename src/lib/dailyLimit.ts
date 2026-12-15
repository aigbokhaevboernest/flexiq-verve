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
  message: string | null;
};

// Returns null when the check can't be done (offline, migration not applied yet). Callers
// then let the send continue and the database makes the final call.
export const fetchDailyLimit = async (amount = 0, currency?: string | null): Promise<DailyLimitInfo | null> => {
  try {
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
});
