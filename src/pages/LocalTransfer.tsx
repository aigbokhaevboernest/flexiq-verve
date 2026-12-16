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
import { formatMoney, currencySymbol } from "@/hooks/useAccount";
import { useTotalBalance, planDeduction } from "@/hooks/useTotalBalance";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { fetchDailyLimit, dailyLimitToast } from "@/lib/dailyLimit";
import { useQueryClient } from "@tanstack/react-query";
import { CodeGate } from "@/components/CodeGate";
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

const AUTO_CREDIT_CROSS_CURRENCY = true;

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
  const { account, total: availableBalance } = useTotalBalance();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const currency = account?.currency || "USD";

  const [dest, setDest] = useState<Dest>("external");
  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState("");
  const [accNumber, setAccNumber] = useState("");
  const [email, setEmail] = useState("");
  const [routing, setRouting] = useState("");
  const [desc, setDesc] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pinInfo, setPinInfo] = useState({ amount: "", recipient: "" });
  const [gateOpen, setGateOpen] = useState(false);
  const [pendingTxId, setPendingTxId] = useState<string | null>(null);
  const pendingTxRef = useRef<string | null>(null);
  const verifiedRef = useRef(false);
  const prepRef = useRef<{ found: any; fx: FxQuote | null; receiverName: string; amt: number } | null>(null);
  const [receiver, setReceiver] = useState<any>(null);
  const [lookupState, setLookupState] = useState<LookupState>("idle");
  const [candidate, setCandidate] = useState<any>(null);
  const reqId = useRef(0);
  /** When true, next accNumber effect is skipped (beneficiary pick owns lookup). */
  const skipAccEffectRef = useRef(false);

  const [fxRate, setFxRate] = useState<number | null>(null);
  const [fxState, setFxState] = useState<FxState>("idle");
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

  const lookupAccount = async (num: string) => {
    const n = num.trim();
    if (!isInternal || n.length < 4) return;
    const id = ++reqId.current;
    setLookupState("loading");
    setCandidate(null);
    const { data, error } = await (supabase as any).rpc("resolve_flexiq_user", {
      p_account_number: n,
      p_email: null,
    });
    if (id !== reqId.current) return;
    const found = Array.isArray(data) ? data[0] : data;
    if (error || !found) {
      setLookupState("none");
      return;
    }
    setCandidate(found);
    setLookupState("found");
  };

  useEffect(() => {
    if (skipAccEffectRef.current) {
      skipAccEffectRef.current = false;
      return;
    }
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

  const confirmCandidate = () => {
    if (!candidate) return;
    setReceiver(candidate);
    setRecipient(`${candidate.first_name || ""} ${candidate.last_name || ""}`.trim());
    setEmail(candidate.email || "");
    setCandidate(null);
    setLookupState("idle");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !account) return;
    const amt = Number(amount);
    if (!amt || amt <= 0) return toast({ title: "Enter amount", variant: "destructive" });
    if (account?.frozen) return showFrozenToast();
    if (amt > availableBalance) return toast({ title: "Insufficient funds", variant: "destructive" });

    const dailyLim = await fetchDailyLimit(amt, currency);
    if (dailyLim && !dailyLim.ok) return toast(dailyLimitToast(dailyLim));

    setSubmitting(true);

    let found: any = null;
    let fx: FxQuote | null = null;
    if (isInternal) {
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
          setSubmitting(false);
          return toast({
            title: "Account name doesn't match",
            description: "Check the name on the receiving account.",
            variant: "destructive",
          });
        }

        if (found.currency && found.currency !== currency) {
          const rate =
            fxState === "ok" && fxRate && receiverCurrency === found.currency
              ? fxRate
              : await fetchFxRate(currency, found.currency);
          if (!rate) {
            setSubmitting(false);
            return toast({
              title: "Exchange rate unavailable",
              description: "We couldn't get the exchange rate right now. Please try again in a moment.",
              variant: "destructive",
            });
          }
          fx = { rate, converted: round2(amt * rate), currency: found.currency };
        }
        setReceiver(found);
      }
    }

    const receiverName = found
      ? `${found.first_name || ""} ${found.last_name || ""}`.trim() || recipient
      : recipient;

    saveBeneficiary(
      user.id,
      isInternal ? "flexiq" : "local",
      isInternal
        ? {
            name: receiverName,
            account_number: accNumber,
            account_name: email || found?.email || undefined,
          }
        : { name: recipient, account_number: accNumber, routing_number: routing },
    ).then(() => qc.invalidateQueries({ queryKey: ["beneficiaries"] }));

    prepRef.current = { found, fx, receiverName, amt };
    setPinInfo({ amount: formatMoney(amt, currency), recipient: receiverName });
    setSubmitting(false);
    setPinOpen(true);
  };

  const startTransfer = async () => {
    const prep = prepRef.current;
    if (!user || !prep) return;
    const { found, fx, receiverName, amt } = prep;
    fxRef.current = fx;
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
      metadata: isInternal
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
        : { routing, local: true },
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
    qc.invalidateQueries({ queryKey: ["total-balance"] });
    qc.invalidateQueries({ queryKey: ["transactions"] });
    qc.invalidateQueries({ queryKey: ["recent-tx"] });
    qc.invalidateQueries({ queryKey: ["stats"] });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  const onVerified = async () => {
    const txId = pendingTxRef.current ?? pendingTxId;
    if (!user || !account || !txId) return;
    verifiedRef.current = true;
    pendingTxRef.current = null;
    setPendingTxId(null);
    const amt = Number(amount);
    const fx = fxRef.current;

    await (supabase as any).from("transactions").update({ status: "pending" }).eq("id", txId);

    const plan = planDeduction(account, amt);
    if (!plan.ok) {
      await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", txId);
      refreshAll();
      return toast({ title: "Insufficient funds", variant: "destructive" });
    }

    const { error: debitErr } = await (supabase as any).from("profiles").update(plan.patch).eq("id", user.id);
    if (debitErr) {
      await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", txId);
      refreshAll();
      return toast({
        title: "Transfer failed",
        description: "We couldn't debit your account. Nothing was sent.",
        variant: "destructive",
      });
    }

    await (supabase as any).rpc("mark_tx_debited", { p_tx_id: txId });

    const ref = txId;
    const amtCopy = amt;
    const recCopy = isInternal
      ? `${receiver?.first_name || ""} ${receiver?.last_name || ""}`.trim() || recipient
      : recipient;
    let finalStatus: "Pending" | "Completed" = "Pending";

    if (isInternal && receiver && fx && !AUTO_CREDIT_CROSS_CURRENCY) {
      toast({
        title: "Submitted for review",
        description: "This transfer needs a currency conversion. Our team will complete it shortly.",
      });
    } else if (isInternal && receiver) {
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

    try {
      const { data: prof } = await (supabase as any)
        .from("profiles").select("first_name,last_name,email").eq("id", user.id).maybeSingle();
      const fn = prof?.first_name || "";
      const senderFull = `${prof?.first_name || ""} ${prof?.last_name || ""}`.trim() || "a Flexiq Verve user";
      const em = prof?.email || user.email || "";
      const footer = `For more information or complaints, please contact support@flexiqverve.com or make use of the Live Chat on your dashboard for assistance.\n\nKind Regards,\nFlexiq Verve Support Team`;
      const receivedText = fx ? `${fx.converted} ${fx.currency}` : `${amtCopy} ${currency}`;

      if (em) {
        await sendEmail({
          email: em, first_name: fn,
          subject: "Local Transfer — Flexiq Verve",
          message: isInternal && finalStatus === "Completed"
            ? `Your transfer of ${amtCopy} ${currency} to ${recCopy} (Flexiq Verve account) has been completed.${fx ? ` They received ${receivedText}.` : ""}\n\n${footer}`
            : `This is to inform you that your local transfer of ${amtCopy} ${currency} to ${recCopy} has been submitted and is currently pending review.\n\nPlease wait while we process your request. You will receive a notification regarding the status of your transfer.\n\n${footer}`,
        });
      }

      if (isInternal && finalStatus === "Completed" && receiver?.email) {
        await sendEmail({
          email: receiver.email, first_name: receiver.first_name || "",
          subject: "You received money — Flexiq Verve",
          message: `You have received ${receivedText} from ${senderFull}. The funds are now available in your account.\n\n${footer}`,
        });
      }
    } catch {}

    const summaryRecipient = recCopy;
    const summaryAccount = accNumber;
    setAmount(""); setRecipient(""); setAccNumber(""); setRouting(""); setEmail(""); setDesc("");
    resetLookup();
    fxRef.current = null;
    prepRef.current = null;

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
          { label: "Amount", value: formatMoney(amtCopy, currency) },
          ...(fx ? [{ label: "Recipient receives", value: formatMoney(fx.converted, fx.currency) }] : []),
          { label: "Status", value: finalStatus },
        ],
      },
    });
  };

  const handleGateOpenChange = (open: boolean) => {
    if (!open && !verifiedRef.current && pendingTxRef.current) {
      const id = pendingTxRef.current;
      pendingTxRef.current = null;
      setPendingTxId(null);
      void (supabase as any).from("transactions").update({ status: "cancelled" }).eq("id", id);
    }
    setGateOpen(open);
  };

  const sym = currencySymbol(currency);
  const rateBlocking = isCrossCurrency && fxState === "loading";

  return (
    <div className="space-y-6 pb-24">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Local transfer</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Send to another Flexiq Verve user or an external local bank account.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card className="rounded-3xl border-border/60 p-6 shadow-card">
          <div className="mb-5 flex rounded-2xl bg-muted p-1">
            <button
              type="button"
              onClick={() => { setDest("external"); resetLookup(); }}
              className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                dest === "external" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
              }`}
            >
              External account
            </button>
            <button
              type="button"
              onClick={() => { setDest("internal"); resetLookup(); }}
              className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                dest === "internal" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
              }`}
            >
              Flexiq Verve
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>Amount ({currency})</Label>
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
              />
              <p className="text-xs text-muted-foreground">
                Available: {formatMoney(availableBalance, currency)}
              </p>
              {isCrossCurrency && fxState === "ok" && fxRate && Number(amount) > 0 && (
                <p className="text-xs text-emerald-600 dark:text-emerald-400">
                  Recipient receives ≈ {formatMoney(round2(Number(amount) * fxRate), receiverCurrency!)}
                </p>
              )}
              {isCrossCurrency && fxState === "error" && (
                <p className="text-xs text-destructive">Exchange rate unavailable</p>
              )}
            </div>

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
                        className="shrink-0"
                        disabled={lookupState === "loading" || accNumber.trim().length < 4}
                        onClick={() => void lookupAccount(accNumber)}
                      >
                        {lookupState === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                      </Button>
                    )}
                  </div>
                  {isInternal && lookupState === "none" && (
                    <p className="text-xs text-muted-foreground">No Flexiq account found for that number. You can still send — we will review it.</p>
                  )}
                  {isInternal && candidate && (
                    <button
                      type="button"
                      onClick={confirmCandidate}
                      className="flex w-full items-center gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-left"
                    >
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500 text-white">
                        <Check className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">
                          {`${candidate.first_name || ""} ${candidate.last_name || ""}`.trim()}
                        </span>
                        <span className="block text-xs text-muted-foreground">{candidate.email}</span>
                      </span>
                      <span className="text-xs font-medium text-emerald-600">Use this</span>
                    </button>
                  )}
                </div>

                <div className="space-y-2 sm:col-span-2">
                  <Label>Recipient name</Label>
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

            <Button id="transfer-submit" type="submit" disabled={submitting || rateBlocking} className="h-12 w-full gap-2 rounded-2xl bg-gradient-primary text-base font-semibold shadow-glow">
              {submitting ? "Processing…" : (<><Lock className="h-4 w-4" />Send {sym}{Number(amount || 0).toFixed(2)}<ArrowRight className="h-4 w-4" /></>)}
            </Button>
          </form>
        </Card>

        <div className="space-y-4">
          {isInternal ? (
            <SavedBeneficiaries
              key="flexiq"
              kind="flexiq"
              onSelect={(b) => {
                const num = String(b.account_number || b.iban || "").trim();
                setRecipient(b.name || "");
                setEmail(String(b.account_name || b.email || ""));
                skipAccEffectRef.current = true;
                setAccNumber(num);
                void (async () => {
                  if (num.length < 4) return;
                  const id = ++reqId.current;
                  setLookupState("loading");
                  setCandidate(null);
                  setReceiver(null);
                  const { data, error } = await (supabase as any).rpc("resolve_flexiq_user", {
                    p_account_number: num,
                    p_email: null,
                  });
                  if (id !== reqId.current) return;
                  const found = Array.isArray(data) ? data[0] : data;
                  if (error || !found) {
                    setLookupState("none");
                    return;
                  }
                  setReceiver(found);
                  setRecipient(
                    `${found.first_name || ""} ${found.last_name || ""}`.trim() || b.name || ""
                  );
                  setEmail(found.email || String(b.account_name || b.email || ""));
                  setCandidate(null);
                  setLookupState("idle");
                })();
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
