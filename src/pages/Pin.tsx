import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { BrandLogo } from "@/components/BrandLogo";
import { sendEmail } from "@/lib/sendEmail";
import { Loader2, CheckCircle2, Check, Delete, Unlock as UnlockIcon } from "lucide-react";

// Photo lives in public/login-bg.JPG (name is case-sensitive)
const BG_IMAGE = "/login-bg.JPG";
const PIN_LENGTH = 4;

type BoxStatus = "idle" | "error" | "success";

const InlineError = ({ msg }: { msg: string }) =>
  msg ? (
    <p role="alert" className="mt-2 text-center text-xs text-red-500">
      {msg}
    </p>
  ) : null;

// ─── Visual PIN dots only (no <input> → no native keyboard) ───────────────────

const PinDots = ({
  value,
  length = PIN_LENGTH,
  status = "idle",
  active = false,
  label,
}: {
  value: string;
  length?: number;
  status?: BoxStatus;
  active?: boolean;
  label: string;
}) => {
  const activeIndex = Math.min(value.length, length - 1);

  return (
    <div role="group" aria-label={label}>
      <style>{`
        @keyframes pin-pop {
          0%   { transform: scale(0.5); }
          60%  { transform: scale(1.35); }
          100% { transform: scale(1.1); }
        }
        @keyframes pin-shake {
          10%, 90% { transform: translateX(-2px); }
          20%, 80% { transform: translateX(3px); }
          30%, 50%, 70% { transform: translateX(-6px); }
          40%, 60% { transform: translateX(6px); }
        }
        @keyframes pin-breathe {
          0%, 100% { box-shadow: 0 0 0 0 hsl(var(--primary) / 0.35); }
          50% { box-shadow: 0 0 0 7px hsl(var(--primary) / 0); }
        }
        .pin-pop { animation: pin-pop 0.2s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
        .pin-shake { animation: pin-shake 0.45s cubic-bezier(0.36, 0.07, 0.19, 0.97) both; }
        .pin-breathe { animation: pin-breathe 1.4s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .pin-pop, .pin-shake, .pin-breathe { animation: none; }
        }
      `}</style>

      <div className={`flex justify-center gap-5 py-1 ${status === "error" ? "pin-shake" : ""}`}>
        {Array.from({ length }).map((_, i) => {
          const filled = i < value.length;
          const isActive = active && !filled && i === activeIndex && status === "idle";

          const tone =
            status === "error"
              ? "border-red-500 bg-red-500"
              : status === "success"
              ? "border-emerald-500 bg-emerald-500"
              : filled
              ? "border-primary bg-primary"
              : isActive
              ? "pin-breathe border-primary bg-transparent"
              : "border-slate-300 bg-transparent";

          return (
            <span
              key={filled ? `${i}-${value.length}` : i}
              aria-hidden
              className={`block h-4 w-4 rounded-full border-2 transition-colors duration-150 ${
                filled ? "pin-pop" : ""
              } ${tone}`}
            />
          );
        })}
      </div>
    </div>
  );
};

// ─── Custom numeric keypad: joined glass tiles, Unlock lives in the empty slot ─

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

