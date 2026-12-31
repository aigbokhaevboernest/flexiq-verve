import { useFrozenGuard } from "@/hooks/useFrozenGuard";
import { useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { usePress } from "@/hooks/usePress";
import { PressButton } from "@/components/PressButton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Lock } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { formatMoney, currencySymbol } from "@/hooks/useAccount";
import { planDeduction } from "@/hooks/useTotalBalance";
import { debitPrimary } from "@/lib/debitPrimary";
import { useSendFrom } from "@/hooks/useSendFrom";
import { blockIfOffline } from "@/lib/offline";
import { PageSkeleton } from "@/components/PageSkeleton";
import { SendFromPicker } from "@/components/SendFromPicker";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { fetchDailyLimit, dailyLimitToast } from "@/lib/dailyLimit";
import { useQueryClient } from "@tanstack/react-query";
import { CodeGate } from "@/components/CodeGate";
import { ConfirmTransferDialog } from "@/components/ConfirmTransferDialog";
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
  if (!t || t === "personal") return t === "personal" ? "others" : "checking";
  return ACCOUNT_TYPES.some((o) => o.value === t) ? t : "others";
};

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="space-y-4">
    <SectionLabel>{title}</SectionLabel>
    <div className="grid gap-4 sm:grid-cols-2">{children}</div>
  </div>
);

