import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ClipboardPaste, Delete, Loader2, Mail, Timer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { sendEmail } from "@/lib/sendEmail";
import { PasteOverlay } from "@/components/PasteOverlay";
import { toast } from "@/hooks/use-toast";

const sb = supabase as any;
const SUPPORT_EMAIL = "support@flexiqverve.com";
const PIN_LEN = 4;
const CODE_LEN = 6;
const CODE_TTL_MIN = 10;
const MAX_TRIES = 5;

// ─── Modal (portal, sits above the bottom nav) ───────────────────────────────
export const Modal = ({
  open,
  onClose,
  children,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  dismissible?: boolean;
}) => {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[200] flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={dismissible ? onClose : undefined}
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            className="max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] border border-border/60 bg-card p-6 pb-[calc(env(safe-area-inset-bottom)+3.5rem)] text-card-foreground shadow-2xl sm:rounded-[28px] sm:pb-6"
            initial={{ y: 70, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 50, opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

// ─── PIN sheet: bottom sheet with a wavy top edge, same look as the transaction PIN dialog ──
const EASE_OUT = [0.22, 1, 0.36, 1] as const;
const EASE_IN = [0.4, 0, 1, 1] as const;

export const PinSheet = ({
  open,
  onClose,
  children,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  dismissible?: boolean;
}) => {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissible) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, dismissible, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="pin-sheet"
          className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 1, transition: { duration: 0.3 } }}
        >
          {/* backdrop fades in and out */}
          <motion.div
            className="absolute inset-0 bg-black/60"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.3, ease: "easeOut" } }}
            exit={{ opacity: 0, transition: { duration: 0.26, ease: "easeIn" } }}
            onClick={dismissible ? onClose : undefined}
          />
          {/* sheet slides up from the bottom and back down */}
          <motion.div
            className="relative w-full max-w-md bg-card text-card-foreground sm:max-h-[calc(100dvh-2rem)] sm:overflow-y-auto sm:rounded-[28px] sm:shadow-2xl"
            initial={{ y: "100%" }}
            animate={{ y: 0, transition: { duration: 0.42, ease: EASE_OUT } }}
            exit={{ y: "100%", transition: { duration: 0.28, ease: EASE_IN } }}
          >
            {/* wavy top edge */}
            <svg aria-hidden className="absolute inset-x-0 -top-[33px] h-[34px] w-full text-card sm:hidden" viewBox="0 0 400 34" preserveAspectRatio="none">
              <path
                d="M0 34 V22 C0 10 12 4 30 4 C100 4 150 14 200 14 C250 14 300 4 370 4 C388 4 400 10 400 22 V34 Z"
                fill="currentColor"
              />
            </svg>
            <div className="max-h-[92dvh] overflow-y-auto overscroll-contain px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

// ─── On-screen keypad (replaces the phone keyboard), same keys as the transaction PIN dialog ──
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
const keyCls =
  "flex h-16 select-none items-center justify-center rounded-2xl text-3xl font-semibold text-foreground transition-transform [-webkit-tap-highlight-color:transparent] active:scale-90 active:bg-muted disabled:opacity-40";

export const PinKeypad = ({
  onDigit,
  onDelete,
  disabled = false,
  busy = false,
}: {
  onDigit: (d: string) => void;
  onDelete: () => void;
  disabled?: boolean;
  busy?: boolean;
}) => {
  const tap = (fn: () => void) => () => {
    try { navigator.vibrate?.(8); } catch { /* ignore */ }
    fn();
  };
  return (
    <div className="mx-auto mt-3 grid max-w-xs grid-cols-3 gap-y-1" role="group" aria-label="Number keypad">
      {KEYS.map((d) => (
        <button key={d} type="button" disabled={disabled} onClick={tap(() => onDigit(d))} className={keyCls}>
          {d}
        </button>
      ))}
      <div />
      <button type="button" disabled={disabled} onClick={tap(() => onDigit("0"))} className={keyCls}>
        0
      </button>
      <button type="button" aria-label="Delete" disabled={disabled} onClick={tap(onDelete)} className={keyCls}>
        {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <Delete className="h-7 w-7 text-muted-foreground" />}
      </button>
    </div>
  );
};

