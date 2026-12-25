import { useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { AnimatePresence, motion } from "framer-motion";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock,
  ClipboardPaste,
  Copy,
  Delete,
  ExternalLink,
  Loader2,
  ShieldCheck,
  ShoppingCart,
  Tag,
  TriangleAlert,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CoinLogo } from "@/components/CoinLogo";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAccount } from "@/hooks/useAccount";
import { sendEmail } from "@/lib/sendEmail";
import { fmtCrypto, fmtUsd, type CryptoAsset, type CryptoWallet } from "@/hooks/useCrypto";

// Send / swap / sell / buy all go through the `crypto_action` database function, which moves the
// balances for real (prices are read on the server). Every successful action also emails the user.

export type CryptoRow = { asset: CryptoAsset; wallet?: CryptoWallet; balance: number; usd: number };
type Mode = "send" | "receive" | "buy" | "swap" | "sell";

const MIN_WORK_MS = 1500; // short pause so a completed action never feels instant
const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
const SWAP_FEE = 0.005; // 0.5%
const SELL_FEE = 0.01; // 1%
const EASE = [0.32, 0.72, 0, 1] as const;

const ACTIONS: { mode: Mode; label: string; icon: typeof ArrowUpRight; tint: string }[] = [
  { mode: "send", label: "Send", icon: ArrowUpRight, tint: "from-sky-400 to-blue-600" },
  { mode: "receive", label: "Receive", icon: ArrowDownLeft, tint: "from-emerald-400 to-green-600" },
  { mode: "buy", label: "Buy", icon: ShoppingCart, tint: "from-violet-400 to-purple-600" },
  { mode: "swap", label: "Swap", icon: ArrowRightLeft, tint: "from-amber-400 to-orange-500" },
  { mode: "sell", label: "Sell", icon: Tag, tint: "from-rose-400 to-red-500" },
];

const cleanAmount = (v: string) => {
  const s = v.replace(/[^0-9.]/g, "");
  const [a, ...rest] = s.split(".");
  return rest.length ? `${a}.${rest.join("").slice(0, 8)}` : a;
};

const money = (n: number, currency: string) => {
  try {
    return (Number(n) || 0).toLocaleString(undefined, { style: "currency", currency });
  } catch {
    return `${(Number(n) || 0).toFixed(2)} ${currency}`;
  }
};

/* ---------- shared state for every flow ---------- */

type Ctx = {
  rows: CryptoRow[];
  locked?: string; // the coin page we're on: every action is for this coin only
  currency: string;
  fiatBalance: number;
  fx: number; // 1 USD = fx account-currency units
  onClose: () => void;
  run: (args: { action: Mode; symbol: string; amount: number; toSymbol?: string; address?: string }) => Promise<any>;
};

const useFx = (currency: string) =>
  useQuery<number>({
    queryKey: ["fx-usd", currency],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (currency === "USD") return 1;
      const { data } = await (supabase as any)
        .from("fx_rates").select("rate").eq("base_currency", "USD").eq("quote_currency", currency).maybeSingle();
      return Number(data?.rate) || 1;
    },
  });

/* ---------- small shared pieces ---------- */

// Soft slide + fade between steps
const Stage = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <AnimatePresence mode="wait" initial={false}>
    <motion.div
      key={k}
      initial={{ opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -18 }}
      transition={{ duration: 0.2, ease: EASE }}
    >
      {children}
    </motion.div>
  </AnimatePresence>
);

const CoinHeader = ({ row }: { row: CryptoRow }) => (
  <div className="flex items-center gap-3 rounded-2xl bg-muted/50 p-3">
    <CoinLogo symbol={row.asset.symbol} className="h-10 w-10" />
    <div className="min-w-0 flex-1">
      <p className="text-sm font-semibold leading-4">{row.asset.name}</p>
      <p className="text-xs text-muted-foreground">{row.asset.network}</p>
    </div>
    <div className="text-right">
      <p translate="no" className="text-sm font-semibold tabular-nums">{fmtCrypto(row.balance, row.asset.symbol, 6)}</p>
      <p translate="no" className="text-xs text-muted-foreground tabular-nums">{fmtUsd(row.usd)}</p>
    </div>
  </div>
);

