import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, CalendarClock, Lock, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { PressButton } from "@/components/PressButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Flag, formatMoney } from "@/lib/walletCurrencies";
import { getBalanceBreakdown } from "@/hooks/useTotalBalance";
import { sendEmail } from "@/lib/sendEmail";
import { lockCreatedEmail, lockBrokenEmail, lockMaturedEmail } from "@/lib/lockEmails";

type LockRow = {
  id: string;
  name: string | null;
  amount: number;
  currency: string;
  annual_rate: number;
  duration_days: number;
  maturity_at: string;
  created_at: string;
  broken_at: string | null;
  interest_amount: number;
  status: "active" | "paid_out" | "broken";
  penalty_amount: number;
};
type Plan = { duration_days: number; annual_rate: number; label: string };
type WalletRow = { id: string; currency: string; balance: number };

const DAY = 86_400_000;
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / DAY));
const refOf = (id: string) => id.slice(0, 8).toUpperCase();
// 730 -> "2 years", 365 -> "1 year", anything else -> "N days"
const durationLabel = (d: number) =>
  d % 365 === 0 ? `${d / 365} year${d / 365 > 1 ? "s" : ""}` : `${d} days`;
const progressOf = (l: LockRow) => {
  const start = new Date(l.created_at).getTime();
  const end = new Date(l.maturity_at).getTime();
  if (!(end > start)) return 0;
  return Math.min(100, Math.max(0, ((Date.now() - start) / (end - start)) * 100));
};