// ─── PIN / code boxes + keypad (no <input>, so no phone keyboard) ────────────
export const OtpField = ({
  value,
  onChange,
  length,
  secure = false,
  error = false,
  disabled = false,
  busy = false,
  message,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  length: number;
  secure?: boolean;
  error?: boolean;
  disabled?: boolean;
  busy?: boolean;
  message?: string;
  label: string;
}) => {
  const valueRef = useRef(value);
  valueRef.current = value;

  const press = (d: string) => {
    if (disabled || valueRef.current.length >= length) return;
    onChange(valueRef.current + d);
  };
  const back = () => {
    if (disabled) return;
    onChange(valueRef.current.slice(0, -1));
  };

  // Desktop: allow the physical keyboard too (no input element involved)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, length]);

  const wide = length <= 4;
  return (
    <div>
      <div className="relative">
      <PasteOverlay length={length} disabled={disabled} onDigits={(d) => onChange(d.slice(0, length))} label={`Paste ${label}`} />
      <div
        role="group"
        aria-label={label}
        className={`flex justify-center ${wide ? "gap-3" : "gap-2"} ${error ? "animate-[shake_0.4s]" : ""}`}
      >
        {Array.from({ length }).map((_, i) => {
          const filled = i < value.length;
          const active = i === value.length && !disabled;
          return (
            <div
              key={i}
              className={`flex h-14 items-center justify-center rounded-xl border-2 font-display text-xl font-semibold tabular-nums transition-all duration-150 ${
                wide ? "w-14" : "w-11"
              } ${error ? "border-red-500 bg-red-500/10" : active ? "border-primary bg-transparent" : "border-transparent bg-muted"}`}
            >
              {filled && (secure ? <span className="h-3.5 w-3.5 rounded-full bg-foreground" /> : value[i])}
            </div>
          );
        })}
      </div>
      </div>
      <p role="alert" className="mt-3 min-h-[18px] text-center text-xs font-medium text-red-500">
        {message}
      </p>
      <PinKeypad onDigit={press} onDelete={back} disabled={disabled} busy={busy} />
    </div>
  );
};

