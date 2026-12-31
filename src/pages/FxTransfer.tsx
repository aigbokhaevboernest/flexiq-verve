import { PageSkeleton } from "@/components/PageSkeleton";
import { useFrozenGuard } from "@/hooks/useFrozenGuard";
import { useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { usePress } from "@/hooks/usePress";
import { PressButton } from "@/components/PressButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowDownUp, TrendingUp, Lock, Zap } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { formatMoney } from "@/hooks/useAccount";
import { planDeduction } from "@/hooks/useTotalBalance";
import { debitPrimary } from "@/lib/debitPrimary";
import { useSendFrom, type SendWallet } from "@/hooks/useSendFrom";
import { SendFromPicker } from "@/components/SendFromPicker";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { fetchDailyLimit, dailyLimitToast } from "@/lib/dailyLimit";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CodeGate } from "@/components/CodeGate";
import { TransactionPinDialog } from "@/components/TransactionPinDialog";
import { useNavigate } from "react-router-dom";
import { SectionLabel } from "@/components/SectionLabel";
import { sendEmail } from "@/lib/sendEmail";
import { saveBeneficiary } from "@/lib/beneficiaries";
import { SavedBeneficiaries } from "@/components/SavedBeneficiaries";
import { showFrozenToast } from "@/lib/frozenToast";

// Account type options: Others is always last. Old saved "personal" values map to "others".
const ACCOUNT_TYPES = [
  { value: "checking", label: "Checking" },
  { value: "savings", label: "Savings" },
  { value: "business", label: "Business" },
  { value: "others", label: "Others" },
];
const normalizeAccountType = (v?: string | null) => {
  const t = String(v || "").toLowerCase();
  if (!t) return "checking";
  if (t === "personal") return "others";
  return ACCOUNT_TYPES.some((o) => o.value === t) ? t : "others";
};

