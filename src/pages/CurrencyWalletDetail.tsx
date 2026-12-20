import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, ArrowLeft, ArrowLeftRight, ArrowUpRight, Gauge, History, Plus, Send, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchDailyLimit, dailyLimitToast } from "@/lib/dailyLimit";
import { useAuth } from "@/hooks/useAuth";
import { useAccount } from "@/hooks/useAccount";
import { Button } from "@/components/ui/button";
import { usePress } from "@/hooks/usePress";
import { PressButton } from "@/components/PressButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { CodeGate } from "@/components/CodeGate";
import { TransactionPinDialog } from "@/components/TransactionPinDialog";
import { PinSheet } from "@/components/PinModals";
import { tierMeta } from "@/lib/tiers";
import { sendEmail } from "@/lib/sendEmail";
import { getBalanceBreakdown, planDeduction } from "@/hooks/useTotalBalance";
import { Flag, PrimaryBadge, currencyName, formatMoney } from "@/lib/walletCurrencies";
import { getWithdrawFields, normalizeValue, recipientFromFields, type WithdrawType } from "@/lib/withdrawFields";

const SUPPORT_EMAIL = "support@flexiqverve.com";

// Same easing as the dashboard page slide
const EASE = [0.22, 1, 0.36, 1] as const;

// TEMP: finds the dashboard's SendChooserModal wherever it lives under src/ without hard-coding
// its path or export style. Once confirmed, replace with a normal import, e.g.
//   import SendChooserModal from "@/components/SendChooserModal";
const chooserMods = import.meta.glob("/src/**/SendChooserModal.tsx", { eager: true }) as Record<string, any>;
const chooserMod: any = Object.values(chooserMods)[0];
const SendChooserModal: any = chooserMod?.default ?? chooserMod?.SendChooserModal ?? null;

type WalletRow = { id: string; currency: string; balance: number };
type ProfileRow = Record<string, any>;

// One convertible balance: the primary account (profiles) or a non-primary wallet (currency_wallets)
type ConvEntity = { currency: string; kind: "primary" | "wallet"; id?: string; balance: number };

