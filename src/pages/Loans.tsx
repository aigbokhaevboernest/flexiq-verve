import { useFrozenGuard } from "@/hooks/useFrozenGuard";
import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Banknote, Calculator, Lock, Shield, Wallet } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccount, formatMoney } from "@/hooks/useAccount";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { LoanCodeGate } from "@/components/LoanCodeGate";
import { TransactionPinDialog } from "@/components/TransactionPinDialog";
import { sendEmail } from "@/lib/sendEmail";

// Theme-aware native date field: background and text follow light/dark mode,
// and color-scheme makes the browser draw its picker icon and popup to match.
const dateInputClass =
  "flex h-11 w-full min-w-0 max-w-full appearance-none items-center rounded-md border border-input bg-background px-3 py-0 text-base leading-none text-foreground [color-scheme:light] dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring [&::-webkit-date-and-time-value]:m-0 [&::-webkit-date-and-time-value]:text-left [&::-webkit-datetime-edit]:p-0 [&::-webkit-datetime-edit-fields-wrapper]:p-0";


// A released loan can be repaid. "completed" is what the release step sets; "active" is also accepted.
const REPAYABLE = ["completed", "active"];

// Same amortisation formula as the application form
const loanPayments = (l: any) => {
  const principal = Number(l.amount) || 0;
  const n = Number(l.term_months) || 1;
  const r = (Number(l.interest_rate) || 0) / 100 / 12;
  const monthly = r > 0 ? (principal * r) / (1 - Math.pow(1 + r, -n)) : principal / n;
  return { monthly: Math.round(monthly * 100) / 100, total: Math.round(monthly * n * 100) / 100 };
};

