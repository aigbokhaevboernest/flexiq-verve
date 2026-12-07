import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { BrandLogo } from "@/components/BrandLogo";
import { sendEmail } from "@/lib/sendEmail";
import { Loader2, CheckCircle2, Delete } from "lucide-react";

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
    <div className="relative" role="group" aria-label={label}>
      <style>{`
        @keyframes pin-pop {
          0%   { transform: scale(0.4); opacity: 0; }
          60%  { transform: scale(1.2); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes pin-shake {
          10%, 90% { transform: translateX(-2px); }
          20%, 80% { transform: translateX(3px); }
          30%, 50%, 70% { transform: translateX(-6px); }
          40%, 60% { transform: translateX(6px); }
        }
        @keyframes pin-caret {
          0%, 100% { opacity: 1; }
          50% { opacity: 0; }
        }
        .pin-pop { animation: pin-pop 0.22s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
        .pin-shake { animation: pin-shake 0.45s cubic-bezier(0.36, 0.07, 0.19, 0.97) both; }
        .pin-caret { animation: pin-caret 1s steps(1) infinite; }
        @media (prefers-reduced-motion: reduce) {
          .pin-pop, .pin-shake, .pin-caret { animation: none; }
        }
      `}</style>

      <div className={`flex justify-center gap-2.5 ${status === "error" ? "pin-shake" : ""}`}>
        {Array.from({ length }).map((_, i) => {
          const filled = i < value.length;
          const isActive = active && i === activeIndex && status === "idle";

          const tone =
            status === "error"
              ? "border-red-400 bg-red-50 text-red-600"
              : status === "success"
              ? "border-emerald-400 bg-emerald-50 text-emerald-600"
              : isActive
              ? "-translate-y-0.5 border-primary bg-white text-foreground ring-4 ring-primary/20"
              : filled
              ? "border-primary/40 bg-white text-foreground"
              : "border-border bg-white text-foreground";

          return (
            <div
              key={i}
              className={`relative flex h-12 w-12 items-center justify-center rounded-xl border text-2xl font-semibold shadow-[0_3px_10px_-5px_rgba(15,23,42,0.25)] transition-all duration-200 ${tone}`}
              aria-hidden
            >
              {filled && (
                <span
                  key={`${i}-${value.length}`}
                  className="pin-pop block h-3.5 w-3.5 rounded-full bg-current"
                />
              )}
              {isActive && !filled && (
                <span className="pin-caret absolute h-5 w-0.5 rounded-full bg-primary" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ─── Custom numeric keypad (standalone, frosted glass, round keys) ────────────

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"] as const;

const NumericKeypad = ({
  onDigit,
  onBackspace,
  disabled = false,
}: {
  onDigit: (d: string) => void;
  onBackspace: () => void;
  disabled?: boolean;
}) => {
  const buzz = () => {
    try {
      navigator.vibrate?.(8); // light haptic on Android; ignored on iOS
    } catch {
      /* ignore */
    }
  };

  // Round keys, smaller on short screens so everything fits without scrolling
  const size = "h-16 w-16 [@media(min-height:780px)]:h-[72px] [@media(min-height:780px)]:w-[72px]";
  const keyBase =
    `${size} touch-manipulation select-none rounded-full flex items-center justify-center ` +
    "transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 " +
    "disabled:pointer-events-none disabled:opacity-40";

  return (
    <div
      className="mx-auto w-full rounded-[32px] border border-white/15 bg-zinc-950/55 px-4 py-5 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.8)] backdrop-blur-2xl"
      role="group"
      aria-label="PIN keypad"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="mx-auto grid max-w-[280px] grid-cols-3 justify-items-center gap-x-4 gap-y-3 [@media(min-height:780px)]:gap-y-4">
        {KEYS.map((key, i) => {
          if (key === "") {
            return <div key={`empty-${i}`} className={size} aria-hidden />;
          }

          if (key === "back") {
            return (
              <button
                key="back"
                type="button"
                disabled={disabled}
                aria-label="Delete last digit"
                onClick={() => {
                  buzz();
                  onBackspace();
                }}
                className={`${keyBase} text-white/70 active:scale-90 active:bg-white/10 active:text-white`}
              >
                <Delete className="h-7 w-7" strokeWidth={1.5} />
              </button>
            );
          }

          return (
            <button
              key={key}
              type="button"
              disabled={disabled}
              aria-label={`Digit ${key}`}
              onClick={() => {
                buzz();
                onDigit(key);
              }}
              className={`${keyBase} border border-white/10 bg-white/[0.09] text-[30px] font-light tabular-nums text-white active:scale-90 active:border-white/30 active:bg-white/30`}
            >
              {key}
            </button>
          );
        })}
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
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
        <div className="relative rounded-2xl border border-white/10 bg-white p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)]">
          <button
            type="button"
            aria-label="Close"
            onClick={() => void handleCancel()}
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            ✕
          </button>

          <div className="mb-5 text-center">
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
          <>
            {/* ── 2. Keypad: standalone frosted panel ───────────────────────── */}
            <NumericKeypad onDigit={onDigit} onBackspace={onBackspace} disabled={locked} />

            {/* ── 3. Unlock button: below the keypad, on its own ────────────── */}
            <form onSubmit={handleSubmit} noValidate>
              <Button
                type="submit"
                disabled={
                  busy ||
                  !ready ||
                  buttonDone ||
                  pin.length !== PIN_LENGTH ||
                  (mode === "create" && confirmPin.length !== PIN_LENGTH)
                }
                className="h-14 w-full rounded-2xl bg-primary text-base font-semibold text-primary-foreground shadow-[0_14px_34px_-12px_rgba(0,0,0,0.7)] transition-all hover:bg-primary/90 active:scale-[0.98] disabled:opacity-60"
              >
                {buttonDone ? (
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4" />{" "}
                    {mode === "create" ? "PIN set" : "Unlocked"}
                  </span>
                ) : busy ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : mode === "create" ? (
                  "Set PIN"
                ) : (
                  "Unlock"
                )}
              </Button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};

export default Pin;