// profiles column that holds the primary account's main balance (credited when converting INTO primary).
// Change this if your main balance column has a different name.
const PRIMARY_CREDIT_FIELD = "balance";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const CurrencyWalletDetail = () => {
  const { currency: currencyParam } = useParams<{ currency: string }>();
  const currency = (currencyParam || "").toUpperCase();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const withdrawRef = useRef<() => void>();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: account } = useAccount();

  // Send chooser (primary only)
  const [sendOpen, setSendOpen] = useState(false);

  // Withdraw (non-primary only): form dialog -> transaction PIN -> CodeGate
  const [withdrawOpen, setWithdrawOpen] = useState(false); // form dialog
  // Daily limit card on this page. The limit lives on the primary account (primary currency); it is
  // converted into this wallet's currency for display below.
  const { data: walletLimit, isLoading: limitLoading } = useQuery({
    queryKey: ["daily-limit-wallet", user?.id],
    enabled: !!user,
    staleTime: 15_000,
    refetchInterval: 60_000,
    queryFn: () => fetchDailyLimit(0),
  });
  const [limitOpen, setLimitOpen] = useState(false); // full limit details sheet
  const [pinOpen, setPinOpen] = useState(false); // transaction PIN step
  const [pinInfo, setPinInfo] = useState({ amount: "", recipient: "" });
  const [gateOpen, setGateOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [wType, setWType] = useState<WithdrawType>("domestic");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Convert (any balance -> any other balance)
  const [convertOpen, setConvertOpen] = useState(false);
  const [cAmount, setCAmount] = useState("");
  const [cFrom, setCFrom] = useState(""); // source currency
  const [cTo, setCTo] = useState(""); // destination currency
  const [cAmountError, setCAmountError] = useState("");
  const [cError, setCError] = useState("");
  const [converting, setConverting] = useState(false);

  // Frozen: same field and source as DashboardLayout (useAccount always fetches it fresh)
  const frozen = !!(account as any)?.frozen;

  // Frozen accounts can't open a wallet: show the frozen toast and go back to the list
  useEffect(() => {
    if (!frozen) return;
    toast("Account frozen", {
      description:
        "Your account has been frozen. most transactions and features are disabled. Please contact support.",
      duration: 5000,
      style: { background: "#ff8503", color: "#ffffff", border: "none" },
      classNames: { title: "text-white font-semibold", description: "text-white/90" },
    });
    navigate("/dashboard/wallets", { replace: true });
  }, [frozen, navigate]);

  // Same query key as CurrencyWallets so the list cache is reused
  const { data: wallets, isLoading } = useQuery<WalletRow[]>({
    queryKey: ["currency-wallets", user?.id],
    enabled: !!user,
    // Always refetch on open so a wallet created moments ago is never missed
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

  // "Send from" on a transfer page sends people here with ?withdraw=1: open the withdraw form once
  // (runs after every render: it waits until the page has finished loading and the handler below is ready)
  useEffect(() => {
    if (searchParams.get("withdraw") !== "1" || !withdrawRef.current) return;
    const next = new URLSearchParams(searchParams);
    next.delete("withdraw");
    setSearchParams(next, { replace: true });
    withdrawRef.current();
  });

  // Full profile (same key/shape as CurrencyWallets): primary currency + balance breakdown
  const { data: profile, isLoading: profileLoading } = useQuery<ProfileRow | null>({
    queryKey: ["profile-primary", user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("profiles").select("*").eq("id", user!.id).maybeSingle();
      if (error) throw error;
      return (data || null) as ProfileRow | null;
    },
  });

  const loading = !user || isLoading || profileLoading;
  const wallet = wallets?.find((w) => w.currency === currency);
  const primaryCurrency = String(profile?.currency || "").toUpperCase();
  const isPrimary = !!primaryCurrency && primaryCurrency === currency;
  // Primary account total (main + checking + savings + retirement), always from the profile
  const primaryBalance = Number(profile ? getBalanceBreakdown(profile as any).total ?? 0 : 0);
  // Primary shows the same total as the overview; other wallets show their own balance
  const balance = isPrimary ? primaryBalance : Number(wallet?.balance ?? 0);

  // Every convertible balance: the primary account plus each non-primary wallet (currencies are unique)
  const entities: ConvEntity[] = [
    ...(primaryCurrency ? [{ currency: primaryCurrency, kind: "primary", balance: primaryBalance } as ConvEntity] : []),
    ...(wallets || [])
      .filter((w) => w.currency.toUpperCase() !== primaryCurrency)
      .map((w) => ({ currency: w.currency.toUpperCase(), kind: "wallet", id: w.id, balance: Number(w.balance) }) as ConvEntity),
  ];
  const fromEnt = entities.find((e) => e.currency === cFrom);
  const toEnt = entities.find((e) => e.currency === cTo);

  // Rates: same sources and cross-rate math as FxTransfer
  // (admin fx_rates are USD -> quote; the live API overrides them where it has the currency)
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
  // 1 from = rate x to. Null when either currency has no rate (never silently 1).
  const rate: number | null = useMemo(() => {
    if (!cFrom || !cTo || cFrom === cTo) return null;
    const f = usdRates[cFrom];
    const t = usdRates[cTo];
    return f > 0 && t > 0 ? t / f : null;
  }, [usdRates, cFrom, cTo]);

  // The daily limit is set on the primary account (primary currency). To use it on a wallet page it is
  // converted INTO the wallet's currency first, with the same rates the Convert screen uses.
  // Returns "wallet units per 1 unit of the limit currency", or null when there is no rate (never 1).
  const limitToWalletRate = (limCur: string): number | null => {
    if (!currency || !limCur) return null;
    if (currency === limCur) return 1;
    const f = usdRates[limCur];
    const t = usdRates[currency];
    return f > 0 && t > 0 ? t / f : null;
  };

  // Render nothing while redirecting a frozen account
  if (frozen) return null;

  // Limit card numbers, all in this wallet's currency
  const limCur = String(walletLimit?.currency || primaryCurrency || "").toUpperCase();
  const limPer = walletLimit ? limitToWalletRate(limCur) : null;
  const limitView =
    walletLimit && limPer
      ? {
          limit: round2(walletLimit.limit * limPer),
          used: round2(walletLimit.used * limPer),
          left: Math.max(0, round2(walletLimit.remaining * limPer)),
          pct: walletLimit.limit > 0 ? Math.min(100, Math.round((walletLimit.used / walletLimit.limit) * 100)) : 0,
        }
      : null;

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-md space-y-4 pb-28">
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-52 w-full rounded-3xl" />
      </div>
    );
  }

  if (!wallet) {
    return (
      <Dialog open onOpenChange={() => navigate("/dashboard/wallets")}>
        <DialogContent className="font-sans sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Wallet not found</DialogTitle>
            <DialogDescription>You don't have a {currency || "this"} wallet yet. Add it first.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => navigate("/dashboard/wallets")}>Back to wallets</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  const onAmountChange = (raw: string) => {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const [whole, ...rest] = cleaned.split(".");
    setAmount(rest.length ? `${whole}.${rest.join("")}` : whole);
  };

  const fieldDefs = getWithdrawFields(currency, wType);

  const resetWithdrawForm = () => {
    setAmount("");
    setFields({});
    setErrors({});
    setFormError("");
    setWType("domestic");
  };

  const onWithdrawClick = () => {
    if (isPrimary) return;
    setNotice("");
    if (!(balance > 0)) {
      setNotice("Insufficient funds. Fund this wallet before withdrawing.");
      return;
    }
    resetWithdrawForm();
    setWithdrawOpen(true);
  };

  withdrawRef.current = onWithdrawClick;

  const switchType = (t: WithdrawType) => {
    if (t === wType) return;
    setWType(t);
    setFields({});
    setErrors({});
    setFormError("");
  };

  const setField = (key: string, value: string) => {
    setFields((f) => ({ ...f, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: "" }));
    setFormError("");
  };

  // Form -> transaction PIN -> CodeGate. Nothing is written until the code is verified.
  const { pressed: wPressed, press: wPress } = usePress();
  const { pressed: cPressed, press: cPress } = usePress();
  const onWithdrawFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const amt = Number(amount);
    if (!amt || amt <= 0) next.amount = "Enter a valid amount";
    else if (amt > balance + 0.000001) next.amount = "Insufficient funds";

    for (const f of fieldDefs) {
      const v = (fields[f.key] || "").trim();
      if (!v) {
        if (f.required !== false) next[f.key] = `${f.label} is required`;
        continue;
      }
      const msg = f.check?.(v);
      if (msg) next[f.key] = msg;
    }

    setErrors(next);
    setFormError("");
    if (Object.keys(next).length) return;

    // Daily sending limit (admin-set per tier): tell the customer now, before PIN / code
    // The daily limit belongs to the primary account (primary currency). Take what is left from the
    // server, convert it INTO this wallet's currency, then compare the wallet amount with it.
    const lim = await fetchDailyLimit(0);
    if (lim) {
      const limCur = String(lim.currency || primaryCurrency).toUpperCase();
      const per = limitToWalletRate(limCur);
      if (!per) {
        const msg = `We can't check your daily limit right now because there is no exchange rate for ${limCur} → ${currency}. Try again shortly.`;
        setFormError(msg);
        toast.error("Couldn't check your daily limit", { description: msg });
        return;
      }
      const limitInWallet = round2(lim.limit * per);
      const leftInWallet = Math.max(0, round2(lim.remaining * per));
      if (amt > leftInWallet + 0.000001) {
        const description =
          limCur === currency
            ? `Your daily limit is ${formatMoney(limitInWallet, currency)}. You can withdraw up to ${formatMoney(leftInWallet, currency)} more today.`
            : `Your daily limit is ${formatMoney(limitInWallet, currency)} (${formatMoney(lim.limit, limCur)}). You can withdraw up to ${formatMoney(leftInWallet, currency)} more today.`;
        setFormError(description);
        toast.error("Daily sending limit reached", { description });
        return;
      }
    }

    // Details for the PIN label: "You're sending {amount} to {recipient}."
    const clean = Object.fromEntries(
      Object.entries(fields)
        .map(([k, v]) => [k, v.trim()])
        .filter(([, v]) => v),
    ) as Record<string, string>;
    setPinInfo({ amount: formatMoney(amt, currency), recipient: recipientFromFields(clean).name });

    return () => {
      setWithdrawOpen(false);
      setPinOpen(true);
    };
  };

  const onWithdrawVerified = async () => {
    if (!user) return;
    const amt = Number(amount);
    setSubmitting(true);
    try {
      // 1. Fresh balance (UI may be stale)
      const { data: fresh, error: fErr } = await (supabase as any)
        .from("currency_wallets")
        .select("balance")
        .eq("id", wallet.id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (fErr || !fresh) throw new Error("Could not verify your wallet balance. Please try again.");
      const current = Number(fresh.balance);
      if (amt > current + 0.000001) throw new Error("Insufficient funds");

      const clean = Object.fromEntries(
        Object.entries(fields)
          .map(([k, v]) => [k, v.trim()])
          .filter(([, v]) => v),
      ) as Record<string, string>;
      const rec = recipientFromFields(clean);

      // 2. Transaction row (pending: money leaves the wallet, payout is reviewed)
      const { data: tx, error: tErr } = await (supabase as any)
        .from("transactions")
        .insert({
          user_id: user.id,
          type: "transfer_out",
          status: "pending",
          amount: -amt,
          currency,
          recipient_name: rec.name,
          recipient_account: rec.account,
          recipient_bank: rec.bank,
          routing_number: rec.routing,
          description: clean.purpose
            ? `Wallet withdraw (${currency}) to ${rec.name}: ${clean.purpose}`
            : `Wallet withdraw (${currency}) to ${rec.name}`,
          metadata: {
            wallet_withdraw: true,
            wallet_id: wallet.id,
            wallet_currency: currency,
            transfer_type: wType,
            ...clean,
          },
        })
        .select("id")
        .single();
      if (tErr) throw new Error(tErr.message || "Could not create the withdrawal. Please try again.");

      // 3. Debit via the debit_currency_wallet RPC (SECURITY DEFINER: checks owner + balance atomically).
      //    Clients no longer have UPDATE on currency_wallets, so there is no direct-update fallback.
      const { error: rpcErr } = await (supabase as any).rpc("debit_currency_wallet", {
        p_wallet_id: wallet.id,
        p_amount: amt,
      });
      if (rpcErr) {
        const missing = /could not find the function|PGRST202/i.test(
          `${rpcErr.code ?? ""} ${rpcErr.message ?? ""}`,
        );
        await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", tx.id);
        throw new Error(
          missing
            ? "Withdrawals are temporarily unavailable. Please contact support."
            : rpcErr.message || "Your wallet could not be debited. Please try again.",
        );
      }

      // Flag as debited so an admin approval never debits twice (same as Local Transfer)
      await (supabase as any).rpc("mark_tx_debited", { p_tx_id: tx.id });

      // 4. Email (best-effort)
      try {
        const em = profile?.email || user.email || "";
        if (em) {
          await sendEmail({
            email: em,
            first_name: profile?.first_name || "",
            subject: "Wallet withdrawal submitted — Flexiq Verve",
            message: `Your ${currency} wallet withdrawal of ${formatMoney(amt, currency)} to ${rec.name} has been submitted and is pending processing.

For more information or complaints, please contact ${SUPPORT_EMAIL} or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`,
          });
        }
      } catch {}

      qc.invalidateQueries({ queryKey: ["currency-wallets", user.id] });
      qc.invalidateQueries({ queryKey: ["daily-limit-wallet"] });
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["recent-tx"] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
      toast.success("Withdrawal submitted");
      resetWithdrawForm();
    } catch (e: any) {
      // Reopen the form with the real reason shown inline, values kept so the user can retry
      setFormError(e?.message || "Withdrawal failed. Please try again.");
      setWithdrawOpen(true);
    } finally {
      setSubmitting(false);
      setGateOpen(false);
    }
  };

  // ---------- Convert: any balance -> any other balance ----------

  const cAmt = Number(cAmount) || 0;
  const fromBalance = fromEnt?.balance ?? 0;
  const toAmount = rate && cAmt > 0 ? round2(cAmt * rate) : 0;

  const resetConvertForm = () => {
    setCAmount("");
    setCAmountError("");
    setCError("");
  };

  const otherThan = (cur: string) => entities.find((e) => e.currency !== cur)?.currency || "";

  const onConvertClick = () => {
    setNotice("");
    if (!primaryCurrency) {
      setNotice("Your primary account currency could not be loaded. Please try again.");
      return;
    }
    if (entities.length < 2) {
      setNotice("Add another currency wallet first, then you can convert between them.");
      return;
    }
    const funded = entities.filter((e) => e.balance > 0);
    if (funded.length === 0) {
      setNotice("Insufficient funds. Fund a balance before converting.");
      return;
    }

    // "To" defaults to the wallet page you're on.
    // "From" defaults to the first funded balance that isn't this page's currency
    // (primary is listed first, so it's preferred).
    const here = entities.find((e) => e.currency === currency);
    const source = funded.find((e) => e.currency !== currency);

    resetConvertForm();
    if (here && source) {
      setCFrom(source.currency);
      setCTo(here.currency);
    } else {
      // Only this page's balance has funds: it must be the source,
      // so "To" falls back to another balance.
      const from = here && here.balance > 0 ? here : funded[0];
      setCFrom(from.currency);
      setCTo(otherThan(from.currency));
    }
    setConvertOpen(true);
  };

  const onFromChange = (v: string) => {
    setCFrom(v);
    if (v === cTo) setCTo(otherThan(v));
    setCAmountError("");
    setCError("");
  };

  const onToChange = (v: string) => {
    setCTo(v);
    if (v === cFrom) setCFrom(otherThan(v));
    setCAmountError("");
    setCError("");
  };

  const swapConvert = () => {
    setCFrom(cTo);
    setCTo(cFrom);
    setCAmountError("");
    setCError("");
  };

  const onConvertAmountChange = (raw: string) => {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const [whole, ...rest] = cleaned.split(".");
    setCAmount(rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole);
    setCAmountError("");
    setCError("");
  };

  // Form -> convert directly (no code gate).
  const onConvertFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCError("");
    if (!fromEnt || !toEnt) return setCError("Select the balances to convert between");
    if (!cAmt || cAmt <= 0) return setCAmountError("Enter a valid amount");
    if (cAmt > fromBalance + 0.000001) return setCAmountError("Insufficient funds");
    if (!rate) return setCError(`No exchange rate is available for ${cFrom} → ${cTo} right now.`);
    if (!(toAmount > 0)) return setCAmountError("Amount is too small to convert");
    return () => {
      setConvertOpen(false);
      void onConvertVerified();
    };
  };

  const rpcFail = (err: any, fallback: string) => {
    const missing = /could not find the function|PGRST202/i.test(`${err?.code ?? ""} ${err?.message ?? ""}`);
    return new Error(missing ? "Conversion is temporarily unavailable. Please contact support." : err?.message || fallback);
  };

  const onConvertVerified = async () => {
    if (!user) return;
    const src = fromEnt;
    const dst = toEnt;
    const useRate = rate;
    setConverting(true);
    try {
      if (!src || !dst || src.currency === dst.currency) throw new Error("Select two different balances.");
      if (!useRate) throw new Error("Exchange rate unavailable. Please try again shortly.");
      const received = round2(cAmt * useRate);
      if (!(received > 0)) throw new Error("Amount is too small to convert");

      // Fresh profile: needed to debit/credit the primary account on the real balance
      const { data: freshProfile, error: pErr } = await (supabase as any)
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      if (pErr || !freshProfile) throw new Error("Could not verify your account balance. Please try again.");

      // Check the primary credit target BEFORE anything is debited
      let newPrimaryValue = 0;
      if (dst.kind === "primary") {
        const cur = Number((freshProfile as any)[PRIMARY_CREDIT_FIELD]);
        if (!Number.isFinite(cur)) throw new Error("Conversion into your primary account is unavailable right now.");
        newPrimaryValue = round2(cur + received);
      }

      // 1. Debit the source (and remember how to put it back)
      let undo: () => Promise<void>;
      if (src.kind === "primary") {
        const plan = planDeduction(freshProfile as any, cAmt);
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
          p_amount: cAmt,
        });
        if (dErr) throw rpcFail(dErr, "Your wallet could not be debited. Please try again.");
        undo = async () => {
          await (supabase as any).rpc("credit_currency_wallet", { p_wallet_id: src.id, p_amount: cAmt });
        };
      }

      // 2. Credit the destination; if that fails, put the source back exactly as it was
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

      // 3. History: one conversion = two linked rows (best-effort, money has already moved)
      try {
        const pairId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
        const desc = `Converted ${cAmt} ${src.currency} → ${received} ${dst.currency}`;
        await (supabase as any).from("transactions").insert([
          {
            user_id: user.id,
            type: "fx",
            status: "completed",
            amount: -cAmt,
            currency: src.currency,
            fx_rate: useRate,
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
            fx_rate: useRate,
            converted_amount: cAmt,
            converted_currency: src.currency,
            description: desc,
            metadata: { conversion: true, pair_id: pairId, direction: "in", from: src.currency, to: dst.currency },
          },
        ]);
      } catch {}

      // 4. Email (best-effort)
      try {
        const em = profile?.email || user.email || "";
        if (em) {
          await sendEmail({
            email: em,
            first_name: profile?.first_name || "",
            subject: "Currency conversion completed — Flexiq Verve",
            message: `Your conversion of ${formatMoney(cAmt, src.currency)} to ${formatMoney(received, dst.currency)} (rate: 1 ${src.currency} = ${Number(useRate.toFixed(6))} ${dst.currency}) has been completed.

For more information or complaints, please contact ${SUPPORT_EMAIL} or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`,
          });
        }
      } catch {}

      qc.invalidateQueries({ queryKey: ["currency-wallets", user.id] });
      qc.invalidateQueries({ queryKey: ["profile-primary", user.id] });
      qc.invalidateQueries({ queryKey: ["profile"] });
      qc.invalidateQueries({ queryKey: ["account"] });
      qc.invalidateQueries({ queryKey: ["total-balance"] });
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["recent-tx"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
      toast.success(`Converted ${formatMoney(cAmt, src.currency)} to ${formatMoney(received, dst.currency)}`);
      resetConvertForm();
    } catch (e: any) {
      // Reopen the form with the real reason shown inline, values kept so the user can retry
      setCError(e?.message || "Conversion failed. Please try again.");
      setConvertOpen(true);
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md space-y-5 pb-28 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate("/dashboard/wallets")}
          className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`/dashboard/wallets/${currency}/activity`)}
            aria-label="View activity"
            className="flex h-10 items-center gap-1.5 rounded-full border border-border/60 bg-card px-3.5 text-sm font-semibold text-primary transition-transform hover:bg-muted active:scale-90"
          >
            <History className="h-4 w-4" /> Activity
          </button>
          <button
            type="button"
            onClick={() => setLimitOpen(true)}
            aria-label="View daily limit"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-border/60 bg-card text-primary transition-transform hover:bg-muted active:scale-90"
          >
            <Gauge className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="rounded-3xl bg-card p-6 text-center shadow-elev">
        <Flag currency={currency} size={80} className="mx-auto h-16 w-16" />
        <div className="mt-3 flex items-center justify-center gap-2">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            {currency} · {currencyName(currency)}
          </p>
          {isPrimary && <PrimaryBadge />}
        </div>
        <p className="mt-2 text-4xl font-bold">{formatMoney(balance, currency)}</p>
        <p className="mt-1 text-sm text-muted-foreground">{isPrimary ? "Account balance" : "Available balance"}</p>

        {/* Primary: Fund + Send (dashboard send chooser). Others: Fund + Withdraw. Convert on both. */}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => navigate(`/dashboard/wallets/${currency}/deposit`)}
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" /> Fund
          </button>
          {isPrimary && (
            <button
              type="button"
              onClick={() => (SendChooserModal ? setSendOpen(true) : toast.error("Send is unavailable right now"))}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-border/60 px-4 py-3 text-sm font-semibold transition-colors hover:bg-muted"
            >
              <Send className="h-4 w-4" /> Send
            </button>
          )}
          {!isPrimary && (
            <button
              type="button"
              onClick={onWithdrawClick}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-border/60 px-4 py-3 text-sm font-semibold transition-colors hover:bg-muted"
            >
              <ArrowUpRight className="h-4 w-4" /> Withdraw
            </button>
          )}
          <button
            type="button"
            onClick={onConvertClick}
            className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-2xl border border-border/60 px-4 py-3 text-sm font-semibold transition-colors hover:bg-muted"
          >
            <ArrowLeftRight className="h-4 w-4" /> Convert
          </button>
        </div>

        {notice && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-left text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* Full daily limit details (opened from the gauge icon) */}
      <PinSheet open={limitOpen} onClose={() => setLimitOpen(false)}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-bold leading-tight">Daily limit</h2>
            <p className="mt-2 text-sm text-muted-foreground">What you can send or withdraw in any 24 hours.</p>
          </div>
          <button type="button" onClick={() => setLimitOpen(false)} aria-label="Close" className="-mr-1 rounded-full p-1.5 text-muted-foreground transition hover:text-foreground">
            <X className="h-6 w-6" />
          </button>
        </div>

        {limitLoading ? (
          <div className="mt-8 space-y-3">
            <Skeleton className="h-9 w-48" />
            <Skeleton className="h-2.5 w-full rounded-full" />
            <Skeleton className="h-16 w-full rounded-2xl" />
          </div>
        ) : limitView && walletLimit ? (
          <div className="mt-7">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Left today</p>
                <p className="truncate text-3xl font-bold tabular-nums">{formatMoney(limitView.left, currency)}</p>
              </div>
              <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-medium tabular-nums text-muted-foreground">
                {limitView.pct}% used
              </span>
            </div>
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={limitView.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Daily limit used">
              <div
                className={`h-full rounded-full transition-all duration-500 ${limitView.pct >= 100 ? "bg-red-500" : limitView.pct >= 80 ? "bg-amber-500" : "bg-emerald-600"}`}
                style={{ width: `${limitView.pct}%` }}
              />
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-2xl bg-muted/60 px-3.5 py-3">
                <p className="text-xs text-muted-foreground">Used</p>
                <p className="mt-0.5 truncate font-semibold tabular-nums">{formatMoney(limitView.used, currency)}</p>
              </div>
              <div className="rounded-2xl bg-muted/60 px-3.5 py-3">
                <p className="text-xs text-muted-foreground">Daily limit</p>
                <p className="mt-0.5 truncate font-semibold tabular-nums">{formatMoney(limitView.limit, currency)}</p>
              </div>
            </div>

            <div className="mt-4 divide-y divide-border/60 rounded-2xl border border-border/60 text-sm">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="text-muted-foreground">Account tier</span>
                <span className="font-medium">{tierMeta(walletLimit.tier).name}</span>
              </div>
              {currency !== limCur && limPer && (
                <>
                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="text-muted-foreground">Limit on primary account</span>
                    <span className="font-medium tabular-nums">{formatMoney(walletLimit.limit, walletLimit.currency)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="text-muted-foreground">Exchange rate</span>
                    <span className="font-medium tabular-nums">1 {limCur} = {Number(limPer.toFixed(4))} {currency}</span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="text-muted-foreground">Counts toward limit</span>
                <span className="text-right font-medium">Sends and withdrawals</span>
              </div>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
              {currency !== limCur
                ? `Your limit is set on your primary account and shown here in ${currency} at today's rate. `
                : ""}
              It covers the last 24 hours, so what you used frees up again as time passes.
            </p>
          </div>
        ) : (
          <p className="mt-8 text-sm text-muted-foreground">
            {walletLimit
              ? `We can't show your limit in ${currency} right now because there is no exchange rate for it. Try again shortly.`
              : "We couldn't load your limit. Close this and try again."}
          </p>
        )}
      </PinSheet>

      {/* Same send chooser as the dashboard home; it carries on with the normal send flows */}
      {isPrimary && SendChooserModal && (
        <SendChooserModal
          open={sendOpen}
          isOpen={sendOpen}
          onOpenChange={setSendOpen}
          onClose={() => setSendOpen(false)}
        />
      )}

      {/* Convert form -> debit source, credit destination */}
      <Dialog open={convertOpen} onOpenChange={setConvertOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto font-sans duration-300 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Convert currency</DialogTitle>
            <DialogDescription>Available: {formatMoney(fromBalance, cFrom || primaryCurrency)}</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { void cPress(() => onConvertFormSubmit(e)); }} className="space-y-4" noValidate>
            {cError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{cError}</span>
              </div>
            )}

            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="c-from">From</Label>
                <div className="relative">
                  <Flag
                    currency={cFrom}
                    size={80}
                    className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full"
                  />
                  <select
                    id="c-from"
                    value={cFrom}
                    onChange={(e) => onFromChange(e.target.value)}
                    className="h-12 w-full rounded-xl border border-input bg-background pl-10 pr-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {entities.map((e) => (
                      <option key={e.currency} value={e.currency}>
                        {e.currency}
                        {e.kind === "primary" ? " (Primary)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="button"
                onClick={swapConvert}
                aria-label="Swap currencies"
                className="mb-1 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:border-primary hover:text-primary"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>
              <div className="space-y-1.5">
                <Label htmlFor="c-to">To</Label>
                <div className="relative">
                  <Flag
                    currency={cTo}
                    size={80}
                    className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full"
                  />
                  <select
                    id="c-to"
                    value={cTo}
                    onChange={(e) => onToChange(e.target.value)}
                    className="h-12 w-full rounded-xl border border-input bg-background pl-10 pr-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {entities
                      .filter((e) => e.currency !== cFrom)
                      .map((e) => (
                        <option key={e.currency} value={e.currency}>
                          {e.currency}
                          {e.kind === "primary" ? " (Primary)" : ""}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="c-amount">Amount</Label>
              <Input
                id="c-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={cAmount}
                onChange={(e) => onConvertAmountChange(e.target.value)}
                placeholder={`Amount in ${cFrom}`}
                className={`h-12 w-full min-w-0 rounded-xl px-4 text-base ${cAmountError ? "border-red-500" : ""}`}
              />
              {cAmountError && (
                <p role="alert" className="text-xs text-red-500">
                  {cAmountError}
                </p>
              )}
            </div>

            {/* Live quote */}
            <div className="space-y-2 rounded-2xl bg-muted/50 px-4 py-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Rate</span>
                <span className="font-semibold">
                  {rateLoading && !rate
                    ? "Loading…"
                    : rate
                      ? `1 ${cFrom} = ${Number(rate.toFixed(6))} ${cTo}`
                      : "Unavailable"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">You receive</span>
                <span className="text-base font-bold">{toAmount > 0 ? formatMoney(toAmount, cTo) : "—"}</span>
              </div>
            </div>

            <PressButton
              type="submit"
              pressed={cPressed}
              pressedLabel="Converting…"
              disabled={converting || rateLoading || !rate}
              className="h-12 w-full rounded-2xl text-base font-semibold"
            >
              Continue
            </PressButton>
          </form>
        </DialogContent>
      </Dialog>

      {!isPrimary && (
        <>
          {/* Withdraw form -> transaction PIN -> CodeGate -> debit */}
          <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
            <DialogContent className="max-h-[90vh] overflow-y-auto font-sans duration-300 sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Withdraw {currency}</DialogTitle>
                <DialogDescription>Available: {formatMoney(balance, currency)}</DialogDescription>
              </DialogHeader>
              <form onSubmit={(e) => { void wPress(() => onWithdrawFormSubmit(e)); }} className="space-y-4" noValidate>
                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Domestic | International: sliding pill */}
                <div className="relative grid grid-cols-2 rounded-full bg-muted p-1 text-sm font-semibold" role="tablist">
                  {(["domestic", "international"] as WithdrawType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={wType === t}
                      onClick={() => switchType(t)}
                      className={`relative z-10 rounded-full px-4 py-2 capitalize transition-colors duration-300 ${
                        wType === t ? "text-primary-foreground" : "text-muted-foreground"
                      }`}
                    >
                      {wType === t && (
                        <motion.span
                          layoutId="wallet-withdraw-pill"
                          className="absolute inset-0 -z-10 rounded-full bg-primary shadow-sm"
                          transition={{ duration: 0.3, ease: EASE }}
                        />
                      )}
                      {t}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="w-amount">Amount</Label>
                  <Input
                    id="w-amount"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={amount}
                    onChange={(e) => {
                      onAmountChange(e.target.value);
                      if (errors.amount) setErrors((er) => ({ ...er, amount: "" }));
                      setFormError("");
                    }}
                    placeholder={`Amount in ${currency}`}
                    className={`h-12 w-full min-w-0 rounded-xl px-4 text-base ${errors.amount ? "border-red-500" : ""}`}
                  />
                  {errors.amount && <p role="alert" className="text-xs text-red-500">{errors.amount}</p>}
                </div>

                {/* Fields swap with a short fade/slide: old panel exits, then new one enters */}
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={wType}
                    initial={{ opacity: 0, x: wType === "international" ? 16 : -16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: wType === "domestic" ? -16 : 16 }}
                    transition={{ duration: 0.2, ease: EASE }}
                    className="space-y-4"
                  >
                    {fieldDefs.map((f) => (
                      <div key={`${wType}-${f.key}`} className="space-y-1.5">
                        <Label htmlFor={`w-${f.key}`}>
                          {f.label}
                          {f.required === false && <span className="text-muted-foreground"> (optional)</span>}
                        </Label>
                        {f.options ? (
                          <select
                            id={`w-${f.key}`}
                            value={fields[f.key] || ""}
                            onChange={(e) => setField(f.key, e.target.value)}
                            className={`h-12 w-full rounded-xl border bg-background px-4 text-base focus:outline-none focus:ring-2 focus:ring-ring ${
                              errors[f.key] ? "border-red-500" : "border-input"
                            }`}
                          >
                            <option value="">Select</option>
                            {f.options.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Input
                            id={`w-${f.key}`}
                            value={fields[f.key] || ""}
                            inputMode={f.inputMode}
                            autoComplete="off"
                            placeholder={f.placeholder}
                            onChange={(e) => setField(f.key, normalizeValue(f, e.target.value))}
                            className={`h-12 rounded-xl px-4 text-base ${errors[f.key] ? "border-red-500" : ""}`}
                          />
                        )}
                        {errors[f.key] && <p role="alert" className="text-xs text-red-500">{errors[f.key]}</p>}
                      </div>
                    ))}
                  </motion.div>
                </AnimatePresence>

                <PressButton type="submit" pressed={wPressed} pressedLabel="Checking details…" disabled={submitting} className="h-12 w-full rounded-2xl text-base font-semibold">
                  Continue
                </PressButton>
              </form>
            </DialogContent>
          </Dialog>

          {/* Transaction PIN: login PIN by default, or the separate one set in Settings */}
          <TransactionPinDialog
            open={pinOpen}
            onOpenChange={setPinOpen}
            onVerified={() => setGateOpen(true)}
            amount={pinInfo.amount}
            recipient={pinInfo.recipient}
          />

          <CodeGate open={gateOpen} onOpenChange={setGateOpen} onVerified={onWithdrawVerified} />
        </>
      )}

    </div>
  );
};

export default CurrencyWalletDetail;
