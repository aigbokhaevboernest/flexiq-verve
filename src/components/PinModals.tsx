import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Delete, KeyRound, Loader2, MailCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { sendEmail } from "@/lib/sendEmail";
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

// ─── Custom keypad (replaces the phone keyboard) ─────────────────────────────
const KEYPAD_ROWS = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"]];

const Key = ({
  children,
  label,
  onPress,
  disabled,
  subtle = false,
}: {
  children: ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  subtle?: boolean;
}) => (
  <button
    type="button"
    aria-label={label}
    disabled={disabled}
    onClick={() => {
      try { navigator.vibrate?.(8); } catch { /* ignore */ }
      onPress();
    }}
    className={`group relative flex h-16 w-full select-none items-center justify-center rounded-[22px] font-display text-[28px] font-semibold tabular-nums text-foreground transition-all duration-100 [-webkit-tap-highlight-color:transparent] active:scale-90 disabled:pointer-events-none disabled:opacity-40 ${
      subtle
        ? "bg-transparent active:bg-muted"
        : "border border-border/60 bg-gradient-to-b from-background to-muted/60 shadow-[0_6px_14px_-8px_rgba(15,23,42,0.35),inset_0_1px_0_rgba(255,255,255,0.5)] active:border-primary/50 active:from-primary/15 active:to-primary/5 active:shadow-none"
    }`}
  >
    {children}
  </button>
);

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
}) => (
  <div className="mx-auto mt-5 grid max-w-[19rem] grid-cols-3 gap-2.5" role="group" aria-label="Number keypad">
    {KEYPAD_ROWS.flat().map((d) => (
      <Key key={d} label={d} disabled={disabled} onPress={() => onDigit(d)}>{d}</Key>
    ))}
    <div aria-hidden />
    <Key label="0" disabled={disabled} onPress={() => onDigit("0")}>0</Key>
    <Key label="Delete" subtle disabled={disabled} onPress={onDelete}>
      {busy ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : <Delete className="h-7 w-7 text-muted-foreground" strokeWidth={1.7} />}
    </Key>
  </div>
);

// ─── OTP-style boxes + on-screen keypad (no <input>, so no phone keyboard) ───
export const OtpField = ({
  value,
  onChange,
  length,
  secure = false,
  error = false,
  disabled = false,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  length: number;
  secure?: boolean;
  error?: boolean;
  disabled?: boolean;
  label: string;
}) => {
  // Always read the latest value inside the key handlers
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

  return (
    <div>
      <div
        role="group"
        aria-label={label}
        className={`flex justify-center gap-2.5 ${error ? "animate-[shake_0.4s]" : ""}`}
      >
        {Array.from({ length }).map((_, i) => {
          const filled = i < value.length;
          const active = i === value.length && !disabled;
          return (
            <span
              key={i}
              className={`flex h-14 w-11 items-center justify-center rounded-2xl border-2 font-display text-xl font-semibold tabular-nums transition-all duration-150 ${
                error
                  ? "border-red-400 bg-red-500/10 text-red-500"
                  : active
                  ? "border-primary bg-background shadow-[0_0_0_4px_hsl(var(--primary)/0.12)]"
                  : filled
                  ? "border-transparent bg-primary/10 text-foreground"
                  : "border-transparent bg-muted"
              }`}
            >
              {filled ? (secure ? <span className="h-3 w-3 rounded-full bg-foreground" /> : value[i]) : ""}
            </span>
          );
        })}
      </div>
      <PinKeypad onDigit={press} onDelete={back} disabled={disabled} />
    </div>
  );
};

