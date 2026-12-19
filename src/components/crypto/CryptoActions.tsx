import { useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  ShoppingCart,
  Tag,
  TriangleAlert,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CoinLogo } from "@/components/CoinLogo";
import { fmtCrypto, fmtUsd, type CryptoAsset, type CryptoWallet } from "@/hooks/useCrypto";

// All of this is front-end only: nothing here moves money or changes a balance.

export type CryptoRow = { asset: CryptoAsset; wallet?: CryptoWallet; balance: number; usd: number };
type Mode = "send" | "receive" | "buy" | "swap" | "sell";

const BITCOIN_COM = "https://www.bitcoin.com/";
const SEND_FEE_USD = 1.5;
const SWAP_FEE = 0.005; // 0.5%
const SELL_FEE = 0.01; // 1%

const ACTIONS: { mode: Mode; label: string; icon: typeof ArrowUpRight }[] = [
  { mode: "send", label: "Send", icon: ArrowUpRight },
  { mode: "receive", label: "Receive", icon: ArrowDownLeft },
  { mode: "buy", label: "Buy", icon: ShoppingCart },
  { mode: "swap", label: "Swap", icon: ArrowRightLeft },
  { mode: "sell", label: "Sell", icon: Tag },
];

const TITLES: Record<Mode, string> = { send: "Send crypto", receive: "Receive crypto", buy: "Buy crypto", swap: "Swap crypto", sell: "Sell crypto" };

const cleanAmount = (v: string) => {
  const s = v.replace(/[^0-9.]/g, "");
  const [a, ...rest] = s.split(".");
  return rest.length ? `${a}.${rest.join("").slice(0, 8)}` : a;
};

/* ---------- small shared pieces ---------- */

const CoinSelect = ({ rows, value, onChange, label }: { rows: CryptoRow[]; value: string; onChange: (s: string) => void; label?: string }) => (
  <div>
    {label && <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>}
    <div className="grid grid-cols-2 gap-2">
      {rows.map((r) => {
        const on = r.asset.symbol === value;
        return (
          <button
            key={r.asset.symbol}
            type="button"
            onClick={() => onChange(r.asset.symbol)}
            className={`flex items-center gap-2.5 rounded-2xl border-2 p-2.5 text-left transition ${on ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"}`}
          >
            <CoinLogo symbol={r.asset.symbol} className="h-8 w-8" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-4">{r.asset.symbol}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{fmtCrypto(r.balance, r.asset.symbol, 6)}</span>
            </span>
          </button>
        );
      })}
    </div>
  </div>
);

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) => (
  <label className="block">
    <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
    {children}
    {hint && <span className="mt-1.5 block text-xs text-muted-foreground">{hint}</span>}
  </label>
);

const inputCls =
  "h-12 w-full rounded-xl border border-border bg-background px-3.5 text-base outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15";

const Primary = ({ children, disabled, onClick }: { children: React.ReactNode; disabled?: boolean; onClick: () => void }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-primary text-sm font-semibold text-primary-foreground shadow-sm transition active:scale-[0.99] disabled:opacity-45"
  >
    {children}
  </button>
);

const Summary = ({ rows }: { rows: [string, string][] }) => (
  <div className="divide-y divide-border/70 rounded-2xl bg-muted/50 px-4">
    {rows.map(([k, v]) => (
      <div key={k} className="flex items-start justify-between gap-4 py-3 text-sm">
        <span className="text-muted-foreground">{k}</span>
        <span className="min-w-0 break-all text-right font-semibold tabular-nums">{v}</span>
      </div>
    ))}
  </div>
);

const Processing = ({ text }: { text: string }) => (
  <div className="flex flex-col items-center gap-3 py-14 text-center">
    <Loader2 className="h-10 w-10 animate-spin text-primary" />
    <p className="text-sm font-medium text-muted-foreground">{text}</p>
  </div>
);

const Done = ({ title, text, onClose }: { title: string; text: string; onClose: () => void }) => (
  <div className="flex flex-col items-center gap-3 py-8 text-center animate-in fade-in zoom-in-95 duration-300">
    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-success/15 text-success">
      <Check className="h-8 w-8" strokeWidth={3} />
    </span>
    <h3 className="font-display text-xl font-bold">{title}</h3>
    <p className="max-w-xs text-sm text-muted-foreground">{text}</p>
    <div className="mt-3 w-full">
      <Primary onClick={onClose}>Done</Primary>
    </div>
  </div>
);

