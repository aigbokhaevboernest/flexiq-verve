import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, ArrowLeftRight, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAccount } from "@/hooks/useAccount";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { sendEmail } from "@/lib/sendEmail";
import { getBalanceBreakdown, planDeduction } from "@/hooks/useTotalBalance";
import { Flag, currencyName, formatMoney } from "@/lib/walletCurrencies";

const SUPPORT_EMAIL = "support@flexiqverve.com";
// profiles column credited when converting INTO the primary account
const PRIMARY_CREDIT_FIELD = "balance";

type WalletRow = { id: string; currency: string; balance: number };
type Ent = { currency: string; kind: "primary" | "wallet"; id?: string; balance: number };

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const rpcFail = (err: any, fallback: string) => {
  const missing = /could not find the function|PGRST202/i.test(`${err?.code ?? ""} ${err?.message ?? ""}`);
  return new Error(missing ? "Conversion is temporarily unavailable. Please contact support." : err?.message || fallback);
};

const Convert = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: account } = useAccount();
  const frozen = !!(account as any)?.frozen;

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ sent: string; got: string } | null>(null);

  useEffect(() => {
    if (!frozen) return;
    toast("Account frozen", {
      description: "Your account has been frozen. most transactions and features are disabled. Please contact support.",
      duration: 5000,
      style: { background: "#ff8503", color: "#ffffff", border: "none" },
      classNames: { title: "text-white font-semibold", description: "text-white/90" },
    });
    navigate("/dashboard", { replace: true });
  }, [frozen, navigate]);

  const { data: wallets, isLoading: walletsLoading } = useQuery<WalletRow[]>({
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

  const { data: profile, isLoading: profileLoading } = useQuery<Record<string, any> | null>({
    queryKey: ["profile-primary", user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("profiles").select("*").eq("id", user!.id).maybeSingle();
      if (error) throw error;
      return data || null;
    },
  });

  const primaryCurrency = String(profile?.currency || "").toUpperCase();
  const primaryBalance = Number(profile ? getBalanceBreakdown(profile as any).total ?? 0 : 0);

  const entities: Ent[] = useMemo(
    () => [
      ...(primaryCurrency ? [{ currency: primaryCurrency, kind: "primary", balance: primaryBalance } as Ent] : []),
      ...(wallets || [])
        .filter((w) => w.currency.toUpperCase() !== primaryCurrency)
        .map((w) => ({ currency: w.currency.toUpperCase(), kind: "wallet", id: w.id, balance: Number(w.balance) }) as Ent),
    ],
    [wallets, primaryCurrency, primaryBalance],
  );

  // Pick sensible defaults once balances load: first funded balance -> another balance
  useEffect(() => {
    if (entities.length < 2 || from) return;
    const src = entities.find((e) => e.balance > 0) || entities[0];
    setFrom(src.currency);
    setTo(entities.find((e) => e.currency !== src.currency)!.currency);
  }, [entities, from]);

  const fromEnt = entities.find((e) => e.currency === from);
  const toEnt = entities.find((e) => e.currency === to);

  // Rates: admin fx_rates (USD -> quote) overridden by the live API, same as the wallet page
  const { data: liveRates, isLoading: liveLoading } = useQuery({
    queryKey: ["fx_live"],
    queryFn: async () => {
      const r = await fetch("https://open.er-api.com/v6/latest/USD");
      if (!r.ok) throw new Error("rates");
      const j = await r.json();
      return j?.rates as Record<string, number>;
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  const { data: fxRows = [], isLoading: fxLoading } = useQuery({
    queryKey: ["fx_rates"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("fx_rates").select("*");
      return (data || []) as any[];
    },
  });
  const usdRates = useMemo(() => {
    const m: Record<string, number> = { USD: 1 };
    fxRows.forEach((r: any) => {
      m[r.quote_currency] = Number(r.rate);
    });
    if (liveRates) Object.assign(m, liveRates);
    return m;
  }, [fxRows, liveRates]);
  const rateLoading = liveLoading || fxLoading;
  const rate: number | null = useMemo(() => {
    if (!from || !to || from === to) return null;
    const f = usdRates[from];
    const t = usdRates[to];
    return f > 0 && t > 0 ? t / f : null;
  }, [usdRates, from, to]);

  const amt = Number(amount) || 0;
  const fromBalance = fromEnt?.balance ?? 0;
  const received = rate && amt > 0 ? round2(amt * rate) : 0;
  const loading = !user || walletsLoading || profileLoading;

  const other = (cur: string) => entities.find((e) => e.currency !== cur)?.currency || "";
  const clearErrors = () => {
    setAmountError("");
    setError("");
  };
  const onFrom = (v: string) => {
    setFrom(v);
    if (v === to) setTo(other(v));
    clearErrors();
  };
  const onTo = (v: string) => {
    setTo(v);
    if (v === from) setFrom(other(v));
    clearErrors();
  };
  const swap = () => {
    setFrom(to);
    setTo(from);
    clearErrors();
  };
  const onAmount = (raw: string) => {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const [whole, ...rest] = cleaned.split(".");
    setAmount(rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole);
    clearErrors();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !user) return;
    setError("");
    const src = fromEnt;
    const dst = toEnt;
    if (!src || !dst || src.currency === dst.currency) return setError("Select two different balances.");
    if (!amt || amt <= 0) return setAmountError("Enter a valid amount");
    if (amt > fromBalance + 0.000001) return setAmountError("Insufficient funds");
    if (!rate) return setError(`No exchange rate is available for ${from} → ${to} right now.`);
    if (!(received > 0)) return setAmountError("Amount is too small to convert");

    setBusy(true);
    try {
      const { data: freshProfile, error: pErr } = await (supabase as any)
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      if (pErr || !freshProfile) throw new Error("Could not verify your account balance. Please try again.");

      let newPrimaryValue = 0;
      if (dst.kind === "primary") {
        const cur = Number((freshProfile as any)[PRIMARY_CREDIT_FIELD]);
        if (!Number.isFinite(cur)) throw new Error("Conversion into your primary account is unavailable right now.");
        newPrimaryValue = round2(cur + received);
      }

      // 1. Debit the source (with a way to put it back)
      let undo: () => Promise<void>;
      if (src.kind === "primary") {
        const plan = planDeduction(freshProfile as any, amt);
        if (!plan.ok) throw new Error("Insufficient funds");
        const { error: uErr } = await (supabase as any).from("profiles").update(plan.patch).eq("id", user.id);
        if (uErr) throw new Error(uErr.message || "Your account could not be debited. Please try again.");
        const original = Object.fromEntries(Object.keys(plan.patch).map((k) => [k, (freshProfile as any)[k]]));
        undo = async () => {
          await (supabase as any).from("profiles").update(original).eq("id", user.id);
        };
      } else {
        const { error: dErr } = await (supabase as any).rpc("debit_currency_wallet", {
          p_wallet_id: src.id,
          p_amount: amt,
        });
        if (dErr) throw rpcFail(dErr, "Your wallet could not be debited. Please try again.");
        undo = async () => {
          await (supabase as any).rpc("credit_currency_wallet", { p_wallet_id: src.id, p_amount: amt });
        };
      }

      // 2. Credit the destination; roll the source back if it fails
      try {
        if (dst.kind === "wallet") {
          const { error: cErr } = await (supabase as any).rpc("credit_currency_wallet", {
            p_wallet_id: dst.id,
            p_amount: received,
          });
          if (cErr) throw rpcFail(cErr, "The conversion could not be completed. Please try again.");
        } else {
          const { error: cErr } = await (supabase as any)
            .from("profiles")
            .update({ [PRIMARY_CREDIT_FIELD]: newPrimaryValue })
            .eq("id", user.id);
          if (cErr) throw new Error(cErr.message || "The conversion could not be completed. Please try again.");
        }
      } catch (creditErr) {
        try {
          await undo();
        } catch {}
        throw creditErr;
      }

      // 3. History: two linked rows (best effort, money has already moved)
      try {
        const pairId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
        const desc = `Converted ${amt} ${src.currency} → ${received} ${dst.currency}`;
        await (supabase as any).from("transactions").insert([
          {
            user_id: user.id,
            type: "fx",
            status: "completed",
            amount: -amt,
            currency: src.currency,
            fx_rate: rate,
            converted_amount: received,
            converted_currency: dst.currency,
            description: desc,
            metadata: { conversion: true, pair_id: pairId, direction: "out", from: src.currency, to: dst.currency },
          },
          {
            user_id: user.id,
            type: "fx",
            status: "completed",
            amount: received,
            currency: dst.currency,
            fx_rate: rate,
            converted_amount: amt,
            converted_currency: src.currency,
            description: desc,
            metadata: { conversion: true, pair_id: pairId, direction: "in", from: src.currency, to: dst.currency },
          },
        ]);
      } catch {}

      // 4. Email (best effort)
      try {
        const em = profile?.email || user.email || "";
        if (em) {
          await sendEmail({
            email: em,
            first_name: profile?.first_name || "",
            subject: "Currency conversion completed — Flexiq Verve",
            message: `Your conversion of ${formatMoney(amt, src.currency)} to ${formatMoney(received, dst.currency)} (rate: 1 ${src.currency} = ${Number(rate.toFixed(6))} ${dst.currency}) has been completed.

For more information or complaints, please contact ${SUPPORT_EMAIL} or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`,
          });
        }
      } catch {}

      for (const k of ["currency-wallets", "profile-primary"]) qc.invalidateQueries({ queryKey: [k, user.id] });
      for (const k of ["profile", "account", "total-balance", "transactions", "recent-tx", "stats", "notifications"])
        qc.invalidateQueries({ queryKey: [k] });

      setDone({ sent: formatMoney(amt, src.currency), got: formatMoney(received, dst.currency) });
      setAmount("");
    } catch (err: any) {
      setError(err?.message || "Conversion failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (frozen) return null;

  const needMore = !loading && entities.length < 2;
  const selectCls =
    "h-12 w-full appearance-none rounded-xl border border-input bg-background pl-10 pr-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-ring";

  return (
    <div className="mx-auto w-full max-w-md space-y-5 pb-28 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

      <div>
        <h1 className="text-2xl font-bold tracking-tight">Convert</h1>
        <p className="mt-1 text-sm text-muted-foreground">Move money between your currency balances.</p>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full rounded-3xl" />
          <Skeleton className="h-40 w-full rounded-3xl" />
        </div>
      ) : needMore ? (
        <div className="rounded-3xl border border-border/60 bg-card p-6 text-center shadow-card">
          <p className="font-semibold">You need a second currency</p>
          <p className="mt-1 text-sm text-muted-foreground">Add another currency wallet, then you can convert between them.</p>
          <Button className="mt-4 rounded-2xl" onClick={() => navigate("/dashboard/wallets")}>
            Go to wallets
          </Button>
        </div>
      ) : done ? (
        <div className="rounded-3xl border border-border/60 bg-card p-6 text-center shadow-card">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <p className="mt-3 text-lg font-bold">Conversion complete</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {done.sent} → {done.got}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button variant="outline" className="rounded-2xl" onClick={() => setDone(null)}>
              Convert again
            </Button>
            <Button className="rounded-2xl" onClick={() => navigate("/dashboard")}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <div className="space-y-1.5">
              <label htmlFor="cv-from" className="text-sm font-medium">From</label>
              <div className="relative">
                <Flag currency={from} size={80} className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full" />
                <select id="cv-from" value={from} onChange={(e) => onFrom(e.target.value)} className={selectCls}>
                  {entities.map((e) => (
                    <option translate="no" key={e.currency} value={e.currency}>
                      {`${e.currency}${e.kind === "primary" ? " (Primary)" : ""}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="button"
              onClick={swap}
              aria-label="Swap currencies"
              className="mb-1 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:border-primary hover:text-primary"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>
            <div className="space-y-1.5">
              <label htmlFor="cv-to" className="text-sm font-medium">To</label>
              <div className="relative">
                <Flag currency={to} size={80} className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full" />
                <select id="cv-to" value={to} onChange={(e) => onTo(e.target.value)} className={selectCls}>
                  {entities
                    .filter((e) => e.currency !== from)
                    .map((e) => (
                      <option translate="no" key={e.currency} value={e.currency}>
                        {`${e.currency}${e.kind === "primary" ? " (Primary)" : ""}`}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="cv-amount" className="text-sm font-medium">Amount</label>
              <button
                type="button"
                onClick={() => fromBalance > 0 && onAmount(String(Math.floor(fromBalance * 100) / 100))}
                className="text-xs font-semibold text-primary"
              >
                Available: <span translate="no" className="notranslate">{formatMoney(fromBalance, from)}</span>
              </button>
            </div>
            <Input
              id="cv-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => onAmount(e.target.value)}
              placeholder={`Amount in ${from}`}
              className={`h-12 w-full min-w-0 rounded-xl px-4 text-base ${amountError ? "border-red-500" : ""}`}
            />
            {amountError && (
              <p role="alert" className="text-xs text-red-500">
                {amountError}
              </p>
            )}
          </div>

          <div className="space-y-2 rounded-2xl bg-muted/50 px-4 py-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Rate</span>
              <span className="font-semibold">
                {rateLoading && !rate ? "Loading…" : rate ? `1 ${from} = ${Number(rate.toFixed(6))} ${to}` : "Unavailable"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">You receive{to ? ` (${currencyName(to)})` : ""}</span>
              <span translate="no" className="text-base font-bold">{received > 0 ? formatMoney(received, to) : "—"}</span>
            </div>
          </div>

          <Button type="submit" disabled={busy || rateLoading || !rate} className="h-12 w-full rounded-2xl text-base font-semibold">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : "Convert"}
          </Button>
        </form>
      )}
    </div>
  );
};

export default Convert;
