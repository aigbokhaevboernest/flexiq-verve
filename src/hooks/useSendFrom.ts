import { useEffect, useMemo, useState } from "react";
import { useAccount } from "@/hooks/useAccount";
import { getSecondaryAccountTypes } from "@/lib/accountTypes";

export type SendSourceKey = "combined" | "balance" | "checking_balance" | "savings_balance" | "retirement_balance";

export type SendSource = { key: SendSourceKey; label: string; hint: string; balance: number; disabled?: boolean };

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * 1) Combined balance (total of everything), 2) the primary account's own balance, then
 * 3) the two secondary cards from the dashboard carousel. A secondary account that isn't opened yet is listed but can't be picked.
 */
export function getSendSources(profile: any): SendSource[] {
  const opened = (t: string) => profile?.[`${t}_opened`] === true;
  const part = (t: string) => (opened(t) ? num(profile?.[`${t}_balance`]) : 0);
  const own = Math.max(num(profile?.balance), 0);
  const total = Math.round((own + part("checking") + part("savings") + part("retirement")) * 100) / 100;

  const ownType = String(profile?.account_type || "").trim();
  const list: SendSource[] = [
    { key: "combined", label: "Combined balance", hint: "Total balance", balance: total },
    { key: "balance", label: "Primary balance", hint: ownType ? `${cap(ownType.toLowerCase())} account` : "Primary account", balance: own },
  ];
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
  return { account: account as any, sources, source, setSource, available: current?.balance ?? 0, label: current?.label ?? "Combined balance" };
}