/* ---------- the flows ---------- */

type FlowProps = { rows: CryptoRow[]; initial: string; onClose: () => void };

const ReceiveFlow = ({ rows, initial }: FlowProps) => {
  const [sym, setSym] = useState(initial);
  const [copied, setCopied] = useState(false);
  const row = rows.find((r) => r.asset.symbol === sym) ?? rows[0];
  const address = row?.wallet?.deposit_address || row?.asset.default_address || "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy the address");
    }
  };
  return (
    <div className="space-y-5">
      <CoinSelect rows={rows} value={sym} onChange={setSym} label="Choose coin" />
      {address ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-muted/50 p-5">
          <div className="rounded-2xl bg-white p-3">
            <QRCodeSVG value={address} size={168} />
          </div>
          <p className="break-all text-center font-mono text-xs text-muted-foreground">{address}</p>
          <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-sm font-semibold hover:bg-muted">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy address"}
          </button>
        </div>
      ) : (
        <p className="rounded-2xl bg-muted/50 p-5 text-center text-sm text-muted-foreground">Your {sym} wallet address isn't ready yet. Please contact support.</p>
      )}
      <div className="flex gap-2 rounded-xl bg-warning/10 p-3 text-xs text-warning">
        <TriangleAlert className="h-4 w-4 shrink-0" />
        <p>Only send {sym} on the {row?.asset.network} network to this address. Funds sent on another network can be lost.</p>
      </div>
    </div>
  );
};

