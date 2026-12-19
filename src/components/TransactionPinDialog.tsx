import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Delete, Loader2, X } from "lucide-react";
import { ForgotPinModal } from "@/components/PinModals";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { clearTxFails, readTxFails, registerTxFail, verifyTransactionPin } from "@/lib/transactionPin";

// Controlled dialog, same pattern as ConfirmTransferDialog / CodeGate:
//   <TransactionPinDialog open={pinOpen} onOpenChange={setPinOpen} onVerified={startTransfer}
//     amount={548226} recipient="John Doe" />
// Custom on-screen keypad (fixed 1-9, 0 layout, app theme colors/fonts), so the phone keyboard never appears.
// Label reads "You're sending {amount} to recipient."
// `amount` / `recipient` are optional: if missing, they're read from `details` (labels containing "amount" / "to", "recipient", "name").

// Desktop = wide screen with a mouse. Phones and tablets keep the bottom sheet with the keypad.
const DESKTOP_Q = "(min-width: 768px) and (pointer: fine)";
const useDesktop = () => {
  const [d, setD] = useState(() => typeof window !== "undefined" && window.matchMedia(DESKTOP_Q).matches);
  useEffect(() => {
    const m = window.matchMedia(DESKTOP_Q);
    const f = () => setD(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return d;
};

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
const CLOSE_MS = 280;

// Use the amount as-is when it already looks formatted (symbol, code, or non-digits).
// Only add a plain locale number string for bare numeric values — never force ₦.
const formatAmount = (a?: string | number) => {
  if (a === undefined || a === null || a === "") return "";
  if (typeof a === "number") return a.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const s = String(a).trim();
  if (!s) return "";
  // Already has a currency symbol, ISO code, or mixed formatting from the caller
  if (/[₦$€£¥₩₹]|\b[A-Z]{3}\b/.test(s) || /[^0-9.,\s-]/.test(s)) return s;
  // Plain numeric string — show digits only (caller should pass a formatted string for currency)
  const n = Number(s.replace(/,/g, ""));
  if (!Number.isFinite(n)) return s;
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

export const TransactionPinDialog = ({
  open,
  onOpenChange,
  onVerified,
  title = "Enter your Transaction PIN",
  amount,
  recipient,
  details,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVerified: () => void;
  title?: string;
  amount?: string | number;
  recipient?: string;
  details?: { label: string; value: string }[];
}) => {
  const { user } = useAuth();
  const desktop = useDesktop();
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [lockUntil, setLockUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [forgot, setForgot] = useState<{ email: string; name: string } | null>(null);
  // Keep the portal mounted while the close animation runs (avoids the hard jump)
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const t = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [open, mounted]);

  useEffect(() => {
    if (!open || !user) return;
    setValue(""); setErr(""); setBusy(false);
    setNow(Date.now());
    setLockUntil(readTxFails(user.id).lockUntil);
  }, [open, user]);

  useEffect(() => {
    if (lockUntil <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [lockUntil]);
  const lockLeft = Math.max(0, Math.ceil((lockUntil - now) / 1000));
  const disabled = busy || lockLeft > 0;

  const check = async (pin: string) => {
    if (!user) return;
    setBusy(true);
    const r = await verifyTransactionPin(user.id, pin);
    setBusy(false);

    if (r === "ok") {
      clearTxFails(user.id);
      onOpenChange(false);
      onVerified();
      return;
    }
    if (r === "none") {
      toast({ title: "Set a PIN first", description: "Create one in Settings → Account security." });
      onOpenChange(false);
      return;
    }
    if (r === "error") {
      setErr("Couldn't check your PIN. Try again.");
    } else {
      const f = registerTxFail(user.id);
      setNow(Date.now());
      setLockUntil(f.lockUntil);
      setErr(f.lockUntil > Date.now() ? "Too many attempts." : `Wrong PIN. ${f.remaining} ${f.remaining === 1 ? "try" : "tries"} left.`);
    }
    window.setTimeout(() => setValue(""), 450);
  };

  useEffect(() => {
    if (open && value.length === 4 && !busy && lockLeft === 0) void check(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const press = useCallback((d: string) => {
    if (disabled) return;
    setErr("");
    setValue((v) => (v.length >= 4 ? v : v + d));
  }, [disabled]);

  const back = useCallback(() => {
    if (disabled) return;
    setErr("");
    setValue((v) => v.slice(0, -1));
  }, [disabled]);

  // Desktop: allow the physical keyboard too
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") back();
      else if (e.key === "Escape" && !busy) onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, press, back, busy, onOpenChange]);

  // Desktop: pasting a 4-digit PIN works too
  useEffect(() => {
    if (!open || !desktop) return;
    const onPaste = (e: ClipboardEvent) => {
      const digits = (e.clipboardData?.getData("text") || "").replace(/\D/g, "").slice(0, 4);
      if (digits && !disabled) {
        setErr("");
        setValue(digits);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open, desktop, disabled]);

  const openForgot = async () => {
    if (!user) return;
    const { data } = await (supabase as any).from("profiles").select("first_name,email").eq("id", user.id).maybeSingle();
    onOpenChange(false);
    setForgot({ email: data?.email || user.email || "", name: data?.first_name || "" });
  };

  // Label: "You're sending {amount} to recipient."
  const find = (re: RegExp) => details?.find((d) => re.test(d.label))?.value;
  const amt = formatAmount(amount ?? find(/amount/i));
  const to = recipient ?? find(/^(to|recipient|beneficiary|name|account name)\b/i) ?? find(/recipient|beneficiary|account name/i);
  const label = amt ? `You're sending ${amt}${to ? ` to ${to}` : ""}.` : "Enter your PIN to continue.";

  const keyCls =
    "flex h-16 items-center justify-center rounded-2xl text-3xl font-semibold text-foreground transition-transform active:scale-90 active:bg-muted disabled:opacity-40";

  return (
    <>
      {mounted && typeof document !== "undefined" &&
        createPortal(
          <div className={`fixed inset-0 z-[100] flex justify-center ${desktop ? "items-center p-6" : "items-end"}`}>
            <div
              className={["absolute inset-0 bg-black/60 transition-opacity duration-280 ease-out", closing ? "opacity-0" : "opacity-100"].join(" ")}
              style={{ transitionDuration: `${CLOSE_MS}ms` }}
              onClick={() => !busy && !closing && onOpenChange(false)}
            />

            {desktop ? (
              <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className={`relative w-full max-w-[380px] rounded-3xl border border-border bg-card p-7 text-foreground shadow-2xl transition-all duration-200 ease-out ${
                  closing ? "translate-y-2 scale-95 opacity-0" : "translate-y-0 scale-100 opacity-100 animate-in fade-in zoom-in-95 duration-200"
                }`}
              >
                <button
                  type="button"
                  aria-label="Close"
                  disabled={busy || closing}
                  onClick={() => onOpenChange(false)}
                  className="absolute right-4 top-4 rounded-full p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  <X className="h-5 w-5" />
                </button>

                <div className="text-center">
                  <h2 className="font-display text-xl font-bold leading-tight">{title}</h2>
                  <p className="mt-1.5 text-sm text-muted-foreground">{label}</p>
                </div>

                <div className="mt-6 flex justify-center gap-3" aria-label="PIN" role="group">
                  {[0, 1, 2, 3].map((i) => {
                    const filled = i < value.length;
                    const active = i === value.length && !disabled;
                    return (
                      <div
                        key={i}
                        className={[
                          "flex h-14 w-14 items-center justify-center rounded-2xl border-2 bg-background transition-all duration-150",
                          err ? "border-red-500 bg-red-500/10" : active ? "border-primary ring-4 ring-primary/15" : filled ? "border-foreground/30" : "border-border",
                        ].join(" ")}
                      >
                        {filled && <span className="h-3 w-3 rounded-full bg-foreground" />}
                      </div>
                    );
                  })}
                </div>

                <p role="alert" className="mt-3 min-h-[18px] text-center text-xs font-medium text-red-500">
                  {lockLeft > 0 ? `Locked. Try again in ${lockLeft}s.` : err}
                </p>

                {/* on-screen keys (the keyboard works too) */}
                <div className="mx-auto mt-4 grid max-w-[280px] grid-cols-3 gap-2 border-t border-border pt-5">
                  {KEYS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      disabled={disabled}
                      onClick={() => press(d)}
                      className="h-12 rounded-xl bg-muted text-lg font-semibold transition hover:bg-muted-foreground/15 active:scale-95 disabled:opacity-40"
                    >
                      {d}
                    </button>
                  ))}
                  <div />
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => press("0")}
                    className="h-12 rounded-xl bg-muted text-lg font-semibold transition hover:bg-muted-foreground/15 active:scale-95 disabled:opacity-40"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    aria-label="Delete"
                    disabled={disabled}
                    onClick={back}
                    className="flex h-12 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-muted active:scale-95 disabled:opacity-40"
                  >
                    {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Delete className="h-5 w-5" />}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void openForgot()}
                  className="mx-auto mt-5 block text-sm font-medium text-primary transition hover:opacity-80 disabled:opacity-40"
                >
                  Forgot PIN?
                </button>
              </div>
            ) : (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={title}
              className={["relative w-full max-w-md bg-card px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 text-foreground transition-transform duration-280 ease-out", closing ? "translate-y-full" : "translate-y-0 animate-in slide-in-from-bottom duration-300"].join(" ")}
              style={{ transitionDuration: `${CLOSE_MS}ms`, transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)" }}
            >
              {/* wavy top edge */}
              <svg
                aria-hidden
                className="absolute inset-x-0 -top-[33px] h-[34px] w-full text-card"
                viewBox="0 0 400 34"
                preserveAspectRatio="none"
              >
                <path
                  d="M0 34 V22 C0 10 12 4 30 4 C100 4 150 14 200 14 C250 14 300 4 370 4 C388 4 400 10 400 22 V34 Z"
                  fill="currentColor"
                />
              </svg>

              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="font-display text-2xl font-bold leading-tight">{title}</h2>
                  <p className="mt-2 text-sm text-muted-foreground">{label}</p>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  disabled={busy || closing}
                  onClick={() => onOpenChange(false)}
                  className="-mr-1 rounded-full p-1.5 text-muted-foreground transition hover:text-foreground disabled:opacity-40"
                >
                  <X className="h-6 w-6" />
                </button>
              </div>

              {/* PIN boxes */}
              <div className="mt-8 flex justify-center gap-3" aria-label="PIN" role="group">
                {[0, 1, 2, 3].map((i) => {
                  const filled = i < value.length;
                  const active = i === value.length && !disabled;
                  return (
                    <div
                      key={i}
                                      className={[
                        "flex h-14 w-14 items-center justify-center rounded-xl border-2 transition-all duration-150",
                        err ? "border-red-500 bg-red-500/10" : active ? "border-primary bg-transparent" : "border-transparent bg-muted",
                      ].join(" ")}
                    >
                      {filled && <span className="h-3.5 w-3.5 rounded-full bg-foreground" />}
                    </div>
                  );
                })}
              </div>

              <p role="alert" className="mt-3 min-h-[18px] text-center text-xs font-medium text-red-500">
                {lockLeft > 0 ? `Locked. Try again in ${lockLeft}s.` : err}
              </p>

              {/* Custom keypad */}
              <div className="mx-auto mt-3 grid max-w-xs grid-cols-3 gap-y-1">
                {KEYS.map((d) => (
                  <button key={d} type="button" disabled={disabled} onClick={() => press(d)} className={keyCls}>
                    {d}
                  </button>
                ))}
                <div />
                <button type="button" disabled={disabled} onClick={() => press("0")} className={keyCls}>
                  0
                </button>
                <button type="button" aria-label="Delete" disabled={disabled} onClick={back} className={keyCls}>
                  {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <Delete className="h-7 w-7 text-muted-foreground" />}
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void openForgot()}
                className="mx-auto mt-4 block text-sm font-medium text-primary transition hover:opacity-80 disabled:opacity-40"
              >
                Forgot PIN?
              </button>
            </div>
            )}
          </div>,
          document.body,
        )}

      {user && forgot && (
        <ForgotPinModal
          open
          kind="transaction"
          onClose={() => setForgot(null)}
          userId={user.id}
          email={forgot.email}
          firstName={forgot.name}
          onDone={() => toast({ title: "Transaction PIN reset", description: "Start your transfer again." })}
        />
      )}
    </>
  );
};
