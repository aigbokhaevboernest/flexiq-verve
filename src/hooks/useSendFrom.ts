import { useEffect, useMemo, useState } from "react";
import { useAccount } from "@/hooks/useAccount";

export type SendSourceKey = "combined" | "balance" | "checking_balance" | "savings_balance" | "retirement_balance";

export type SendSource = { key: SendSourceKey; label: string; hint: string; balance: number };

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Accounts the user can send from: the primary (shown as Business) plus every opened secondary account. */
export function getSendSources(profile: any): SendSource[] {
  const own = Math.max(num(profile?.balance), 0);
  const checking = profile?.checking_opened === true ? num(profile?.checking_balance) : 0;
  const savings = profile?.savings_opened === true ? num(profile?.savings_balance) : 0;
  const retirement = profile?.retirement_opened === true ? num(profile?.retirement_balance) : 0;
  const list: SendSource[] = [
    { key: "combined", label: "Combined balance", hint: "Total balance", balance: Math.round((own + checking + savings + retirement) * 100) / 100 },
    { key: "balance", label: "Primary balance", hint: "Primary account", balance: own },
  ];
  if (profile?.checking_opened === true) list.push({ key: "checking_balance", label: "Checking", hint: "Checking account", balance: num(profile?.checking_balance) });
  if (profile?.savings_opened === true) list.push({ key: "savings_balance", label: "Savings", hint: "Savings account", balance: num(profile?.savings_balance) });
  if (profile?.retirement_opened === true) list.push({ key: "retirement_balance", label: "Retirement", hint: "Retirement account", balance: num(profile?.retirement_balance) });
  return list;
}

/** Which account a transfer is paid from, and how much that account holds. */
export function useSendFrom() {
  const { data: account } = useAccount();
  const sources = useMemo(() => getSendSources(account), [account]);
  const [source, setSource] = useState<SendSourceKey>("combined");

  // If the chosen account disappears (closed), fall back to the combined balance.
  useEffect(() => {
    if (!sources.some((s) => s.key === source)) setSource("combined");
  }, [sources, source]);

  const current = sources.find((s) => s.key === source) ?? sources[0];
  return { account: account as any, sources, source, setSource, available: current?.balance ?? 0, label: current?.label ?? "Combined balance" };
}