const SendFlow = ({ rows, initial, onClose }: FlowProps) => {
  const [step, setStep] = useState<"form" | "review" | "work" | "done">("form");
  const [sym, setSym] = useState(initial);
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const row = rows.find((r) => r.asset.symbol === sym) ?? rows[0];
  const n = Number(amt) || 0;
  const usd = n * (row?.asset.price_usd ?? 0);
  const addrOk = to.trim().length >= 14;
  const err = n > (row?.balance ?? 0) ? "More than your balance" : !addrOk && to ? "Enter a valid wallet address" : "";
  const valid = n > 0 && n <= (row?.balance ?? 0) && addrOk;

  useEffect(() => {
    if (step !== "work") return;
    const t = setTimeout(() => setStep("done"), 1800);
    return () => clearTimeout(t);
  }, [step]);

  if (step === "work") return <Processing text="Broadcasting your transaction…" />;
  if (step === "done")
    return <Done title="Transaction sent" text={`${fmtCrypto(n, sym)} is on its way to ${to.slice(0, 8)}…${to.slice(-6)}.`} onClose={onClose} />;
  if (step === "review")
    return (
      <div className="space-y-5">
        <div className="text-center">
          <CoinLogo symbol={sym} className="mx-auto h-12 w-12" />
          <p className="mt-3 font-display text-3xl font-bold tabular-nums">{fmtCrypto(n, sym)}</p>
          <p className="text-sm text-muted-foreground">≈ {fmtUsd(usd)}</p>
        </div>
        <Summary
          rows={[
            ["To", to.trim()],
            ["Network", row.asset.network],
            ["Network fee", fmtUsd(SEND_FEE_USD)],
            ["Total", `${fmtCrypto(n, sym)} + fee`],
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setStep("form")} className="h-12 rounded-xl border border-border text-sm font-semibold hover:bg-muted">
            Edit
          </button>
          <Primary onClick={() => setStep("work")}>Confirm send</Primary>
        </div>
      </div>
    );
  return (
    <div className="space-y-5">
      <CoinSelect rows={rows} value={sym} onChange={(s) => { setSym(s); setAmt(""); }} label="Coin" />
      <Field label="Recipient address">
        <input className={`${inputCls} font-mono text-sm`} value={to} onChange={(e) => setTo(e.target.value)} placeholder={`Paste ${sym} address`} spellCheck={false} autoComplete="off" />
      </Field>
      <Field label="Amount" hint={<>≈ {fmtUsd(usd)} · Available {fmtCrypto(row?.balance ?? 0, sym, 6)}</>}>
        <div className="relative">
          <input className={`${inputCls} pr-16`} inputMode="decimal" value={amt} onChange={(e) => setAmt(cleanAmount(e.target.value))} placeholder="0.00" />
          <button type="button" onClick={() => setAmt(String(row?.balance ?? 0))} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg bg-muted px-2.5 py-1 text-xs font-bold text-primary hover:bg-muted/70">
            MAX
          </button>
        </div>
      </Field>
      {err && <p className="-mt-2 text-xs font-medium text-destructive">{err}</p>}
      <Primary disabled={!valid} onClick={() => setStep("review")}>
        Review
      </Primary>
    </div>
  );
};

const BuyFlow = ({ rows, initial }: FlowProps) => {
  const [step, setStep] = useState<"form" | "redirect">("form");
  const [sym, setSym] = useState(initial);
  const [usd, setUsd] = useState("100");
  const row = rows.find((r) => r.asset.symbol === sym) ?? rows[0];
  const n = Number(usd) || 0;
  const get = row?.asset.price_usd ? n / row.asset.price_usd : 0;

  const go = () => {
    setStep("redirect");
    window.open(BITCOIN_COM, "_blank", "noopener,noreferrer");
  };

  if (step === "redirect")
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center animate-in fade-in duration-300">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ExternalLink className="h-7 w-7" />
        </span>
        <h3 className="font-display text-xl font-bold">Continue on Bitcoin.com</h3>
        <p className="max-w-xs text-sm text-muted-foreground">
          We opened Bitcoin.com in a new tab to finish buying {fmtCrypto(get, sym, 6)}. If it didn't open, use the button below.
        </p>
        <a href={BITCOIN_COM} target="_blank" rel="noopener noreferrer" className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-primary text-sm font-semibold text-primary-foreground">
          Open Bitcoin.com <ExternalLink className="h-4 w-4" />
        </a>
      </div>
    );
  return (
    <div className="space-y-5">
      <CoinSelect rows={rows} value={sym} onChange={setSym} label="Coin to buy" />
      <Field label="Amount (USD)">
        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
          <input className={`${inputCls} pl-8`} inputMode="decimal" value={usd} onChange={(e) => setUsd(cleanAmount(e.target.value))} placeholder="0" />
        </div>
      </Field>
      <div className="grid grid-cols-4 gap-2">
        {[50, 100, 250, 500].map((v) => (
          <button key={v} type="button" onClick={() => setUsd(String(v))} className={`h-10 rounded-xl text-sm font-semibold transition ${Number(usd) === v ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/70"}`}>
            ${v}
          </button>
        ))}
      </div>
      <Summary rows={[["You get (approx.)", fmtCrypto(get, sym, 6)], ["Rate", `1 ${sym} = ${fmtUsd(row?.asset.price_usd ?? 0)}`], ["Provider", "Bitcoin.com"]]} />
      <Primary disabled={n < 10} onClick={go}>
        Continue to Bitcoin.com <ExternalLink className="h-4 w-4" />
      </Primary>
      {n > 0 && n < 10 && <p className="-mt-2 text-center text-xs text-muted-foreground">Minimum purchase is $10.</p>}
    </div>
  );
};