const NumericKeypad = ({
  onDigit,
  onBackspace,
  onClear,
  onSubmit,
  canSubmit,
  busy,
  done,
  mode,
  disabled = false,
}: {
  onDigit: (d: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onSubmit: () => void;
  canSubmit: boolean;
  busy: boolean;
  done: boolean;
  mode: "create" | "enter";
  disabled?: boolean;
}) => {
  const holdRef = useRef<number | null>(null);

  const buzz = () => {
    try {
      navigator.vibrate?.(8); // light haptic on Android; ignored on iOS
    } catch {
      /* ignore */
    }
  };

  // Fire on pointer-down so every tap registers instantly (no 300ms click delay,
  // no lost taps when typing fast). Keyboard activation still works through click.
  const tap = (fn: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      buzz();
      fn();
    },
    onClick: (e: React.MouseEvent) => {
      if (e.detail === 0) fn();
    },
  });

  const stopHold = () => {
    if (holdRef.current) window.clearTimeout(holdRef.current);
    holdRef.current = null;
  };

  const tile =
    "relative flex h-[68px] [@media(min-height:780px)]:h-[76px] touch-manipulation select-none items-center justify-center " +
    "transition-colors duration-100 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60 " +
    "disabled:pointer-events-none";
  const plain = "bg-zinc-900/80 text-white active:bg-white/20 disabled:text-white/30";

  return (
    <div
      className="overflow-hidden rounded-3xl border border-white/15 bg-white/10 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.85)] backdrop-blur-2xl"
      role="group"
      aria-label="PIN keypad"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 1px gaps show the lighter container behind as hairline dividers */}
      <div className="grid grid-cols-3 gap-px">
        {DIGITS.map((d) => (
          <button
            key={d}
            type="button"
            disabled={disabled}
            aria-label={`Digit ${d}`}
            {...tap(() => onDigit(d))}
            className={`${tile} ${plain} text-[28px] font-light tabular-nums`}
          >
            {d}
          </button>
        ))}

        {/* Bottom-left: the action key */}
        <button
          type="button"
          disabled={!canSubmit}
          aria-label={mode === "create" ? "Set PIN" : "Unlock"}
          {...tap(onSubmit)}
          className={`${tile} flex-col gap-1 ${
            done
              ? "bg-emerald-500 text-white"
              : canSubmit
              ? "bg-primary text-primary-foreground active:brightness-90"
              : "bg-zinc-900/80 text-white/30"
          }`}
        >
          {done ? (
            <CheckCircle2 className="h-6 w-6" />
          ) : busy ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : mode === "create" ? (
            <Check className="h-6 w-6" strokeWidth={2.25} />
          ) : (
            <UnlockIcon className="h-6 w-6" strokeWidth={2} />
          )}
          <span className="text-[11px] font-semibold leading-none tracking-wide">
            {done ? (mode === "create" ? "Done" : "Unlocked") : mode === "create" ? "Set PIN" : "Unlock"}
          </span>
        </button>

        <button
          type="button"
          disabled={disabled}
          aria-label="Digit 0"
          {...tap(() => onDigit("0"))}
          className={`${tile} ${plain} text-[28px] font-light tabular-nums`}
        >
          0
        </button>

        {/* Tap = delete one, hold = clear the field */}
        <button
          type="button"
          disabled={disabled}
          aria-label="Delete last digit"
          onPointerDown={(e) => {
            if (e.pointerType === "mouse" && e.button !== 0) return;
            e.preventDefault();
            buzz();
            onBackspace();
            stopHold();
            holdRef.current = window.setTimeout(() => {
              buzz();
              onClear();
            }, 500);
          }}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          onClick={(e) => {
            if (e.detail === 0) onBackspace();
          }}
          className={`${tile} ${plain} text-white/80`}
        >
          <Delete className="h-7 w-7" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
};

// ─── Page ─────────────────────────────────────────────────────────────────────

