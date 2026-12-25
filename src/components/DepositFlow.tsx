// Save as src/components/DepositFlow.tsx
// One deposit UI for both /dashboard/wallets/:currency/deposit and /dashboard/receive.
// The parent page owns the database insert, emails and navigation (onSubmit).
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, Bitcoin, ChevronRight, Copy, Landmark, Mail, MessageCircle, Upload, User, Wallet } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useAppSettings } from "@/hooks/useAppSettings";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";

const SUPPORT_EMAIL = "support@flexiqverve.com";
const FLEXIQ_BANK_NAME = "Flexiq Verve";

type Method = "crypto" | "bank";
// What the user picked on the first screen. "flexiq" only shows the user's own
// Flexiq account details to copy; it is not a payment method and submits nothing.
type Choice = Method | "flexiq";
type Step = "choose" | "crypto_method" | "crypto_pay" | "bank" | "flexiq";
type Asset = "BTC" | "ETH" | "USDT";

export type DepositSubmit = {
  method: Method;
  crypto: Asset | "BANK"; // "BANK" for bank transfers
  methodName: string; // e.g. "USDT (TRON)" or "Bank transfer"
  amount: number;
  proofUrl: string | null;
};

type Props = {
  title: string;
  currency: string; // currency the amount is entered in
  fundTarget: string; // e.g. "CHF wallet" or "account"
  onExit: () => void; // Back from the first step
  // Return an error message to show, or null on success (parent navigates away)
  onSubmit: (data: DepositSubmit) => Promise<string | null>;
  initialAmount?: number; // prefilled amount (e.g. a loan repayment)
  banner?: string; // short note shown under the title
};

// Chatwoot helpers (dashboard pages normally hide the widget via html.chat-hidden)
const showLiveChatBubble = () => {
  document.documentElement.classList.remove("chat-hidden");
  try {
    const cw = (window as any).$chatwoot;
    cw?.toggleBubbleVisibility?.("show");
  } catch {
    /* SDK not ready */
  }
};

const hideLiveChatBubble = () => {
  try {
    const cw = (window as any).$chatwoot;
    cw?.toggle?.("close");
    cw?.toggleBubbleVisibility?.("hide");
  } catch {
    /* SDK not ready */
  }
  document.documentElement.classList.add("chat-hidden");
};

const openLiveChat = () => {
  showLiveChatBubble();
  try {
    const cw = (window as any).$chatwoot;
    // open the conversation window (not only the bubble)
    cw?.toggle?.("open");
  } catch {
    /* SDK not ready */
  }
};

// Ethereum diamond logo (inline SVG, no network request)
const EthLogo = ({ className = "h-6 w-6" }: { className?: string }) => (
  <svg viewBox="0 0 256 417" className={className} aria-hidden="true">
    <polygon fill="#627eea" opacity=".8" points="127.961,0 125.166,9.5 125.166,285.168 127.961,287.958 255.923,212.32" />
    <polygon fill="#627eea" points="127.962,0 0,212.32 127.962,287.959 127.962,154.158" />
    <polygon fill="#627eea" opacity=".8" points="127.961,312.187 126.386,314.107 126.386,412.306 127.961,416.907 255.999,236.587" />
    <polygon fill="#627eea" points="127.962,416.905 127.962,312.185 0,236.585" />
  </svg>
);

// Class names are written out in full so Tailwind can detect them.
// NOTE: ETH deliberately uses arbitrary hex values (#627eea) instead of violet-*/indigo-*/purple-*
// classes, because src/index.css remaps every class containing those names to the solid brand blue.
const ASSETS: Record<
  Asset,
  { name: string; sub: string; card: string; iconWrap: string; panel: string; code: string; button: string; accent: string }
> = {
  BTC: {
    name: "Bitcoin (BTC)",
    sub: "Bitcoin network",
    card: "border-amber-500/40 bg-amber-500/5 hover:bg-amber-500/10",
    iconWrap: "bg-amber-500/15 text-amber-600",
    panel: "border-amber-500/50 bg-amber-500/5",
    code: "border border-amber-500/30",
    button: "bg-amber-500 text-white hover:bg-amber-600",
    accent: "text-amber-600",
  },
  ETH: {
    name: "Ethereum (ETH)",
    sub: "Ethereum network",
    card: "border-[#627eea]/40 bg-[#627eea]/5 hover:bg-[#627eea]/10",
    iconWrap: "bg-[#627eea]/15 text-[#627eea]",
    panel: "border-[#627eea]/50 bg-[#627eea]/5",
    code: "border border-[#627eea]/30",
    button: "bg-[#627eea] text-white hover:bg-[#4f67c9]",
    accent: "text-[#627eea]",
  },
  USDT: {
    name: "USDT (TRON)",
    sub: "TRC-20 network",
    card: "border-emerald-500/40 bg-emerald-500/5 hover:bg-emerald-500/10",
    iconWrap: "bg-emerald-500/15 text-emerald-600",
    panel: "border-emerald-500/50 bg-emerald-500/5",
    code: "border border-emerald-500/30",
    button: "bg-emerald-600 text-white hover:bg-emerald-700",
    accent: "text-emerald-600",
  },
};

