import { useFrozenGuard } from "@/hooks/useFrozenGuard";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ArrowRight, Check, Loader2, Lock, Search } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatMoney, currencySymbol } from "@/hooks/useAccount";
import { planDeduction } from "@/hooks/useTotalBalance";
import { debitPrimary } from "@/lib/debitPrimary";
import { useSendFrom, type SendWallet } from "@/hooks/useSendFrom";
import { readPayRequest, clearPayRequest } from "@/lib/payRequest";
import { blockIfOffline } from "@/lib/offline";
import { PageSkeleton } from "@/components/PageSkeleton";
import { SendFromPicker } from "@/components/SendFromPicker";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { fetchDailyLimit, dailyLimitToast } from "@/lib/dailyLimit";
import { useQueryClient } from "@tanstack/react-query";
import { CodeGate } from "@/components/CodeGate";
import { usePress } from "@/hooks/usePress";
import { PressButton } from "@/components/PressButton";
import { TransactionPinDialog } from "@/components/TransactionPinDialog";
import { SavedBeneficiaries } from "@/components/SavedBeneficiaries";
import { saveBeneficiary } from "@/lib/beneficiaries";
import { useNavigate } from "react-router-dom";
import { sendEmail } from "@/lib/sendEmail";
import { showFrozenToast } from "@/lib/frozenToast";

type Dest = "internal" | "external";
type LookupState = "idle" | "loading" | "found" | "none";
type FxState = "idle" | "loading" | "ok" | "error";
type FxQuote = { rate: number; converted: number; currency: string };

/**
 * Cross-currency Flexiq -> Flexiq transfers are credited automatically.
 * Requires the `credit_internal_transfer` SQL function (credit_internal_transfer.sql),
 * which credits the receiver `metadata.converted_amount` in their own currency.
 * Set to false to send cross-currency transfers to admin review (Pending) instead.
 */
const AUTO_CREDIT_CROSS_CURRENCY = true;

