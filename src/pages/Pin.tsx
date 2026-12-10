import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { BrandLogo } from "@/components/BrandLogo";
import { sendEmail } from "@/lib/sendEmail";
import {
  Loader2,
  CheckCircle2,
  Check,
  Delete,
  Lock,
  Unlock as UnlockIcon,
  MessageCircleMore,
} from "lucide-react";

// Photo lives in public/login-bg.JPG (name is case-sensitive)
const BG_IMAGE = "/login-bg.JPG";
const PIN_LENGTH = 4;
// Scrambles the keypad on every unlock attempt so shoulder-surfers can't read taps by position.
// Set to false if you'd rather keep the classic 1-2-3 layout.
const SHUFFLE_KEYPAD = true;
const SUPPORT_EMAIL = "support@flexiqverve.com";

type BoxStatus = "idle" | "error" | "success";

const ORDERED = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

const shuffled = () => {
  const a = [...ORDERED];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const greetingForNow = () => {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
};

const InlineError = ({ msg }: { msg: string }) =>
  msg ? (
    <p role="alert" className="mt-2 text-center text-xs font-medium text-red-500">
      {msg}
    </p>
  ) : null;

// ─── Soft, slightly wobbly PIN boxes (no <input> → no native keyboard) ────────

const PinBoxes = ({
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
      <div className={`flex justify-center gap-3.5 ${status === "error" ? "pin-shake" : ""}`}>
        {Array.from({ length }).map((_, i) => {
          const filled = i < value.length;
          const isActive = active && !filled && i === activeIndex && status === "idle";

          const box =
            status === "error"
              ? "border-red-400 bg-red-50"
              : status === "success"
              ? "border-emerald-400 bg-emerald-50"
              : isActive
              ? "pin-breathe border-primary bg-white"
              : filled
              ? "border-transparent bg-slate-100"
              : "border-transparent bg-slate-100";

          const dot =
            status === "error" ? "bg-red-500" : status === "success" ? "bg-emerald-500" : "bg-primary";

          return (
            <span
              key={i}
              aria-hidden
              className={`flex h-[60px] w-[56px] items-center justify-center rounded-2xl border-2 shadow-[inset_0_-3px_0_rgba(15,23,42,0.06)] transition-colors duration-150 ${box}`}
            >
              {filled && (
                <span
                  key={`${i}-${value.length}`}
                  className={`pin-pop block h-3.5 w-3.5 rounded-full ${dot}`}
                />
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
};

// ─── Open keypad: big numerals straight on the white sheet, no tile chrome ────

const NumericKeypad = ({
  order,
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
  order: string[];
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

  // Fire on pointer-down so every tap registers instantly (no click delay, no lost fast taps).
  // Keyboard activation still works through click (detail === 0).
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

  const key =
    "mx-auto flex h-[68px] w-[68px] touch-manipulation select-none items-center justify-center rounded-full " +
    "transition-[background-color,transform] duration-100 active:scale-90 active:bg-primary/10 " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:pointer-events-none";
  const numeral = "font-display text-[30px] font-medium tabular-nums text-foreground disabled:text-slate-300";

  const digitKey = (d: string) => (
    <button
      key={d}
      type="button"
      disabled={disabled}
      aria-label={`Digit ${d}`}
      {...tap(() => onDigit(d))}
      className={`${key} ${numeral}`}
    >
      {d}
    </button>
  );

  return (
    <div
      className="grid grid-cols-3 gap-y-1 px-6"
      role="group"
      aria-label="PIN keypad"
      onContextMenu={(e) => e.preventDefault()}
    >
      {order.slice(0, 9).map(digitKey)}

      {/* Bottom-left: the action key, quiet until it has something to do */}
      <button
        type="button"
        disabled={!canSubmit}
        aria-label={mode === "create" ? "Set PIN" : "Unlock"}
        {...tap(onSubmit)}
        className={`${key} ${
          done
            ? "bg-emerald-500 text-white"
            : canSubmit
            ? "bg-primary text-primary-foreground shadow-lg shadow-primary/30"
            : "text-slate-300"
        }`}
      >
        {done ? (
          <CheckCircle2 className="h-7 w-7" />
        ) : busy ? (
          <Loader2 className="h-6 w-6 animate-spin" />
        ) : mode === "create" ? (
          <Check className="h-7 w-7" strokeWidth={2.5} />
        ) : canSubmit ? (
          <UnlockIcon className="h-6 w-6" strokeWidth={2.25} />
        ) : (
          <Lock className="h-6 w-6" strokeWidth={1.75} />
        )}
      </button>

      {digitKey(order[9])}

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
        className={`${key} text-slate-500`}
      >
        <Delete className="h-7 w-7" strokeWidth={1.6} />
      </button>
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
  const [firstName, setFirstName] = useState<string>(() => {
    try {
      return user ? localStorage.getItem(`pinName:${user.id}`) || "" : "";
    } catch {
      return "";
    }
  });
  const [avatarUrl, setAvatarUrl] = useState<string>(() => {
    try {
      return user ? localStorage.getItem(`pinAvatar:${user.id}`) || "" : "";
    } catch {
      return "";
    }
  });
  const [avatarFailed, setAvatarFailed] = useState(false);
  const ready = mode !== "loading";
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  // In create mode: which field the keypad writes to
  const [activeField, setActiveField] = useState<"pin" | "confirm">("pin");
  const [busy, setBusy] = useState(false);
  const [pinStatus, setPinStatus] = useState<BoxStatus>("idle");
  const [confirmStatus, setConfirmStatus] = useState<BoxStatus>("idle");
  const [order, setOrder] = useState<string[]>(() => (SHUFFLE_KEYPAD ? shuffled() : ORDERED));

  // Inline errors (shown under the boxes instead of a toast)
  const [pinError, setPinError] = useState("");
  const [confirmError, setConfirmError] = useState("");

  const submittingRef = useRef(false);
  const greeting = useMemo(greetingForNow, []);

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
      const n = localStorage.getItem(`pinName:${user.id}`);
      if (n) setFirstName(n);
      const a = localStorage.getItem(`pinAvatar:${user.id}`);
      if (a) setAvatarUrl(a);
    } catch {
      /* ignore */
    }
    if (cached === "1") setMode("enter");
    else if (cached === "0") setMode("create");

    (async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("pin,status,first_name,avatar_url")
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

      if (data?.first_name) {
        setFirstName(data.first_name);
        try {
          localStorage.setItem(`pinName:${user.id}`, data.first_name);
        } catch {
          /* ignore */
        }
      }

      const av: string = data?.avatar_url || "";
      setAvatarUrl(av);
      setAvatarFailed(false);
      try {
        if (av) localStorage.setItem(`pinAvatar:${user.id}`, av);
        else localStorage.removeItem(`pinAvatar:${user.id}`);
      } catch {
        /* ignore */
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
    if (mode === "create" && activeField === "pin" && pin.length === PIN_LENGTH && confirmPin.length === 0) {
      // Short beat so the last dot is seen before the boxes reset for step 2
      const t = window.setTimeout(() => setActiveField("confirm"), 220);
      return () => window.clearTimeout(t);
    }
  }, [pin, mode, activeField, confirmPin.length]);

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

  // Only scramble when unlocking; when creating a PIN people need a predictable layout
  const keypadOrder = mode === "enter" ? order : ORDERED;

  // "Not you? Log out" must sign the user out. If it only navigated to /login, the guards would see a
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
      if (SHUFFLE_KEYPAD) setOrder(shuffled());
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

  // Mismatch: shake, then start over from step 1 so a typo in either entry can't trap the person
  const failMismatch = () => {
    setConfirmError("PINs don't match");
    setConfirmStatus("error");
    setBusy(false);
    setTimeout(() => {
      setPin("");
      setConfirmPin("");
      setConfirmStatus("idle");
      setConfirmError("");
      setPinError("PINs didn't match. Choose your PIN again.");
      setActiveField("pin");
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
    if (pinValue !== confirmValue) return failMismatch();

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

  const initial = firstName.trim().charAt(0).toUpperCase();
  const typing = pin.length > 0 || confirmPin.length > 0;
  const displayName = firstName.trim();

  const confirming = mode === "create" && activeField === "confirm";
  const showPhoto = !!avatarUrl && !avatarFailed;

  // One set of boxes for every case; in create mode it shows step 1, then step 2
  const boxValue = confirming ? confirmPin : pin;
  const boxStatus = confirming ? confirmStatus : pinStatus;
  const boxError = confirming ? confirmError : pinError;
  const boxLabel = mode !== "create" ? "PIN" : confirming ? "Confirm PIN" : "New PIN";

  const title = !ready
    ? "\u00A0"
    : mode === "create"
    ? confirming
      ? "Confirm your PIN."
      : displayName
      ? `Welcome, ${displayName}.`
      : "Create your PIN."
    : displayName
    ? `${greeting}, ${displayName}.`
    : "Welcome back.";

  const subtitle = !ready
    ? "\u00A0"
    : mode === "create"
    ? confirming
      ? "Enter the same 4 digits once more."
      : "Choose 4 digits to secure your account."
    : "Enter your PIN to open your account.";

  return (
    <div className="page-enter relative mx-auto flex min-h-[100dvh] w-full flex-col overflow-hidden bg-navy">
      <style>{`
        @keyframes pin-pop {
          0%   { transform: scale(0.4); }
          60%  { transform: scale(1.3); }
          100% { transform: scale(1); }
        }
        @keyframes pin-shake {
          10%, 90% { transform: translateX(-2px); }
          20%, 80% { transform: translateX(3px); }
          30%, 50%, 70% { transform: translateX(-6px); }
          40%, 60% { transform: translateX(6px); }
        }
        @keyframes pin-breathe {
          0%, 100% { box-shadow: inset 0 -4px 0 rgba(15,23,42,0.07), 0 0 0 0 hsl(var(--primary) / 0.35); }
          50%      { box-shadow: inset 0 -4px 0 rgba(15,23,42,0.07), 0 0 0 7px hsl(var(--primary) / 0); }
        }
        @keyframes pin-blob {
          0%, 100% { border-radius: 58% 42% 54% 46% / 50% 56% 44% 50%; }
          50%      { border-radius: 46% 54% 44% 56% / 56% 46% 54% 44%; }
        }
        @keyframes pin-zzz {
          0%   { opacity: 0; transform: translate(0, 6px) scale(0.8); }
          25%  { opacity: 1; }
          100% { opacity: 0; transform: translate(10px, -22px) scale(1.15); }
        }
        @keyframes pin-step {
          from { opacity: 0; transform: translateX(18px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        .pin-step { animation: pin-step 0.22s ease-out both; }
        .pin-pop { animation: pin-pop 0.22s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
        .pin-shake { animation: pin-shake 0.45s cubic-bezier(0.36, 0.07, 0.19, 0.97) both; }
        .pin-breathe { animation: pin-breathe 1.4s ease-in-out infinite; }
        .pin-blob { animation: pin-blob 7s ease-in-out infinite; }
        .pin-zzz { animation: pin-zzz 2.8s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .pin-pop, .pin-shake, .pin-breathe, .pin-blob, .pin-zzz, .pin-step { animation: none; }
        }
      `}</style>

      {/* ── Hero: the brand photo under a navy wash ─────────────────────────── */}
      <div className="relative flex-1 basis-[22%] min-h-[150px]">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${BG_IMAGE})` }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(8,14,32,0.78) 0%, rgba(8,14,32,0.6) 55%, rgba(8,14,32,0.82) 100%)",
          }}
        />

        <div className="relative z-10 flex items-center justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <BrandLogo
            className="h-9 w-auto object-contain"
            style={{
              filter:
                "drop-shadow(1px 0 0 #fff) drop-shadow(-1px 0 0 #fff) drop-shadow(0 1px 0 #fff) drop-shadow(0 -1px 0 #fff)",
            }}
          />
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            aria-label="Contact support"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition active:scale-95"
          >
            <MessageCircleMore className="h-5 w-5" />
          </a>
        </div>
      </div>

      {/* ── White sheet with a flowing top edge ─────────────────────────────── */}
      <div className="relative bg-white pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <svg
          aria-hidden
          viewBox="0 0 390 40"
          preserveAspectRatio="none"
          className="absolute -top-[39px] left-0 h-[40px] w-full fill-white"
        >
          <path d="M0 40V24C0 12 10 6 26 6C84 6 118 18 204 18C292 18 330 2 366 5C381 6 390 16 390 28V40Z" />
        </svg>

        {/* Identity row: blob avatar + greeting */}
        <div className="relative flex items-start gap-5 px-6">
          <div className="relative -mt-14 shrink-0">
            {/* sleepy z's: drift away the moment the person starts typing */}
            <div
              aria-hidden
              className={`pointer-events-none absolute -top-9 left-12 font-display font-bold text-primary transition-opacity duration-200 ${
                typing || !ready ? "opacity-0" : "opacity-100"
              }`}
            >
              <span className="pin-zzz absolute left-0 top-3 text-base" style={{ animationDelay: "0s" }}>z</span>
              <span className="pin-zzz absolute left-4 top-0 text-xl" style={{ animationDelay: "0.9s" }}>z</span>
              <span className="pin-zzz absolute left-9 -top-3 text-2xl" style={{ animationDelay: "1.8s" }}>Z</span>
            </div>

            <div
              className="pin-blob flex h-[104px] w-[104px] items-center justify-center bg-white shadow-[0_18px_40px_-14px_rgba(8,14,32,0.45)]"
              style={{ borderRadius: "58% 42% 54% 46% / 50% 56% 44% 50%" }}
            >
              <div
                className={`flex items-center justify-center overflow-hidden bg-primary/10 ${
                  showPhoto ? "h-[92px] w-[92px]" : "h-[84px] w-[84px]"
                }`}
                style={{ borderRadius: "46% 54% 50% 50% / 54% 46% 54% 46%" }}
              >
                {showPhoto ? (
                  <img
                    src={avatarUrl}
                    alt={displayName ? `${displayName}'s photo` : "Profile photo"}
                    className="h-full w-full object-cover"
                    onError={() => setAvatarFailed(true)}
                  />
                ) : initial ? (
                  <span className="font-display text-4xl font-bold text-primary">{initial}</span>
                ) : (
                  <BrandLogo className="h-9 w-auto object-contain" />
                )}
              </div>
            </div>
          </div>

          <div className="min-w-0 flex-1 pt-5">
            <h1 className="font-display text-[26px] font-bold leading-[1.1] tracking-tight text-foreground [overflow-wrap:anywhere]">
              {title}
            </h1>
            <p className="mt-2 text-sm leading-snug text-muted-foreground">{subtitle}</p>
          </div>
        </div>

        {/* PIN boxes */}
        <div className="mt-7 px-6">
          {mode === "create" && (
            <div className="mb-4 flex justify-center gap-1.5" aria-label={`Step ${confirming ? 2 : 1} of 2`}>
              <span className="h-1 w-8 rounded-full bg-primary" />
              <span
                className={`h-1 w-8 rounded-full transition-colors duration-200 ${
                  confirming ? "bg-primary" : "bg-slate-200"
                }`}
              />
            </div>
          )}
          <div key={confirming ? "confirm" : "pin"} className={mode === "create" ? "pin-step" : ""}>
            <PinBoxes
              value={boxValue}
              label={boxLabel}
              status={boxStatus}
              active={ready && !locked}
            />
          </div>
          <div className="min-h-[20px]">
            <InlineError msg={boxError} />
          </div>
        </div>

        {/* Keypad */}
        <div className="mt-6 min-h-[292px]">
          {ready && (
            <NumericKeypad
              order={keypadOrder}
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

        <p className="mt-3 text-center text-sm text-muted-foreground">
          {displayName ? `Not ${displayName}? ` : "Not you? "}
          <button
            type="button"
            onClick={() => void handleCancel()}
            className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:underline"
          >
            Log out
          </button>
        </p>
      </div>
    </div>
  );
};

export default Pin;
