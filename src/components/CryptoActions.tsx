import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Check, CircleDollarSign, Copy, Headphones, Loader2, ShoppingCart } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CoinLogo } from "@/components/CoinLogo";
import { fmtCrypto, fmtUsd } from "@/hooks/useCrypto";

type Row = { asset: { symbol: string; name: string; network: string; price_usd: number }; balance: number; usd: number };
type Action = "send" | "receive" | "buy" | "swap" | "sell" | null;

const PROCESSING_MS = 1600; // short pause so the result never feels instant

const Processing = ({ text }: { text: string }) => (
  <div className="flex flex-col items-center gap-3 py-8 text-center">
    <Loader2 className="h-10 w-10 animate-spin text-primary" />
    <p className="text-base font-semibold">{text}</p>
    <p className="text-xs text-muted-foreground">Please wait a moment…</p>
  </div>
);

const Done = ({ title, text, onClose }: { title: string; text: string; onClose: () => void }) => (
  <div className="flex flex-col items-center gap-3 py-4 text-center">
    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-success/15 text-success"><Check className="h-7 w-7" /></span>
    <p className="text-lg font-semibold">{title}</p>
    <p className="text-sm text-muted-foreground">{text}</p>
    <p className="text-[11px] text-muted-foreground">Preview only. No funds were moved.</p>
    <Button className="mt-2 w-full" onClick={onClose}>Done</Button>
  </div>
);

/** Amount box with a Max button. */
const AmountField = ({ value, onChange, symbol, max }: { value: string; onChange: (v: string) => void; symbol: string; max: number }) => (
  <div className="space-y-1.5">
    <Label>Amount ({symbol})</Label>
    <div className="relative">
      <Input type="number" inputMode="decimal" step="any" placeholder="0.00" value={value} onChange={(e) => onChange(e.target.value)} className="h-12 pr-16" />
      <button type="button" onClick={() => onChange(String(max))} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-primary">Max</button>
    </div>
    <p className="text-xs text-muted-foreground">Available: {fmtCrypto(max, symbol)}</p>
  </div>
);

