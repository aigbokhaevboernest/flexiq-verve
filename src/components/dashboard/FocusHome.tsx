import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Link } from "react-router-dom";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronRight, CreditCard, Eye, EyeOff, Plus, Search, Snowflake } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney, type SecondaryAccountType } from "@/hooks/useAccount";
import { useSendFrom } from "@/hooks/useSendFrom";
import { sumTransactions, txDirection } from "@/lib/txStats";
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

const NAMES = { primary: "Primary", checking: "Checking", savings: "Savings", retirement: "Retirement" } as const;
const COLORS = { primary: "#38bdf8", checking: "#818cf8", savings: "#34d399", retirement: "#c084fc" } as const;
const LIMIT_KEY = "flexiq:monthly-limit";

const typeLabel = (type: string) =>
  type === "transfer_in" ? "Credit" : type === "transfer_out" ? "Debit" : String(type || "").replace(/_/g, " ");

export default function FocusHome(p: Props) {
  const { user } = useAuth();
  const { sources } = useSendFrom();
  const wallets = sources.filter((s) => s.currency);
  const [hidden, setHidden] = useState(false);
  const [account, setAccount] = useState<keyof typeof NAMES>("primary");
  const [day, setDay] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "in" | "out">("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(() => {
    try { return Number(localStorage.getItem(`${LIMIT_KEY}:${user?.id}`)) || 0; } catch { return 0; }
  });
  const [draft, setDraft] = useState<string | null>(null);

  // Key starts with "recent-tx" so the dashboard's realtime refresh covers it too
  const { data: history = [] } = useQuery<any[]>({
    queryKey: ["recent-tx", user?.id, "focus"],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase.from("transactions").select("*").eq("user_id", user!.id)
        .order("created_at", { ascending: false }).limit(500);
      return data || [];
    },
  });

  const money = (n: number) => (hidden ? "••••" : formatMoney(n, p.currency));

  // Last 7 days of completed spending
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = d.toDateString();
    const rows = history.filter((t) => new Date(t.created_at).toDateString() === key);
    return { key, label: d.toLocaleDateString(undefined, { weekday: "narrow" }), spent: sumTransactions(rows, p.currency).outSum };
  });
  const peak = Math.max(...week.map((d) => d.spent), 1);
  const weekTotal = week.reduce((n, d) => n + d.spent, 0);

  // This month against the user's own limit
  const now = new Date();
  const month = sumTransactions(
    history.filter((t) => {
      const d = new Date(t.created_at);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }),
    p.currency,
  );
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  const left = limit - month.outSum;
  const used = limit > 0 ? Math.min(month.outSum / limit, 1) : 0;

  const saveLimit = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Math.max(Number(draft) || 0, 0);
    setLimit(n);
    setDraft(null);
    try { localStorage.setItem(`${LIMIT_KEY}:${user?.id}`, String(n)); } catch { /* ignore */ }
  };

  // Where the money sits. The total includes opened accounts, so primary is the remainder.
  const opened = p.secondaryTypes.filter((t) => p.accountStates[t].opened);
  const balances = {
    primary: (p.total ?? 0) - opened.reduce((n, t) => n + p.accountStates[t].balance, 0),
    checking: p.accountStates.checking.balance,
    savings: p.accountStates.savings.balance,
    retirement: p.accountStates.retirement.balance,
  };
  const held = ["primary" as const, ...opened];
  const heldSum = held.reduce((n, k) => n + Math.max(balances[k], 0), 0);
  const closed = account !== "primary" && !p.accountStates[account].opened;

  const q = query.trim().toLowerCase();
  const list = history
    .filter((t) => !day || new Date(t.created_at).toDateString() === day)
    .filter((t) => filter === "all" || txDirection(t) === filter)
    .filter((t) => !q || `${t.description} ${t.recipient_name} ${typeLabel(t.type)}`.toLowerCase().includes(q))
    .slice(0, day || q ? 30 : 6);

  const panel = "rounded-3xl border border-border/60 bg-card p-5 shadow-card";

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-3">
        <p className="min-w-0 truncate font-display text-xl font-bold">{p.firstName ? `${p.firstName}’s money` : "Your money"}</p>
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

      <section className="rounded-[2rem] bg-slate-950 p-5 text-white dark:border dark:border-white/10">
        <div className="flex items-center justify-between text-sm text-white/70">
          <span>Total balance</span>
          <button type="button" onClick={() => setHidden((h) => !h)} aria-label={hidden ? "Show balance" : "Hide balance"} className="-m-2 p-2">
            {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {p.total === null ? <Skeleton className="mt-1 h-10 w-52 bg-white/20" /> : (
          <p translate="no" className="notranslate break-all font-display text-4xl font-bold tabular-nums">{money(p.total)}</p>
        )}
        <p className="mt-5 text-xs text-white/60">
          {day ? `Spent ${new Date(day).toLocaleDateString()}: ${money(week.find((d) => d.key === day)?.spent ?? 0)}` : `Spent in the last 7 days: ${money(weekTotal)}`}
        </p>
        <div className="mt-2 flex h-24 items-end gap-2">
          {week.map((d) => (
            <button key={d.key} type="button" aria-pressed={day === d.key} aria-label={`${d.key}, spent ${money(d.spent)}`}
              onClick={() => setDay(day === d.key ? null : d.key)} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className={`w-full rounded-lg transition-all duration-500 ${day === d.key ? "bg-sky-400" : "bg-white/25"}`}
                style={{ height: `${Math.max((d.spent / peak) * 75, 6)}%` }} />
              <span className="text-[10px] text-white/60">{d.label}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-4 gap-2 rounded-3xl bg-muted p-2">
        {p.actions.map((a) => {
          const Icon = a.icon;
          const cls = `flex flex-col items-center gap-1 rounded-2xl bg-card py-3 text-xs font-semibold transition-transform active:scale-95${p.isFrozen || a.disabled ? " opacity-50" : ""}`;
          const inner = (<><Icon className="h-5 w-5 text-primary" /><span className="whitespace-nowrap">{a.label}</span></>);
          const goes = p.isFrozen ? a.allowWhenFrozen : !a.disabled && a.action !== "send";
          if (goes) return <Link key={a.label} to={a.to} className={cls}>{inner}</Link>;
          return (
            <button key={a.label} type="button" className={cls} onClick={p.isFrozen ? p.onFrozen : a.disabled ? p.onUnavailable : p.onSend}>{inner}</button>
          );
        })}
      </div>

      <section className={`${panel} flex items-center gap-4`}>
        <div role="img" aria-label={`${Math.round(used * 100)}% of monthly limit used`} className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full"
          style={{ background: `conic-gradient(${left < 0 ? "#ef4444" : "hsl(var(--primary))"} ${used * 360}deg, hsl(var(--muted)) 0)` }}>
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-card text-sm font-bold">{Math.round(used * 100)}%</span>
        </div>
        <div className="min-w-0 flex-1">
          {draft !== null ? (
            <form onSubmit={saveLimit} className="flex gap-2">
              <input autoFocus type="number" min="0" inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Monthly limit"
                className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base" />
              <button type="submit" className="rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">Save</button>
            </form>
          ) : (
            <>
              <p className="text-sm font-semibold">
                {!limit ? "Set a monthly spending limit" : left < 0 ? `Over your limit by ${money(-left)}` : `${money(left / daysLeft)} a day to stay on track`}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">Spent this month: {money(month.outSum)}{limit ? ` of ${money(limit)}` : ""}</p>
              <button type="button" onClick={() => setDraft(limit ? String(limit) : "")} className="mt-1 text-xs font-semibold text-primary">
                {limit ? "Change limit" : "Set limit"}
              </button>
            </>
          )}
        </div>
      </section>

      <section className={panel}>
        <div className="flex items-center justify-between">
          <h2 className="font-display font-bold">Where your money is</h2>
          <Link to="/dashboard/wallets" aria-label="View currency wallets" className="text-primary"><Plus className="h-5 w-5" /></Link>
        </div>
        <div className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted">
          {heldSum > 0 && held.map((k) => (
            <span key={k} className="transition-all duration-500" style={{ width: `${(Math.max(balances[k], 0) / heldSum) * 100}%`, background: COLORS[k], opacity: account === k ? 1 : 0.55 }} />
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {["primary" as const, ...p.secondaryTypes].map((k) => {
            const isClosed = k !== "primary" && !p.accountStates[k].opened;
            return (
              <button key={k} type="button" aria-pressed={account === k} onClick={() => setAccount(k)}
                className={`rounded-2xl border p-3 text-left ${account === k ? "border-primary bg-primary/5" : "border-border/60"}`}>
                <span className="flex items-center gap-2 text-xs text-muted-foreground"><i className="h-2 w-2 rounded-full" style={{ background: COLORS[k] }} />{NAMES[k]}</span>
                <span translate="no" className="notranslate mt-1 block truncate text-sm font-bold">{isClosed ? "Not opened" : money(balances[k])}</span>
              </button>
            );
          })}
          {wallets.map((w) => (
            <Link key={w.key} to="/dashboard/wallets" className="rounded-2xl border border-border/60 p-3">
              <span className="block text-xs text-muted-foreground">{w.currency} wallet</span>
              <span translate="no" className="notranslate mt-1 block truncate text-sm font-bold">{hidden ? "••••" : formatMoney(w.balance, w.currency)}</span>
            </Link>
          ))}
        </div>
        {closed && (
          <button type="button" onClick={() => p.onOpenAccount(account as SecondaryAccountType)} className="mt-3 h-11 w-full rounded-2xl bg-primary text-sm font-semibold text-primary-foreground">
            Open {NAMES[account]} account
          </button>
        )}
        {account === "retirement" && !closed && (
          <Link to="/dashboard/financial-services" className="mt-3 block text-xs font-semibold text-primary">Connect a retirement account</Link>
        )}
        <p className="mt-3 text-xs capitalize text-muted-foreground">{p.accountType} account •••• {p.lastFour}</p>
      </section>

      <Link to="/dashboard/cards" className={`${panel} flex items-center gap-3`}>
        <CreditCard className="h-6 w-6 shrink-0 text-primary" />
        <span className="min-w-0 text-sm font-semibold">
          {p.cardLoading ? <Skeleton className="h-4 w-28" /> : p.cardNumber ? `Virtual card •••• ${p.cardNumber.replace(/\D/g, "").slice(-4)}` : "Get virtual card"}
          {!p.cardLoading && p.cardNumber && p.cardInactive && <span className="block text-xs text-muted-foreground">Frozen or inactive</span>}
        </span>
        <ChevronRight className="ml-auto h-4 w-4 shrink-0" />
      </Link>

      <section className={panel}>
        <div className="flex items-center justify-between">
          <h2 className="font-display font-bold">Activity</h2>
          <Link to="/dashboard/transactions" className="text-xs font-semibold text-primary">View all</Link>
        </div>
        <label className="mt-3 flex h-10 items-center gap-2 rounded-xl bg-muted px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or description" aria-label="Search activity" className="w-full min-w-0 bg-transparent text-base outline-none" />
        </label>
        <div className="mt-2 flex gap-2">
          {(["all", "in", "out"] as const).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold ${filter === f ? "bg-foreground text-background" : "bg-muted text-muted-foreground"}`}>
              {f === "all" ? "All" : f === "in" ? "Money in" : "Money out"}
            </button>
          ))}
          {day && <button type="button" onClick={() => setDay(null)} className="ml-auto text-xs font-semibold text-primary">Clear day</button>}
        </div>
        {list.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Nothing to show</p>}
        {list.map((t) => {
          const positive = txDirection(t) === "in";
          return (
            <div key={t.id} className="flex items-center gap-3 py-2.5">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${positive ? "bg-success/15 text-success" : "bg-muted"}`}>
                {positive ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{t.description || t.recipient_name || typeLabel(t.type)}</p>
                <p className="text-xs text-muted-foreground">{new Date(t.created_at).toLocaleDateString()} · {TX_STATUS[txStatusKey(t)].label}</p>
              </div>
              <p translate="no" className={`notranslate shrink-0 text-sm font-bold ${positive ? "text-success" : ""}`}>
                {positive ? "+" : "−"}{formatMoney(Math.abs(Number(t.amount)), t.currency || p.currency)}
              </p>
            </div>
          );
        })}
      </section>
    </div>
  );
}