const Shell = ({
  icon,
  title,
  subtitle,
  onClose,
  onBack,
  step,
  steps,
  error,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  onClose: () => void;
  onBack?: () => void;
  step: number;
  steps: number;
  error?: string;
  children: ReactNode;
}) => (
  <>
    <style>{`@keyframes shake{10%,90%{transform:translateX(-2px)}20%,80%{transform:translateX(3px)}30%,50%,70%{transform:translateX(-6px)}40%,60%{transform:translateX(6px)}}`}</style>
    <div className="mb-5 flex items-center justify-between">
      {onBack ? (
        <button type="button" onClick={onBack} aria-label="Back" className="flex h-9 w-9 items-center justify-center rounded-full bg-muted active:scale-95">
          <ArrowLeft className="h-4 w-4" />
        </button>
      ) : (
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">{icon}</span>
      )}
      <div className="flex gap-1.5" aria-label={`Step ${step} of ${steps}`}>
        {Array.from({ length: steps }).map((_, i) => (
          <span key={i} className={`h-1.5 w-6 rounded-full transition-colors ${i < step ? "bg-primary" : "bg-muted"}`} />
        ))}
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full bg-muted active:scale-95">
        <X className="h-4 w-4" />
      </button>
    </div>
    <h2 className="font-display text-xl font-bold">{title}</h2>
    <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
    <div className="mt-6">{children}</div>
    <p role="alert" className="mt-3 min-h-[18px] text-center text-xs font-medium text-red-500">
      {error}
    </p>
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
    <Modal open={open} onClose={onClose}>
      <Shell icon={<KeyRound className="h-5 w-5" />} title={copy[0]} subtitle={copy[1]} onClose={onClose} onBack={back} step={idx} steps={steps} error={err}>
        {hasPin === null ? (
          <div className="flex justify-center py-4"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <OtpField
            key={step}
            label={copy[0]}
            length={PIN_LEN}
            secure
            error={!!err}
            disabled={busy || (step === "old" && tries.current >= MAX_TRIES)}
            value={step === "old" ? oldPin : step === "new" ? a : b}
            onChange={(v) => { setErr(""); step === "old" ? setOldPin(v) : step === "new" ? setA(v) : setB(v); }}
          />
        )}
      </Shell>
    </Modal>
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
  return n && d ? `${n.slice(0, 2)}${"•".repeat(Math.max(1, n.length - 2))}@${d}` : e;
};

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
  const [now, setNow] = useState(Date.now());
  const tries = useRef(0);

  useEffect(() => {
    if (!open) return;
    setStep("send"); setCode(""); setA(""); setB(""); setErr(""); setBusy(false); setResendAt(0); tries.current = 0;
  }, [open]);

  useEffect(() => {
    if (resendAt <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [resendAt]);
  const resendLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));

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
        message: `Your Flexiq Verve ${noun} reset code is: ${c}\n\nIt expires in ${CODE_TTL_MIN} minutes and works once. Never share it with anyone.\n\nDidn't ask for this? Ignore this email and contact ${SUPPORT_EMAIL}.\n\nKind Regards,\nFlexiq Verve Support Team`,
      });
      tries.current = 0;
      setCode("");
      setNow(Date.now());
      setResendAt(Date.now() + 30_000);
      setStep("code");
    } catch (e) {
      console.error("PIN code send failed:", e);
      setErr("Couldn't send the code. Check your connection and try again.");
    } finally {
      setBusy(false);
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
    code: ["Enter the code", `Sent to ${maskEmail(email)}. It expires in ${CODE_TTL_MIN} minutes.`],
    new: [`Choose a new ${noun}`, "Pick 4 digits you'll remember."],
    confirm: [`Confirm your new ${noun}`, "Enter the same 4 digits again."],
  }[step];
  const back =
    step === "code" ? () => { setErr(""); setStep("send"); } :
    step === "confirm" ? () => { setA(""); setB(""); setErr(""); setStep("new"); } : undefined;

  return (
    <Modal open={open} onClose={() => !busy && onClose()}>
      <Shell icon={<MailCheck className="h-5 w-5" />} title={copy[0]} subtitle={copy[1]} onClose={() => !busy && onClose()} onBack={back} step={idx} steps={4} error={err}>
        {step === "send" && (
          <Button className="w-full bg-gradient-primary" disabled={busy} onClick={() => void sendCode()}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send code
          </Button>
        )}
        {step === "code" && (
          <div className="space-y-4">
            <OtpField key="code" label="6-digit code" length={CODE_LEN} error={!!err} disabled={busy} value={code} onChange={(v) => { setErr(""); setCode(v); }} />
            <Button variant="ghost" className="w-full" disabled={busy || resendLeft > 0} onClick={() => void sendCode()}>
              {resendLeft > 0 ? `Send a new code in ${resendLeft}s` : "Send a new code"}
            </Button>
          </div>
        )}
        {(step === "new" || step === "confirm") && (
          <OtpField
            key={step} label={copy[0]} length={PIN_LEN} secure error={!!err} disabled={busy}
            value={step === "new" ? a : b}
            onChange={(v) => { setErr(""); step === "new" ? setA(v) : setB(v); }}
          />
        )}
      </Shell>
    </Modal>
  );
};