// ─── Email code boxes backed by a real input, so the phone can autofill the emailed code ──
// (autocomplete="one-time-code": iOS shows "From Mail" above the keyboard, Android offers the code too)
export const CodeField = ({
  value,
  onChange,
  length,
  error = false,
  disabled = false,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  length: number;
  error?: boolean;
  disabled?: boolean;
  label: string;
}) => {
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => ref.current?.focus(), 350);
    return () => window.clearTimeout(t);
  }, []);
  // Pasting anywhere on the page fills the boxes too
  useEffect(() => {
    if (disabled) return;
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      const digits = (e.clipboardData?.getData("text") ?? "").replace(/\D/g, "").slice(0, length);
      if (!digits) return;
      e.preventDefault();
      onChange(digits);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [disabled, length, onChange]);
  return (
    <div className="relative" onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        name="otp"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        autoCorrect="off"
        value={value}
        disabled={disabled}
        aria-label={label}
        onPaste={(e) => {
          const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
          e.preventDefault();
          if (digits) onChange(digits);
        }}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, length))}
        onFocus={(e) => {
          setFocused(true);
          const end = e.target.value.length;
          e.target.setSelectionRange(end, end);
        }}
        onBlur={() => setFocused(false)}
        // Not opacity-0: iPhone Safari hides the Paste menu on fully transparent inputs
        className="absolute inset-0 z-10 h-full w-full cursor-text border-0 bg-transparent p-0 text-base text-transparent caret-transparent outline-none selection:bg-transparent"
        style={{ WebkitTextFillColor: "transparent" }}
      />
      <div className={`flex justify-center gap-2 ${error ? "animate-[shake_0.4s]" : ""}`}>
        {Array.from({ length }).map((_, i) => {
          const filled = i < value.length;
          const active = focused && !disabled && i === value.length;
          return (
            <div
              key={i}
              className={`relative flex h-14 w-11 items-center justify-center rounded-xl border-2 font-display text-2xl font-semibold tabular-nums transition-all duration-150 ${
                error
                  ? "border-red-500 bg-red-500/10"
                  : active
                  ? "border-primary bg-transparent shadow-[0_0_0_4px_hsl(var(--primary)/0.12)]"
                  : filled
                  ? "border-transparent bg-primary/10"
                  : "border-transparent bg-muted"
              }`}
            >
              {filled ? value[i] : active ? <span className="h-6 w-0.5 animate-pulse rounded-full bg-primary" /> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const Shell = ({
  title,
  subtitle,
  onClose,
  onBack,
  step,
  children,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  onBack?: () => void;
  step: string;
  children: ReactNode;
}) => (
  <>
    <style>{`@keyframes shake{10%,90%{transform:translateX(-2px)}20%,80%{transform:translateX(3px)}30%,50%,70%{transform:translateX(-6px)}40%,60%{transform:translateX(6px)}}`}</style>
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3">
        {onBack && (
          <button type="button" onClick={onBack} aria-label="Back" className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted transition-transform active:scale-90">
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        <motion.div
          key={step}
          className="min-w-0"
          initial={{ opacity: 0, x: 18 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.28, ease: EASE_OUT }}
        >
          <h2 className="font-display text-2xl font-bold leading-tight">{title}</h2>
          <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
        </motion.div>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 rounded-full p-1.5 text-muted-foreground transition hover:text-foreground">
        <X className="h-6 w-6" />
      </button>
    </div>
    <motion.div
      key={`body-${step}`}
      className="mt-8"
      initial={{ opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3, ease: EASE_OUT }}
    >
      {children}
    </motion.div>
  </>
);

const clearDeviceUnlockState = (uid: string) => {
  try {
    localStorage.removeItem(`pinBio:${uid}`);
    localStorage.removeItem(`pinBioAsk:${uid}`);
    localStorage.removeItem(`pinFails:${uid}`);
  } catch {
    /* ignore */
  }
};

// ─── Change PIN: old PIN → new PIN → confirm ─────────────────────────────────
export const ChangePinModal = ({
  open,
  onClose,
  userId,
  onDone,
  kind = "login",
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  onDone?: () => void;
  kind?: "login" | "transaction";
}) => {
  type S = "old" | "new" | "confirm";
  const col = kind === "transaction" ? "transaction_pin" : "pin";
  const noun = kind === "transaction" ? "transaction PIN" : "PIN";
  const [step, setStep] = useState<S>("old");
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [oldPin, setOldPin] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const tries = useRef(0);

  useEffect(() => {
    if (!open) return;
    setOldPin(""); setA(""); setB(""); setErr(""); setBusy(false); setHasPin(null); tries.current = 0;
    void (async () => {
      const { data } = await sb.from("profiles").select("pin,transaction_pin").eq("id", userId).maybeSingle();
      const has = !!(kind === "transaction" ? data?.transaction_pin || data?.pin : data?.pin);
      setHasPin(has);
      setStep(has ? "old" : "new");
    })();
  }, [open, userId]);

  const fail = (msg: string, clear: () => void) => {
    setErr(msg);
    window.setTimeout(clear, 450);
  };

  const verifyOld = async (value: string) => {
    setBusy(true);
    const { data, error } = await sb.from("profiles").select("pin,transaction_pin").eq("id", userId).maybeSingle();
    setBusy(false);
    if (error) return fail("Couldn't check your PIN. Try again.", () => setOldPin(""));
    const current = kind === "transaction" ? data?.transaction_pin || data?.pin : data?.pin;
    if (String(current) !== value) {
      tries.current += 1;
      return fail(
        tries.current >= MAX_TRIES ? "Too many attempts. Use Forgot PIN instead." : "That isn't your current PIN.",
        () => setOldPin("")
      );
    }
    setErr("");
    setStep("new");
  };

  const save = async () => {
    if (a !== b) return fail("PINs don't match. Try again.", () => { setB(""); });
    setBusy(true);
    const { error } = await sb.from("profiles").update({ [col]: a }).eq("id", userId);
    setBusy(false);
    if (error) return fail("Couldn't save your PIN. Try again.", () => setB(""));
    toast({ title: "PIN updated" });
    onDone?.();
    onClose();
  };

  useEffect(() => {
    if (!open || busy) return;
    if (step === "old" && oldPin.length === PIN_LEN && tries.current < MAX_TRIES) void verifyOld(oldPin);
    if (step === "new" && a.length === PIN_LEN) {
      const t = window.setTimeout(() => setStep("confirm"), 180);
      return () => window.clearTimeout(t);
    }
    if (step === "confirm" && b.length === PIN_LEN) void save();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oldPin, a, b, step, open]);

  const steps = hasPin ? 3 : 2;
  const idx = hasPin ? { old: 1, new: 2, confirm: 3 }[step] : { old: 1, new: 1, confirm: 2 }[step];
  const copy = {
    old: [`Enter your current ${noun}`, "Confirm it's you before choosing a new one."],
    new: [`Choose a new ${noun}`, "Pick 4 digits you'll remember."],
    confirm: [`Confirm your new ${noun}`, "Enter the same 4 digits again."],
  }[step];
  const back = step === "confirm" ? () => { setB(""); setA(""); setErr(""); setStep("new"); } : step === "new" && hasPin ? () => { setA(""); setErr(""); setStep("old"); } : undefined;

  return (
    <PinSheet open={open} onClose={onClose}>
      <Shell title={copy[0]} subtitle={copy[1]} onClose={onClose} onBack={back} step={step}>
        {hasPin === null ? (
          <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <OtpField
            key={step}
            label={copy[0]}
            length={PIN_LEN}
            secure
            error={!!err}
            message={err}
            busy={busy}
            disabled={busy || (step === "old" && tries.current >= MAX_TRIES)}
            value={step === "old" ? oldPin : step === "new" ? a : b}
            onChange={(v) => { setErr(""); step === "old" ? setOldPin(v) : step === "new" ? setA(v) : setB(v); }}
          />
        )}
      </Shell>
    </PinSheet>
  );
};

// ─── Forgot PIN: send code → enter code → new PIN → confirm ──────────────────
const makeCode = () => {
  const x = new Uint32Array(1);
  crypto.getRandomValues(x);
  return String(x[0] % 1_000_000).padStart(CODE_LEN, "0");
};
const maskEmail = (e: string) => {
  const [n, d] = e.split("@");
  return n && d ? `${n.slice(0, 2)}${"•".repeat(Math.min(4, Math.max(1, n.length - 2)))}@${d}` : e;
};

const fmtClock = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

export const ForgotPinModal = ({
  open,
  onClose,
  userId,
  email,
  firstName = "",
  onDone,
  kind = "login",
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  email: string;
  firstName?: string;
  onDone?: () => void;
  kind?: "login" | "transaction";
}) => {
  type S = "send" | "code" | "new" | "confirm";
  const col = kind === "transaction" ? "transaction_pin" : "pin";
  const noun = kind === "transaction" ? "transaction PIN" : "PIN";
  const [step, setStep] = useState<S>("send");
  const [code, setCode] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const tries = useRef(0);

  useEffect(() => {
    if (!open) return;
    setStep("send"); setCode(""); setA(""); setB(""); setErr(""); setBusy(false); setResendAt(0); setExpiresAt(0); tries.current = 0;
  }, [open]);

  // Ticks every second while the code step is open (resend and expiry countdowns)
  useEffect(() => {
    if (step !== "code") return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [step]);
  const resendLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const expiresLeft = Math.max(0, Math.ceil((expiresAt - now) / 1000));

  const sendCode = async () => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      await sb.from("pin_reset_codes").update({ used_at: new Date().toISOString() }).eq("user_id", userId).eq("purpose", kind).is("used_at", null);
      const c = makeCode();
      const { error } = await sb.from("pin_reset_codes").insert({
        user_id: userId,
        purpose: kind,
        code: c,
        expires_at: new Date(Date.now() + CODE_TTL_MIN * 60_000).toISOString(),
      });
      if (error) throw error;
      if (!email) throw new Error("No email on file");
      await sendEmail({
        email,
        first_name: firstName,
        subject: `Your ${noun === "PIN" ? "PIN" : "Transaction PIN"} Reset Code — Flexiq Verve`,
        message: `Use this code to reset your Flexiq Verve ${noun}:<div style="margin:24px 0;padding:22px 12px;background:#F1F5FB;border:2px solid #1B2A4A;border-radius:14px;text-align:center;font-family:'Courier New',monospace;font-size:44px;font-weight:800;letter-spacing:12px;color:#1B2A4A;">${c}</div>It expires in ${CODE_TTL_MIN} minutes and works once. Never share it with anyone.\n\nDidn't ask for this? Ignore this email and contact ${SUPPORT_EMAIL}.\n\nKind Regards,\nFlexiq Verve Support Team`,
      });
      tries.current = 0;
      setCode("");
      setNow(Date.now());
      setResendAt(Date.now() + 30_000);
      setExpiresAt(Date.now() + CODE_TTL_MIN * 60_000);
      setStep("code");
    } catch (e) {
      console.error("PIN code send failed:", e);
      setErr("Couldn't send the code. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const pasteCode = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const digits = text.replace(/\D/g, "").slice(0, CODE_LEN);
      if (digits.length === CODE_LEN) { setErr(""); setCode(digits); }
      else setErr(`Copy the ${CODE_LEN}-digit code from your email first.`);
    } catch {
      setErr("Couldn't read your clipboard. Touch and hold a box to paste.");
    }
  };

  const verify = async (value: string) => {
    if (tries.current >= MAX_TRIES) return setErr("Too many wrong codes. Request a new one.");
    setBusy(true);
    try {
      const { data, error } = await sb
        .from("pin_reset_codes").select("id")
        .eq("user_id", userId).eq("purpose", kind).eq("code", value).is("used_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      if (!data) {
        tries.current += 1;
        setErr(tries.current >= MAX_TRIES ? "Too many wrong codes. Request a new one." : "That code is wrong or has expired.");
        window.setTimeout(() => setCode(""), 450);
        return;
      }
      await sb.from("pin_reset_codes").update({ used_at: new Date().toISOString() }).eq("id", data.id);
      setErr("");
      setStep("new");
    } catch (e) {
      console.error("PIN code verify failed:", e);
      setErr("Couldn't check the code. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (a !== b) { setErr("PINs don't match. Try again."); window.setTimeout(() => setB(""), 450); return; }
    setBusy(true);
    const { error } = await sb.from("profiles").update({ [col]: a }).eq("id", userId);
    if (error) { setBusy(false); setErr("Couldn't save your PIN. Try again."); window.setTimeout(() => setB(""), 450); return; }
    if (kind === "login") clearDeviceUnlockState(userId);
    try {
      if (email) {
        await sendEmail({
          email, first_name: firstName,
          subject: kind === "login" ? "Your Account PIN Has Been Changed — Flexiq Verve" : "Your Transaction PIN Was Reset — Flexiq Verve",
          message: `Your Flexiq Verve ${noun} was reset on ${new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}. Your old PIN no longer works.\n\nIf this wasn't you, contact ${SUPPORT_EMAIL} immediately and change your password.\n\nKind Regards,\nFlexiq Verve Support Team`,
        });
      }
    } catch { /* best effort */ }
    setBusy(false);
    toast({ title: kind === "login" ? "PIN reset" : "Transaction PIN reset", description: "Your new PIN is active." });
    onDone?.();
    onClose();
  };

  useEffect(() => {
    if (!open || busy) return;
    if (step === "code" && code.length === CODE_LEN) void verify(code);
    if (step === "new" && a.length === PIN_LEN) {
      const t = window.setTimeout(() => setStep("confirm"), 180);
      return () => window.clearTimeout(t);
    }
    if (step === "confirm" && b.length === PIN_LEN) void save();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, a, b, step, open]);

  const idx = { send: 1, code: 2, new: 3, confirm: 4 }[step];
  const copy = {
    send: [`Reset your ${noun}`, `We'll email a ${CODE_LEN}-digit code to ${maskEmail(email) || "your email"}.`],
    code: ["Enter the code", `We sent a ${CODE_LEN}-digit code to your email.`],
    new: [`Choose a new ${noun}`, "Pick 4 digits you'll remember."],
    confirm: [`Confirm your new ${noun}`, "Enter the same 4 digits again."],
  }[step];
  const back =
    step === "code" ? () => { setErr(""); setStep("send"); } :
    step === "confirm" ? () => { setA(""); setB(""); setErr(""); setStep("new"); } : undefined;

  return (
    <PinSheet open={open} onClose={() => !busy && onClose()}>
      <Shell title={copy[0]} subtitle={copy[1]} onClose={() => !busy && onClose()} onBack={back} step={step}>
        {step === "send" && (
          <div>
            <Button className="w-full bg-gradient-primary" disabled={busy} onClick={() => void sendCode()}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send code
            </Button>
            <p role="alert" className="mt-3 min-h-[18px] text-center text-xs font-medium text-red-500">{err}</p>
          </div>
        )}
        {step === "code" && (
          <div>
            {/* where the code went */}
            <div className="flex items-center gap-3 rounded-2xl bg-muted/60 px-4 py-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Mail className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Sent to</p>
                <p className="truncate text-sm font-semibold">{maskEmail(email)}</p>
              </div>
            </div>

            <div className="mt-6">
              <CodeField key="code" label={`${CODE_LEN}-digit code`} length={CODE_LEN} error={!!err} disabled={busy} value={code} onChange={(v) => { setErr(""); setCode(v); }} />
            </div>

            <p role="alert" className="mt-3 min-h-[18px] text-center text-xs font-medium text-red-500">{err}</p>

            {/* paste + live expiry */}
            <div className="mt-2 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void pasteCode()}
                className="flex items-center gap-1.5 rounded-full bg-primary/10 px-3.5 py-2 text-sm font-medium text-primary transition active:scale-95 disabled:opacity-50"
              >
                <ClipboardPaste className="h-4 w-4" /> Paste code
              </button>
              <span className={`flex items-center gap-1.5 text-sm tabular-nums ${expiresLeft === 0 ? "font-medium text-red-500" : "text-muted-foreground"}`}>
                <Timer className="h-4 w-4" />
                <span>{expiresLeft === 0 ? "Code expired" : `Expires in ${fmtClock(expiresLeft)}`}</span>
              </span>
            </div>

            {busy ? (
              <p className="mt-5 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Checking code…
              </p>
            ) : (
              <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">
                Tap the boxes, then choose the code suggested above your keyboard. Can’t find it? Check your spam folder.
              </p>
            )}

            <div className="mt-4 border-t border-border/60 pt-4 text-center text-sm">
              <span className="text-muted-foreground">Didn’t get it? </span>
              <button
                type="button"
                disabled={busy || resendLeft > 0}
                onClick={() => void sendCode()}
                className="font-semibold text-primary transition hover:opacity-80 disabled:font-medium disabled:text-muted-foreground"
              >
                {resendLeft > 0 ? `Resend in ${resendLeft}s` : "Send a new code"}
              </button>
            </div>
          </div>
        )}
        {(step === "new" || step === "confirm") && (
          <OtpField
            key={step} label={copy[0]} length={PIN_LEN} secure error={!!err} message={err} busy={busy} disabled={busy}
            value={step === "new" ? a : b}
            onChange={(v) => { setErr(""); step === "new" ? setA(v) : setB(v); }}
          />
        )}
      </Shell>
    </PinSheet>
  );
};
