import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, ArrowLeft, ArrowLeftRight, ArrowUpRight, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAccount } from "@/hooks/useAccount";
import { Button } from "@/components/ui/button";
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
import { sendEmail } from "@/lib/sendEmail";
import { getBalanceBreakdown } from "@/hooks/useTotalBalance";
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

// Rate lookup from the admin-set fx_rates table (base_currency -> quote_currency).
// Falls back to the inverse pair if only the reverse direction is stored.
async function fetchFxRate(from: string, to: string): Promise<number | null> {
  const { data: direct } = await (supabase as any)
    .from("fx_rates")
    .select("rate")
    .eq("base_currency", from)
    .eq("quote_currency", to)
    .maybeSingle();
  const d = Number(direct?.rate);
  if (d > 0) return d;

  const { data: inverse } = await (supabase as any)
    .from("fx_rates")
    .select("rate")
    .eq("base_currency", to)
    .eq("quote_currency", from)
    .maybeSingle();
  const i = Number(inverse?.rate);
  if (i > 0) return 1 / i;

  return null;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const CurrencyWalletDetail = () => {
  const { currency: currencyParam } = useParams<{ currency: string }>();
  const currency = (currencyParam || "").toUpperCase();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: account } = useAccount();

  // Send chooser (primary only)
  const [sendOpen, setSendOpen] = useState(false);

  // Withdraw (non-primary only)
  const [withdrawOpen, setWithdrawOpen] = useState(false); // form dialog
  const [gateOpen, setGateOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [wType, setWType] = useState<WithdrawType>("domestic");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Convert (primary account -> non-primary wallet)
  const [convertOpen, setConvertOpen] = useState(false);
  const [convertGateOpen, setConvertGateOpen] = useState(false);
  const [cAmount, setCAmount] = useState("");
  const [cTo, setCTo] = useState(""); // target currency (only used on the primary wallet page)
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

  // Wallets the primary account can be converted into
  const convertTargets = (wallets || []).filter((w) => w.currency.toUpperCase() !== primaryCurrency);
  // Target currency: this wallet on a non-primary page, the selected one on the primary page
  const targetCurrency = isPrimary ? cTo : currency;

  // Live rate for the quote (admin-set fx_rates). Refreshed every 30s while the dialog is open.
  const {
    data: rate,
    isFetching: rateLoading,
  } = useQuery<number | null>({
    queryKey: ["fx-rate", primaryCurrency, targetCurrency],
    enabled: convertOpen && !!primaryCurrency && !!targetCurrency && primaryCurrency !== targetCurrency,
    staleTime: 0,
    refetchInterval: 30_000,
    queryFn: () => fetchFxRate(primaryCurrency, targetCurrency),
  });

  // Render nothing while redirecting a frozen account
  if (frozen) return null;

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

  // Form -> CodeGate. Nothing is written until the code is verified.
  const onWithdrawFormSubmit = (e: React.FormEvent) => {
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
    setWithdrawOpen(false);
    setGateOpen(true);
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

  // ---------- Convert: primary account -> non-primary wallet ----------

  const cAmt = Number(cAmount) || 0;
  const toAmount = rate && cAmt > 0 ? round2(cAmt * rate) : 0;

  const resetConvertForm = () => {
    setCAmount("");
    setCAmountError("");
    setCError("");
  };

  const onConvertClick = () => {
    setNotice("");
    if (!primaryCurrency) {
      setNotice("Your primary account currency could not be loaded. Please try again.");
      return;
    }
    if (!(primaryBalance > 0)) {
      setNotice("Insufficient funds. Fund your primary account before converting.");
      return;
    }
    if (convertTargets.length === 0) {
      setNotice("Add another currency wallet first, then you can convert into it.");
      return;
    }
    resetConvertForm();
    // Primary page: pick the first available wallet. Non-primary page: target is this wallet.
    setCTo(isPrimary ? convertTargets[0].currency.toUpperCase() : currency);
    setConvertOpen(true);
  };

  const onConvertAmountChange = (raw: string) => {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const [whole, ...rest] = cleaned.split(".");
    setCAmount(rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole);
    setCAmountError("");
    setCError("");
  };

  // Form -> CodeGate. Nothing is written until the code is verified.
  const onConvertFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCError("");
    if (!cAmt || cAmt <= 0) return setCAmountError("Enter a valid amount");
    if (cAmt > primaryBalance + 0.000001) return setCAmountError("Insufficient funds");
    if (!targetCurrency) return setCError("Select a wallet to convert into");
    if (!rate) return setCError(`No exchange rate is available for ${primaryCurrency} → ${targetCurrency} right now.`);
    if (!(toAmount > 0)) return setCAmountError("Amount is too small to convert");
    setConvertOpen(false);
    setConvertGateOpen(true);
  };

  const onConvertVerified = async () => {
    if (!user) return;
    const target = convertTargets.find((w) => w.currency.toUpperCase() === targetCurrency);
    setConverting(true);
    try {
      if (!target) throw new Error("The target wallet could not be found. Please try again.");

      // 1. Re-read the rate and the primary balance so nothing is stale
      const freshRate = await fetchFxRate(primaryCurrency, targetCurrency);
      if (!freshRate) throw new Error("Exchange rate unavailable. Please try again shortly.");
      if (Math.abs(freshRate - Number(rate)) / Number(rate) > 0.000001) {
        qc.invalidateQueries({ queryKey: ["fx-rate", primaryCurrency, targetCurrency] });
        throw new Error("The exchange rate just changed. Please review the new rate and confirm again.");
      }

      const { data: freshProfile, error: pErr } = await (supabase as any)
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      if (pErr || !freshProfile) throw new Error("Could not verify your account balance. Please try again.");
      const freshBalance = Number(getBalanceBreakdown(freshProfile as any).total ?? 0);
      if (cAmt > freshBalance + 0.000001) throw new Error("Insufficient funds");

      // 2. One atomic RPC: validates auth/frozen/rate server-side, debits primary, credits the wallet,
      //    and writes the conversion_out / conversion_in transaction pair.
      const { data: result, error: rpcErr } = await (supabase as any).rpc("convert_currency", {
        p_to_wallet_id: target.id,
        p_amount: cAmt,
        p_expected_rate: freshRate,
      });
      if (rpcErr) {
        const missing = /could not find the function|PGRST202/i.test(
          `${rpcErr.code ?? ""} ${rpcErr.message ?? ""}`,
        );
        throw new Error(
          missing
            ? "Conversion is temporarily unavailable. Please contact support."
            : rpcErr.message || "The conversion could not be completed. Please try again.",
        );
      }

      const received = Number((result as any)?.to_amount ?? round2(cAmt * freshRate));

      // 3. Email (best-effort)
      try {
        const em = profile?.email || user.email || "";
        if (em) {
          await sendEmail({
            email: em,
            first_name: profile?.first_name || "",
            subject: "Currency conversion completed — Flexiq Verve",
            message: `Your conversion of ${formatMoney(cAmt, primaryCurrency)} to ${formatMoney(received, targetCurrency)} (rate: 1 ${primaryCurrency} = ${freshRate} ${targetCurrency}) has been completed.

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
      qc.invalidateQueries({ queryKey: ["notifications"] });
      toast.success(`Converted ${formatMoney(cAmt, primaryCurrency)} to ${formatMoney(received, targetCurrency)}`);
      resetConvertForm();
    } catch (e: any) {
      // Reopen the form with the real reason shown inline, values kept so the user can retry
      setCError(e?.message || "Conversion failed. Please try again.");
      setConvertOpen(true);
    } finally {
      setConverting(false);
      setConvertGateOpen(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md space-y-5 pb-28 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <button
        type="button"
        onClick={() => navigate("/dashboard/wallets")}
        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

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
            <ArrowLeftRight className="h-4 w-4" /> {isPrimary ? "Convert to another currency" : `Convert to ${currency}`}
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

      {/* Same send chooser as the dashboard home; it carries on with the normal send flows */}
      {isPrimary && SendChooserModal && (
        <SendChooserModal
          open={sendOpen}
          isOpen={sendOpen}
          onOpenChange={setSendOpen}
          onClose={() => setSendOpen(false)}
        />
      )}

      {/* Convert form -> CodeGate -> convert_currency RPC */}
      <Dialog open={convertOpen} onOpenChange={setConvertOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto font-sans duration-300 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Convert currency</DialogTitle>
            <DialogDescription>
              Available in your primary account: {formatMoney(primaryBalance, primaryCurrency)}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onConvertFormSubmit} className="space-y-4" noValidate>
            {cError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{cError}</span>
              </div>
            )}

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="space-y-1.5">
                <Label>From</Label>
                <div className="flex h-12 items-center gap-2 rounded-xl border border-input bg-muted/40 px-3 text-sm font-semibold">
                  <Flag currency={primaryCurrency} size={24} className="h-5 w-5" />
                  {primaryCurrency}
                </div>
              </div>
              <ArrowLeftRight className="mt-6 h-4 w-4 text-muted-foreground" />
              <div className="space-y-1.5">
                <Label htmlFor="c-to">To</Label>
                {isPrimary ? (
                  <select
                    id="c-to"
                    value={cTo}
                    onChange={(e) => {
                      setCTo(e.target.value);
                      setCError("");
                    }}
                    className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {convertTargets.map((w) => (
                      <option key={w.id} value={w.currency.toUpperCase()}>
                        {w.currency.toUpperCase()}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex h-12 items-center gap-2 rounded-xl border border-input bg-muted/40 px-3 text-sm font-semibold">
                    <Flag currency={currency} size={24} className="h-5 w-5" />
                    {currency}
                  </div>
                )}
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
                placeholder={`Amount in ${primaryCurrency}`}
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
                      ? `1 ${primaryCurrency} = ${Number(rate.toFixed(6))} ${targetCurrency}`
                      : "Unavailable"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">You receive</span>
                <span className="text-base font-bold">
                  {toAmount > 0 ? formatMoney(toAmount, targetCurrency) : "—"}
                </span>
              </div>
            </div>

            <Button
              type="submit"
              disabled={converting || rateLoading || !rate}
              className="h-12 w-full rounded-2xl text-base font-semibold"
            >
              Continue
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <CodeGate open={convertGateOpen} onOpenChange={setConvertGateOpen} onVerified={onConvertVerified} />

      {!isPrimary && (
        <>
          {/* Withdraw form -> CodeGate -> debit */}
          <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
            <DialogContent className="max-h-[90vh] overflow-y-auto font-sans duration-300 sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Withdraw {currency}</DialogTitle>
                <DialogDescription>Available: {formatMoney(balance, currency)}</DialogDescription>
              </DialogHeader>
              <form onSubmit={onWithdrawFormSubmit} className="space-y-4" noValidate>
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

                <Button type="submit" disabled={submitting} className="h-12 w-full rounded-2xl text-base font-semibold">
                  Continue
                </Button>
              </form>
            </DialogContent>
          </Dialog>

          <CodeGate open={gateOpen} onOpenChange={setGateOpen} onVerified={onWithdrawVerified} />
        </>
      )}
    </div>
  );
};

export default CurrencyWalletDetail;