const ASSET_ORDER: Asset[] = ["BTC", "ETH", "USDT"];

const DepositFlow = ({ title, currency, fundTarget, onExit, onSubmit, initialAmount, banner }: Props) => {
  const { data: settings, isLoading } = useAppSettings();
  const { toast } = useToast();
  const { user } = useAuth();

  const [step, setStep] = useState<Step>("choose");
  const [method, setMethod] = useState<Choice>("crypto");
  // The signed-in user's own Flexiq account (nothing hard coded)
  const [account, setAccount] = useState<{ name: string; number: string; email: string } | null>(null);
  const [amount, setAmount] = useState(initialAmount && initialAmount > 0 ? String(initialAmount) : "");
  const [crypto, setCrypto] = useState<Asset>("BTC");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      // Adjust the table/column names below if your profile schema differs.
      const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
      const p = (data ?? {}) as any;
      if (!active) return;
      setAccount({
        name: p.full_name || [p.first_name, p.last_name].filter(Boolean).join(" ") || "—",
        number: p.account_number || "—",
        email: p.email || user.email || "—",
      });
    })();
    return () => {
      active = false;
    };
  }, [user]);

  // Hide Live Chat bubble for the entire deposit flow (bubble stays hidden; user can still open chat from the bank dialog button).
  useEffect(() => {
    hideLiveChatBubble();
    return () => hideLiveChatBubble();
  }, []);

  if (isLoading)
    return (
      <div className="mx-auto w-full max-w-md space-y-4">
        <Skeleton className="h-10 w-60" />
        <Skeleton className="h-72 w-full rounded-3xl" />
      </div>
    );

  const walletMap: Record<Asset, string> = {
    BTC: (settings as any)?.btc_wallet_address || "—",
    ETH: (settings as any)?.eth_wallet_address || "—",
    USDT: (settings as any)?.usdt_wallet_address || "—",
  };

  const wallet = walletMap[crypto] || "—";
  const isUsdt = crypto === "USDT";
  const theme = ASSETS[crypto];

  const copy = (text: string, label?: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: label ? `${label} copied` : "Copied" });
  };

  // Back walks one step at a time: pay -> method -> choose -> exit
  const goBack = () => {
    if (step === "choose") return onExit();
    setFile(null);
    setStep(step === "crypto_pay" ? "crypto_method" : "choose");
  };

  // Keep digits and a single decimal point only
  const onAmountChange = (raw: string) => {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const [whole, ...rest] = cleaned.split(".");
    setAmount(rest.length ? `${whole}.${rest.join("")}` : whole);
  };

  const handleContinue = () => {
    if (method === "flexiq") {
      setStep("flexiq");
      return;
    }
    if (!amount || Number(amount) <= 0) {
      return toast({ title: "Enter an amount", variant: "destructive" });
    }
    setFile(null);
    setStep(method === "crypto" ? "crypto_method" : "bank");
  };

  const pickAsset = (a: Asset) => {
    setCrypto(a);
    setStep("crypto_pay");
  };

  const submitPayment = async (m: Method) => {
    if (!user || submitting) return;
    if (!amount || Number(amount) <= 0) return toast({ title: "Enter an amount", variant: "destructive" });
    if (m === "bank" && !file) return toast({ title: "Upload your bank receipt", variant: "destructive" });
    setSubmitting(true);

    let proofUrl: string | null = null;
    if (file) {
      const path = `${user.id}/${Date.now()}-${file.name}`;
      const up = await supabase.storage.from("id-verification").upload(path, file);
      if (!up.error) proofUrl = path;
      else if (m === "bank") {
        setSubmitting(false);
        return toast({ title: "Receipt upload failed", description: up.error.message, variant: "destructive" });
      }
    }

    const err = await onSubmit({
      method: m,
      crypto: m === "bank" ? "BANK" : crypto,
      methodName: m === "bank" ? "Bank transfer" : ASSETS[crypto].name,
      amount: Number(amount),
      proofUrl,
    });
    setSubmitting(false);
    if (err) toast({ title: "Failed to submit", description: err, variant: "destructive" });
  };

  // Details shown under "Flexiq bank transfer" → View account details
  const flexiqDetails = [
    { label: "Full Name", value: account?.name ?? "…" },
    { label: "Bank Name", value: FLEXIQ_BANK_NAME },
    { label: "Account Number", value: account?.number ?? "…" },
    { label: "Email", value: account?.email ?? "…" },
  ];

  const methodCard = (m: Choice, label: string, sub: string, Icon: any) => (
    <button
      type="button"
      onClick={() => setMethod(m)}
      className={`flex w-full min-w-0 items-center gap-4 rounded-3xl border px-5 py-4 text-left transition-colors ${
        method === m ? "border-primary bg-primary/10" : "border-border/60 bg-card hover:bg-muted/40"
      }`}
    >
      <Icon className="h-6 w-6 shrink-0" />
      <span className="min-w-0">
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-muted-foreground">{sub}</span>
      </span>
    </button>
  );

  const assetCard = (a: Asset) => {
    const t = ASSETS[a];
    return (
      <button
        key={a}
        type="button"
        onClick={() => pickAsset(a)}
        className={`flex w-full min-w-0 items-center gap-4 rounded-3xl border px-5 py-4 text-left transition-colors ${t.card}`}
      >
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold ${t.iconWrap}`}>
          {a === "BTC" ? (
            <Bitcoin className="h-6 w-6" />
          ) : a === "ETH" ? (
            <EthLogo className="h-6 w-6" />
          ) : (
            a
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{t.name}</span>
          <span className="block text-sm text-muted-foreground">{t.sub}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
      </button>
    );
  };

  const receiptPicker = (label: string) => (
    <div className="space-y-2">
      <Label>{label}</Label>
      <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-background/60 px-3 text-sm text-muted-foreground hover:bg-muted/40">
        <Upload className="h-4 w-4 shrink-0" />
        <span className="truncate">{file?.name || "Choose file…"}</span>
        <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
    </div>
  );

  return (
    // No overflow clipping here: it was cutting off the focused amount field and its ring.
    <div className="mx-auto w-full min-w-0 max-w-md space-y-5 px-1 pb-28">
      <button
        type="button"
        onClick={goBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

      <h1 className="font-display text-2xl font-bold">{title}</h1>
      {banner && (
        <p className="rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-foreground">{banner}</p>
      )}

      {/* ---------- STEP 1: choose method + amount ---------- */}
      {(step === "choose" || step === "bank" || step === "flexiq") && (
        <div key="choose" className="w-full min-w-0 animate-in fade-in slide-in-from-right-4 space-y-4 duration-300">
          {methodCard("crypto", "Crypto", "BTC, ETH, USDT", Bitcoin)}
          {methodCard("bank", "Pay by bank transfer", "Send money from your bank", Landmark)}
          {methodCard("flexiq", "Flexiq bank transfer", "Copy your Flexiq account details", User)}

          {method !== "flexiq" && (
            <div className="w-full min-w-0">
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(e) => onAmountChange(e.target.value)}
                placeholder="Amount"
                aria-label="Amount"
                className="h-14 w-full min-w-0 rounded-2xl bg-card px-4 text-base"
              />
            </div>
          )}

          <Button type="button" onClick={handleContinue} className="h-14 w-full rounded-full text-base font-semibold">
            {method === "flexiq" ? "View account details" : "Continue"}
          </Button>
        </div>
      )}

      {/* ---------- STEP 2: crypto payment method ---------- */}
      {step === "crypto_method" && (
        <div key="crypto_method" className="w-full min-w-0 animate-in fade-in slide-in-from-right-4 space-y-4 duration-300">
          <div>
            <p className="font-semibold">Choose payment method</p>
            <p className="text-sm text-muted-foreground">
              Paying {amount} <span translate="no" className="notranslate">{currency}</span>
            </p>
          </div>
          {ASSET_ORDER.map(assetCard)}
        </div>
      )}

      {/* ---------- STEP 3: crypto pay details (themed by asset) ---------- */}
      {step === "crypto_pay" && (
        <Card
          key="crypto_pay"
          className={`w-full min-w-0 animate-in fade-in slide-in-from-right-4 rounded-3xl border-2 p-5 shadow-card duration-300 ${theme.panel}`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitPayment("crypto");
            }}
            className="space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${theme.iconWrap}`}>
                  {crypto === "BTC" ? (
                    <Bitcoin className="h-5 w-5" />
                  ) : crypto === "ETH" ? (
                    <EthLogo className="h-5 w-5" />
                  ) : (
                    <span className="text-xs font-bold">USDT</span>
                  )}
                </span>
                <div className="min-w-0">
                  <p className={`font-semibold ${theme.accent}`}>{theme.name}</p>
                  <p className="text-sm text-muted-foreground">{theme.sub}</p>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs text-muted-foreground">Amount</p>
                <p className="font-semibold">{amount} <span translate="no" className="notranslate">{currency}</span></p>
              </div>
            </div>

            {/* Compact address, QR directly underneath */}
            <div className="min-w-0 rounded-2xl border border-border/60 bg-background/60 p-4">
              <p className="text-xs text-muted-foreground">Wallet address</p>
              <div className="mt-2 flex min-w-0 items-start gap-2">
                <code
                  className={`min-w-0 flex-1 break-all rounded-lg bg-background px-2.5 py-2 font-mono text-[11px] leading-snug ${theme.code}`}
                >
                  {wallet}
                </code>
                <Button type="button" variant="outline" size="icon" onClick={() => copy(wallet, "Wallet address")} aria-label="Copy wallet address" className="tap h-8 w-8 shrink-0">
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
              {isUsdt && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Send USDT only on the <span className={`font-semibold ${theme.accent}`}>TRON</span> (TRC-20) network.
                  Other networks may result in lost funds.
                </p>
              )}

              <div className="mt-4 flex flex-col items-center">
                <div className="rounded-2xl bg-white p-3 ring-1 ring-border">
                  {wallet && wallet !== "—" ? <QRCodeSVG value={wallet} size={160} /> : <div className="h-40 w-40 bg-muted" />}
                </div>
                <p className="mt-2 text-center text-xs text-muted-foreground">
                  Scan with your crypto wallet to send {theme.name}.
                </p>
              </div>
            </div>

            {receiptPicker("Upload payment proof (optional)")}

            <Button
              type="submit"
              disabled={submitting}
              className={`h-12 w-full rounded-2xl text-base font-semibold transition-colors ${theme.button}`}
            >
              <Wallet className="mr-2 h-4 w-4" /> <span>{submitting ? "Submitting…" : "Submit payment"}</span>
            </Button>
          </form>
        </Card>
      )}

      {/* ---------- Bank transfer: details unavailable — contact support / open Live Chat ---------- */}
      <Dialog
        open={step === "bank"}
        onOpenChange={(open) => {
          if (!open && !submitting) {
            setFile(null);
            setStep("choose");
            hideLiveChatBubble();
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto font-sans sm:max-w-md">
          <DialogHeader className="items-center text-center sm:text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
              <Landmark className="h-6 w-6" />
            </span>
            <DialogTitle className="mt-2">Pay by bank transfer</DialogTitle>
            <DialogDescription className="text-center">
              Bank deposit details are currently unavailable. Please contact Live Chat support or email{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium text-foreground underline underline-offset-2">
                {SUPPORT_EMAIL}
              </a>{" "}
              for assistance.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-center">
            <button
              type="button"
              onClick={() => openLiveChat()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-border/60 bg-muted/30 px-4 py-3 text-sm font-medium transition hover:bg-muted"
            >
              <MessageCircle className="h-4 w-4" /> Contact Live Chat support ›
            </button>
            <p className="text-xs text-muted-foreground">or</p>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="flex items-center justify-center gap-2 rounded-2xl border border-border/60 bg-muted/30 px-4 py-3 text-sm font-medium hover:bg-muted"
            >
              <Mail className="h-4 w-4" /> Contact {SUPPORT_EMAIL} ›
            </a>
          </div>

          {receiptPicker("Upload bank receipt (if you already transferred)")}

          <Button
            type="button"
            disabled={submitting}
            onClick={() => submitPayment("bank")}
            className="h-12 w-full rounded-2xl text-base font-semibold"
          >
            {submitting ? "Submitting…" : "I have made the transfer"}
          </Button>
        </DialogContent>
      </Dialog>

      {/* ---------- Flexiq account details: copy only, no payment, no amount ---------- */}
      <Dialog
        open={step === "flexiq"}
        onOpenChange={(open) => {
          if (!open) setStep("choose");
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto font-sans sm:max-w-md">
          <DialogHeader className="items-center text-center sm:text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
              <User className="h-6 w-6" />
            </span>
            <DialogTitle className="mt-2">Your Flexiq account</DialogTitle>
            <DialogDescription className="text-center">
              Use these details to receive money into your Flexiq account.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 rounded-2xl border border-border/60 bg-muted/30 p-4">
            {flexiqDetails.map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">{item.label}</p>
                  <p className="truncate font-medium">{item.value}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="tap h-8 w-8 shrink-0"
                  aria-label={`Copy ${item.label}`}
                  disabled={!account || item.value === "—"}
                  onClick={() => copy(item.value, item.label)}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}

            <Button
              type="button"
              variant="secondary"
              className="mt-1 h-9 w-full rounded-xl text-sm"
              disabled={!account}
              onClick={() => copy(flexiqDetails.map((d) => `${d.label}: ${d.value}`).join("\n"), "Account details")}
            >
              <Copy className="mr-2 h-3.5 w-3.5" />
              Copy all details
            </Button>
          </div>

          <Button type="button" onClick={() => setStep("choose")} className="h-12 w-full rounded-2xl text-base font-semibold">
            Done
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default DepositFlow;