// ── Exchange rate ────────────────────────────────────────────────────────────
// NOTE: this is a live public rate. If FxTransfer uses its own rate source
// (admin-set fx_rates), swap this one function to use the same source so both
// pages always quote the same rate.
const rateCache = new Map<string, { rate: number; at: number }>();
async function fetchFxRate(from: string, to: string): Promise<number | null> {
  if (from === to) return 1;
  const key = `${from}>${to}`;
  const hit = rateCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.rate;
  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${from}`);
    const json = await res.json();
    const rate = json?.rates?.[to];
    if (json?.result === "success" && typeof rate === "number" && rate > 0) {
      rateCache.set(key, { rate, at: Date.now() });
      return rate;
    }
  } catch {
    /* fall through */
  }
  return null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const LocalTransfer = () => {
  useFrozenGuard();

  const { toast } = useToast();
  const { user } = useAuth();
  // "Send from": the primary total or one digital wallet (which sets the currency)
  const { ready, account, available: availableBalance, sources, source, setSource, wallet, currency } = useSendFrom();
  const qc = useQueryClient();
  const navigate = useNavigate();

  // External is the default
  const [dest, setDest] = useState<Dest>("external");
  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState("");
  const [accNumber, setAccNumber] = useState("");
  const [email, setEmail] = useState(""); // internal only
  const [routing, setRouting] = useState(""); // external only
  const [desc, setDesc] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { pressed, press } = usePress(); // Send button animation before the PIN opens
  const prepToken = useRef(0);
  const prepPromise = useRef<Promise<any> | null>(null);
  const [pinOpen, setPinOpen] = useState(false); // transaction PIN step
  const [pinInfo, setPinInfo] = useState({ amount: "", recipient: "" });
  const [gateOpen, setGateOpen] = useState(false);
  const [pendingTxId, setPendingTxId] = useState<string | null>(null);
  // Refs mirror the gate state so the verify / close callbacks never read a stale value
  const pendingTxRef = useRef<string | null>(null);
  const verifiedRef = useRef(false);
  // Everything worked out at submit time (receiver, rate, name), used once the PIN is verified
  const prepRef = useRef<{ found: any; fx: FxQuote | null; receiverName: string; amt: number; wallet: SendWallet | null; currency: string } | null>(null);
  // What is being paid and from where, fixed once the transfer is created
  const payRef = useRef<{ wallet: SendWallet | null; currency: string } | null>(null);
  // Opened from a "request money" link: fill the form; the payer still confirms the account
  const [request] = useState(readPayRequest);
  useEffect(() => {
    if (!request) return;
    clearPayRequest();
    setDest("internal");
    setAccNumber(request.to);
    setDesc(request.note);
  }, [request]);
  // The amount is only filled in while paying from the same currency it was asked in
  const requestFilled = useRef(false);
  useEffect(() => {
    if (!request || !ready || requestFilled.current || currency !== request.currency) return;
    requestFilled.current = true;
    setAmount(request.amount);
  }, [request, ready, currency]);
  // Confirmed Flexiq Verve receiver (null = manual entry / not found)
  const [receiver, setReceiver] = useState<any>(null);
  const [lookupState, setLookupState] = useState<LookupState>("idle");
  const [candidateAvatar, setCandidateAvatar] = useState<string | null>(null);
  // Found account waiting for the user's confirmation
  const [candidate, setCandidate] = useState<any>(null);
  const reqId = useRef(0);
  // A saved Flexiq Verve beneficiary was tapped: confirm the account automatically
  // (no "Is this the right person?" step) and fill the name and email.
  const autoConfirm = useRef(false);
  const [pickTick, setPickTick] = useState(0);

  // Exchange rate for a confirmed receiver who holds a different currency
  const [fxRate, setFxRate] = useState<number | null>(null);
  const [fxState, setFxState] = useState<FxState>("idle");
  // The quote locked in at submit time (read again after the code gate)
  const fxRef = useRef<FxQuote | null>(null);

  const isInternal = dest === "internal";
  const receiverCurrency: string | null = receiver?.currency || null;
  const isCrossCurrency = isInternal && !!receiverCurrency && receiverCurrency !== currency;

  const resetLookup = () => {
    reqId.current++;
    setLookupState("idle");
    setCandidate(null);
    setReceiver(null);
  };

  // Lookup by account number (used by both auto-search and the Find button)
  const lookupAccount = async (num: string) => {
    const n = num.trim();
    if (!isInternal || n.length < 4) return;
    const id = ++reqId.current;
    setLookupState("loading");
    setCandidate(null);
    const { data, error } = await (supabase as any).rpc("resolve_flexiq_user", {
      p_account_number: n,
      p_email: null, // RPC should treat email as optional
    });
    if (id !== reqId.current) return; // stale result
    const found = Array.isArray(data) ? data[0] : data;
    if (error || !found) {
      autoConfirm.current = false;
      setLookupState("none");
      return;
    }
    if (autoConfirm.current) {
      autoConfirm.current = false;
      setReceiver(found);
      setRecipient(`${found.first_name || ""} ${found.last_name || ""}`.trim());
      setEmail(found.email || "");
      setLookupState("idle");
      return;
    }
    setCandidate(found);
    setCandidateAvatar(found.avatar_url || null);
    setLookupState("found");
    if (!found.avatar_url) {
      // the lookup doesn't return the photo, so fetch just that (needs get_recipient_avatar in the database)
      const { data: url } = await (supabase as any).rpc("get_recipient_avatar", { p_account_number: n });
      if (id === reqId.current && typeof url === "string" && url) setCandidateAvatar(url);
    }
  };

  // Auto-search as soon as a 10-digit number is entered
  useEffect(() => {
    reqId.current++;
    setReceiver(null);
    setCandidate(null);
    if (!isInternal) {
      setLookupState("idle");
      return;
    }
    const n = accNumber.trim();
    if (/^\d{10}$/.test(n)) lookupAccount(n);
    else setLookupState("idle");
    return () => {
      reqId.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accNumber, isInternal]);

  // After a saved Flexiq Verve beneficiary is tapped: look it up once the number is in place
  // (declared after the auto-search effect so this lookup is the one that counts)
  useEffect(() => {
    if (pickTick > 0 && isInternal) lookupAccount(accNumber);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickTick]);

  // Get the exchange rate once a receiver with another currency is confirmed
  useEffect(() => {
    if (!isCrossCurrency || !receiverCurrency) {
      setFxRate(null);
      setFxState("idle");
      return;
    }
    let cancelled = false;
    setFxState("loading");
    setFxRate(null);
    fetchFxRate(currency, receiverCurrency).then((rate) => {
      if (cancelled) return;
      if (rate) {
        setFxRate(rate);
        setFxState("ok");
      } else {
        setFxState("error");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isCrossCurrency, receiverCurrency, currency]);

  // Only fill the form after the user confirms the account
  const confirmCandidate = () => {
    if (!candidate) return;
    setReceiver(candidate);
    setRecipient(`${candidate.first_name || ""} ${candidate.last_name || ""}`.trim());
    setEmail(candidate.email || "");
    setCandidate(null);
    setLookupState("idle");
  };

  // Step 1: quick checks, then the button animates and the PIN opens straight away.
  // The slower work (daily limit, receiver lookup, FX rate) runs while the PIN is being typed.
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || blockIfOffline()) return;
    void press(() => runSubmit());
  };

  const runSubmit = () => {
    if (!user || !account) return;
    const amt = Number(amount);
    if (!amt || amt <= 0) return toast({ title: "Enter amount", variant: "destructive" });
    // Single shared frozen toast (fires once, Snowflake icon)
    if (account?.frozen) return showFrozenToast();
    if (amt > availableBalance) return toast({ title: "Insufficient funds", variant: "destructive" });

    setPinInfo({ amount: formatMoney(amt, currency), recipient });
    prepRef.current = null;
    const token = ++prepToken.current;
    prepPromise.current = prepareTransfer(amt, token);

    // The button animates, then this opens the PIN
    return () => setPinOpen(true);
  };

  // Background preparation. Resolves to the prepared data, or null after showing why it failed
  // (in which case the PIN sheet is closed).
  const prepareTransfer = async (amt: number, token: number) => {
    const fail = (t: Parameters<typeof toast>[0]) => {
      if (token === prepToken.current) {
        setPinOpen(false);
        toast(t);
      }
      return null;
    };

    // Daily sending limit (admin-set per tier): tell the customer before PIN / code
    const dailyLim = await fetchDailyLimit(amt, currency);
    if (dailyLim && !dailyLim.ok) return fail(dailyLimitToast(dailyLim));

    let found: any = null;
    let fx: FxQuote | null = null;
    if (isInternal) {
      // Use confirmed receiver, otherwise try one last lookup by account number
      found = receiver;
      if (!found) {
        const { data } = await (supabase as any).rpc("resolve_flexiq_user", {
          p_account_number: accNumber.trim(),
          p_email: null,
        });
        found = Array.isArray(data) ? data[0] : data;
      }

      if (found) {
        const fullName = `${found.first_name || ""} ${found.last_name || ""}`.trim().toLowerCase();
        const nameOk = recipient
          .trim()
          .toLowerCase()
          .split(/\s+/)
          .every((part) => fullName.includes(part));
        if (!nameOk) {
          return fail({
            title: "Account name doesn't match",
            description: "Check the name on the receiving account.",
            variant: "destructive",
          });
        }

        // Different currency: convert instead of blocking the transfer
        if (found.currency && found.currency !== currency) {
          const rate =
            fxState === "ok" && fxRate && receiverCurrency === found.currency
              ? fxRate
              : await fetchFxRate(currency, found.currency);
          if (!rate) {
            return fail({
              title: "Exchange rate unavailable",
              description: "We couldn't get the exchange rate right now. Please try again in a moment.",
              variant: "destructive",
            });
          }
          fx = { rate, converted: round2(amt * rate), currency: found.currency };
        }
        setReceiver(found);
      }
      // No match → manual entry: goes to admin review, no auto-credit
    }

    const receiverName = found
      ? `${found.first_name || ""} ${found.last_name || ""}`.trim() || recipient
      : recipient;

    if (token !== prepToken.current) return null; // superseded or cancelled
    const prep = { found, fx, receiverName, amt, wallet, currency };
    prepRef.current = prep;
    setPinInfo({ amount: formatMoney(amt, currency), recipient: receiverName });

    // Save the beneficiary as soon as the details check out (same as the other transfer pages)
    void persistBeneficiary(receiverName);
    return prep;
  };

  // Save the beneficiary and surface any failure (it used to fail silently)
  const persistBeneficiary = async (name: string) => {
    if (!user) return;
    try {
      const res: any = await saveBeneficiary(
        user.id,
        (isInternal ? "flexiq" : "local") as any,
        isInternal
          ? { name, account_number: accNumber }
          : { name: recipient, account_number: accNumber, routing_number: routing },
      );
      if (res?.error) throw res.error;
      qc.invalidateQueries({ queryKey: ["beneficiaries"] });
    } catch (err: any) {
      console.error("saveBeneficiary failed", err);
      toast({
        title: "Couldn't save beneficiary",
        description: err?.message,
        variant: "destructive",
      });
    }
  };

  // Step 2: transaction PIN was correct → create the pending transfer and open the CodeGate
  const startTransfer = async () => {
    if (!user) return;
    // The checks started when Send was pressed; normally they finished long before the PIN was typed
    const prep = prepRef.current ?? (await prepPromise.current);
    if (!prep) return;
    const { found, fx, receiverName, amt, wallet, currency } = prep;
    fxRef.current = fx;
    payRef.current = { wallet, currency };
    setSubmitting(true);

    const { data: tx, error } = await (supabase as any).from("transactions").insert({
      user_id: user.id,
      type: "transfer_out",
      status: "pending",
      amount: -amt,
      currency,
      recipient_name: receiverName,
      recipient_account: accNumber,
      recipient_bank: isInternal ? "Flexiq Verve" : "Local bank",
      routing_number: isInternal ? null : routing,
      description: desc || `Local transfer to ${receiverName}`,
      metadata: {
        ...(wallet ? { wallet_withdraw: true, wallet_id: wallet.id, wallet_currency: currency } : {}),
        ...(isInternal
        ? found
          ? {
              internal: true,
              receiver_id: found.id,
              receiver_email: found.email,
              ...(fx
                ? {
                    cross_currency: true,
                    fx_rate: fx.rate,
                    converted_amount: fx.converted,
                    converted_currency: fx.currency,
                  }
                : {}),
            }
          : { internal: true, manual: true, receiver_email: email }
        : { routing, local: true }),
      },
    }).select().single();
    setSubmitting(false);

    if (error || !tx) return toast({ title: "Failed", description: error?.message, variant: "destructive" });

    verifiedRef.current = false;
    pendingTxRef.current = tx.id;
    setPendingTxId(tx.id);
    setGateOpen(true);
  };

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ["profile"] });
    qc.invalidateQueries({ queryKey: ["account"] });
    qc.invalidateQueries({ queryKey: ["currency-wallets"] });
    qc.invalidateQueries({ queryKey: ["total-balance"] });
    qc.invalidateQueries({ queryKey: ["transactions"] });
    qc.invalidateQueries({ queryKey: ["recent-tx"] });
    qc.invalidateQueries({ queryKey: ["stats"] });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  const onVerified = async () => {
    const txId = pendingTxRef.current ?? pendingTxId;
    const pay = payRef.current;
    if (!user || !account || !txId || !pay) return;
    const { wallet, currency } = pay;
    // Mark verified FIRST so closing the gate can never cancel a successful verify
    verifiedRef.current = true;
    pendingTxRef.current = null;
    setPendingTxId(null);
    const amt = Number(amount);
    const fx = fxRef.current;

    // Verified → status must be "pending" (undo any cancel that raced in as the gate closed)
    await (supabase as any).from("transactions").update({ status: "pending" }).eq("id", txId);

    const plan = wallet ? { ok: true as const, patch: {} as Record<string, number> } : planDeduction(account, amt);
    if (!plan.ok) {
      await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", txId);
      refreshAll();
      return toast({ title: "Insufficient funds", variant: "destructive" });
    }

    // A wallet is debited atomically (checks owner and balance); otherwise the combined balance
    const { error: debitErr } = wallet
      ? await (supabase as any).rpc("debit_currency_wallet", { p_wallet_id: wallet.id, p_amount: amt })
      : await (async () => { const r = await debitPrimary(amt); return { error: r.error ? { message: r.error } : null }; })();
    if (debitErr) {
      await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", txId);
      refreshAll();
      return toast({
        title: "Transfer failed",
        description: "We couldn't debit your account. Nothing was sent.",
        variant: "destructive",
      });
    }

    // Flag the sender as debited so admin approve never debits twice
    await (supabase as any).rpc("mark_tx_debited", { p_tx_id: txId });

    const ref = txId;
    const amtCopy = amt;
    const recCopy = isInternal
      ? `${receiver?.first_name || ""} ${receiver?.last_name || ""}`.trim() || recipient
      : recipient;
    let finalStatus: "Pending" | "Completed" = "Pending";

    if (isInternal && receiver && fx && !AUTO_CREDIT_CROSS_CURRENCY) {
      // Currency conversion: saved with its rate, completed by our team
      toast({
        title: "Submitted for review",
        description: "This transfer needs a currency conversion. Our team will complete it shortly.",
      });
    } else if (isInternal && receiver) {
      // Credit first; only mark completed if it succeeded
      const { error: creditErr } = await (supabase as any).rpc("credit_internal_transfer", { p_tx_id: ref });
      if (creditErr) {
        toast({
          title: "Transfer needs review",
          description: "We couldn't credit the receiver yet. Our team will complete it shortly.",
          variant: "destructive",
        });
      } else {
        await (supabase as any).from("transactions").update({ status: "completed" }).eq("id", ref);
        finalStatus = "Completed";
      }
    } else if (isInternal) {
      toast({
        title: "Submitted for review",
        description: "We couldn't verify that account automatically. Our team will complete it.",
      });
    }
    refreshAll();

    // ── Emails ──
    // Emails go out in the background so the result screen appears at once
    void (async () => {
      try {
        const { data: prof } = await (supabase as any)
          .from("profiles").select("first_name,last_name,email").eq("id", user.id).maybeSingle();
        const fn = prof?.first_name || "";
        const senderFull = `${prof?.first_name || ""} ${prof?.last_name || ""}`.trim() || "a Flexiq Verve user";
        const em = prof?.email || user.email || "";
        const footer = `For more information or complaints, please contact support@flexiqverve.com or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`;
        // What the receiver actually gets, in their own currency
        const receivedText = fx ? `${fx.converted} ${fx.currency}` : `${amtCopy} ${currency}`;

        if (em) {
          await sendEmail({
            email: em, first_name: fn,
            subject: "Local Transfer — Flexiq Verve",
            message: isInternal && finalStatus === "Completed"
              ? `Your transfer of ${amtCopy} ${currency} to ${recCopy} (Flexiq Verve account) has been completed.${fx ? ` They received ${receivedText}.` : ""}

${footer}`
              : `This is to inform you that your local transfer of ${amtCopy} ${currency} to ${recCopy} has been submitted and is currently pending review.

Please wait while we process your request. You will receive a notification regarding the status of your transfer.

${footer}`,
          });
        }

        if (isInternal && finalStatus === "Completed" && receiver?.email) {
          await sendEmail({
            email: receiver.email, first_name: receiver.first_name || "",
            subject: "You received money — Flexiq Verve",
            message: `You have received ${receivedText} from ${senderFull}. The funds are now available in your account.

${footer}`,
          });
        }
      } catch {}
    })();

    const summaryRecipient = recCopy;
    const summaryAccount = accNumber;
    setAmount(""); setRecipient(""); setAccNumber(""); setRouting(""); setEmail(""); setDesc("");
    resetLookup();
    fxRef.current = null;
    prepRef.current = null;

    // Green ✔ only when the transfer really completed; otherwise the amber pending clock
    const isCompleted = finalStatus === "Completed";

    navigate("/dashboard/success", {
      state: {
        title: isCompleted ? "Transfer Completed" : "Transfer Submitted",
        message: isCompleted ? "Funds were sent to the recipient." : "Pending system verification.",
        success: isCompleted,
        pending: !isCompleted,
        receipt: true,
        returnTo: "/dashboard/local",
        details: [
          { label: "Date", value: new Date().toLocaleString() },
          { label: "Reference", value: ref.slice(0, 12).toUpperCase() },
          { label: "Recipient", value: summaryRecipient },
          { label: "Account", value: summaryAccount },
          { label: fx ? "You send" : "Amount", value: formatMoney(amt, currency) },
          ...(fx
            ? [
                { label: "They receive", value: formatMoney(fx.converted, fx.currency) },
                { label: "Exchange rate", value: `1 ${currency} = ${fx.rate.toFixed(4)} ${fx.currency}` },
              ]
            : []),
          { label: "Status", value: finalStatus },
        ],
      },
    });
  };

  // Gate closed: cancel ONLY if the user abandoned it (never after a successful verify)
  const handleGateOpenChange = (open: boolean) => {
    if (!open && pendingTxRef.current && !verifiedRef.current) {
      const id = pendingTxRef.current;
      // Small delay so a successful verify (which may close the gate first) can flag itself
      setTimeout(() => {
        if (verifiedRef.current || pendingTxRef.current !== id) return;
        (supabase as any)
          .from("transactions")
          .update({ status: "cancelled" })
          .eq("id", id)
          .then(() => {
            qc.invalidateQueries({ queryKey: ["transactions"] });
            qc.invalidateQueries({ queryKey: ["recent-tx"] });
          });
        pendingTxRef.current = null;
        setPendingTxId(null);
      }, 400);
    }
    setGateOpen(open);
  };

  const sym = currencySymbol(currency);

  const switchDest = (d: Dest) => {
    if (d === dest) return;
    setDest(d);
    resetLookup();
  };

  const amountNum = Number(amount);
  const convertedPreview =
    fxState === "ok" && fxRate && amountNum > 0 ? round2(amountNum * fxRate) : null;
  // Block sending while the rate for a cross-currency transfer isn't ready
  const rateBlocking = isCrossCurrency && fxState !== "ok";

  if (!ready) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Local Transfer</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Send to a local bank or to another Flexiq Verve account.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[2fr,1fr]">
        <Card className="rounded-3xl border-border/60 p-6 shadow-card sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Toggle: full width, pill fills each half edge to edge */}
            <div
              className="relative grid w-full grid-cols-2 rounded-full bg-muted p-1 text-sm font-semibold"
              role="tablist"
            >
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] overflow-hidden rounded-full shadow-sm transition-transform duration-300 ease-out"
                style={{ transform: isInternal ? "translateX(100%)" : "translateX(0)" }}
              >
                <span
                  className={`absolute inset-0 bg-slate-600 transition-opacity duration-300 dark:bg-slate-500`}
                />
              </span>
              <button
                type="button"
                role="tab"
                aria-selected={!isInternal}
                onClick={() => switchDest("external")}
                className={`relative z-10 rounded-full py-2.5 transition-colors ${
                  !isInternal ? "text-white" : "text-muted-foreground"
                }`}
              >
                Local bank
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isInternal}
                onClick={() => switchDest("internal")}
                className={`relative z-10 rounded-full py-2.5 transition-colors ${
                  isInternal ? "text-white" : "text-muted-foreground"
                }`}
              >
                Flexiq Verve
              </button>
            </div>

            {request && (
            <p role="status" className="rounded-2xl border border-primary/30 bg-primary/5 p-3 text-sm">
              {request.to === String((account as any)?.account_number)
                ? "This is your own request link. Share it with the person who is paying you."
                : <>Payment request for <strong translate="no" className="notranslate">{formatMoney(Number(request.amount), request.currency)}</strong>. Confirm the account below before you pay.
                  {currency !== request.currency && ` To pay the exact amount, send from your ${request.currency} balance or wallet.`}</>}
            </p>
          )}
            <SendFromPicker sources={sources} value={source} onChange={setSource} currency={currency} />

            <div className="rounded-2xl border border-border bg-muted/40 p-5">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Amount</p>
              <div className="mt-2 flex items-center gap-2">
                <span translate="no" className="font-display text-2xl font-bold text-muted-foreground">{sym}</span>
                <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00"
                  className="h-14 border-0 bg-transparent p-0 font-display text-3xl md:text-3xl font-bold shadow-none focus-visible:ring-0 keep-font" required />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Available: <span translate="no" className="notranslate">{formatMoney(availableBalance, currency)}</span></p>

              {isCrossCurrency && (
                <div className="mt-3 rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-xs">
                  {fxState === "loading" && <p className="text-muted-foreground">Getting exchange rate…</p>}
                  {fxState === "error" && <p className="text-amber-600">Could not load rate. Try again later.</p>}
                  {fxState === "ok" && fxRate && (
                    <p className="text-muted-foreground">
                      1 <span translate="no" className="notranslate">{currency}</span> = <span translate="no" className="notranslate">{fxRate.toFixed(4)}</span> {receiverCurrency}
                      {convertedPreview != null && (
                        <span className="ml-2 font-semibold text-foreground">
                          → <span translate="no" className="notranslate">{formatMoney(convertedPreview, receiverCurrency!)}</span>
                        </span>
                      )}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Smooth tab transition: panel fades/slides out, then the next one in */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={dest}
                className="grid gap-4 sm:grid-cols-2"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
              >
                <div className="space-y-2 sm:col-span-2">
                  <Label>{isInternal ? "Account number" : "Account number / IBAN"}</Label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        value={accNumber}
                        onChange={(e) => setAccNumber(e.target.value)}
                        placeholder={isInternal ? "10-digit Flexiq number" : "Account number"}
                        required
                      />
                      {isInternal && receiver && (
                        <span className="absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-emerald-500 text-white">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    {isInternal && (
                      <Button
                        type="button"
                        variant="outline"
                        className="gap-1 rounded-xl"
                        disabled={lookupState === "loading" || accNumber.trim().length < 4}
                        onClick={() => lookupAccount(accNumber)}
                      >
                        {lookupState === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                        Find
                      </Button>
                    )}
                  </div>

                  {isInternal && lookupState === "loading" && (
                    <p className="text-xs text-muted-foreground">Looking up account…</p>
                  )}

                  {/* Confirmation before anything is auto-filled */}
                  {isInternal && lookupState === "found" && candidate && (
                    <div className="rounded-2xl border border-border bg-muted/40 p-4">
                      <p className="text-xs text-muted-foreground">Account found. Is this the right person?</p>
                      <div className="mt-2 flex items-center gap-3">
                        <Avatar className="h-12 w-12">
                          {candidateAvatar && <AvatarImage src={candidateAvatar} alt="" className="object-cover" />}
                          <AvatarFallback className="bg-primary/15 font-semibold text-primary">
                            {`${candidate.first_name?.[0] || ""}${candidate.last_name?.[0] || ""}`.toUpperCase() || "?"}
                          </AvatarFallback>
                        </Avatar>
                        <p className="font-semibold">
                          {`${candidate.first_name || ""} ${candidate.last_name || ""}`.trim()}
                        </p>
                      </div>
                      <div className="mt-3 flex gap-2">
                        <Button type="button" size="sm" className="rounded-xl bg-gradient-primary" onClick={confirmCandidate}>
                          Yes, use this account
                        </Button>
                        <Button type="button" size="sm" variant="ghost" className="rounded-xl" onClick={() => { setCandidate(null); setLookupState("idle"); }}>
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  )}

                  {isInternal && lookupState === "none" && (
                    <p className="text-xs text-amber-600">
                      No Flexiq Verve account found. You can enter the details manually; it will be sent for review.
                    </p>
                  )}
                  {isInternal && receiver && (
                    <p className="text-xs font-medium text-emerald-600">
                      Verified: {`${receiver.first_name || ""} ${receiver.last_name || ""}`.trim()}
                    </p>
                  )}
                </div>

                <div className="space-y-2 sm:col-span-2">
                  <Label>{isInternal ? "Account name" : "Recipient name"}</Label>
                  <Input value={recipient} onChange={(e) => setRecipient(e.target.value)} required />
                </div>

                {isInternal ? (
                  <div className="space-y-2 sm:col-span-2">
                    <Label>Recipient email</Label>
                    <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                  </div>
                ) : (
                  <div className="space-y-2 sm:col-span-2">
                    <Label>Routing number</Label>
                    <Input value={routing} onChange={(e) => setRouting(e.target.value)} required />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea className="text-base md:text-sm" value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} />
            </div>

            <PressButton
              id="transfer-submit"
              type="submit"
              pressed={pressed}
              disabled={submitting || rateBlocking}
              className="h-12 w-full gap-2 rounded-2xl bg-gradient-primary text-base font-semibold shadow-glow"
            >
              {submitting ? "Processing…" : (<><Lock className="h-4 w-4" />Send <span translate="no" className="notranslate">{sym}</span><span translate="no" className="notranslate">{Number(amount || 0).toFixed(2)}</span><ArrowRight className="h-4 w-4" /></>)}
            </PressButton>
          </form>
        </Card>

        <div className="space-y-4">
          {isInternal ? (
            <SavedBeneficiaries
              key="flexiq"
              kind={"flexiq" as any}
              onSelect={(b) => {
                setRecipient(b.name || "");
                autoConfirm.current = true;
                setAccNumber(b.account_number || "");
                setPickTick((t) => t + 1);
              }}
            />
          ) : (
            <SavedBeneficiaries
              key="local"
              kind="local"
              onSelect={(b) => {
                setRecipient(b.name || "");
                setAccNumber(b.account_number || "");
                setRouting(b.routing_number || "");
              }}
            />
          )}
        </div>
      </div>

      {/* Transaction PIN: login PIN by default, or the separate one set in Settings */}
      <TransactionPinDialog
        open={pinOpen}
        onOpenChange={setPinOpen}
        onVerified={startTransfer}
        amount={pinInfo.amount}
        recipient={pinInfo.recipient}
      />

      <CodeGate
        open={gateOpen}
        onOpenChange={handleGateOpenChange}
        title="Authorize local transfer"
        onVerified={onVerified}
      />
    </div>
  );
};

export default LocalTransfer;
