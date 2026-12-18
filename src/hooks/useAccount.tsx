import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

/**
 * useAccount — single source of truth for account-like fields.
 * Reads from `profiles` per canonical schema (balance, account_number,
 * currency, frozen, status, kyc_status, card_number, expiry, cvv,
 * checking_opened, checking_balance, savings_opened, savings_balance,
 * retirement_opened, retirement_balance, ...).
 *
 * localStorage cache is cleared on any realtime update to prevent
 * stale data from overwriting live freeze/block changes.
 */
export const useAccount = () => {
  const { user } = useAuth();
  const cacheKey = user ? `profileCache:${user.id}` : null;

  return useQuery<any>({
    queryKey: ["profile", user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: true,
    initialData: () => {
      if (!cacheKey) return undefined;
      try {
        const raw = localStorage.getItem(cacheKey);
        if (!raw) return undefined;
        const parsed = JSON.parse(raw);
        // Discard cache if balance or currency was null/missing when saved
        if (parsed?.balance == null || !parsed?.currency) return undefined;
        return parsed;
      } catch {
        return undefined;
      }
    },
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("*")
        .eq("id", user!.id)
        .maybeSingle();
      if (error) throw error;
      // Only write to cache if we have a real balance and currency
      if (data && cacheKey && data.balance != null && data.currency) {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(data));
        } catch {}
      }
      return data;
    },
  });
};

/** Same data as useAccount — kept as alias for old call sites. */
export const useProfile = useAccount;

export type SecondaryAccountType = "checking" | "savings" | "retirement";

/**
 * useOpenAccount — marks a secondary account (checking/savings/retirement)
 * as opened by writing `{type}_opened = true` to the user's profile row in
 * Supabase. This is the single source of truth for opened-state, so it
 * survives refresh and stays consistent everywhere the profile is read.
 */
export const useOpenAccount = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const cacheKey = user ? `profileCache:${user.id}` : null;

  return useMutation({
    mutationFn: async (type: SecondaryAccountType) => {
      if (!user) throw new Error("Not authenticated");
      const column = `${type}_opened`;
      const { data, error } = await (supabase as any)
        .from("profiles")
        .update({ [column]: true })
        .eq("id", user.id)
        .select()
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      if (!user) return;
      if (cacheKey) {
        try { localStorage.removeItem(cacheKey); } catch {}
      }
      if (data) {
        queryClient.setQueryData(["profile", user.id], data);
      }
      queryClient.invalidateQueries({ queryKey: ["profile", user.id] });
    },
  });
};

export const useIsAdmin = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["isAdmin", user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user!.id)
        .eq("role", "admin")
        .maybeSingle();
      if (error) throw error;
      return !!data;
    },
  });
};

export const useVerification = () => {
  const { user } = useAuth();
  return useQuery<any>({
    queryKey: ["id-verification", user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      // Read ALL rows: maybeSingle() errors when a user has more than one row,
      // which made an approved user show as "not started".
      const [{ data: rows, error }, { data: prof }] = await Promise.all([
        (supabase as any).from("id_verifications").select("*").eq("user_id", user!.id),
        (supabase as any).from("profiles").select("kyc_status").eq("id", user!.id).maybeSingle(),
      ]);
      if (error) throw error;
      const list: any[] = rows ?? [];
      // Approved always wins, then the most recently submitted row
      const approved = list.find((r) => r.status === "approved");
      const latest = [...list].sort(
        (x, y) => new Date(y.submitted_at ?? 0).getTime() - new Date(x.submitted_at ?? 0).getTime(),
      )[0];
      const submitted = list.find((r) => r.status && r.status !== "not_started");
      const row = approved ?? (latest && latest.status !== "not_started" ? latest : submitted) ?? latest ?? null;
      // The profile's KYC status also counts, so approved can never fall back to "not started"
      if (prof?.kyc_status === "approved") return { ...(row ?? {}), status: "approved" };
      // "pending" only counts once documents were actually submitted; a brand-new account
      // (profile default) must still read "not started".
      if (
        row &&
        row.status === "not_started" &&
        prof?.kyc_status &&
        prof.kyc_status !== "not_started" &&
        (prof.kyc_status !== "pending" || !!row.submitted_at)
      ) {
        return { ...row, status: prof.kyc_status };
      }
      return row;
    },
  });
};

/**
 * Money formatting — keep identical in the user app and the admin panel.
 * Fixed "en-US" locale so amounts always read 11,000.00 on every device.
 * USD / EUR / GBP / JPY get a clean symbol ($, €, £, ¥).
 * Every other currency (CHF, CAD, AUD, ...) shows CODE + amount so
 * different dollar currencies are never confused with each other.
 */
const SYMBOL_CURRENCIES = new Set(["USD", "EUR", "GBP", "JPY"]);

export const formatMoney = (amount: number, currency = "USD") => {
  const code = (currency || "USD").toUpperCase();
  const value = Number(amount) || 0;
  const digits = code === "JPY" ? 0 : 2;

  if (SYMBOL_CURRENCIES.has(code)) {
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: code,
        currencyDisplay: "narrowSymbol",
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value);
    } catch {
      // fall through to code + number
    }
  }

  const n = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${value < 0 ? "-" : ""}${code} ${n}`;
};

export const currencySymbol = (currency = "USD") => {
  const code = (currency || "USD").toUpperCase();
  if (!SYMBOL_CURRENCIES.has(code)) return code;
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? code;
  } catch {
    return code;
  }
};