export const CryptoActions = ({ row, rows, address }: { row: Row; rows: Row[]; address: string }) => {
  const [action, setAction] = useState<Action>(null);
  const navigate = useNavigate();
  const [step, setStep] = useState<"form" | "review" | "processing" | "done">("form");
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [copied, setCopied] = useState(false);
  const [target, setTarget] = useState("");

  const sym = row.asset.symbol;
  const others = useMemo(() => rows.filter((r) => r.asset.symbol !== sym), [rows, sym]);
  const targetRow = others.find((r) => r.asset.symbol === target) ?? others[0];

  useEffect(() => {
    setStep("form"); setAmount(""); setTo("");
    setTarget(others[0]?.asset.symbol ?? "");
  }, [action]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const close = () => { clearTimeout(timer.current); setAction(null); };
  const confirm = () => {
    setStep("processing");
    timer.current = setTimeout(() => setStep("done"), PROCESSING_MS);
  };
  const amt = parseFloat(amount) || 0;
  const over = amt > row.balance;
  const usdValue = amt * row.asset.price_usd;
  const receiveAmt = targetRow && targetRow.asset.price_usd > 0 ? usdValue / targetRow.asset.price_usd : 0;

  const next = (kind: "send" | "sell" | "swap") => {
    if (!(amt > 0)) return toast.error("Enter an amount");
    if (over) return toast.error("Amount is more than your balance");
    if (kind === "send" && to.trim().length < 10) return toast.error("Enter a valid wallet address");
    setStep("review");
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { toast.error("Couldn't copy"); }
  };

  const tiles: { key: Exclude<Action, null>; label: string; icon: any }[] = [
    { key: "send", label: "Send", icon: ArrowUpRight },
    { key: "receive", label: "Receive", icon: ArrowDownLeft },
    { key: "buy", label: "Buy", icon: ShoppingCart },
    { key: "swap", label: "Swap", icon: ArrowLeftRight },
    { key: "sell", label: "Sell", icon: CircleDollarSign },
  ];

  const Row2 = ({ k, v }: { k: string; v: string }) => (
    <div className="flex justify-between gap-4 text-sm"><span className="text-muted-foreground">{k}</span><span className="break-all text-right font-medium">{v}</span></div>
  );

  return (
    <>
      <div className="grid grid-cols-5 gap-2">
        {tiles.map((t) => (
          <button key={t.key} type="button" onClick={() => setAction(t.key)}
            className="flex flex-col items-center gap-1.5 rounded-2xl bg-card py-3 text-xs font-semibold shadow-elev transition-transform active:scale-95 hover:bg-muted/60">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><t.icon className="h-5 w-5" /></span>
            {t.label}
          </button>
        ))}
      </div>

      <Dialog open={!!action} onOpenChange={(o) => !o && close()}>
        <DialogContent className="max-w-sm">
          {action === "send" && (
            <>
              <DialogHeader><DialogTitle>Send {sym}</DialogTitle></DialogHeader>
              {step === "form" && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Recipient {sym} address</Label>
                    <Input placeholder={`Paste ${row.asset.network} address`} value={to} onChange={(e) => setTo(e.target.value)} className="h-12" />
                  </div>
                  <AmountField value={amount} onChange={setAmount} symbol={sym} max={row.balance} />
                  <Button className="w-full" onClick={() => next("send")}>Continue</Button>
                </div>
              )}
              {step === "review" && (
                <div className="space-y-3">
                  <Row2 k="To" v={to} /><Row2 k="Network" v={row.asset.network} /><Row2 k="Amount" v={fmtCrypto(amt, sym)} /><Row2 k="Value" v={fmtUsd(usdValue)} />
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <Button variant="secondary" onClick={() => setStep("form")}>Back</Button>
                    <Button onClick={confirm}>Confirm send</Button>
                  </div>
                </div>
              )}
              {step === "processing" && <Processing text="Sending…" />}
              {step === "done" && <Done title="Transfer submitted" text={`${fmtCrypto(amt, sym)} is on its way.`} onClose={close} />}
            </>
          )}

          {action === "receive" && (
            <>
              <DialogHeader><DialogTitle>Receive {sym}</DialogTitle></DialogHeader>
              {address ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="rounded-2xl bg-white p-3"><QRCodeSVG value={address} size={170} /></div>
                  <p className="break-all text-center font-mono text-xs text-muted-foreground">{address}</p>
                  <Button variant="outline" onClick={copy}>{copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}{copied ? "Copied" : "Copy address"}</Button>
                  <p className="text-center text-xs text-warning">Only send {sym} on the {row.asset.network} network to this address.</p>
                </div>
              ) : (
                <p className="py-4 text-center text-sm text-muted-foreground">Your {sym} address isn't ready yet. Please contact support.</p>
              )}
            </>
          )}

          {action === "buy" && (
            <>
              <DialogHeader><DialogTitle>Buy {sym}</DialogTitle></DialogHeader>
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-2xl bg-muted/50 p-4">
                  <CoinLogo symbol={sym} className="h-10 w-10" />
                  <p className="text-sm">To buy {row.asset.name}, open your browser or crypto app and buy it from an external provider of your choice.</p>
                </div>
                <p className="text-sm text-muted-foreground">Then send it to your {sym} address on the {row.asset.network} network, and it will show here. Need help? Contact support and we'll assist you.</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={close}>Close</Button>
                  <Button onClick={() => { close(); navigate("/dashboard/support"); }}><Headphones className="mr-1.5 h-4 w-4" /> Contact support</Button>
                </div>
              </div>
            </>
          )}

          {action === "swap" && (
            <>
              <DialogHeader><DialogTitle>Swap {sym}</DialogTitle></DialogHeader>
              {step === "form" && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Swap to</Label>
                    <select value={targetRow?.asset.symbol ?? ""} onChange={(e) => setTarget(e.target.value)} className="h-12 w-full rounded-xl border border-input bg-background px-3 text-base">
                      {others.map((r) => <option key={r.asset.symbol} value={r.asset.symbol}>{r.asset.name} ({r.asset.symbol})</option>)}
                    </select>
                  </div>
                  <AmountField value={amount} onChange={setAmount} symbol={sym} max={row.balance} />
                  <p className="rounded-xl bg-muted/50 p-3 text-sm">You get ≈ <b>{targetRow ? fmtCrypto(receiveAmt, targetRow.asset.symbol, 6) : "-"}</b></p>
                  <Button className="w-full" onClick={() => next("swap")} disabled={!targetRow}>Review swap</Button>
                </div>
              )}
              {step === "review" && targetRow && (
                <div className="space-y-3">
                  <Row2 k="You pay" v={fmtCrypto(amt, sym)} /><Row2 k="You get ≈" v={fmtCrypto(receiveAmt, targetRow.asset.symbol, 6)} /><Row2 k="Value" v={fmtUsd(usdValue)} />
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <Button variant="secondary" onClick={() => setStep("form")}>Back</Button>
                    <Button onClick={confirm}>Confirm swap</Button>
                  </div>
                </div>
              )}
              {step === "processing" && <Processing text="Swapping…" />}
              {step === "done" && targetRow && <Done title="Swap complete" text={`${fmtCrypto(amt, sym)} swapped for about ${fmtCrypto(receiveAmt, targetRow.asset.symbol, 6)}.`} onClose={close} />}
            </>
          )}

          {action === "sell" && (
            <>
              <DialogHeader><DialogTitle>Sell {sym}</DialogTitle></DialogHeader>
              {step === "form" && (
                <div className="space-y-4">
                  <AmountField value={amount} onChange={setAmount} symbol={sym} max={row.balance} />
                  <p className="rounded-xl bg-muted/50 p-3 text-sm">You get ≈ <b>{fmtUsd(usdValue)}</b></p>
                  <Button className="w-full" onClick={() => next("sell")}>Review sale</Button>
                </div>
              )}
              {step === "review" && (
                <div className="space-y-3">
                  <Row2 k="You sell" v={fmtCrypto(amt, sym)} /><Row2 k="You get ≈" v={fmtUsd(usdValue)} />
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <Button variant="secondary" onClick={() => setStep("form")}>Back</Button>
                    <Button onClick={confirm}>Confirm sale</Button>
                  </div>
                </div>
              )}
              {step === "processing" && <Processing text="Selling…" />}
              {step === "done" && <Done title="Sale complete" text={`${fmtCrypto(amt, sym)} sold for about ${fmtUsd(usdValue)}.`} onClose={close} />}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default CryptoActions;