const LockedSavings = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();

  const [tab, setTab] = useState<"active" | "history">("active");

  // Create
  const [createOpen, setCreateOpen] = useState(false);
  const [srcKey, setSrcKey] = useState("primary");
  const [planDays, setPlanDays] = useState<number | null>(null);
  const [amount, setAmount] = useState("");
  const [name, setName] = useState("");
  const [showName, setShowName] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [busy, setBusy] = useState(false);

  // Detail / early break (needs a support-issued unlock code, like the Loan Authorization Code)
  const [selected, setSelected] = useState<LockRow | null>(null);
  const [confirmBreak, setConfirmBreak] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);
  const [code, setCode] = useState("");
  const [codeErr, setCodeErr] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["locks", user?.id] });
    qc.invalidateQueries({ queryKey: ["currency-wallets", user?.id] });
    qc.invalidateQueries({ queryKey: ["profile-primary", user?.id] });
    qc.invalidateQueries({ queryKey: ["profile"] });
    qc.invalidateQueries({ queryKey: ["transactions"] });
    qc.invalidateQueries({ queryKey: ["recent-tx"] });
  };

  // Every lock action sends the user an email (never blocks the action if it fails)
  const notify = async (tpl: { subject: string; message: string }) => {
    try {
      if (!user) return;
      const { data: prof } = await (supabase as any)
        .from("profiles").select("first_name,email").eq("id", user.id).maybeSingle();
      const em = prof?.email || user.email || "";
      if (!em) return;
      await sendEmail({ email: em, first_name: prof?.first_name || "", ...tpl });
    } catch {}
  };

  // On open: pay out matured locks, then email each newly matured lock once
  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        await (supabase as any).rpc("mature_my_locks");
        const { data } = await (supabase as any).rpc("claim_matured_lock_emails");
        for (const l of (data || []) as LockRow[]) {
          await notify(
            lockMaturedEmail({
              amount: Number(l.amount),
              currency: l.currency,
              interest: Number(l.interest_amount),
              ref: refOf(l.id),
            }),
          );
        }
      } catch {}
      refresh();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const { data: locks = [], isLoading } = useQuery<LockRow[]>({
    queryKey: ["locks", user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("locked_savings")
        .select("id,name,amount,currency,annual_rate,duration_days,maturity_at,created_at,broken_at,interest_amount,status,penalty_amount")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []) as LockRow[];
    },
  });

  const { data: plans = [] } = useQuery<Plan[]>({
    queryKey: ["lock-plans"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("lock_plans")
        .select("duration_days,annual_rate,label")
        .eq("active", true)
        .order("duration_days");
      if (error) throw error;
      return (data || []) as Plan[];
    },
  });

  const { data: wallets = [] } = useQuery<WalletRow[]>({
    queryKey: ["currency-wallets", user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("currency_wallets")
        .select("id,currency,balance")
        .eq("user_id", user!.id)
        .order("created_at");
      if (error) throw error;
      return (data || []) as WalletRow[];
    },
  });

  const { data: profile } = useQuery<Record<string, any> | null>({
    queryKey: ["profile-primary", user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("profiles").select("*").eq("id", user!.id).maybeSingle();
      if (error) throw error;
      return data || null;
    },
  });

  const primaryCur = String(profile?.currency || "").toUpperCase();
  // Sources: dashboard total (main + opened secondary accounts) + every non-primary currency wallet
  const sources = [
    ...(profile && primaryCur
      ? [{ key: "primary", label: `${primaryCur} · account balance`, currency: primaryCur, balance: getBalanceBreakdown(profile).total }]
      : []),
    ...wallets
      .filter((w) => w.currency !== primaryCur)
      .map((w) => ({ key: w.id, label: `${w.currency} wallet`, currency: w.currency, balance: Number(w.balance) })),
  ];
  const src = sources.find((s) => s.key === srcKey) || sources[0];
  const plan = plans.find((p) => p.duration_days === planDays);
  const amt = Number(amount);
  const estInterest = plan && amt > 0 ? (amt * plan.annual_rate * plan.duration_days) / 36500 : 0;

  const onAmountChange = (raw: string) => {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const [whole, ...rest] = cleaned.split(".");
    setAmount(rest.length ? `${whole}.${rest.join("")}` : whole);
    setCreateErr("");
  };

  const setPct = (pct: number) => {
    if (!src) return;
    const v = Math.floor(((src.balance * pct) / 100) * 100) / 100;
    setAmount(v > 0 ? String(v) : "");
    setCreateErr("");
  };

  const openCreate = () => {
    setSrcKey("primary");
    setPlanDays(plans[0]?.duration_days ?? null);
    setAmount("");
    setName("");
    setShowName(false);
    setCreateErr("");
    setCreateOpen(true);
  };

  const submitLock = async () => {
    if (!src) return setCreateErr("No account available to lock from.");
    if (!plan) return setCreateErr("Choose a lock period.");
    if (!(amt > 0)) return setCreateErr("Enter a valid amount.");
    if (amt > src.balance + 0.000001) return setCreateErr("Insufficient funds.");
    setBusy(true);
    setCreateErr("");
    const isPrimary = src.key === "primary";
    const { error } = await (supabase as any).rpc("lock_funds", {
      p_amount: amt,
      p_duration_days: plan.duration_days,
      p_source: isPrimary ? "primary" : "wallet",
      p_wallet_id: isPrimary ? null : src.key,
      p_name: name.trim() || null,
    });
    setBusy(false);
    if (error) return setCreateErr(error.message || "Could not lock funds. Please try again.");

    const maturityIso = new Date(Date.now() + plan.duration_days * DAY).toISOString();
    toast.success(`${formatMoney(amt, src.currency)} locked until ${fmtDate(maturityIso)}`);
    notify(
      lockCreatedEmail({
        name: name.trim() || null,
        amount: amt,
        currency: src.currency,
        days: plan.duration_days,
        rate: plan.annual_rate,
        interest: estInterest,
        maturityAt: maturityIso,
        ref: "",
      }),
    );
    setCreateOpen(false);
    setTab("active");
    refresh();
  };

  const closeDetail = () => {
    setSelected(null);
    setConfirmBreak(false);
  };

  // Early break needs the unlock code issued by support (checked inside the database function)
  const submitUnlockCode = async () => {
    if (!selected) return;
    const c = code.trim();
    if (!c) return setCodeErr("Enter your unlock code.");
    setCodeBusy(true);
    setCodeErr("");
    const { data, error } = await (supabase as any).rpc("break_lock", { p_lock_id: selected.id, p_code: c });
    setCodeBusy(false);
    if (error) return setCodeErr(error.message || "Could not break the lock. Please try again.");
    if (!data?.ok) return setCodeErr(data?.message || "Invalid unlock code.");

    toast.success("Lock broken", { description: "Principal returned to your balance. Interest forfeited." });
    notify(
      lockBrokenEmail({
        amount: Number(selected.amount),
        currency: selected.currency,
        interest: Number(selected.interest_amount),
        ref: refOf(selected.id),
      }),
    );
    setGateOpen(false);
    setCode("");
    closeDetail();
    setTab("history");
    refresh();
  };

  const active = locks.filter((l) => l.status === "active");
  const history = locks.filter((l) => l.status !== "active");
  const shown = tab === "active" ? active : history;

  // Summary: totals per currency + next unlock
  const totals = active.reduce<Record<string, { principal: number; interest: number }>>((acc, l) => {
    const t = acc[l.currency] || { principal: 0, interest: 0 };
    t.principal += Number(l.amount);
    t.interest += Number(l.interest_amount);
    acc[l.currency] = t;
    return acc;
  }, {});
  const next = [...active].sort((a, b) => new Date(a.maturity_at).getTime() - new Date(b.maturity_at).getTime())[0];

  const row = (l: LockRow) => (
    <button
      key={l.id}
      type="button"
      onClick={() => setSelected(l)}
      className="w-full rounded-3xl bg-card p-5 text-left shadow-elev transition-colors hover:bg-muted/40"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Flag currency={l.currency} className="h-10 w-10" />
          <div className="min-w-0">
            <p className="truncate text-xs font-bold uppercase tracking-widest text-muted-foreground">
              {l.name || `${durationLabel(l.duration_days)} lock`}
            </p>
            <p translate="no" className="mt-1 truncate text-xl font-bold">{formatMoney(l.amount, l.currency)}</p>
            <p className="text-xs text-muted-foreground">
              {l.status === "active"
                ? `Unlocks ${fmtDate(l.maturity_at)} · ${daysLeft(l.maturity_at)}d left`
                : l.status === "paid_out"
                  ? `Matured ${fmtDate(l.maturity_at)} · +${formatMoney(l.interest_amount, l.currency)} interest`
                  : `Broken ${l.broken_at ? fmtDate(l.broken_at) : "early"} · interest forfeited`}
            </p>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
            l.status === "active"
              ? "bg-emerald-500/15 text-emerald-600"
              : l.status === "paid_out"
                ? "bg-primary/10 text-primary"
                : "bg-red-500/10 text-red-600"
          }`}
        >
          {l.status === "active" ? "Active" : l.status === "paid_out" ? "Paid out" : "Broken"}
        </span>
      </div>
      {l.status === "active" && (
        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progressOf(l)}%` }} />
        </div>
      )}
    </button>
  );

  const errBox = (msg: string) => (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{msg}</span>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-md space-y-5 pb-28">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

      <div className="flex items-center justify-between">
        <h1 className="font-display text-xl font-bold">Lock funds</h1>
        <button
          onClick={openCreate}
          disabled={!sources.length}
          className="inline-flex items-center gap-1.5 rounded-2xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> New lock
        </button>
      </div>

      {/* Summary */}
      {active.length > 0 && (
        <div className="rounded-3xl bg-card p-5 shadow-elev">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Total locked</p>
          <div className="mt-2 space-y-1">
            {Object.entries(totals).map(([cur, t]) => (
              <div key={cur} className="flex items-baseline justify-between gap-3">
                <p translate="no" className="text-2xl font-bold">{formatMoney(t.principal, cur)}</p>
                <p className="text-xs font-semibold text-emerald-600">+<span translate="no" className="notranslate">{formatMoney(t.interest, cur)}</span> interest</p>
              </div>
            ))}
          </div>
          {next && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarClock className="h-3.5 w-3.5" />
              Next unlock {fmtDate(next.maturity_at)} · {daysLeft(next.maturity_at)}d left
            </p>
          )}
        </div>
      )}

      {/* Tabs */}
      {locks.length > 0 && (
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1 text-sm font-semibold">
          {(["active", "history"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-xl py-2 capitalize transition-colors ${
                tab === t ? "bg-card shadow-sm" : "text-muted-foreground"
              }`}
            >
              {t} ({t === "active" ? active.length : history.length})
            </button>
          ))}
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-28 w-full rounded-3xl" />
      ) : locks.length === 0 ? (
        <div className="rounded-3xl bg-card p-8 text-center shadow-elev">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
            <Lock className="h-6 w-6" />
          </span>
          <p className="mt-4 font-semibold">No locked funds yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Lock money for a fixed period and earn interest.</p>
        </div>
      ) : shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {tab === "active" ? "No active locks." : "No lock history yet."}
        </p>
      ) : (
        <div className="space-y-3">{shown.map(row)}</div>
      )}

      {/* Create (compact) */}
      <Dialog open={createOpen} onOpenChange={(o) => !busy && setCreateOpen(o)}>
        <DialogContent className="max-h-[85vh] gap-3 overflow-y-auto p-5 font-sans sm:max-w-md">
          <DialogHeader className="space-y-1">
            <DialogTitle>Lock funds</DialogTitle>
            <DialogDescription className="text-xs">
              Locked money can't be spent until the unlock date. Breaking early forfeits the interest and needs an
              unlock code from support.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {createErr && errBox(createErr)}

            <div className="space-y-1">
              <Label htmlFor="l-src">Lock from</Label>
              <select
                id="l-src"
                value={src?.key || ""}
                onChange={(e) => {
                  setSrcKey(e.target.value);
                  setCreateErr("");
                }}
                className="h-11 w-full rounded-xl border border-input bg-background px-4 text-base focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {sources.map((s) => (
                  <option key={s.key} value={s.key}>
                    {`${s.label} — ${formatMoney(s.balance, s.currency)}`}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label>Lock period</Label>
              <div className={`grid gap-2 ${plans.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
                {plans.map((p) => (
                  <button
                    key={p.duration_days}
                    type="button"
                    onClick={() => {
                      setPlanDays(p.duration_days);
                      setCreateErr("");
                    }}
                    className={`rounded-2xl border px-3 py-2 text-left transition-colors ${
                      planDays === p.duration_days ? "border-primary bg-primary/10" : "border-border/60 hover:bg-muted"
                    }`}
                  >
                    <span className="block text-sm font-semibold">{durationLabel(p.duration_days)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.annual_rate}% p.a. · {p.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="l-amt">Amount{src ? ` (${src.currency})` : ""}</Label>
              <Input
                id="l-amt"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(e) => onAmountChange(e.target.value)}
                placeholder="0.00"
                className="h-11 rounded-xl px-4 text-base"
              />
              {/* Quick-fill chips disappear once an amount is entered, keeping the dialog short */}
              {!(amt > 0) && (
                <div className="grid grid-cols-4 gap-2">
                  {[25, 50, 75, 100].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPct(p)}
                      className="rounded-xl border border-border/60 py-1.5 text-xs font-semibold hover:bg-muted"
                    >
                      {p === 100 ? "Max" : `${p}%`}
                    </button>
                  ))}
                </div>
              )}
              {src && (
                <p className="text-xs text-muted-foreground">
                  Available: <span translate="no" className="notranslate">{formatMoney(src.balance, src.currency)}</span>
                  <span>{src.key === "primary" ? " (includes your opened accounts)" : ""}</span>
                </p>
              )}
            </div>

            {showName ? (
              <div className="space-y-1">
                <Label htmlFor="l-name">
                  Goal name <span className="text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="l-name"
                  value={name}
                  maxLength={40}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Rent, Emergency"
                  className="h-11 rounded-xl px-4 text-base"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowName(true)}
                className="text-xs font-medium text-primary"
              >
                + Add goal name
              </button>
            )}

            {plan && amt > 0 && src && (
              <div className="rounded-xl bg-muted/50 px-3 py-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Interest</span>
                  <b translate="no">{formatMoney(estInterest, src.currency)}</b>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">You receive</span>
                  <b translate="no">{formatMoney(amt + estInterest, src.currency)}</b>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Unlocks</span>
                  <b>{fmtDate(new Date(Date.now() + plan.duration_days * DAY).toISOString())}</b>
                </div>
              </div>
            )}

            <PressButton onClick={submitLock} pressed={busy} pressedLabel="Locking funds…" className="h-11 w-full rounded-2xl text-base font-semibold">
              Confirm lock
            </PressButton>
          </div>
        </DialogContent>
      </Dialog>

      {/* Detail + early break */}
      <Dialog open={!!selected && !gateOpen} onOpenChange={(o) => !o && closeDetail()}>
        <DialogContent className="font-sans sm:max-w-md">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{selected.name || `${durationLabel(selected.duration_days)} lock`}</DialogTitle>
                <DialogDescription>
                  {selected.annual_rate}% p.a. · {durationLabel(selected.duration_days)}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-2 rounded-2xl bg-muted/50 p-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Locked</span>
                  <span translate="no" className="font-semibold">{formatMoney(selected.amount, selected.currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {selected.status === "broken" ? "Interest forfeited" : "Interest at maturity"}
                  </span>
                  <span translate="no" className="font-semibold">
                    {formatMoney(
                      selected.status === "broken" ? selected.penalty_amount : selected.interest_amount,
                      selected.currency,
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Reference</span>
                  <span className="font-mono font-semibold">{refOf(selected.id)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Started</span>
                  <span className="font-semibold">{fmtDate(selected.created_at)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {selected.status === "broken" ? "Broken on" : "Unlock date"}
                  </span>
                  <span className="font-semibold">
                    {selected.status === "broken" && selected.broken_at
                      ? fmtDate(selected.broken_at)
                      : fmtDate(selected.maturity_at)}
                  </span>
                </div>
                {selected.status === "active" && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Time left</span>
                    <span className="font-semibold">{daysLeft(selected.maturity_at)} days</span>
                  </div>
                )}
              </div>

              {selected.status === "active" &&
                (confirmBreak ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      Breaking early returns your <span translate="no" className="notranslate">{formatMoney(selected.amount, selected.currency)}</span> but you will lose
                      the <span translate="no" className="notranslate">{formatMoney(selected.interest_amount, selected.currency)}</span> interest. You'll need an unlock code
                      from support.
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <Button variant="outline" className="h-11 rounded-2xl" onClick={() => setConfirmBreak(false)}>
                        Keep locked
                      </Button>
                      <Button
                        variant="destructive"
                        className="h-11 rounded-2xl"
                        onClick={() => {
                          setCode("");
                          setCodeErr("");
                          setGateOpen(true);
                        }}
                      >
                        Break lock
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button variant="outline" className="h-11 w-full rounded-2xl" onClick={() => setConfirmBreak(true)}>
                    Break early
                  </Button>
                ))}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Unlock code gate (works like the Loan Authorization Code) */}
      <Dialog open={gateOpen} onOpenChange={(o) => !codeBusy && setGateOpen(o)}>
        <DialogContent className="font-sans sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Enter unlock code</DialogTitle>
            <DialogDescription>
              To break this lock early you need an unlock code from our support team. Contact support@flexiqverve.com or
              use the Live Chat on your dashboard
              <span>{selected ? ` and quote reference ${refOf(selected.id)}` : ""}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {codeErr && errBox(codeErr)}
            <div className="space-y-1.5">
              <Label htmlFor="l-code">Unlock code</Label>
              <Input
                id="l-code"
                value={code}
                autoComplete="off"
                autoCapitalize="characters"
                onChange={(e) => {
                  setCode(e.target.value);
                  setCodeErr("");
                }}
                placeholder="Enter code"
                className="h-12 rounded-xl px-4 text-base uppercase tracking-widest"
              />
            </div>
            <Button onClick={submitUnlockCode} disabled={codeBusy} className="h-12 w-full rounded-2xl text-base font-semibold">
              {codeBusy ? "Verifying…" : "Unlock funds"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default LockedSavings;