const FxTransfer = () => {
  useFrozenGuard();

  const { toast } = useToast();
  const { user } = useAuth();
  // "Send from": the primary total (same as the dashboard) or one digital wallet
  const { account, available: availableBalance, sources, source, setSource, wallet, currency } = useSendFrom();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const baseCurrency = account?.currency || "USD";
  // Remember the form while the page is open: switching language reloads it, and the
  // currencies and amount must not jump back to defaults.
  const saved = (() => {
    try { return JSON.parse(sessionStorage.getItem("flexiq:fx-form") || "null") as { from?: string; to?: string; amount?: string } | null; }
    catch { return null; }
  })();
  const [pickedFrom, setFrom] = useState(saved?.from || "USD");
  // A digital wallet can only send its own currency
  const from = wallet ? currency : pickedFrom;
  const [to, setTo] = useState(saved?.to || "EUR");
  const [amount, setAmount] = useState(saved?.amount || "100");
  useEffect(() => {
    try { sessionStorage.setItem("flexiq:fx-form", JSON.stringify({ from: pickedFrom, to, amount })); } catch { /* ignore */ }
  }, [pickedFrom, to, amount]);
  const [recipient, setRecipient] = useState({ name: "", iban: "", swift: "", bank: "", address: "", zip: "", country: "", accountType: "checking" });

  const [pinOpen, setPinOpen] = useState(false); // transaction PIN step
  const [gateOpen, setGateOpen] = useState(false);
  const [pendingTxId, setPendingTxId] = useState<string | null>(null);
  // Refs mirror the gate state so the verify / close callbacks never read a stale value
  const pendingTxRef = useRef<string | null>(null);
  const verifiedRef = useRef(false);
  // What is being paid and from where, fixed once the transfer is created
  const payRef = useRef<{ wallet: SendWallet | null; cost: number; currency: string } | null>(null);

  const { data: liveRates } = useQuery({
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

  const { data: rates = [] } = useQuery({
    queryKey: ["fx_rates"],
    queryFn: async () => {
      const { data } = await supabase.from("fx_rates").select("*");
      return data || [];
    },
  });

  const usdRates = useMemo(() => {
    const m: Record<string, number> = { USD: 1 };
    rates.forEach((r: any) => { m[r.quote_currency] = Number(r.rate); });
    if (liveRates) Object.assign(m, liveRates);
    return m;
  }, [rates, liveRates]);

  const rate = useMemo(() => {
    const f = usdRates[from] ?? 1;
    const t = usdRates[to] ?? 1;
    return t / f;
  }, [from, to, usdRates]);

  const converted = (Number(amount || 0) * rate).toFixed(2);
  const fee = (Number(amount || 0) * 0.005).toFixed(2);

  const swap = () => { setFrom(to); setTo(from); };

  // How much the amount costs in the account's own currency.
  const toBase = (amt: number) => amt / (usdRates[from] ?? 1) * (usdRates[baseCurrency] ?? 1);

  // Tapping a saved beneficiary fills in every recipient field (the amount stays as is)
  const fillFromBeneficiary = (b: any) => {
    setRecipient({
      name: b.name || "",
      iban: b.iban || b.account_number || "",
      swift: b.swift_bic || "",
      bank: b.bank_name || "",
      address: b.address || "",
      zip: b.zip_code || "",
      country: b.country || "",
      accountType: normalizeAccountType(b.account_type),
    });
  };

  // Step 1: validate, save the recipient, then ask for the transaction PIN
  const { pressed, press } = usePress();
  const handleSend = async () => {
    if (!user || !account) return;
    const amt = Number(amount);
    if (!amt || amt <= 0) return toast({ title: "Enter amount", variant: "destructive" });
    if (!recipient.name || !recipient.iban) return toast({ title: "Recipient details required", variant: "destructive" });
    // Single shared frozen toast (fires once, Snowflake icon)
    if (account?.frozen) return showFrozenToast();

    // A wallet pays the amount as typed; the primary total pays its value in the account's currency
    const cost = wallet ? amt : toBase(amt);
    if (cost > availableBalance) {
      return toast({ title: "Insufficient funds", description: `Need ${formatMoney(cost, currency)}`, variant: "destructive" });
    }

    // Daily sending limit (admin-set per tier): tell the customer now, before PIN / code
    const dailyLim = await fetchDailyLimit(cost, currency);
    if (dailyLim && !dailyLim.ok) return toast(dailyLimitToast(dailyLim));

    // Save the entered recipient details as soon as Send is clicked
    saveBeneficiary(user.id, "fx", {
      name: recipient.name,
      account_number: recipient.iban,
      iban: recipient.iban,
      swift_bic: recipient.swift,
      bank_name: recipient.bank,
      address: recipient.address,
      zip_code: recipient.zip,
      country: recipient.country,
      account_type: recipient.accountType,
    }).then(() => qc.invalidateQueries({ queryKey: ["beneficiaries"] }));

    return () => setPinOpen(true);
  };

  // Step 2: transaction PIN was correct → create the pending transfer and open the CodeGate
  const startTransfer = async () => {
    if (!user || !account) return;
    const amt = Number(amount);
    const cost = wallet ? amt : toBase(amt);

    const { data: tx, error } = await (supabase as any).from("transactions").insert({
      user_id: user.id,
      type: "fx",
      status: "pending",
      amount: -cost,
      currency,
      fx_rate: rate,
      converted_amount: Number(converted),
      converted_currency: to,
      recipient_name: recipient.name,
      recipient_account: recipient.iban,
      recipient_bank: recipient.bank,
      iban: recipient.iban,
      iban_account: recipient.iban,
      swift_bic: recipient.swift,
      address: recipient.address,
      zip_code: recipient.zip,
      country: recipient.country,
      account_type: recipient.accountType,
      description: `FX ${amount} ${from} → ${converted} ${to}`,
      metadata: {
        swift: recipient.swift, from, to, account_type: recipient.accountType,
        ...(wallet ? { wallet_withdraw: true, wallet_id: wallet.id, wallet_currency: currency } : {}),
      },
    }).select().single();

    if (error || !tx) return toast({ title: "Failed", description: error?.message, variant: "destructive" });
    payRef.current = { wallet, cost, currency };
    verifiedRef.current = false;
    pendingTxRef.current = tx.id;
    setPendingTxId(tx.id);
    setGateOpen(true);
  };

  const onVerified = async () => {
    const txId = pendingTxRef.current ?? pendingTxId;
    const pay = payRef.current;
    if (!user || !account || !txId || !pay) return;
    // Mark verified FIRST so closing the gate can never cancel a successful verify
    verifiedRef.current = true;
    pendingTxRef.current = null;
    setPendingTxId(null);
    // Verified → status must be "pending" (undo any cancel that raced in as the gate closed)
    await (supabase as any).from("transactions").update({ status: "pending" }).eq("id", txId);

    // Digital wallet: take the amount out of that wallet (atomic, checks owner and balance)
    if (pay.wallet) {
      const { error: wErr } = await (supabase as any).rpc("debit_currency_wallet", { p_wallet_id: pay.wallet.id, p_amount: pay.cost });
      if (wErr) {
        await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", txId);
        qc.invalidateQueries({ queryKey: ["transactions"] });
        qc.invalidateQueries({ queryKey: ["recent-tx"] });
        return toast({ title: "Insufficient funds", description: wErr.message, variant: "destructive" });
      }
      // Flag as debited so a rejected transfer refunds the wallet
      await (supabase as any).rpc("mark_tx_debited", { p_tx_id: txId });
      qc.invalidateQueries({ queryKey: ["currency-wallets"] });
    }

    // Otherwise take the amount out of the combined balance exactly once.
    const plan = pay.wallet ? { ok: true as const, patch: {} as Record<string, number> } : planDeduction(account, pay.cost);
    if (!plan.ok) {
      await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", txId);
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["recent-tx"] });
      return toast({ title: "Insufficient funds", variant: "destructive" });
    }

    if (!pay.wallet) {
      const r = await debitPrimary(pay.cost);
      if (r.error) {
        await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", txId);
        qc.invalidateQueries({ queryKey: ["transactions"] });
        return toast({ title: "Insufficient funds", description: r.error, variant: "destructive" });
      }
    }
    qc.invalidateQueries({ queryKey: ["profile"] });
    qc.invalidateQueries({ queryKey: ["transactions"] });
    qc.invalidateQueries({ queryKey: ["recent-tx"] });
    qc.invalidateQueries({ queryKey: ["stats"] });

    // Emails go out in the background so the result screen appears at once
    void (async () => {
      try {
        const { data: prof } = await (supabase as any)
          .from("profiles").select("first_name,last_name,email").eq("id", user.id).maybeSingle();
        const fn = prof?.first_name || "";
        const em = prof?.email || user.email || "";
        if (em) {
          await sendEmail({
            email: em, first_name: fn,
            subject: "FX Transfer — Flexiq Verve",
            message:
  `This is to inform you that your international FX transfer of ${amount} ${from} (≈ ${converted} ${to}) to ${recipient.name} has been submitted and is currently pending review.

Please wait while we process your request. You will receive a notification regarding the status of your transfer.

For more information or complaints, please contact support@flexiqverve.com or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`,
          });
        }
      } catch {}
    })();

    navigate("/dashboard/success", {
      state: {
        title: "Transfer Submitted",
        message: "Pending system verification.",
        receipt: true,
        returnTo: "/dashboard/send/fx",
        details: [
          { label: "Date", value: new Date().toLocaleString() },
          { label: "Reference", value: txId.slice(0, 12).toUpperCase() },
          { label: "Recipient", value: recipient.name },
          { label: "Bank", value: recipient.bank },
          { label: "Account", value: recipient.iban },
          { label: "Sent", value: `${amount} ${from}` },
          { label: "Received", value: `${converted} ${to}` },
          { label: "Status", value: "Pending" },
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

  const allCurrencies = Array.from(new Set([
    "USD","EUR","GBP","JPY","CNY","CAD","AUD","INR","MXN","BRL","ZAR","AED","KRW",
    "CHF","HKD","SGD","NZD","SEK","NOK","DKK","TRY","RUB","PLN","THB","IDR","MYR",
    "PHP","VND","ILS","SAR","EGP","NGN","KES","CZK","HUF","RON","COP","CLP","ARS","TWD",
    from,
    ...rates.map((r: any) => r.quote_currency),
  ])).sort();

  if (!account) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">FX Transfer</h1>
        <p className="mt-1 text-sm text-muted-foreground">Send across borders in <span translate="no" className="notranslate">{allCurrencies.length}+</span> currencies.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr,1fr]">
        <Card className="rounded-3xl border-border/60 p-6 shadow-card sm:p-8">
          <div className="space-y-4">
            <SendFromPicker sources={sources} value={source} onChange={setSource} currency={currency} />

            <div className="rounded-2xl border border-border bg-muted/40 p-5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>You send</span>
                <span>Balance: <span translate="no" className="notranslate">{formatMoney(availableBalance, currency)}</span></span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)}
                  className="h-14 border-0 bg-transparent p-0 font-display text-3xl md:text-3xl font-bold shadow-none focus-visible:ring-0 keep-font" />
                <Select value={from} onValueChange={setFrom} disabled={!!wallet}>
                  <SelectTrigger translate="no" className="notranslate h-12 w-[130px] rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent translate="no" className="notranslate max-h-72">
                    {allCurrencies.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex justify-center">
              <button type="button" onClick={swap} disabled={!!wallet} aria-label="Swap currencies" className="disabled:pointer-events-none disabled:opacity-40 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card shadow-sm transition-bounce hover:rotate-180 hover:border-primary hover:text-primary">
                <ArrowDownUp className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-2xl border border-primary/30 bg-primary/5 p-5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Recipient gets</span>
                <span className="flex items-center gap-1 text-primary"><TrendingUp className="h-3 w-3" /> Mid-market</span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <p translate="no" className="notranslate flex-1 font-display text-3xl font-bold">{converted}</p>
                <Select value={to} onValueChange={setTo}>
                  <SelectTrigger translate="no" className="notranslate h-12 w-[130px] rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent translate="no" className="notranslate max-h-72">
                    {allCurrencies.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 rounded-2xl bg-muted/40 p-4 text-sm sm:grid-cols-3">
              <div><p className="text-xs text-muted-foreground">Exchange rate</p><p translate="no" className="notranslate font-display font-bold">1 <span translate="no" className="notranslate">{from}</span> = <span translate="no" className="notranslate">{rate.toFixed(4)}</span> <span translate="no" className="notranslate">{to}</span></p></div>
              <div><p className="text-xs text-muted-foreground">Fee (0.5%)</p><p translate="no" className="notranslate font-display font-bold"><span translate="no" className="notranslate">{fee}</span> <span translate="no" className="notranslate">{from}</span></p></div>
              <div><p className="text-xs text-muted-foreground">Arrives in</p><p className="font-display font-bold">~ 2-3 business days</p></div>
            </div>
          </div>

          <div className="mt-8 space-y-4">
            <SectionLabel>Recipient details</SectionLabel>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label>Full name</Label><Input value={recipient.name} onChange={(e) => setRecipient({ ...recipient, name: e.target.value })} /></div>
              <div className="space-y-2"><Label>Account number / IBAN</Label><Input value={recipient.iban} onChange={(e) => setRecipient({ ...recipient, iban: e.target.value })} /></div>
              <div className="space-y-2"><Label>SWIFT / BIC</Label><Input value={recipient.swift} onChange={(e) => setRecipient({ ...recipient, swift: e.target.value })} /></div>
              <div className="space-y-2"><Label>Recipient bank</Label><Input value={recipient.bank} onChange={(e) => setRecipient({ ...recipient, bank: e.target.value })} /></div>
              <div className="space-y-2 sm:col-span-2"><Label>Address</Label><Input value={recipient.address} onChange={(e) => setRecipient({ ...recipient, address: e.target.value })} /></div>
              <div className="space-y-2"><Label>Zip / Postal code</Label><Input value={recipient.zip} onChange={(e) => setRecipient({ ...recipient, zip: e.target.value })} /></div>
              <div className="space-y-2"><Label>Country</Label><Input value={recipient.country} onChange={(e) => setRecipient({ ...recipient, country: e.target.value })} /></div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Account type</Label>
                <Select value={recipient.accountType} onValueChange={(v) => setRecipient({ ...recipient, accountType: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ACCOUNT_TYPES.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <PressButton onClick={() => void press(handleSend)} pressed={pressed} className="mt-8 h-12 w-full gap-2 rounded-2xl bg-gradient-primary text-base font-semibold shadow-glow">
            <Lock className="h-4 w-4" /> Send <span translate="no" className="notranslate"><span translate="no" className="notranslate">{converted}</span> <span translate="no" className="notranslate">{to}</span></span>
          </PressButton>
        </Card>

        <div className="space-y-4">
          <SavedBeneficiaries kind="fx" onSelect={fillFromBeneficiary} />
          <Card className="rounded-3xl border-border/60 p-6 shadow-card">
            <div className="flex items-center gap-2"><Zap className="h-4 w-4 text-warning" /><p className="text-sm font-semibold">Why Flexiq Verve FX?</p></div>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>•  mid-market rates</li>
              <li>• Transfers arrive in 2-3 business days</li>
            </ul>
          </Card>
          <Card className="rounded-3xl border-border/60 p-6 shadow-card">
            <p className="text-sm font-semibold">Live rates (vs USD)</p>
            <div className="mt-3 space-y-2 text-sm">
              {rates.slice(0, 6).map((r: any) => (
                <div key={r.id} className="flex items-center justify-between">
                  <span className="text-muted-foreground">{r.quote_currency}</span>
                  <span translate="no" className="font-mono">{Number(r.rate).toFixed(4)}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* Transaction PIN: login PIN by default, or the separate one set in Settings */}
      <TransactionPinDialog
        open={pinOpen}
        onOpenChange={setPinOpen}
        onVerified={startTransfer}
        amount={formatMoney(Number(amount || 0), from)}
        recipient={recipient.name}
      />

      <CodeGate
        open={gateOpen}
        onOpenChange={handleGateOpenChange}
        title="Authorize FX transfer"
        onVerified={onVerified}
      />
    </div>
  );
};

export default FxTransfer;
