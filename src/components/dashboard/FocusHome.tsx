import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronRight, CreditCard, Eye, EyeOff, Plus, Snowflake } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney, type SecondaryAccountType } from "@/hooks/useAccount";
import { useSendFrom } from "@/hooks/useSendFrom";
import { txDirection } from "@/lib/txStats";
import { TX_STATUS, txStatusKey } from "@/lib/txStatus";

type Action = { icon: any; label: string; to: string; disabled?: boolean; action?: "send"; allowWhenFrozen?: boolean };

interface Props {
  firstName: string;
  accountType: string;
  lastFour: string;
  currency: string;
  /** null while loading */
  total: number | null;
  secondaryTypes: SecondaryAccountType[];
  accountStates: Record<SecondaryAccountType, { opened: boolean; balance: number }>;
  onOpenAccount: (type: SecondaryAccountType) => void;
  actions: Action[];
  onSend: () => void;
  onFrozen: () => void;
  onUnavailable: () => void;
  onSwitch: () => void;
  isFrozen: boolean;
  cardNumber: string | null;
  cardInactive: boolean;
  cardLoading: boolean;
  moneyIn: number;
  moneyOut: number;
  txs: any[];
}

const NAMES: Record<SecondaryAccountType, string> = { checking: "Checking", savings: "Savings", retirement: "Retirement" };

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === new Date().toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString();
};

const typeLabel = (type: string) =>
  type === "transfer_in" ? "Credit" : type === "transfer_out" ? "Debit" : String(type || "").replace(/_/g, " ");

