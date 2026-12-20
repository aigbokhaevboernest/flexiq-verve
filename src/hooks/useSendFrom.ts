import { useEffect, useMemo, useState } from "react";
import { useAccount } from "@/hooks/useAccount";
import { getSecondaryAccountTypes } from "@/lib/accountTypes";

export type SendSourceKey = "combined" | "checking_balance" | "savings_balance" | "retirement_balance";

export type SendSource = { key: SendSourceKey; label: string; hint: string; balance: number; disabled?: boolean };

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Same cards as the dashboard carousel: the primary card (the total balance) plus the two
 * secondary cards for this account type. A secondary account that isn't opened yet is listed but can't be picked.
 */
export function getSendSources(profile: any): SendSource[] {
  const opened = (t: string) => profile?.[`${t}_opened`] === true;
  const part = (t: string) => (opened(t) ? num(profile?.[`${t}_balance`]) : 0);
  const own = Math.max(num(profile?.balance), 0);
  const total = Math.round((own + part("checking") + part("savings") + part("retirement")) * 100) / 100;

  const list: SendSource[] = [{ key: "combined", label: "Primary balance", hint: "Total balance", balance: total }];
  for (const t of getSecondaryAccountTypes(profile?.account_type)) {
    list.push({
      key: `${t}_balance` as SendSourceKey,
      label: `${cap(t)} balance`,
      hint: opened(t) ? `${cap(t)} account` : "Not opened yet",
      balance: opened(t) ? num(profile?.[`${t}_balance`]) : 0,
      disabled: !opened(t),
    });
  }
  return list;
}

/** Which account a transfer is paid from, and how much that account holds. */
export function useSendFrom() {
  const { data: account } = useAccount();
  const sources = useMemo(() => getSendSources(account), [account]);
  const [source, setSource] = useState<SendSourceKey>("combined");

  useEffect(() => {
    if (!sources.some((s) => s.key === source && !s.disabled)) setSource("combined");
  }, [sources, source]);

  const current = sources.find((s) => s.key === source) ?? sources[0];
  return { account: account as any, sources, source, setSource, available: current?.balance ?? 0, label: current?.label ?? "Primary balance" };
}