/** Custom coin dropdown with logos (full = shows name and balance; compact = logo and symbol). */
const CoinDropdown = ({
  rows, value, onChange, compact = false,
}: { rows: CryptoRow[]; value: string; onChange: (s: string) => void; compact?: boolean }) => {
  const [open, setOpen] = useState(false);
  const cur = rows.find((r) => r.asset.symbol === value) ?? rows[0];
  if (!cur) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`flex items-center gap-2.5 rounded-xl border border-border bg-background text-left transition-all duration-200 hover:bg-muted/50 focus:outline-none focus:ring-4 focus:ring-primary/15 ${
            compact ? "h-11 shrink-0 px-2.5" : "h-14 w-full px-3"
          } ${open ? "border-primary ring-4 ring-primary/15" : ""}`}
        >
          <CoinLogo symbol={cur.asset.symbol} className={compact ? "h-6 w-6" : "h-8 w-8"} />
          {compact ? (
            <span translate="no" className="text-sm font-semibold">{cur.asset.symbol}</span>
          ) : (
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold leading-4">{cur.asset.name}</span>
              <span className="block truncate text-xs text-muted-foreground"><span translate="no" className="notranslate">{cur.asset.symbol}</span> · <span translate="no" className="notranslate">{fmtCrypto(cur.balance, cur.asset.symbol, 6)}</span></span>
            </span>
          )}
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="z-[60] w-[var(--radix-popover-trigger-width)] min-w-[220px] rounded-2xl p-1.5">
        <ul role="listbox" className="max-h-64 space-y-0.5 overflow-y-auto">
          {rows.map((r) => {
            const on = r.asset.symbol === cur.asset.symbol;
            return (
              <li key={r.asset.symbol}>
                <button
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => { onChange(r.asset.symbol); setOpen(false); }}
                  className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${on ? "bg-primary/10" : "hover:bg-muted"}`}
                >
                  <CoinLogo symbol={r.asset.symbol} className="h-8 w-8" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold leading-4">{r.asset.name}</span>
                    <span className="block truncate text-xs text-muted-foreground"><span translate="no" className="notranslate">{r.asset.symbol}</span> · <span translate="no" className="notranslate">{fmtCrypto(r.balance, r.asset.symbol, 6)}</span></span>
                  </span>
                  {on && <Check className="h-4 w-4 text-primary" />}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
};

const CoinSelect = ({ rows, value, onChange, label }: { rows: CryptoRow[]; value: string; onChange: (s: string) => void; label?: string }) => (
  <div>
    {label && <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>}
    <CoinDropdown rows={rows} value={value} onChange={onChange} />
  </div>
);

/** The coin picker, or just the coin's header when we're on a coin page. */
const CoinPick = ({ c, value, onChange, label }: { c: Ctx; value: string; onChange: (s: string) => void; label: string }) => {
  if (c.locked) {
    const r = c.rows.find((x) => x.asset.symbol === c.locked);
    return r ? <CoinHeader row={r} /> : null;
  }
  return <CoinSelect rows={c.rows} value={value} onChange={onChange} label={label} />;
};

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) => (
  <label className="block">
    <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
    {children}
    {hint && <span className="mt-1.5 block text-xs text-muted-foreground">{hint}</span>}
  </label>
);

const inputCls =
  "h-12 w-full rounded-xl border border-border bg-background px-3.5 text-base outline-none transition-all duration-200 focus:border-primary focus:ring-4 focus:ring-primary/15";

/** Every main button reacts at once: it locks on the first tap and shows a spinner until the action finishes. */
const Primary = ({ children, disabled, onClick }: { children: React.ReactNode; disabled?: boolean; onClick: () => void | Promise<unknown> }) => {
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const handle = async () => {
    if (busy || disabled) return;
    setBusy(true);
    try {
      await onClick();
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={handle}
      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-primary text-sm font-semibold text-primary-foreground shadow-sm transition-all duration-200 active:scale-[0.98] disabled:opacity-45"
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
};

const Secondary = ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="h-12 w-full rounded-xl border border-border text-sm font-semibold transition-all duration-200 hover:bg-muted active:scale-[0.98]">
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

const Done = ({ title, text, onClose, reference, pending }: { title: string; text: string; onClose: () => void; reference?: string; pending?: boolean }) => (
  <div className="flex flex-col items-center gap-3 py-8 text-center">
    <motion.span
      initial={{ scale: 0.4, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 380, damping: 18 }}
      className={`flex h-16 w-16 items-center justify-center rounded-full ${pending ? "bg-warning/15 text-warning" : "bg-success/15 text-success"}`}
    >
      {pending ? <Clock className="h-8 w-8" strokeWidth={2.5} /> : <Check className="h-8 w-8" strokeWidth={3} />}
    </motion.span>
    <h3 className="font-display text-xl font-bold">{title}</h3>
    <p className="max-w-xs text-sm text-muted-foreground">{text}</p>
    {reference && <p className="text-xs text-muted-foreground">Ref {reference} · a confirmation was emailed to you</p>}
    <div className="mt-3 w-full">
      <Primary onClick={onClose}>Done</Primary>
    </div>
  </div>
);

/* ---------- the flows ---------- */

type Step = "form" | "review" | "work" | "done";

const useFlow = (c: Ctx, action: Mode, workText: string) => {
  const [step, setStep] = useState<Step>("form");
  const [result, setResult] = useState<any>(null);
  const submit = async (args: { symbol: string; amount: number; toSymbol?: string; address?: string }) => {
    setStep("work");
    try {
      const [r] = await Promise.all([c.run({ action, ...args }), wait(MIN_WORK_MS)]);
      setResult(r);
      setStep("done");
    } catch (e: any) {
      toast.error(e?.message || "Something went wrong. Try again.");
      setStep("review");
    }
  };
  return { step, setStep, result, submit, workText };
};

const ReceiveFlow = ({ c }: { c: Ctx }) => {
  const first = c.locked ?? c.rows[0]?.asset.symbol ?? "BTC";
  const [sym, setSym] = useState(first);
  const [copied, setCopied] = useState(false);
  const row = c.rows.find((r) => r.asset.symbol === sym) ?? c.rows[0];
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
      <CoinPick c={c} value={sym} onChange={setSym} label="Choose coin" />
      {address ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-muted/50 p-5">
          <div className="rounded-2xl bg-white p-3">
            <QRCodeSVG value={address} size={168} />
          </div>
          <p className="break-all text-center font-mono text-xs text-muted-foreground">{address}</p>
          <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-sm font-semibold transition hover:bg-muted active:scale-95">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} <span>{copied ? "Copied" : "Copy address"}</span>
          </button>
        </div>
      ) : (
        <p className="rounded-2xl bg-muted/50 p-5 text-center text-sm text-muted-foreground">Your <span translate="no" className="notranslate">{sym}</span> wallet address isn't ready yet. Please contact support.</p>
      )}
      <div className="flex gap-2 rounded-xl bg-warning/10 p-3 text-xs text-warning">
        <TriangleAlert className="h-4 w-4 shrink-0" />
        <p>Only send <span translate="no" className="notranslate">{sym}</span> on the {row?.asset.network} network to this address. Funds sent on another network can be lost.</p>
      </div>
    </div>
  );
};

/* ---------- step-by-step helpers (send + buy) ---------- */

const StepHeader = ({ step, total, title, onBack }: { step: number; total: number; title: string; onBack?: () => void }) => (
  <div className="space-y-3">
    <div className="flex items-center gap-1.5">
      {Array.from({ length: total }).map((_, i) => (
        <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
          <motion.span
            className="block h-full rounded-full bg-primary"
            initial={false}
            animate={{ width: i < step ? "100%" : "0%" }}
            transition={{ duration: 0.3, ease: EASE }}
          />
        </span>
      ))}
    </div>
    <div className="flex items-center gap-2">
      {onBack && (
        <button type="button" aria-label="Back" onClick={onBack} className="-ml-1.5 rounded-full p-1.5 text-muted-foreground transition hover:bg-muted active:scale-90">
          <ArrowLeft className="h-4 w-4" />
        </button>
      )}
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Step {step} of {total} · {title}</p>
    </div>
  </div>
);

const EXTERNAL_BUY_URL = "https://www.google.com"; // external provider the Buy flow hands off to

const Keypad = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => {
  const press = (k: string) => {
    if (k === "back") return onChange(value.slice(0, -1));
    if (k === "." && (value.includes(".") || value === "")) return onChange(k === "." && value === "" ? "0." : value);
    if (value === "0" && k !== ".") return onChange(k);
    onChange(cleanAmount(value + k));
  };
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];
  return (
    <div className="grid grid-cols-3 gap-1">
      {keys.map((k) => (
        <button key={k} type="button" onClick={() => press(k)} className="flex h-11 items-center justify-center rounded-2xl text-xl font-semibold transition active:scale-90 active:bg-muted">
          {k === "back" ? <Delete className="h-5 w-5" /> : k}
        </button>
      ))}
    </div>
  );
};

/* ---------- verification codes (set per user by the admin) ---------- */

type Gate = { gate: string; title: string; note: string | null; verified: boolean };

const loadGates = async (): Promise<Gate[]> => {
  const { data } = await (supabase as any).rpc("get_my_crypto_gates");
  return ((data as Gate[]) || []).map((g) => ({ ...g, verified: !!g.verified }));
};

/** Loads this user's gates once when a flow opens. `count` = how many still need a code. */
const useGates = () => {
  const [gates, setGates] = useState<Gate[] | null>(null);
  const [initial, setInitial] = useState(0);
  useEffect(() => {
    let live = true;
    loadGates().then((g) => { if (live) { setGates(g); setInitial(g.filter((x) => !x.verified).length); } }).catch(() => { if (live) setGates([]); });
    return () => { live = false; };
  }, []);
  return { gates, count: initial };
};

/** One code at a time: Activation fee, Withdrawal fee, Wallet unlocking fee, Blockchain clearance certificate. */
const GatesStep = ({ onDone }: { onDone: () => void }) => {
  const [list, setList] = useState<Gate[] | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { loadGates().then(setList).catch(() => setList([])); }, []);

  const allDone = list !== null && list.every((g) => g.verified);
  useEffect(() => { if (allDone) onDone(); }, [allDone]); // eslint-disable-line react-hooks/exhaustive-deps

  if (list === null) return <Processing text="Checking verification…" />;
  const pending = list.filter((g) => !g.verified);
  const current = pending[0];
  if (!current) return <Processing text="Verified. Continuing…" />;
  const doneCount = list.length - pending.length;

  const verify = async () => {
    const code = value.trim();
    if (!code) return setError("Enter the code to continue.");
    setBusy(true); setError("");
    const { data, error: e } = await (supabase as any).rpc("verify_crypto_gate", { p_gate: current.gate, p_code: code });
    setBusy(false);
    if (e || data !== true) return setError(`Invalid code for ${current.title}. Please contact support.`);
    setValue("");
    const next = list.map((g) => (g.gate === current.gate ? { ...g, verified: true } : g));
    setList(next);
  };

  return (
    <Stage k={current.gate}>
      <div className="space-y-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary"><ShieldCheck className="h-7 w-7" /></span>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Code {doneCount + 1} of {list.length}</p>
          <h3 className="font-display text-xl font-bold">{current.title}</h3>
          <p className="max-w-xs text-sm text-muted-foreground">{current.note || `Enter your ${current.title} code to continue.`}</p>
        </div>
        <input
          autoFocus
          value={value}
          onChange={(e) => { setValue(e.target.value.toUpperCase()); setError(""); }}
          onKeyDown={(e) => e.key === "Enter" && verify()}
          placeholder="ENTER CODE"
          disabled={busy}
          className="h-14 w-full rounded-2xl border-2 border-border bg-background text-center font-mono text-xl font-bold tracking-[0.3em] outline-none transition-all focus:border-primary focus:ring-4 focus:ring-primary/15"
        />
        {error && <p className="text-center text-xs font-medium text-destructive">{error}</p>}
        <Primary disabled={busy || !value.trim()} onClick={verify}>{busy ? "Verifying…" : "Verify code"}</Primary>
      </div>
    </Stage>
  );
};

type SendPage = "coin" | "to" | "amount" | "review" | "gates";
const SEND_PAGES: SendPage[] = ["coin", "to", "amount", "review", "gates"];
const SEND_TITLES: Record<SendPage, string> = { coin: "Coin", to: "Recipient", amount: "Amount", review: "Review", gates: "Verification" };

const SendFlow = ({ c }: { c: Ctx }) => {
  const f = useFlow(c, "send", "Sending…");
  const [page, setPage] = useState<SendPage>(c.locked ? "to" : "coin");
  const [sym, setSym] = useState(c.locked ?? c.rows[0]?.asset.symbol ?? "BTC");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const row = c.rows.find((r) => r.asset.symbol === sym) ?? c.rows[0];
  const [unit, setUnit] = useState<"coin" | "usd">("coin"); // amount can be typed in the coin or in USD
  const px = row?.asset.price_usd ?? 0;
  const entered = Number(amt) || 0;
  const n = unit === "usd" ? (px > 0 ? Math.floor((entered / px) * 1e8) / 1e8 : 0) : entered;
  const usd = n * px;
  const addr = to.trim();
  const addrOk = addr.length >= 14;
  const balance = row?.balance ?? 0;
  const amtErr = n > balance ? "More than your balance" : "";
  const amtOk = n > 0 && n <= balance;
  const first = c.locked ? 1 : 0; // coin page is skipped on a coin's own page
  const { count: gateCount } = useGates();
  const idx = SEND_PAGES.indexOf(page);
  const total = SEND_PAGES.length - first - (gateCount > 0 ? 0 : 1);
  const stepNo = idx + 1 - first;
  const back = idx > first ? () => setPage(SEND_PAGES[idx - 1]) : undefined;

  const paste = async () => {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      if (t) setTo(t);
      else toast.error("Your clipboard is empty");
    } catch {
      toast.error("Couldn't read the clipboard. Paste with Ctrl+V instead.");
    }
  };

  let body: React.ReactNode;
  if (f.step === "work") body = <Processing text="Sending your transaction…" />;
  else if (f.step === "done")
    body = f.result?.pending ? (
      <Done pending title="Sent for approval" reference={f.result?.reference} text={`${fmtCrypto(n, sym)} is on hold while our team reviews this larger transfer. You'll get an email once it's approved, or the coins return to your wallet if it isn't.`} onClose={c.onClose} />
    ) : (
      <Done title="Transaction sent" reference={f.result?.reference} text={`${fmtCrypto(n, sym)} is on its way to ${addr.slice(0, 8)}…${addr.slice(-6)}.`} onClose={c.onClose} />
    );
  else {
    let inner: React.ReactNode;
    if (page === "coin")
      inner = (
        <div className="space-y-5">
          <CoinPick c={c} value={sym} onChange={(s) => { setSym(s); setAmt(""); }} label="Which coin do you want to send?" />
          <CoinHeader row={row} />
          <Primary onClick={() => setPage("to")}>Continue</Primary>
        </div>
      );
    else if (page === "to")
      inner = (
        <div className="space-y-5">
          <CoinHeader row={row} />
          <Field label="Recipient address" hint={addr && !addrOk ? <span className="text-destructive">Enter a valid wallet address</span> : `Paste or type the ${sym} address you're sending to.`}>
            <div className="relative">
              <input className={`${inputCls} pr-24 font-mono text-sm`} value={to} onChange={(e) => setTo(e.target.value)} placeholder={`${sym} address`} spellCheck={false} autoComplete="off" />
              <button type="button" onClick={paste} className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-lg bg-muted px-2.5 py-1.5 text-xs font-bold text-primary transition hover:bg-muted/70 active:scale-95">
                <ClipboardPaste className="h-3.5 w-3.5" /> Paste
              </button>
            </div>
          </Field>
          <div className="flex gap-2 rounded-xl bg-warning/10 p-3 text-xs text-warning">
            <TriangleAlert className="h-4 w-4 shrink-0" />
            <p>Make sure the address is on the {row?.asset.network} network. Crypto sent to the wrong network or address can't be recovered.</p>
          </div>
          <Primary disabled={!addrOk} onClick={() => setPage("amount")}>Continue</Primary>
        </div>
      );
    else if (page === "amount")
      inner = (
        <div className="space-y-5">
          <div className="text-center">
            <p className="text-xs text-muted-foreground">Sending to {addr.slice(0, 8)}…{addr.slice(-6)}</p>
            <div className="mt-3 flex items-center justify-center gap-2">
              {unit === "usd" ? <span className="font-display text-3xl font-bold text-muted-foreground">$</span> : <CoinLogo symbol={sym} className="h-9 w-9" />}
              <input
                className="w-full max-w-[220px] bg-transparent text-center font-display text-4xl font-bold tabular-nums outline-none placeholder:text-muted-foreground/40"
                inputMode="decimal"
                value={amt}
                onChange={(e) => setAmt(cleanAmount(e.target.value))}
                placeholder="0"
                autoFocus
              />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">≈ <span translate="no" className="notranslate">{unit === "usd" ? fmtCrypto(n, sym, 8) : fmtUsd(usd)}</span></p>
            <div className="mx-auto mt-3 grid w-40 grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-xs font-semibold">
              {([["coin", sym], ["usd", "USD"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => { setUnit(k); setAmt(""); }} className={`h-8 rounded-lg transition-all duration-200 ${unit === k ? "bg-card shadow" : "text-muted-foreground"}`}><span translate="no" className="notranslate">{l}</span></button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {([["25%", 0.25], ["50%", 0.5], ["75%", 0.75], ["MAX", 1]] as const).map(([l, p]) => (
              <button key={l} type="button" onClick={() => setAmt(String(unit === "usd" ? Math.floor(balance * p * px * 100) / 100 : Math.floor(balance * p * 1e8) / 1e8))} className="h-10 rounded-xl bg-muted text-sm font-semibold transition hover:bg-muted/70 active:scale-95">{l}</button>
            ))}
          </div>
          <p className={`text-center text-xs ${amtErr ? "font-medium text-destructive" : "text-muted-foreground"}`}>{amtErr || `Available ${fmtCrypto(balance, sym, 6)}`}</p>
          <Primary disabled={!amtOk} onClick={() => setPage("review")}>Review</Primary>
        </div>
      );
    else if (page === "review")
      inner = (
        <div className="space-y-5">
          <div className="text-center">
            <CoinLogo symbol={sym} className="mx-auto h-12 w-12" />
            <p translate="no" className="mt-3 font-display text-3xl font-bold tabular-nums">{fmtCrypto(n, sym)}</p>
            <p className="text-sm text-muted-foreground">≈ <span translate="no" className="notranslate">{fmtUsd(usd)}</span></p>
          </div>
          <Summary rows={[["To", addr], ["Network", row.asset.network], ["Network fee", fmtUsd(0.5 + (((Math.floor(usd) + addr.charCodeAt(addr.length - 1)) % 11) * 0.1))], ["Total", fmtCrypto(n, sym)]]} />
          <p className="text-center text-xs text-muted-foreground">Check the address carefully. Crypto transfers can't be reversed.</p>
          <Primary onClick={async () => {
            const g = await loadGates().catch(() => [] as Gate[]);
            if (g.some((x) => !x.verified)) setPage("gates");
            else f.submit({ symbol: sym, amount: n, address: addr });
          }}>Confirm send</Primary>
        </div>
      );
    else if (page === "gates")
      inner = <GatesStep onDone={() => { setPage("review"); f.submit({ symbol: sym, amount: n, address: addr }); }} />;
    else
      inner = null;
    body = (
      <div className="space-y-5">
        <StepHeader step={stepNo} total={total} title={SEND_TITLES[page]} onBack={back} />
        <Stage k={page}>{inner}</Stage>
      </div>
    );
  }
  return <Stage k={f.step === "work" || f.step === "done" ? f.step : "pages"}>{body}</Stage>;
};

type BuyPage = "amount" | "review" | "gates" | "provider";
const BUY_TITLES: Record<BuyPage, string> = { amount: "Amount", review: "Review", gates: "Verification", provider: "Provider" };

const BuyFlow = ({ c }: { c: Ctx }) => {
  const f = useFlow(c, "buy", "Buying…");
  const [via, setVia] = useState<"balance" | "external">("balance");
  const [page, setPage] = useState<BuyPage>("amount");
  const [sym, setSym] = useState(c.locked ?? c.rows[0]?.asset.symbol ?? "BTC");
  const [amt, setAmt] = useState("");
  const { count: gateCount } = useGates();
  const row = c.rows.find((r) => r.asset.symbol === sym) ?? c.rows[0];
  const n = Number(amt) || 0; // account currency
  const price = row?.asset.price_usd ?? 0;
  const get = price > 0 ? n / c.fx / price : 0;
  const enough = n <= c.fiatBalance;
  // Small display fee that grows a little with the amount: about 0.30 up to 1.00 (USD), shown in the account currency
  const buyFee = n > 0 ? Math.round(Math.min(1, 0.3 + (n / c.fx) * 0.0007) * c.fx * 100) / 100 : 0;
  const pages: BuyPage[] = via === "balance" ? (gateCount > 0 ? ["amount", "review", "gates"] : ["amount", "review"]) : ["amount", "review", "provider"];
  const idx = Math.max(pages.indexOf(page), 0);
  const back = idx > 0 ? () => setPage(pages[idx - 1]) : undefined;
  const buy = () => { setPage("review"); f.submit({ symbol: sym, amount: n }); };

  if (f.step === "work") return <Processing text="Buying…" />;
  if (f.step === "done")
    return <Done title="Purchase complete" reference={f.result?.reference} text={`${fmtCrypto(Number(f.result?.amount ?? get), sym, 8)} added to your ${sym} wallet.`} onClose={c.onClose} />;

  let inner: React.ReactNode;
  if (page === "amount")
    inner = (
      <div className="space-y-2.5">
        <CoinPick c={c} value={sym} onChange={setSym} label="Coin to buy" />
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm font-semibold">
          {([["balance", "Pay with balance"], ["external", "External provider"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setVia(k)} className={`h-9 rounded-lg transition-all duration-200 ${via === k ? "bg-card shadow" : "text-muted-foreground"}`}>{l}</button>
          ))}
        </div>
        <div className="text-center">
          <p className="font-display text-4xl font-bold tabular-nums">
            <span translate="no" className="mr-1 text-2xl text-muted-foreground">{c.currency}</span>
            <span className={n > 0 ? "" : "text-muted-foreground/40"}>{amt || "0"}</span>
          </p>
          <p className="mt-2 text-sm text-muted-foreground">≈ <span translate="no" className="notranslate">{fmtCrypto(get, sym, 8)}</span><span translate="no" className="notranslate">{price > 0 ? ` · 1 ${sym} = ${fmtUsd(price)}` : ""}</span></p>
          {via === "balance" && (
            <p className={`mt-1 text-xs ${!enough && n > 0 ? "font-medium text-destructive" : "text-muted-foreground"}`}>
              {!enough && n > 0 ? "More than your available balance" : `Available ${money(c.fiatBalance, c.currency)}`}
            </p>
          )}
        </div>
        <Keypad value={amt} onChange={setAmt} />
        <Primary disabled={n <= 0 || (via === "balance" && (!enough || price <= 0))} onClick={() => setPage("review")}>Continue</Primary>
      </div>
    );
  else if (page === "review")
    inner = (
      <div className="space-y-5">
        <div className="text-center">
          <CoinLogo symbol={sym} className="mx-auto h-12 w-12" />
          <p translate="no" className="mt-3 font-display text-3xl font-bold tabular-nums">{fmtCrypto(get, sym, 8)}</p>
          <p className="text-sm text-muted-foreground">for <span translate="no" className="notranslate">{money(n, c.currency)}</span></p>
        </div>
        <Summary rows={[["Coin", `${row?.asset.name ?? sym} (${sym})`], ["Network", row?.asset.network ?? "-"], ["Pay from", via === "balance" ? "Main balance" : "External provider"], ["Rate", price > 0 ? `1 ${sym} = ${fmtUsd(price)}` : "-"], ["Fee", money(buyFee, c.currency)], ["You pay", money(n, c.currency)]]} />
        {via === "balance" ? (
          <Primary onClick={async () => {
            const g = await loadGates().catch(() => [] as Gate[]);
            if (g.some((x) => !x.verified)) setPage("gates");
            else buy();
          }}>Confirm purchase</Primary>
        ) : (
          <Primary onClick={() => setPage("provider")}>Continue</Primary>
        )}
      </div>
    );
  else if (page === "gates")
    inner = <GatesStep onDone={buy} />;
  else
    inner = (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-warning/15 text-warning"><ExternalLink className="h-7 w-7" /></span>
        <h3 className="font-display text-xl font-bold">Continue on an external provider</h3>
        <p className="max-w-xs text-sm text-muted-foreground">Buy {row?.asset.name ?? "crypto"} from an external provider, then send it to your <span translate="no" className="notranslate">{sym}</span> address on the {row?.asset.network} network from the Receive screen.</p>
        <div className="mt-3 w-full">
          <Primary onClick={() => { window.open(EXTERNAL_BUY_URL, "_blank", "noopener,noreferrer"); c.onClose(); }}>
            Continue on external provider
          </Primary>
        </div>
      </div>
    );

  return (
    <div className="space-y-5">
      <StepHeader step={idx + 1} total={pages.length} title={BUY_TITLES[page]} onBack={back} />
      <Stage k={page}>{inner}</Stage>
    </div>
  );
};

const SwapFlow = ({ c }: { c: Ctx }) => {
  const f = useFlow(c, "swap", "Swapping…");
  const [from, setFrom] = useState(c.locked ?? c.rows[0]?.asset.symbol ?? "BTC");
  const [to, setTo] = useState(c.rows.find((r) => r.asset.symbol !== (c.locked ?? c.rows[0]?.asset.symbol))?.asset.symbol ?? from);
  const [amt, setAmt] = useState("");
  const a = c.rows.find((r) => r.asset.symbol === from);
  const b = c.rows.find((r) => r.asset.symbol === to);
  const n = Number(amt) || 0;
  const rate = a && b && b.asset.price_usd > 0 ? a.asset.price_usd / b.asset.price_usd : 0;
  const out = n * rate * (1 - SWAP_FEE);
  const valid = n > 0 && n <= (a?.balance ?? 0) && from !== to && rate > 0;
  const targets = c.rows.filter((r) => r.asset.symbol !== from);

  let body: React.ReactNode;
  if (f.step === "work") body = <Processing text="Swapping…" />;
  else if (f.step === "done")
    body = <Done title="Swap complete" reference={f.result?.reference} text={`${fmtCrypto(n, from)} swapped for ${fmtCrypto(Number(f.result?.to_amount ?? out), to, 6)}.`} onClose={c.onClose} />;
  else if (f.step === "review")
    body = (
      <div className="space-y-5">
        <div className="flex items-center justify-center gap-4 text-center">
          <div><CoinLogo symbol={from} className="mx-auto h-11 w-11" /><p translate="no" className="mt-2 text-sm font-semibold tabular-nums">{fmtCrypto(n, from)}</p></div>
          <ArrowRightLeft className="h-5 w-5 text-muted-foreground" />
          <div><CoinLogo symbol={to} className="mx-auto h-11 w-11" /><p translate="no" className="mt-2 text-sm font-semibold tabular-nums">{fmtCrypto(out, to, 6)}</p></div>
        </div>
        <Summary rows={[["Rate", `1 ${from} = ${rate.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${to}`], ["Fee (0.5%)", fmtCrypto(n * rate * SWAP_FEE, to, 6)], ["You receive", fmtCrypto(out, to, 6)]]} />
        <div className="grid grid-cols-2 gap-3">
          <Secondary onClick={() => f.setStep("form")}>Edit</Secondary>
          <Primary onClick={() => f.submit({ symbol: from, amount: n, toSymbol: to })}>Confirm swap</Primary>
        </div>
      </div>
    );
  else
    body = (
      <div className="space-y-3">
        <div className="rounded-2xl bg-muted/50 p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-semibold uppercase tracking-wide">From</span>
            <span>Balance <span translate="no" className="notranslate">{fmtCrypto(a?.balance ?? 0, from, 6)}</span></span>
          </div>
          <div className="mt-2 flex items-center gap-3">
            {c.locked ? (
              <span className="flex h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold"><CoinLogo symbol={from} className="h-5 w-5" /><span translate="no" className="notranslate">{from}</span></span>
            ) : (
              <CoinDropdown compact rows={c.rows} value={from} onChange={(v) => { setFrom(v); if (v === to) setTo(c.rows.find((r) => r.asset.symbol !== v)?.asset.symbol ?? v); setAmt("");  }} />
            )}
            <input className="h-11 min-w-0 flex-1 bg-transparent text-right text-2xl font-bold outline-none" inputMode="decimal" value={amt} onChange={(e) => setAmt(cleanAmount(e.target.value))} placeholder="0" />
          </div>
          <div className="mt-1 flex justify-between text-xs text-muted-foreground">
            <button type="button" className="font-bold text-primary" onClick={() => setAmt(String(a?.balance ?? 0))}>MAX</button>
            <span>≈ <span translate="no" className="notranslate">{fmtUsd(n * (a?.asset.price_usd ?? 0))}</span></span>
          </div>
        </div>

        <div className="relative flex justify-center">
          <span className="z-10 -my-5 flex h-10 w-10 items-center justify-center rounded-full border-4 border-background bg-card text-primary shadow">
            <ArrowUpDown className="h-4 w-4" />
          </span>
        </div>

        <div className="rounded-2xl bg-muted/50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">To (estimated)</div>
          <div className="mt-2 flex items-center gap-3">
            <CoinDropdown compact rows={targets} value={to} onChange={setTo} />
            <p className="min-w-0 flex-1 truncate text-right text-2xl font-bold tabular-nums">{out ? out.toLocaleString(undefined, { maximumFractionDigits: 6 }) : "0"}</p>
          </div>
          <p className="mt-1 text-right text-xs text-muted-foreground">1 <span translate="no" className="notranslate">{from}</span> = {rate.toLocaleString(undefined, { maximumFractionDigits: 6 })} <span translate="no" className="notranslate">{to}</span></p>
        </div>

        {n > (a?.balance ?? 0) && <p className="text-xs font-medium text-destructive">More than your balance</p>}
        {rate <= 0 && <p className="text-xs font-medium text-destructive">Price isn't available yet</p>}
        <div className="pt-2">
          <Primary disabled={!valid} onClick={() => f.setStep("review")}>Review swap</Primary>
        </div>
      </div>
    );
  return <Stage k={f.step}>{body}</Stage>;
};

const SellFlow = ({ c }: { c: Ctx }) => {
  const f = useFlow(c, "sell", "Selling…");
  const [sym, setSym] = useState(c.locked ?? c.rows[0]?.asset.symbol ?? "BTC");
  const [amt, setAmt] = useState("");
  const row = c.rows.find((r) => r.asset.symbol === sym) ?? c.rows[0];
  const n = Number(amt) || 0;
  const price = row?.asset.price_usd ?? 0;
  const grossUsd = n * price;
  const feeUsd = grossUsd * SELL_FEE;
  const net = (grossUsd - feeUsd) * c.fx; // account currency
  const valid = n > 0 && n <= (row?.balance ?? 0) && price > 0;

  let body: React.ReactNode;
  if (f.step === "work") body = <Processing text="Selling…" />;
  else if (f.step === "done")
    body = <Done title="Sale complete" reference={f.result?.reference} text={`${fmtCrypto(n, sym)} sold. ${money(Number(f.result?.fiat ?? net), c.currency)} is now in your main balance, ready to spend or buy again.`} onClose={c.onClose} />;
  else if (f.step === "review")
    body = (
      <div className="space-y-5">
        <div className="text-center">
          <CoinLogo symbol={sym} className="mx-auto h-12 w-12" />
          <p translate="no" className="mt-3 font-display text-3xl font-bold tabular-nums">{money(net, c.currency)}</p>
          <p className="text-sm text-muted-foreground">for <span translate="no" className="notranslate">{fmtCrypto(n, sym)}</span></p>
        </div>
        <Summary rows={[["Price", fmtUsd(price)], ["Value", money(grossUsd * c.fx, c.currency)], ["Fee (1%)", money(feeUsd * c.fx, c.currency)], ["Credited to", "Main balance"], ["You receive", money(net, c.currency)]]} />
        <div className="grid grid-cols-2 gap-3">
          <Secondary onClick={() => f.setStep("form")}>Edit</Secondary>
          <Primary onClick={() => f.submit({ symbol: sym, amount: n })}>Confirm sale</Primary>
        </div>
      </div>
    );
  else
    body = (
      <div className="space-y-5">
        <CoinPick c={c} value={sym} onChange={(s) => { setSym(s); setAmt(""); }} label="Coin to sell" />
        <Field label="Amount" hint={<>You receive ≈ <span translate="no" className="notranslate">{money(net, c.currency)}</span> in your main balance · Available <span translate="no" className="notranslate">{fmtCrypto(row?.balance ?? 0, sym, 6)}</span></>}>
          <div className="relative">
            <input className={`${inputCls} pr-16`} inputMode="decimal" value={amt} onChange={(e) => setAmt(cleanAmount(e.target.value))} placeholder="0.00" />
            <button type="button" onClick={() => setAmt(String(row?.balance ?? 0))} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg bg-muted px-2.5 py-1.5 text-xs font-bold text-primary transition hover:bg-muted/70 active:scale-95">MAX</button>
          </div>
        </Field>
        {n > (row?.balance ?? 0) && <p className="-mt-2 text-xs font-medium text-destructive">More than your balance</p>}
        {price <= 0 && <p className="-mt-2 text-xs font-medium text-destructive">Price isn't available yet</p>}
        <Primary disabled={!valid} onClick={() => f.setStep("review")}>Review</Primary>
      </div>
    );
  return <Stage k={f.step}>{body}</Stage>;
};

/* ---------- the button row + dialog ---------- */

const TITLES = (locked?: string): Record<Mode, string> => ({
  send: `Send ${locked ?? "crypto"}`,
  receive: `Receive ${locked ?? "crypto"}`,
  buy: `Buy ${locked ?? "crypto"}`,
  swap: `Swap ${locked ?? "crypto"}`,
  sell: `Sell ${locked ?? "crypto"}`,
});

export const CryptoActions = ({ rows, locked }: { rows: CryptoRow[]; locked?: string }) => {
  const { user } = useAuth();
  const { data: profile } = useAccount();
  const qc = useQueryClient();
  const currency: string = profile?.currency || "USD";
  const { data: fx = 1 } = useFx(currency);
  const [mode, setMode] = useState<Mode | null>(null);
  const [runId, setRunId] = useState(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const open = (m: Mode) => {
    setRunId((x) => x + 1);
    setMode(m);
  };
  const close = () => setMode(null);

  const run: Ctx["run"] = async ({ action, symbol, amount, toSymbol, address }) => {
    const { data, error } = await (supabase as any).rpc("crypto_action", {
      p_action: action,
      p_symbol: symbol,
      p_amount: amount,
      p_to_symbol: toSymbol ?? null,
      p_address: address ?? null,
    });
    if (error) throw new Error(error.message);

    // refresh balances and activity everywhere
    qc.invalidateQueries({ queryKey: ["crypto-holdings"] });
    qc.invalidateQueries({ queryKey: ["crypto-tx"] });
    qc.invalidateQueries({ queryKey: ["profile"] });
    qc.invalidateQueries({ queryKey: ["transactions"] });

    // every action emails the user (best effort: never blocks the result)
    const p = profileRef.current;
    const email = p?.email || user?.email;
    if (email) {
      const ref = data?.reference ? `\n\nReference: ${data.reference}` : "";
      const lines: Record<Mode, [string, string]> = {
        send: ["Crypto sent", `You sent ${fmtCrypto(amount, symbol)} to ${address}.`],
        swap: ["Crypto swap complete", `You swapped ${fmtCrypto(amount, symbol)} for ${fmtCrypto(Number(data?.to_amount), toSymbol || "", 6)}.`],
        sell: ["Crypto sold", `You sold ${fmtCrypto(amount, symbol)} for ${money(Number(data?.fiat), currency)}. The money is in your main balance.`],
        buy: ["Crypto purchased", `You bought ${fmtCrypto(Number(data?.amount), symbol)} for ${money(Number(data?.fiat ?? amount), currency)} from your main balance.`],
        receive: ["", ""],
      };
      let [subject, text] = lines[action as Mode];
      if (action === "send" && data?.pending) {
        subject = "Crypto send awaiting approval";
        text = `Your send of ${fmtCrypto(amount, symbol)} to ${address} is on hold for review. We'll email you once it's approved, or return the coins to your wallet if it isn't.`;
      }
      void sendEmail({
        email,
        first_name: p?.first_name || "there",
        subject: `${subject} - Flexiq Verve`,
        message: `${text}${ref}\n\nIf this wasn't you, contact support right away.`,
      }).catch(() => {});
    }
    return data;
  };

  const ctx: Ctx = {
    rows: useMemo(() => rows, [rows]),
    locked,
    currency,
    fiatBalance: Number(profile?.balance) || 0,
    fx,
    onClose: close,
    run,
  };

  const Flow = mode === "send" ? SendFlow : mode === "receive" ? ReceiveFlow : mode === "buy" ? BuyFlow : mode === "swap" ? SwapFlow : SellFlow;

  return (
    <>
      <div className="grid grid-cols-5 gap-2.5">
        {ACTIONS.map(({ mode: m, label, icon: Icon, tint }) => (
          <button
            key={m}
            type="button"
            onClick={() => open(m)}
            disabled={rows.length === 0}
            className="group flex flex-col items-center gap-2 rounded-2xl border border-border/60 bg-card px-1 py-3.5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elev active:translate-y-0 active:scale-95 disabled:opacity-50"
          >
            <span className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br ${tint} text-white shadow-md ring-1 ring-black/5 transition-transform duration-200 group-hover:scale-105`}>
              <Icon className="h-5 w-5" strokeWidth={2.4} />
            </span>
            <span className="text-[11px] font-semibold tracking-wide sm:text-xs">{label}</span>
          </button>
        ))}
      </div>

      <Dialog open={mode !== null} onOpenChange={(o) => !o && close()}>
        <DialogContent className="max-h-[92vh] overflow-y-auto overflow-x-hidden rounded-3xl p-6 sm:max-w-md">
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Back" onClick={close} className="-ml-1 rounded-full p-1.5 text-muted-foreground hover:bg-muted sm:hidden">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <DialogTitle className="font-display text-xl font-bold">{mode ? TITLES(locked)[mode] : ""}</DialogTitle>
          </div>
          <DialogDescription className="sr-only">Crypto {mode}</DialogDescription>
          {mode && <Flow key={`${mode}-${runId}`} c={ctx} />}
        </DialogContent>
      </Dialog>
    </>
  );
};