export default function FocusHome(p: Props) {
  const [hidden, setHidden] = useState(false);
  const [account, setAccount] = useState<"primary" | SecondaryAccountType>("primary");
  const { sources } = useSendFrom();
  const wallets = sources.filter((s) => s.currency);

  const state = account === "primary" ? null : p.accountStates[account];
  const closed = !!state && !state.opened;
  const amount = state ? state.balance : p.total;
  const money = (n: number) => (hidden ? "••••••" : formatMoney(n, p.currency));
  const flow = p.moneyIn + p.moneyOut;

  const chip = (active: boolean) =>
    `shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
      active ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
    }`;

  const groups: Array<{ day: string; items: any[] }> = [];
  for (const t of p.txs) {
    const day = dayLabel(t.created_at);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(t);
    else groups.push({ day, items: [t] });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[hsl(var(--card-surface))] font-semibold uppercase text-white">
          {p.firstName.charAt(0) || "F"}
        </span>
        <p className="min-w-0 truncate font-display font-bold">{p.firstName ? `Hi, ${p.firstName}` : "Hi"}</p>
        <button type="button" onClick={p.onSwitch} className="ml-auto flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold">
          <ArrowLeftRight className="h-3.5 w-3.5" /> Classic
        </button>
      </div>

      {p.isFrozen && (
        <div className="flex items-center gap-3 rounded-2xl border border-sky-300 bg-sky-500/10 px-4 py-3 text-sm">
          <Snowflake className="h-5 w-5 shrink-0 text-sky-600" />
          <p>Your account is frozen. Transactions are disabled. Please contact support.</p>
        </div>
      )}

      <div className="text-center">
        <div className="flex items-center justify-center gap-1 text-sm text-muted-foreground">
          <span>
            {account === "primary" ? "Total balance" : `${NAMES[account]} balance`}
          </span>
          <button type="button" onClick={() => setHidden((h) => !h)} aria-label={hidden ? "Show balance" : "Hide balance"} className="p-2">
            {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        {closed ? (
          <button type="button" onClick={() => p.onOpenAccount(account as SecondaryAccountType)} className="my-1 h-12 rounded-full bg-[hsl(var(--card-surface))] px-6 text-sm font-semibold text-white">
            Open {NAMES[account as SecondaryAccountType]} account
          </button>
        ) : amount === null ? (
          <Skeleton className="mx-auto h-12 w-56" />
        ) : (
          <p translate="no" className="notranslate break-all font-display text-4xl font-bold tabular-nums sm:text-5xl">
            {money(amount)}
          </p>
        )}

        <p className="mt-1 text-xs capitalize text-muted-foreground">
          {p.accountType} account •••• {p.lastFour}
        </p>
        {account === "retirement" && !closed && (
          <Link to="/dashboard/financial-services" className="mt-1 inline-block text-xs font-semibold text-primary">
            Connect an account
          </Link>
        )}

        <div className="mt-3 flex gap-2 overflow-x-auto [justify-content:safe_center]">
          <button type="button" aria-pressed={account === "primary"} onClick={() => setAccount("primary")} className={chip(account === "primary")}>
            Primary
          </button>
          {p.secondaryTypes.map((t) => (
            <button key={t} type="button" aria-pressed={account === t} onClick={() => setAccount(t)} className={chip(account === t)}>
              {NAMES[t]}
            </button>
          ))}
          {wallets.map((w) => (
            <Link key={w.key} to="/dashboard/wallets" className={chip(false)}>
              {w.currency}
            </Link>
          ))}
          <Link to="/dashboard/wallets" className={chip(false)} aria-label="View currency wallets">
            <Plus className="h-4 w-4" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {p.actions.map((a) => {
          const Icon = a.icon;
          const faint = (p.isFrozen || a.disabled) ? " opacity-50" : "";
          const cls = "flex flex-col items-center gap-2 text-xs font-medium" + faint;
          const inner = (
            <>
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[hsl(var(--card-surface))] text-white">
                <Icon className="h-5 w-5" />
              </span>
              <span className="whitespace-nowrap">{a.label}</span>
            </>
          );
          const goes = p.isFrozen ? a.allowWhenFrozen : !a.disabled && a.action !== "send";
          if (goes) return <Link key={a.label} to={a.to} className={cls}>{inner}</Link>;
          return (
            <button key={a.label} type="button" className={cls} onClick={p.isFrozen ? p.onFrozen : a.disabled ? p.onUnavailable : p.onSend}>
              {inner}
            </button>
          );
        })}
      </div>

      <div className="space-y-5 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <Link to="/dashboard/cards" className="flex items-center gap-3 rounded-2xl bg-muted p-3">
          <span className="flex h-9 w-14 shrink-0 items-center justify-center rounded-lg bg-foreground text-background">
            <CreditCard className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            {p.cardLoading ? (
              <Skeleton className="h-4 w-28" />
            ) : p.cardNumber ? (
              <>
                <span className="block text-sm font-semibold">Virtual card</span>
                <span className="block text-xs text-muted-foreground">
                  •••• {p.cardNumber.replace(/\D/g, "").slice(-4)}{p.cardInactive ? " · Frozen or inactive" : ""}
                </span>
              </>
            ) : (
              <span className="block text-sm font-semibold">Get virtual card</span>
            )}
          </span>
          <ChevronRight className="ml-auto h-4 w-4 shrink-0" />
        </Link>

        <div>
          <div className="flex justify-between gap-3 text-xs text-muted-foreground">
            <p>Money in<span translate="no" className="notranslate block text-sm font-bold text-success">{money(p.moneyIn)}</span></p>
            <p className="text-right">Money out<span translate="no" className="notranslate block text-sm font-bold text-foreground">{money(p.moneyOut)}</span></p>
          </div>
          <div className={`mt-2 h-1.5 overflow-hidden rounded-full ${flow > 0 ? "bg-foreground" : "bg-muted"}`}>
            <div className="h-full bg-success" style={{ width: flow > 0 ? `${(p.moneyIn / flow) * 100}%` : 0 }} />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold">Activity</h2>
            <Link to="/dashboard/transactions" className="text-xs font-semibold text-primary">View all</Link>
          </div>
          {groups.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No transactions yet</p>}
          {groups.map((g) => (
            <div key={g.day}>
              <p className="mt-4 text-xs font-semibold text-muted-foreground">{g.day}</p>
              {g.items.map((t) => {
                const positive = txDirection(t) === "in";
                return (
                  <div key={t.id} className="flex items-center gap-3 py-2.5">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${positive ? "bg-success/15 text-success" : "bg-muted"}`}>
                      {positive ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium">{t.description || t.recipient_name || typeLabel(t.type)}</p>
                      <p className="text-xs capitalize text-muted-foreground">{typeLabel(t.type)} · {TX_STATUS[txStatusKey(t)].label}</p>
                    </div>
                    <p translate="no" className={`notranslate shrink-0 text-sm font-bold ${positive ? "text-success" : ""}`}>
                      {positive ? "+" : "−"}{formatMoney(Math.abs(Number(t.amount)), t.currency || p.currency)}
                    </p>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
