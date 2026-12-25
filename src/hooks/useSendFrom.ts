import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAccount } from "@/hooks/useAccount";
import { getBalanceBreakdown } from "@/hooks/useTotalBalance";

export type SendWallet = { id: string; currency: string; balance: number };

export type SendSource = {
  key: string; // "primary" or "wallet:HUF"
  label: string;
  hint: string;
  balance: number;
  /** set for digital wallets: their own currency */
  currency?: string;
};

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * "Primary" = the total of the primary account and every opened carousel account (same number as the main card),
 * then each digital wallet that holds money, in its own currency.
 */
export function getSendSources(profile: any, wallets: SendWallet[] = []): SendSource[] {
  const primaryCur = String(profile?.currency || "").toUpperCase();
  const list: SendSource[] = [
    { key: "primary", label: "Primary", hint: "Total balance", balance: getBalanceBreakdown(profile).total },
  ];
  for (const w of wallets) {
    const cur = String(w.currency).toUpperCase();
    if (cur === primaryCur || !(num(w.balance) > 0)) continue;
    list.push({ key: `wallet:${cur}`, label: `${cur} wallet`, hint: "Digital wallet", balance: num(w.balance), currency: cur });
  }
  return list;
}

/** Which balance a transfer is paid from: the primary total or one digital wallet (which sets the transfer currency). */
export function useSendFrom() {
  const { user } = useAuth();
  const { data: account, isLoading: accountLoading } = useAccount();
  const { data: wallets = [], isLoading: walletsLoading } = useQuery<SendWallet[]>({
    queryKey: ["currency-wallets", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("currency_wallets").select("id,currency,balance").eq("user_id", user!.id).order("created_at");
      if (error) throw error;
      return (data || []) as SendWallet[];
    },
  });
  const sources = useMemo(() => getSendSources(account, wallets), [account, wallets]);
  const [source, setSource] = useState<string>("primary");

  useEffect(() => {
    if (!sources.some((s) => s.key === source)) setSource("primary");
  }, [sources, source]);

  const current = sources.find((s) => s.key === source) ?? sources[0];
  const wallet = current?.currency ? wallets.find((w) => String(w.currency).toUpperCase() === current.currency) ?? null : null;
  return {
    /** false until the balances have arrived, so a form never shows a made-up zero */
    ready: !accountLoading && !walletsLoading,
    account: account as any,
    sources,
    source,
    setSource,
    available: current?.balance ?? 0,
    /** the digital wallet being used, or null when paying from the primary total */
    wallet,
    /** currency of this transfer */
    currency: (current?.currency || (account as any)?.currency || "USD") as string,
    label: current?.label ?? "Primary",
  };
}