const Pin = () => {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  // Start from the cached answer when we already know the user, so the right form paints on the first frame
  const [mode, setMode] = useState<"loading" | "create" | "enter">(() => {
    try {
      const cached = user ? localStorage.getItem(`hasPinSetup:${user.id}`) : null;
      return cached === "1" ? "enter" : cached === "0" ? "create" : "loading";
    } catch {
      return "loading";
    }
  });
  const ready = mode !== "loading";
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  // In create mode: which field the keypad writes to
  const [activeField, setActiveField] = useState<"pin" | "confirm">("pin");
  const [busy, setBusy] = useState(false);
  const [pinStatus, setPinStatus] = useState<BoxStatus>("idle");
  const [confirmStatus, setConfirmStatus] = useState<BoxStatus>("idle");

  // Inline errors (shown under the boxes instead of a toast)
  const [pinError, setPinError] = useState("");
  const [confirmError, setConfirmError] = useState("");

  const submittingRef = useRef(false);

  // Clear sensitive state when leaving the page
  useEffect(() => {
    return () => {
      setPin("");
      setConfirmPin("");
    };
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate("/login", { replace: true });
      return;
    }

    let cached: string | null = null;
    try {
      cached = localStorage.getItem(`hasPinSetup:${user.id}`);
    } catch {
      /* ignore */
    }
    if (cached === "1") setMode("enter");
    else if (cached === "0") setMode("create");

    (async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("pin,status")
        .eq("id", user.id)
        .maybeSingle();

      // A failed read must NEVER be treated as "no PIN yet".
      if (error) {
        console.error("Could not load profile for PIN check:", error);
        if (!cached) {
          toast({
            title: "Could not load your account",
            description: "Please check your connection and refresh the page.",
          });
        }
        return;
      }

      if (data?.status === "blocked") {
        sessionStorage.setItem("flexiq_blocked", "1");
        sessionStorage.removeItem("flexiq_pin_ok");
        await supabase.auth.signOut();
        navigate("/login", { replace: true });
        return;
      }

      const hasPin = !!data?.pin;
      try {
        localStorage.setItem(`hasPinSetup:${user.id}`, hasPin ? "1" : "0");
      } catch {
        /* ignore */
      }
      setMode(hasPin ? "enter" : "create");
      setActiveField("pin");
    })();
  }, [user, loading, navigate]);

  // Create mode: once the first PIN is complete, switch keypad to confirm
  useEffect(() => {
    if (mode === "create" && pin.length === PIN_LENGTH && confirmPin.length === 0) {
      setActiveField("confirm");
    }
  }, [pin, mode, confirmPin.length]);

  // Auto-submit when the last digit is entered via the keypad
  useEffect(() => {
    if (!ready || busy || submittingRef.current) return;
    if (mode === "enter" && pin.length === PIN_LENGTH && pinStatus === "idle") {
      void doEnter(pin);
    }
    if (
      mode === "create" &&
      pin.length === PIN_LENGTH &&
      confirmPin.length === PIN_LENGTH &&
      confirmStatus === "idle"
    ) {
      void doCreate(pin, confirmPin);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin, confirmPin, mode, ready]);

  // The ✕ must sign the user out. If it only navigated to /login, the guards would see a
  // logged-in user without the PIN flag and send them straight back here.
  const handleCancel = async () => {
    setPin("");
    setConfirmPin("");
    sessionStorage.removeItem("flexiq_pin_ok");
    sessionStorage.removeItem("flexiq_blocked");
    try {
      await supabase.auth.signOut();
    } catch {
      /* ignore */
    }
    navigate("/login", { replace: true });
  };

  // Shake + red, then clear the boxes so the person can retype right away
  const failPin = (msg: string) => {
    setPinError(msg);
    setPinStatus("error");
    setBusy(false);
    setTimeout(() => {
      setPin("");
      setPinStatus("idle");
      setActiveField("pin");
      submittingRef.current = false;
    }, 650);
  };

  const failConfirm = (msg: string) => {
    setConfirmError(msg);
    setConfirmStatus("error");
    setBusy(false);
    setTimeout(() => {
      setConfirmPin("");
      setConfirmStatus("idle");
      setActiveField("confirm");
      submittingRef.current = false;
    }, 650);
  };

  const doCreate = async (pinValue: string, confirmValue: string) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setPinError("");
    setConfirmError("");

    if (!/^\d{4}$/.test(pinValue)) {
      submittingRef.current = false;
      return setPinError("PIN must be 4 digits");
    }
    if (pinValue !== confirmValue) return failConfirm("PINs don't match");

    setBusy(true);

    // Ask Supabase to return the updated row and verify the PIN was really saved.
    // If Row Level Security blocks the update, Supabase returns NO error but updates 0 rows.
    const { data: saved, error } = await (supabase as any)
      .from("profiles")
      .update({ pin: pinValue })
      .eq("id", user!.id)
      .select("id,pin")
      .maybeSingle();

    if (error || !saved?.pin) {
      console.error("PIN was not saved:", error ?? "no row updated (check RLS policies on profiles)");
      try {
        localStorage.setItem(`hasPinSetup:${user!.id}`, "0");
      } catch {
        /* ignore */
      }
      return failConfirm("Could not save PIN. Please try again.");
    }

    setPinStatus("success");
    setConfirmStatus("success");
    try {
      localStorage.setItem(`hasPinSetup:${user!.id}`, "1");
    } catch {
      /* ignore */
    }
    sessionStorage.setItem("flexiq_pin_ok", "1");
    toast({ title: "PIN set" });

    // Best-effort PIN confirmation email
    try {
      const { data: prof } = await (supabase as any)
        .from("profiles")
        .select("first_name,email")
        .eq("id", user!.id)
        .maybeSingle();
      const fn = prof?.first_name || "";
      const em = prof?.email || user!.email || "";
      if (em) {
        await sendEmail({
          email: em,
          first_name: fn,
          subject: "Your Account PIN Has Been Set — Flexiq Verve",
          message: `Your Flexiq Verve account PIN has been successfully created. Your account is now secured with a PIN. Do not share your PIN or login credentials with anyone for your security.\n\nIf you did not set this PIN, please contact us immediately at support@flexiqverve.com.\n\nKind Regards,\nFlexiq Verve Support Team`,
        });
      }
    } catch {}

    // Clear PIN from memory after successful save
    setPin("");
    setConfirmPin("");

    // Gate dashboard access on admin approval of the application
    const { data: appData } = await (supabase as any)
      .from("profiles")
      .select("application_status")
      .eq("id", user!.id)
      .maybeSingle();

    setBusy(false);
    navigate(appData?.application_status === "approved" ? "/dashboard" : "/pending", { replace: true });
  };

  const doEnter = async (pinValue: string) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setPinError("");

    if (!/^\d{4}$/.test(pinValue)) {
      submittingRef.current = false;
      return setPinError("Enter your 4-digit PIN");
    }

    setBusy(true);
    const { data, error } = await (supabase as any)
      .from("profiles")
      .select("pin,application_status")
      .eq("id", user!.id)
      .maybeSingle();

    if (error || !data) return failPin("Could not check your PIN. Please try again.");

    // If the account somehow has no PIN stored, send the user to "create"
    if (!data.pin) {
      setBusy(false);
      submittingRef.current = false;
      setPin("");
      try {
        localStorage.setItem(`hasPinSetup:${user!.id}`, "0");
      } catch {
        /* ignore */
      }
      setMode("create");
      setActiveField("pin");
      return;
    }

    if (data.pin !== pinValue) return failPin("Incorrect PIN");

    setPinStatus("success");
    sessionStorage.setItem("flexiq_pin_ok", "1");
    // Clear PIN from memory after successful unlock
    setPin("");
    // Brief green confirmation before moving on
    setTimeout(() => {
      setBusy(false);
      navigate(data.application_status === "approved" ? "/dashboard" : "/pending", { replace: true });
    }, 350);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (mode === "create") void doCreate(pin, confirmPin);
    else void doEnter(pin);
  };

  const locked = busy || pinStatus === "success" || confirmStatus === "success";
  const buttonDone = pinStatus === "success";

  const onDigit = (d: string) => {
    if (locked || !ready) return;
    if (mode === "enter" || activeField === "pin") {
      if (pin.length >= PIN_LENGTH) return;
      setPin((prev) => (prev + d).slice(0, PIN_LENGTH));
      if (pinError) setPinError("");
    } else {
      if (confirmPin.length >= PIN_LENGTH) return;
      setConfirmPin((prev) => (prev + d).slice(0, PIN_LENGTH));
      if (confirmError) setConfirmError("");
    }
  };

  const onBackspace = () => {
    if (locked || !ready) return;
    if (mode === "enter" || activeField === "pin") {
      setPin((prev) => prev.slice(0, -1));
      if (pinError) setPinError("");
    } else {
      if (confirmPin.length === 0 && pin.length === PIN_LENGTH) {
        setActiveField("pin");
        setPin((prev) => prev.slice(0, -1));
      } else {
        setConfirmPin((prev) => prev.slice(0, -1));
      }
      if (confirmError) setConfirmError("");
    }
  };

  const onClear = () => {
    if (locked || !ready) return;
    if (mode === "enter" || activeField === "pin") {
      setPin("");
      setPinError("");
    } else {
      setConfirmPin("");
      setConfirmError("");
    }
  };

  const canSubmit =
    ready &&
    !busy &&
    !buttonDone &&
    pin.length === PIN_LENGTH &&
    (mode !== "create" || confirmPin.length === PIN_LENGTH);

  // Physical keyboard support (desktop). Does not touch any input, so no phone keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) onDigit(e.key);
      else if (e.key === "Backspace") onBackspace();
      else if (e.key === "Enter" && !e.repeat && !(e.target instanceof HTMLButtonElement) && canSubmit) {
        handleSubmit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="page-enter relative flex min-h-screen items-center justify-center bg-navy px-4 pb-24 pt-6">
      {/* Photo + dark overlay, same as the login page */}
      <div
        className="fixed inset-0 bg-cover bg-center"
        style={{ backgroundImage: `url(${BG_IMAGE})` }}
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(8,14,32,0.72) 0%, rgba(8,14,32,0.62) 50%, rgba(8,14,32,0.82) 100%)",
        }}
      />

      <div className="relative z-10 w-full max-w-sm animate-fade-in space-y-3.5">
        <div className="mb-2 flex items-center justify-center">
          <BrandLogo
            className="h-12 w-auto object-contain sm:h-20"
            style={{
              filter:
                "drop-shadow(1.5px 0 0 #fff) drop-shadow(-1.5px 0 0 #fff) drop-shadow(0 1.5px 0 #fff) drop-shadow(0 -1.5px 0 #fff)",
            }}
          />
        </div>

        {/* ── 1. Title + PIN dots ───────────────────────────────────────────── */}
        <div className="relative rounded-3xl border border-white/10 bg-white px-6 pb-5 pt-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)]">
          <button
            type="button"
            aria-label="Close"
            onClick={() => void handleCancel()}
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            ✕
          </button>

          <div className="mb-4 text-center">
            <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
              {!ready ? "\u00A0" : mode === "create" ? "Create your PIN" : "Enter your PIN"}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {!ready
                ? "\u00A0"
                : mode === "create"
                ? "Choose 4 digits to secure your account."
                : "Enter your 4-digit PIN to continue."}
            </p>
          </div>

          <div className="space-y-4">
            <div>
              {mode === "create" && (
                <p className="mb-2 text-center text-sm font-medium text-foreground">New PIN</p>
              )}
              <PinDots
                value={pin}
                label={mode === "create" ? "New PIN" : "PIN"}
                status={pinStatus}
                active={ready && !locked && (mode === "enter" || activeField === "pin")}
              />
              <InlineError msg={pinError} />
            </div>

            {mode === "create" && (
              <div>
                <p className="mb-2 text-center text-sm font-medium text-foreground">Confirm PIN</p>
                <PinDots
                  value={confirmPin}
                  label="Confirm PIN"
                  status={confirmStatus}
                  active={ready && !locked && activeField === "confirm"}
                />
                <InlineError msg={confirmError} />
              </div>
            )}
          </div>
        </div>

        {ready && (
          <NumericKeypad
            onDigit={onDigit}
            onBackspace={onBackspace}
            onClear={onClear}
            onSubmit={() => handleSubmit()}
            canSubmit={canSubmit}
            busy={busy && !buttonDone}
            done={buttonDone}
            mode={mode === "create" ? "create" : "enter"}
            disabled={locked}
          />
        )}
      </div>
    </div>
  );
};

export default Pin;
