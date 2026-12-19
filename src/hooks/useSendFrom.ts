import { useEffect, useMemo, useState } from "react";
import { useAccount } from "@/hooks/useAccount";

export type SendSourceKey = "balance" | "checking_balance" | "savings_balance" | "retirement_balance";

export type SendSource = { key: SendSourceKey; label: string; hint: string; balance: number };

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Accounts the user can send from: the primary (shown as Business) plus every opened secondary account. */
export function getSendSources(profile: any): SendSource[] {
  const list: SendSource[] = [
    { key: "balance", label: "Business", hint: "Primary account", balance: Math.max(num(profile?.balance), 0) },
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
  const [source, setSource] = useState<SendSourceKey>("balance");

  // If the chosen account disappears (closed), fall back to the primary one.
  useEffect(() => {
    if (!sources.some((s) => s.key === source)) setSource("balance");
  }, [sources, source]);

  const current = sources.find((s) => s.key === source) ?? sources[0];
  return { account: account as any, sources, source, setSource, available: current?.balance ?? 0, label: current?.label ?? "Business" };
}