const WireTransfer = () => {
  useFrozenGuard();

  const { toast } = useToast();
  const { user } = useAuth();
  // total = primary + every opened secondary account (same as the dashboard)
  const { ready, account, available: availableBalance, sources, source, setSource, wallet, currency } = useSendFrom();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    amount: "",
    firstName: "",
    lastName: "",
    zipCode: "",
    address: "",
    bankName: "",
    accountName: "",
    accountType: "checking",
    accountNumber: "", // account number OR IBAN (one field)
    routing: "",
    swift: "",
    bankZip: "",
  });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false); // transaction PIN step
  const [gateOpen, setGateOpen] = useState(false);
  const [pendingTxId, setPendingTxId] = useState<string | null>(null);
  // Refs mirror the gate state so the verify / close callbacks never read a stale value
  const pendingTxRef = useRef<string | null>(null);
  const verifiedRef = useRef(false);

  const set = (k: keyof typeof form, v: string) => setForm((s) => ({ ...s, [k]: v }));
  const sym = currencySymbol(currency);
  const amt = Number(form.amount || 0);
  const fullName = `${form.firstName} ${form.lastName}`.trim();

  // Tapping a saved beneficiary fills in every recipient and bank field (the amount stays as is)
  // Older beneficiaries saved with only an IBAN still show up in the combined field.
  const fillFromBeneficiary = (b: any) => {
    const [first, ...rest] = String(b.name || "").trim().split(/\s+/);
    setForm((s) => ({
      ...s,
      firstName: first || "",
      lastName: rest.join(" "),
      address: b.address || "",
      zipCode: b.zip_code || "",
      bankName: b.bank_name || "",
      accountName: b.account_name || "",
      accountType: normalizeAccountType(b.account_type),
      accountNumber: b.account_number || b.iban || "",
      routing: b.routing_number || "",
      swift: b.swift_bic || "",
      bankZip: b.bank_zip || "",
    }));
  };

  const { pressed, press } = usePress();
  const startConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (blockIfOffline()) return;
    if (!amt || amt <= 0) return toast({ title: "Enter a valid amount", variant: "destructive" });
    // Single shared frozen toast (fires once, Snowflake icon)
    if (account?.frozen) return showFrozenToast();
    if (amt > availableBalance) return toast({ title: "Insufficient funds", variant: "destructive" });
    // Daily sending limit (admin-set per tier): tell the customer now, before PIN / code
    const dailyLim = await fetchDailyLimit(amt, currency);
    if (dailyLim && !dailyLim.ok) return toast(dailyLimitToast(dailyLim));

    // Save the entered recipient details as soon as Continue is clicked
    if (user) {
      saveBeneficiary(user.id, "wire", {
        name: fullName,
        account_number: form.accountNumber,
        routing_number: form.routing,
        bank_name: form.bankName,
        swift_bic: form.swift,
        address: form.address,
        zip_code: form.zipCode,
        account_type: form.accountType,
        account_name: form.accountName,
        bank_zip: form.bankZip,
      }).then(() => qc.invalidateQueries({ queryKey: ["beneficiaries"] }));
    }

    return () => setConfirmOpen(true);
  };

  // Step 2: the review dialog was confirmed → ask for the transaction PIN
  const askTransactionPin = () => {
    setConfirmOpen(false);
    setPinOpen(true);
  };

  // Step 3: transaction PIN was correct → create the pending transfer and open the existing CodeGate
  const confirmAndStart = async () => {
    if (!user) return;
    setConfirmOpen(false);
    const { data: tx, error } = await (supabase as any).from("transactions").insert({
      user_id: user.id,
      type: "wire_transfer",
      status: "pending",
      amount: -amt,
      currency,
      recipient_name: fullName,
      recipient_account: form.accountNumber,
      recipient_bank: form.bankName,
      swift_iban: form.swift,
      routing_number: form.routing,
      address: form.address,
      zip_code: form.zipCode,
      bank_zip_code: form.bankZip,
      account_type: form.accountType,
      description: `Wire transfer to ${fullName}`,
      metadata: {
        ...(wallet ? { wallet_withdraw: true, wallet_id: wallet.id, wallet_currency: currency } : {}),
        swift: form.swift, routing: form.routing, account_type: form.accountType,
        zip: form.zipCode, address: form.address, bank_zip: form.bankZip, account_name: form.accountName,
      },
    }).select().single();
    if (error || !tx) return toast({ title: "Could not start transfer", description: error?.message, variant: "destructive" });
    verifiedRef.current = false;
    pendingTxRef.current = tx.id;
    setPendingTxId(tx.id);
    setGateOpen(true);
  };

  const onVerified = async () => {
    const txId = pendingTxRef.current ?? pendingTxId;
    if (!user || !account || !txId) return;
    // Mark verified FIRST so closing the gate can never cancel a successful verify
    verifiedRef.current = true;
    pendingTxRef.current = null;
    setPendingTxId(null);

    // Verified → status must be "pending" (undo any cancel that raced in as the gate closed)
    await (supabase as any).from("transactions").update({ status: "pending" }).eq("id", txId);

    // Digital wallet: take the amount out of that wallet (atomic, checks owner and balance)
    if (wallet) {
      const { error: wErr } = await (supabase as any).rpc("debit_currency_wallet", { p_wallet_id: wallet.id, p_amount: amt });
      if (wErr) {
        await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", txId);
        qc.invalidateQueries({ queryKey: ["transactions"] });
        return toast({ title: "Insufficient funds", description: wErr.message, variant: "destructive" });
      }
      await (supabase as any).rpc("mark_tx_debited", { p_tx_id: txId });
      qc.invalidateQueries({ queryKey: ["currency-wallets"] });
    }

    // Take the amount out of the combined balance exactly once.
    const plan = wallet ? { ok: true as const, patch: {} as Record<string, number> } : planDeduction(account, amt, source);
    if (!plan.ok) {
      await (supabase as any).from("transactions").update({ status: "failed" }).eq("id", txId);
      qc.invalidateQueries({ queryKey: ["transactions"] });
      qc.invalidateQueries({ queryKey: ["recent-tx"] });
      return toast({ title: "Insufficient funds", variant: "destructive" });
    }

    if (!wallet) {
      const r = await debitPrimary(amt, source);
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
            subject: "Wire Transfer — Flexiq Verve",
            message:
  `This is to inform you that your international wire transfer of ${amt} ${currency} to ${fullName} has been submitted and is currently pending review.\n\nPlease wait while we process your request. You will receive a notification regarding the status of your transfer.\n\nFor more information or complaints, please contact support@flexiqverve.com or make use of the Live Chat on your dashboard for assistance.\n\nKind Regards,\nFlexiq Verve Support Team`,
          });
        }
      } catch {}
    })();

    navigate("/dashboard/success", {
      state: {
        title: "Transfer Submitted",
        message: "Pending system verification.",
        receipt: true,
        returnTo: "/dashboard/send/wire",
        details: [
          { label: "Date", value: new Date().toLocaleString() },
          { label: "Reference", value: txId.slice(0, 12).toUpperCase() },
          { label: "Recipient", value: fullName },
          { label: "Bank", value: form.bankName },
          { label: "Account / IBAN", value: form.accountNumber },
          { label: "SWIFT/BIC", value: form.swift },
          { label: "Amount", value: formatMoney(amt, currency) },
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

  if (!ready) return <PageSkeleton />;

  return (
    <div className="space-y-6 font-sans">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">International Wire Transfer</h1>
        <p className="mt-1 text-sm text-muted-foreground">Send funds internationally with full bank details and authorization.</p>
      </div>

      <Card className="rounded-3xl border-border/60 p-6 shadow-card sm:p-8">
        <form onSubmit={(e) => { void press(() => startConfirm(e)); }} className="space-y-8">
          <Section title="Amount">
            <div className="sm:col-span-2">
              <SendFromPicker sources={sources} value={source} onChange={setSource} currency={currency} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Amount (<span translate="no" className="notranslate">{currency}</span>)</Label>
              <div className="relative">
                <span translate="no" className="absolute left-4 top-1/2 -translate-y-1/2 font-display text-2xl font-bold text-muted-foreground">{sym}</span>
                <Input type="number" step="0.01" value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="0.00"
                  className="h-16 rounded-2xl pl-10 text-center font-display text-2xl md:text-2xl font-bold keep-font" required />
              </div>
              <p className="text-xs text-muted-foreground">Available: <span translate="no" className="notranslate">{formatMoney(availableBalance, currency)}</span></p>
            </div>
          </Section>

          <Section title="Recipient">
            <div className="space-y-2"><Label>First name</Label><Input value={form.firstName} onChange={(e) => set("firstName", e.target.value)} required /></div>
            <div className="space-y-2"><Label>Last name</Label><Input value={form.lastName} onChange={(e) => set("lastName", e.target.value)} required /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Address</Label><Input value={form.address} onChange={(e) => set("address", e.target.value)} required /></div>
            <div className="space-y-2"><Label>Zip code</Label><Input value={form.zipCode} onChange={(e) => set("zipCode", e.target.value)} required /></div>
          </Section>

          <Section title="Bank Details">
            <div className="space-y-2"><Label>Bank name</Label><Input value={form.bankName} onChange={(e) => set("bankName", e.target.value)} required /></div>
            <div className="space-y-2"><Label>Account name</Label><Input value={form.accountName} onChange={(e) => set("accountName", e.target.value)} required /></div>
            <div className="space-y-2">
              <Label>Account type</Label>
              <Select value={form.accountType} onValueChange={(v) => set("accountType", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ACCOUNT_TYPES.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label>Account number / IBAN</Label><Input value={form.accountNumber} onChange={(e) => set("accountNumber", e.target.value)} required /></div>
            <div className="space-y-2"><Label>Routing number</Label><Input value={form.routing} onChange={(e) => set("routing", e.target.value)} required /></div>
            <div className="space-y-2"><Label>SWIFT / BIC</Label><Input value={form.swift} onChange={(e) => set("swift", e.target.value)} required /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Bank zip code</Label><Input value={form.bankZip} onChange={(e) => set("bankZip", e.target.value)} /></div>
          </Section>

          <PressButton type="submit" pressed={pressed} pressedLabel="Checking details…" className="h-12 w-full gap-2 rounded-2xl bg-gradient-primary text-base font-semibold shadow-glow">
            <Lock className="h-4 w-4" /> Continue
          </PressButton>
        </form>
      </Card>

      <SavedBeneficiaries kind="wire" onSelect={fillFromBeneficiary} />

      <ConfirmTransferDialog
        open={confirmOpen} onOpenChange={setConfirmOpen}
        amountLabel={formatMoney(amt, currency)} recipientName={fullName || "recipient"}
        rows={[
          { label: "Bank", value: form.bankName },
          { label: "Account / IBAN", value: form.accountNumber },
          { label: "Routing", value: form.routing },
          { label: "SWIFT/BIC", value: form.swift },
        ]}
        onConfirm={askTransactionPin}
      />

      {/* Transaction PIN: login PIN by default, or the separate one set in Settings */}
      <TransactionPinDialog
        open={pinOpen}
        onOpenChange={setPinOpen}
        onVerified={confirmAndStart}
        title="Confirm with your transaction PIN"
        details={[
          { label: "To", value: fullName },
          { label: "Amount", value: formatMoney(amt, currency) },
          { label: "Bank", value: form.bankName },
          { label: "Account / IBAN", value: form.accountNumber },
        ]}
      />

      <CodeGate
        open={gateOpen}
        onOpenChange={handleGateOpenChange}
        onVerified={onVerified}
        title="Authorize transfer"
      />
    </div>
  );
};

export default WireTransfer;