const Loans = () => {
  useFrozenGuard();

  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useAuth();
  const { data: account } = useAccount();
  const qc = useQueryClient();
  const currency = account?.currency || "USD";

  const [amount, setAmount] = useState("");
  const [term, setTerm] = useState("6");
  const [purpose, setPurpose] = useState("");
  const [extra, setExtra] = useState({
    fullName: "", ssn: "", phone: "", ownRent: "own", sellHome: "no",
    dob: "", motherMaiden: "", address: "", state: "", country: "", billingAddress: "",
  });
  const setX = (k: keyof typeof extra, v: string) => setExtra((s) => ({ ...s, [k]: v }));

  // Auto-fill from profile
  useEffect(() => {
    if (!user) return;
    (supabase as any)
      .from("profiles")
      .select("first_name, last_name, phone, address, country")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }: any) => {
        if (!data) return;
        setExtra((s) => ({
          ...s,
          fullName: [data.first_name, data.last_name].filter(Boolean).join(" ") || s.fullName,
          phone: data.phone || s.phone,
          address: data.address || s.address,
          country: data.country || s.country,
          billingAddress: data.address || s.billingAddress,
        }));
      });
  }, [user]);

  const [gateOpen, setGateOpen] = useState(false);
  const [pendingLoanId, setPendingLoanId] = useState<string | null>(null);
  // Transaction PIN step: asked before an application is submitted and before funds are released
  const [pinOpen, setPinOpen] = useState(false);
  const [pinMode, setPinMode] = useState<"apply" | "release" | "repay">("apply");

  // Repayment: pick an amount → transaction PIN → Add money page to pay it
  const [repayLoan, setRepayLoan] = useState<any | null>(null);
  const [repayChoice, setRepayChoice] = useState<"monthly" | "full" | "custom">("monthly");
  const [repayCustom, setRepayCustom] = useState("");
  const [repayTarget, setRepayTarget] = useState<{ loanId: string; amount: number; currency: string } | null>(null);
  const [pinLabel, setPinLabel] = useState("");

  const { data: loans = [], isPending: loansLoading } = useQuery({
    queryKey: ["loans", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase
        .from("loans")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false });
      return data || [];
    },
  });

  const rate = 8.9;
  const months = Number(term);
  const principal = Number(amount);
  const monthlyRate = rate / 100 / 12;
  const monthlyPayment = principal && months
    ? (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months))
    : 0;
  const totalPayable = monthlyPayment * months;

  // Step 1: validate the form, then ask for the transaction PIN
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!principal || principal <= 0) return toast({ title: "Enter amount", variant: "destructive" });
    setPinMode("apply");
    setPinLabel(`You're applying for a loan of ${formatMoney(principal, currency)}.`);
    setPinOpen(true);
  };

  // Step 2 (apply): PIN was correct → submit the application and open the code gate
  const submitApplication = async () => {
    if (!user) return;

    const { data, error } = await (supabase as any).from("loans").insert({
      user_id: user.id,
      amount: principal,
      currency,
      term_months: months,
      interest_rate: rate,
      purpose,
      full_name: extra.fullName,
      ssn_id: extra.ssn,
      phone: extra.phone,
      email: (account as any)?.email || user.email,
      home_ownership_status: extra.ownRent,
      sell_home: extra.sellHome,
      date_of_birth: extra.dob,
      mothers_maiden_name: extra.motherMaiden,
      address: extra.address,
      state: extra.state,
      country: extra.country,
      billing_address: extra.billingAddress,
      status: "pending",
    }).select().single();

    if (error || !data) return toast({ title: "Failed", description: error?.message, variant: "destructive" });

    qc.invalidateQueries({ queryKey: ["loans"] });
    setPendingLoanId(data.id);
    setGateOpen(true);

    try {
      const { data: prof } = await (supabase as any)
        .from("profiles").select("first_name,last_name,email").eq("id", user.id).maybeSingle();
      const fn = prof?.first_name || "";
      const em = prof?.email || user.email || "";
      if (em) {
        await sendEmail({
          email: em, first_name: fn,
          subject: "Loan Application Submitted — Flexiq Verve",
          message:
`Your loan application of ${currency} ${principal} for ${months} months has been successfully submitted and will be reviewed by our team.

To proceed with the release of your funds, you will need to obtain and enter your Loan Authorization Code. This code is required to complete the disbursement process.

To request your Loan Authorization Code, please contact our support team or use the Live Chat on your dashboard.

For more information or complaints, please contact support@flexiqverve.com or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`,
        });
      }
    } catch {}
  };

  // "Release funds" on an existing loan: PIN first, then the code gate
  const releaseFunds = (loan: any) => {
    setPendingLoanId(loan.id);
    setPinMode("release");
    setPinLabel(`You're releasing a loan of ${formatMoney(Number(loan.amount), loan.currency)}.`);
    setPinOpen(true);
  };

  const openRepay = (loan: any) => {
    setRepayChoice("monthly");
    setRepayCustom("");
    setRepayLoan(loan);
  };

  const repayAmount = (() => {
    if (!repayLoan) return 0;
    const { monthly, total } = loanPayments(repayLoan);
    if (repayChoice === "monthly") return monthly;
    if (repayChoice === "full") return total;
    return Number(repayCustom) || 0;
  })();

  const continueRepay = () => {
    if (!repayLoan) return;
    const { total } = loanPayments(repayLoan);
    if (!repayAmount || repayAmount <= 0) return toast({ title: "Enter an amount", variant: "destructive" });
    if (repayAmount > total) {
      return toast({
        title: "Amount is too high",
        description: `The most you can repay is ${formatMoney(total, repayLoan.currency)}.`,
        variant: "destructive",
      });
    }
    setRepayTarget({ loanId: repayLoan.id, amount: repayAmount, currency: repayLoan.currency });
    setPinMode("repay");
    setPinLabel(`You're repaying ${formatMoney(repayAmount, repayLoan.currency)} on your loan.`);
    setRepayLoan(null);
    setPinOpen(true);
  };

  const onPinVerified = () => {
    if (pinMode === "apply") void submitApplication();
    else if (pinMode === "repay") {
      // Final step: go to Add money to pay it
      if (!repayTarget) return;
      navigate("/dashboard/receive", {
        state: { repay: { loanId: repayTarget.loanId, amount: repayTarget.amount, currency: repayTarget.currency, label: "Loan repayment" } },
      });
    } else setGateOpen(true);
  };

  const onCodesVerified = async () => {
    if (!user || !account || !pendingLoanId) return;
    const loan = loans.find((l: any) => l.id === pendingLoanId);
    if (!loan) return;

    // One atomic server step: credits the balance, records the transaction and marks the loan
    // completed. It refuses a second release of the same loan.
    const { error: relErr } = await (supabase as any).rpc("release_loan", { p_loan_id: loan.id });
    if (relErr) {
      const missing = /could not find the function|PGRST202/i.test(`${relErr.code ?? ""} ${relErr.message ?? ""}`);
      toast({
        title: "Couldn't release funds",
        description: missing
          ? "Loan release is temporarily unavailable. Please contact support."
          : relErr.message || "Please try again or contact support.",
        variant: "destructive",
      });
      qc.invalidateQueries({ queryKey: ["loans"] });
      return;
    }

    qc.invalidateQueries({ queryKey: ["profile"] });
    qc.invalidateQueries({ queryKey: ["loans"] });
    qc.invalidateQueries({ queryKey: ["transactions"] });
    qc.invalidateQueries({ queryKey: ["recent-tx"] });

    toast({
      title: "Funds released",
      description: `${formatMoney(Number(loan.amount), loan.currency)} added to your balance.`,
    });

    // Emails go out in the background so the result screen appears at once
    void (async () => {
      try {
        const { data: prof } = await (supabase as any)
          .from("profiles").select("first_name,email").eq("id", user.id).maybeSingle();
        const fn = prof?.first_name || "";
        const em = prof?.email || user.email || "";
        if (em) {
          await sendEmail({
            email: em, first_name: fn,
            subject: "Loan Application Approved — Flexiq Verve",
            message:
  `Great news! Your loan request of ${loan.currency} ${loan.amount} for ${loan.term_months} months has been approved and successfully disbursed into your account.

You can log in to your dashboard to view your updated balance.

For more information or complaints, please contact support@flexiqverve.com or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`,
          });
        }
      } catch {}
    })();

    setPendingLoanId(null);
    setAmount("");
    setPurpose("");

    navigate("/dashboard/success", {
      state: {
        pending: false,
        success: true,
        title: "Loan disbursed",
        message: "Your loan has been released to your balance.",
        receipt: false,
        details: [
          { label: "Amount", value: formatMoney(Number(loan.amount), loan.currency) },
          { label: "Term", value: `${loan.term_months} months` },
          { label: "Status", value: "Completed" },
        ],
      },
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Apply for a Loan</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Borrow up to 5x your monthly deposit.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr,1fr]">
        <Card className="rounded-3xl border-border/60 p-6 shadow-card sm:p-8">
          <form onSubmit={apply} className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Amount (<span translate="no" className="notranslate">{currency}</span>)</Label>
                <Input type="number" step="100" value={amount} onChange={(e) => setAmount(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label>Term</Label>
                <Select value={term} onValueChange={setTerm}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="3">3 months</SelectItem>
                    <SelectItem value="6">6 months</SelectItem>
                    <SelectItem value="12">12 months</SelectItem>
                    <SelectItem value="24">24 months</SelectItem>
                    <SelectItem value="36">36 months</SelectItem>
                    <SelectItem value="60">60 months</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Purpose</Label>
                {/* 16px on mobile stops the browser zooming in when the field is focused */}
                <Textarea className="text-base md:text-sm" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="What will the loan be used for?" rows={3} />
              </div>
              <div className="space-y-2"><Label>Full name</Label><Input value={extra.fullName} onChange={(e) => setX("fullName", e.target.value)} required /></div>
              <div className="space-y-2"><Label>SSN / ID number</Label><Input value={extra.ssn} onChange={(e) => setX("ssn", e.target.value)} required /></div>
              <div className="space-y-2"><Label>Phone</Label><Input type="tel" value={extra.phone} onChange={(e) => setX("phone", e.target.value)} required /></div>
              <div className="space-y-2">
                <Label>Email</Label>
                <Input type="email" value={(account as any)?.email || user?.email || ""} readOnly className="bg-muted/40" />
              </div>
              <div className="space-y-2">
                <Label>Own or rent?</Label>
                <Select value={extra.ownRent} onValueChange={(v) => setX("ownRent", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="own">Own</SelectItem>
                    <SelectItem value="rent">Rent</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Sell home before buying?</Label>
                <Select value={extra.sellHome} onValueChange={(v) => setX("sellHome", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="no">No</SelectItem>
                    <SelectItem value="yes">Yes</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label>Date of birth</Label>
                  <span className="text-xs text-muted-foreground">(click to select)</span>
                </div>
                <input
                  type="date"
                  value={extra.dob}
                  max={new Date().toISOString().split("T")[0]}
                  onChange={(e) => setX("dob", e.target.value)}
                  className={dateInputClass}
                />
              </div>

              <div className="space-y-2"><Label>Mother's maiden name</Label><Input value={extra.motherMaiden} onChange={(e) => setX("motherMaiden", e.target.value)} /></div>
              <div className="space-y-2 sm:col-span-2"><Label>Address</Label><Input value={extra.address} onChange={(e) => setX("address", e.target.value)} /></div>
              <div className="space-y-2"><Label>State</Label><Input value={extra.state} onChange={(e) => setX("state", e.target.value)} /></div>
              <div className="space-y-2"><Label>Country</Label><Input value={extra.country} onChange={(e) => setX("country", e.target.value)} /></div>
              <div className="space-y-2 sm:col-span-2"><Label>Billing address</Label><Input value={extra.billingAddress} onChange={(e) => setX("billingAddress", e.target.value)} /></div>
            </div>

            <div className="grid gap-3 rounded-2xl bg-muted/40 p-4 text-sm sm:grid-cols-3">
              <div><p className="text-xs text-muted-foreground">Monthly payment</p><p translate="no" className="font-display font-bold">{formatMoney(monthlyPayment, currency)}</p></div>
              <div><p className="text-xs text-muted-foreground">Interest rate</p><p className="font-display font-bold">{rate}% APR</p></div>
              <div><p className="text-xs text-muted-foreground">Total payable</p><p translate="no" className="font-display font-bold">{formatMoney(totalPayable, currency)}</p></div>
            </div>

            <Button type="submit" className="h-12 w-full gap-2 rounded-2xl bg-gradient-primary text-base font-semibold shadow-glow">
              <Banknote className="h-4 w-4" /> Apply for loan
            </Button>
          </form>
        </Card>

        <div className="space-y-4">
          <Card className="rounded-3xl border-border/60 p-6 shadow-card">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-primary" />
              <p className="text-sm font-semibold">How it works</p>
            </div>
            <ol className="mt-3 space-y-2 text-sm text-muted-foreground list-decimal list-inside">
              <li>Submit your application</li>
              <li>Review and verification</li>
              <li>Loan approval</li>
              <li>Loan disbursement</li>
            </ol>
          </Card>
          <Card className="rounded-3xl border-border/60 p-6 shadow-card">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-success" />
              <p className="text-sm font-semibold">Secure disbursement</p>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Loan funds are released only after Loan Authorization Code verification.
            </p>
          </Card>
        </div>
      </div>

      <Card className="rounded-3xl border-border/60 p-6 shadow-card">
        <h2 className="font-display text-lg font-bold">Your loans</h2>
        <div className="mt-4 space-y-3">
          {loansLoading && (
            <>
              <Skeleton className="h-20 w-full rounded-2xl" />
              <Skeleton className="h-20 w-full rounded-2xl" />
            </>
          )}
          {!loansLoading && loans.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">No loans yet — apply above.</p>
          )}
          {loans.map((l: any) => (
            <div key={l.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-border/60 p-4">
              <div className="flex-1 min-w-[200px]">
                <p translate="no" className="font-display text-lg font-bold">{formatMoney(Number(l.amount), l.currency)}</p>
                <p className="text-xs text-muted-foreground">
                  {l.term_months} months · {l.interest_rate}% · {new Date(l.created_at).toLocaleDateString()}
                </p>
                {l.purpose && <p className="mt-1 text-xs text-muted-foreground">"{l.purpose}"</p>}
                {REPAYABLE.includes(l.status) && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Monthly <span translate="no" className="notranslate">{formatMoney(loanPayments(l).monthly, l.currency)}</span> · Total payable <span translate="no" className="notranslate">{formatMoney(loanPayments(l).total, l.currency)}</span>
                  </p>
                )}
                {l.rejection_reason && <p className="mt-1 text-xs text-destructive">Reason: {l.rejection_reason}</p>}
              </div>
              <Badge
                className={
                  l.status === "completed" || l.status === "approved" ? "bg-green-100 text-green-700 border-green-200" :
                  l.status === "failed" || l.status === "rejected" ? "bg-red-100 text-red-700 border-red-200" :
                  l.status === "paid" ? "bg-primary/15 text-primary border-primary/30" :
                  "bg-amber-100 text-amber-700 border-amber-200"
                }
                variant="outline"
              >
                {l.status === "failed" ? "rejected" : l.status}
              </Badge>
              {REPAYABLE.includes(l.status) && (
                <Button onClick={() => openRepay(l)} size="sm" className="gap-2 bg-gradient-primary">
                  <Wallet className="h-3.5 w-3.5" /> Repay
                </Button>
              )}
              {l.status === "pending" && (
                <Button onClick={() => releaseFunds(l)} size="sm" className="gap-2 bg-gradient-primary">
                  <Lock className="h-3.5 w-3.5" /> Release funds
                </Button>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Repay a loan: choose how much, then PIN, then Add money */}
      <Dialog open={!!repayLoan} onOpenChange={(o) => !o && setRepayLoan(null)}>
        <DialogContent className="font-sans sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Repay loan</DialogTitle>
            <DialogDescription>
              {repayLoan ? `Loan of ${formatMoney(Number(repayLoan.amount), repayLoan.currency)} · ${repayLoan.term_months} months` : ""}
            </DialogDescription>
          </DialogHeader>

          {repayLoan && (
            <div className="space-y-3">
              {([
                ["monthly", "Monthly payment", loanPayments(repayLoan).monthly],
                ["full", "Pay in full", loanPayments(repayLoan).total],
                ["custom", "Other amount", null],
              ] as const).map(([key, label, value]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRepayChoice(key)}
                  className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition-colors ${
                    repayChoice === key ? "border-primary bg-primary/5" : "border-border/60 hover:bg-muted/40"
                  }`}
                >
                  <span className="text-sm font-semibold">{label}</span>
                  {value !== null && <span translate="no" className="text-sm text-muted-foreground">{formatMoney(value, repayLoan.currency)}</span>}
                </button>
              ))}

              {repayChoice === "custom" && (
                <div className="space-y-2">
                  <Label>Amount (<span translate="no" className="notranslate">{repayLoan.currency}</span>)</Label>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    autoFocus
                    value={repayCustom}
                    onChange={(e) => setRepayCustom(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button onClick={continueRepay} disabled={!repayAmount} className="h-11 w-full rounded-xl bg-gradient-primary font-semibold">
              {repayAmount ? `Continue · ${formatMoney(repayAmount, repayLoan?.currency || currency)}` : "Continue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Transaction PIN: login PIN by default, or the separate one set in Settings */}
      <TransactionPinDialog
        open={pinOpen}
        onOpenChange={setPinOpen}
        onVerified={onPinVerified}
        label={pinLabel}
      />

      <LoanCodeGate
        open={gateOpen}
        onOpenChange={setGateOpen}
        loanId={pendingLoanId}
        onVerified={onCodesVerified}
      />
    </div>
  );
};

export default Loans;
