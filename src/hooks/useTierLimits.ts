import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TIERS } from "@/lib/tiers";

export type TierLimit = { daily: number; wallet: number };

export const defaultLimits = (): Record<number, TierLimit> =>
  Object.fromEntries(TIERS.map((t) => [t.level, { daily: t.daily, wallet: t.wallet }]));

// Limits per tier, edited by admins on the admin tier page (table: tier_limits).
// If the table is missing or empty, the defaults from lib/tiers.ts are used.
export const useTierLimits = () =>
  useQuery({
    queryKey: ["tier-limits"],
    staleTime: 60_000,
    queryFn: async () => {
      const out = defaultLimits();
      const { data, error } = await (supabase as any).from("tier_limits").select("level,daily,wallet");
      if (error || !data) return out;
      for (const r of data as any[]) {
        out[Number(r.level)] = { daily: Number(r.daily), wallet: Number(r.wallet) };
      }
      return out;
    },
  });