const SwapFlow = ({ rows, initial, onClose }: FlowProps) => {
  const [step, setStep] = useState<"form" | "review" | "work" | "done">("form");
  const other = rows.find((r) => r.asset.symbol !== initial)?.asset.symbol ?? initial;
  const [from, setFrom] = useState(initial);
  const [to, setTo] = useState(other);
  const [amt, setAmt] = useState("");
  const a = rows.find((r) => r.asset.symbol === from);
  const b = rows.find((r) => r.asset.symbol === to);
  const n = Number(amt) || 0;
  const rate = a && b && b.asset.price_usd ? a.asset.price_usd / b.asset.price_usd : 0;
  const out = n * rate * (1 - SWAP_FEE);
  const valid = n > 0 && n <= (a?.balance ?? 0) && from !== to;

  useEffect(() => {
    if (step !== "work") return;
    const t = setTimeout(() => setStep("done"), 1600);
    return () => clearTimeout(t);
  }, [step]);

  if (step === "work") return <Processing text="Swapping…" />;
  if (step === "done") return <Done title="Swap complete" text={`${fmtCrypto(n, from)} swapped for ${fmtCrypto(out, to, 6)}.`} onClose={onClose} />;
  if (step === "review")
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-center gap-4 text-center">
          <div><CoinLogo symbol={from} className="mx-auto h-11 w-11" /><p className="mt-2 text-sm font-semibold tabular-nums">{fmtCrypto(n, from)}</p></div>
          <ArrowRightLeft className="h-5 w-5 text-muted-foreground" />
          <div><CoinLogo symbol={to} className="mx-auto h-11 w-11" /><p className="mt-2 text-sm font-semibold tabular-nums">{fmtCrypto(out, to, 6)}</p></div>
        </div>
        <Summary rows={[["Rate", `1 ${from} = ${rate.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${to}`], ["Fee (0.5%)", fmtCrypto(n * rate * SWAP_FEE, to, 6)], ["You receive", fmtCrypto(out, to, 6)]]} />
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setStep("form")} className="h-12 rounded-xl border border-border text-sm font-semibold hover:bg-muted">Edit</button>
          <Primary onClick={() => setStep("work")}>Confirm swap</Primary>
        </div>
      </div>
    );
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-muted/50 p-4">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="font-semibold uppercase tracking-wide">From</span>
          <span>Balance {fmtCrypto(a?.balance ?? 0, from, 6)}</span>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <select value={from} onChange={(e) => { setFrom(e.target.value); setAmt(""); }} className="h-11 rounded-xl border border-border bg-background px-3 text-sm font-semibold">
            {rows.map((r) => <option key={r.asset.symbol} value={r.asset.symbol}>{r.asset.symbol}</option>)}
          </select>
          <input className="h-11 min-w-0 flex-1 bg-transparent text-right text-2xl font-bold outline-none" inputMode="decimal" value={amt} onChange={(e) => setAmt(cleanAmount(e.target.value))} placeholder="0" />
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
          <button type="button" className="font-bold text-primary" onClick={() => setAmt(String(a?.balance ?? 0))}>MAX</button>
          <span>≈ {fmtUsd(n * (a?.asset.price_usd ?? 0))}</span>
        </div>
      </div>

      <div className="relative flex justify-center">
        <button
          type="button"
          aria-label="Switch coins"
          onClick={() => { setFrom(to); setTo(from); setAmt(""); }}
          className="-my-5 z-10 flex h-10 w-10 items-center justify-center rounded-full border-4 border-background bg-card text-primary shadow transition hover:rotate-180 duration-300"
        >
          <ArrowUpDown className="h-4 w-4" />
        </button>
      </div>

      <div className="rounded-2xl bg-muted/50 p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">To (estimated)</div>
        <div className="mt-2 flex items-center gap-3">
          <select value={to} onChange={(e) => setTo(e.target.value)} className="h-11 rounded-xl border border-border bg-background px-3 text-sm font-semibold">
            {rows.map((r) => <option key={r.asset.symbol} value={r.asset.symbol}>{r.asset.symbol}</option>)}
          </select>
          <p className="min-w-0 flex-1 truncate text-right text-2xl font-bold tabular-nums">{out ? out.toLocaleString(undefined, { maximumFractionDigits: 6 }) : "0"}</p>
        </div>
        <p className="mt-1 text-right text-xs text-muted-foreground">1 {from} = {rate.toLocaleString(undefined, { maximumFractionDigits: 6 })} {to}</p>
      </div>

      {n > (a?.balance ?? 0) && <p className="text-xs font-medium text-destructive">More than your balance</p>}
      {from === to && <p className="text-xs font-medium text-destructive">Pick two different coins</p>}
      <div className="pt-2">
        <Primary disabled={!valid} onClick={() => setStep("review")}>Review swap</Primary>
      </div>
    </div>
  );
};

