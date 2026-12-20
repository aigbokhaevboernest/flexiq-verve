import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAccount } from "@/hooks/useAccount";
import { getSecondaryAccountTypes } from "@/lib/accountTypes";

export type SendSourceKey = string; // "balance" | "checking_balance" | "savings_balance" | "retirement_balance" | "wallet:HUF"

export type SendSource = {
  key: SendSourceKey;
  label: string;
  hint: string;
  balance: number;
  disabled?: boolean;
  /** set for digital wallets: their own currency */
  currency?: string;
};

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * 1) the primary account's own balance, 2) the two secondary cards from the dashboard carousel
 * (unopened ones are listed but can't be picked), 3) every digital wallet in another currency.
 */
export function getSendSources(profile: any, wallets: { currency: string; balance: number }[] = []): SendSource[] {
  const opened = (t: string) => profile?.[`${t}_opened`] === true;
  const ownType = String(profile?.account_type || "").trim();
  const primaryCur = String(profile?.currency || "").toUpperCase();

  const list: SendSource[] = [
    { key: "balance", label: "Primary balance", hint: ownType ? `${cap(ownType.toLowerCase())} account` : "Primary account", balance: Math.max(num(profile?.balance), 0) },
  ];
  for (const t of getSecondaryAccountTypes(profile?.account_type)) {
    list.push({
      key: `${t}_balance`,
      label: `${cap(t)} balance`,
      hint: opened(t) ? `${cap(t)} account` : "Not opened yet",
      balance: opened(t) ? num(profile?.[`${t}_balance`]) : 0,
      disabled: !opened(t),
    });
  }
  for (const w of wallets) {
    const cur = String(w.currency).toUpperCase();
    if (cur === primaryCur) continue;
    list.push({ key: `wallet:${cur}`, label: `${cur} wallet`, hint: "Digital wallet", balance: num(w.balance), currency: cur });
  }
  return list;
}

/** Which account a transfer is paid from, and how much that account holds. */
export function useSendFrom() {
  const { user } = useAuth();
  const { data: account } = useAccount();
  const { data: wallets = [] } = useQuery<{ currency: string; balance: number }[]>({
    queryKey: ["currency-wallets", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("currency_wallets").select("id,currency,balance").eq("user_id", user!.id).order("created_at");
      if (error) throw error;
      return data || [];
    },
  });
  const sources = useMemo(() => getSendSources(account, wallets as any[]), [account, wallets]);
  const [source, setSource] = useState<SendSourceKey>("balance");

  useEffect(() => {
    if (!sources.some((s) => s.key === source && !s.disabled)) setSource("balance");
  }, [sources, source]);

  const current = sources.find((s) => s.key === source) ?? sources[0];
  return { account: account as any, sources, source, setSource, available: current?.balance ?? 0, label: current?.label ?? "Primary balance" };
}