const SellFlow = ({ rows, initial, onClose }: FlowProps) => {
  const [step, setStep] = useState<"form" | "review" | "work" | "done">("form");
  const [sym, setSym] = useState(initial);
  const [amt, setAmt] = useState("");
  const row = rows.find((r) => r.asset.symbol === sym) ?? rows[0];
  const n = Number(amt) || 0;
  const gross = n * (row?.asset.price_usd ?? 0);
  const fee = gross * SELL_FEE;
  const net = gross - fee;
  const valid = n > 0 && n <= (row?.balance ?? 0);

  useEffect(() => {
    if (step !== "work") return;
    const t = setTimeout(() => setStep("done"), 1600);
    return () => clearTimeout(t);
  }, [step]);

  if (step === "work") return <Processing text="Selling…" />;
  if (step === "done") return <Done title="Sale complete" text={`${fmtCrypto(n, sym)} sold for ${fmtUsd(net)}.`} onClose={onClose} />;
  if (step === "review")
    return (
      <div className="space-y-5">
        <div className="text-center">
          <CoinLogo symbol={sym} className="mx-auto h-12 w-12" />
          <p className="mt-3 font-display text-3xl font-bold tabular-nums">{fmtUsd(net)}</p>
          <p className="text-sm text-muted-foreground">for {fmtCrypto(n, sym)}</p>
        </div>
        <Summary rows={[["Price", fmtUsd(row.asset.price_usd)], ["Value", fmtUsd(gross)], ["Fee (1%)", fmtUsd(fee)], ["You receive", fmtUsd(net)]]} />
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setStep("form")} className="h-12 rounded-xl border border-border text-sm font-semibold hover:bg-muted">Edit</button>
          <Primary onClick={() => setStep("work")}>Confirm sale</Primary>
        </div>
      </div>
    );
  return (
    <div className="space-y-5">
      <CoinSelect rows={rows} value={sym} onChange={(s) => { setSym(s); setAmt(""); }} label="Coin to sell" />
      <Field label="Amount" hint={<>You receive ≈ {fmtUsd(net)} · Available {fmtCrypto(row?.balance ?? 0, sym, 6)}</>}>
        <div className="relative">
          <input className={`${inputCls} pr-16`} inputMode="decimal" value={amt} onChange={(e) => setAmt(cleanAmount(e.target.value))} placeholder="0.00" />
          <button type="button" onClick={() => setAmt(String(row?.balance ?? 0))} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg bg-muted px-2.5 py-1 text-xs font-bold text-primary hover:bg-muted/70">MAX</button>
        </div>
      </Field>
      {n > (row?.balance ?? 0) && <p className="-mt-2 text-xs font-medium text-destructive">More than your balance</p>}
      <Primary disabled={!valid} onClick={() => setStep("review")}>Review</Primary>
    </div>
  );
};

/* ---------- the button row + dialog ---------- */

export const CryptoActions = ({ rows, defaultSymbol }: { rows: CryptoRow[]; defaultSymbol?: string }) => {
  const [mode, setMode] = useState<Mode | null>(null);
  // keep the dialog mounted per open so every flow starts fresh
  const [runId, setRunId] = useState(0);
  const initial = useMemo(() => {
    if (defaultSymbol && rows.some((r) => r.asset.symbol === defaultSymbol)) return defaultSymbol;
    return [...rows].sort((a, b) => b.usd - a.usd)[0]?.asset.symbol ?? "BTC";
  }, [rows, defaultSymbol]);

  const open = (m: Mode) => {
    setRunId((x) => x + 1);
    setMode(m);
  };
  const close = () => setMode(null);

  const Flow = mode === "send" ? SendFlow : mode === "receive" ? ReceiveFlow : mode === "buy" ? BuyFlow : mode === "swap" ? SwapFlow : SellFlow;

  return (
    <>
      <div className="grid grid-cols-5 gap-2">
        {ACTIONS.map(({ mode: m, label, icon: Icon }) => (
          <button
            key={m}
            type="button"
            onClick={() => open(m)}
            disabled={rows.length === 0}
            className="group flex flex-col items-center gap-1.5 rounded-2xl bg-card py-3 shadow-elev transition active:scale-95 disabled:opacity-50"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
              <Icon className="h-5 w-5" />
            </span>
            <span className="text-xs font-semibold">{label}</span>
          </button>
        ))}
      </div>

      <Dialog open={mode !== null} onOpenChange={(o) => !o && close()}>
        <DialogContent className="max-h-[92vh] overflow-y-auto rounded-3xl p-6 sm:max-w-md">
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Back" onClick={close} className="-ml-1 rounded-full p-1.5 text-muted-foreground hover:bg-muted sm:hidden">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <DialogTitle className="font-display text-xl font-bold">{mode ? TITLES[mode] : ""}</DialogTitle>
          </div>
          <DialogDescription className="sr-only">Crypto {mode}</DialogDescription>
          {mode && <Flow key={`${mode}-${runId}`} rows={rows} initial={initial} onClose={close} />}
        </DialogContent>
      </Dialog>
    </>
  );
};
