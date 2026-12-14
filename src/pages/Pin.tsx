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
  Fingerprint,
  Unlock as UnlockIcon,
  MessageCircleMore,
  MailCheck,
} from "lucide-react";

// Photo lives in public/login-bg.JPG (name is case-sensitive)
const BG_IMAGE = "/login-bg.JPG";
const PIN_LENGTH = 4;
const CODE_LENGTH = 6;
const CODE_TTL_MIN = 10; // reset code validity
const RESEND_SECONDS = 30;
const MAX_CODE_TRIES = 5;
const MAX_ATTEMPTS = 5;
const SUPPORT_EMAIL = "support@flexiqverve.com";
const ORDERED = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
// Size of the white sheet (0.85 = the compact look)
const SHEET_ZOOM = 0.85;

type BoxStatus = "idle" | "error" | "success";
type ResetStep = null | "confirm" | "code";

// ─── Small helpers ────────────────────────────────────────────────────────────

const greetingForNow = () => {
  const h = new Date().getHours();
  if (h < 5 || h >= 22) return "Good night";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
};

// A faint colour wash over the photo that follows the time of day
const moodForNow = () => {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "rgba(255,170,90,0.16)"; // warm morning
  if (h >= 12 && h < 17) return "rgba(0,0,0,0)"; // neutral midday
  if (h >= 17 && h < 21) return "rgba(150,90,220,0.16)"; // dusk
  return "rgba(2,6,23,0.38)"; // night
};

const formatLast = (ts: number) => {
  const d = new Date(ts);
  const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const now = new Date();
  const y = new Date();
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return `Today, ${t}`;
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${t}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${t}`;
};

// Only accounts that are not yet approved wait on /pending (also after a PIN reset)
const destinationFor = (status?: string | null) => {
  if (status?.trim().toLowerCase() === "approved") return "/dashboard";
  console.warn("Sent to /pending. application_status is:", status);
  return "/pending";
};

const buzz = () => {
  try {
    navigator.vibrate?.(8); // light haptic on Android; ignored on iOS
  } catch {
    /* ignore */
  }
};

// 6-digit code from the browser's secure random generator
const makeCode = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(a[0] % 1_000_000).padStart(CODE_LENGTH, "0");
};

const maskEmail = (e: string) => {
  const [n, d] = e.split("@");
  if (!n || !d) return e;
  return `${n.slice(0, 2)}${"•".repeat(Math.max(1, n.length - 2))}@${d}`;
};

// Attempt counter + lockout (stored on this device)
type Fails = { count: number; round: number; lockUntil: number };
const failsKey = (id: string) => `pinFails:${id}`;
const readFails = (id: string): Fails => {
  try {
    const r = JSON.parse(localStorage.getItem(failsKey(id)) || "");
    return { count: +r.count || 0, round: +r.round || 0, lockUntil: +r.lockUntil || 0 };
  } catch {
    return { count: 0, round: 0, lockUntil: 0 };
  }
};
const writeFails = (id: string, f: Fails) => {
  try {
    localStorage.setItem(failsKey(id), JSON.stringify(f));
  } catch {
    /* ignore */
  }
};

// Face ID / fingerprint through the device's own authenticator (WebAuthn)
const bioKey = (id: string) => `pinBio:${id}`;
const toB64 = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromB64 = (s: string) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const bioSupported = async () => {
  try {
    return (
      !!window.PublicKeyCredential &&
      !!(await (window.PublicKeyCredential as any).isUserVerifyingPlatformAuthenticatorAvailable?.())
    );
  } catch {
    return false;
  }
};
const bioEnroll = async (userId: string, email: string, name: string) => {
  const cred: any = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "Flexiq Verve", id: window.location.hostname },
      user: {
        id: new TextEncoder().encode(userId),
        name: email || userId,
        displayName: name || email || "Account holder",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
        residentKey: "discouraged",
      },
      timeout: 60000,
    },
  } as any);
  return toB64(cred.rawId);
};
const bioVerify = async (credId: string) => {
  try {
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rpId: window.location.hostname,
        allowCredentials: [{ type: "public-key", id: fromB64(credId), transports: ["internal"] }],
        userVerification: "required",
        timeout: 60000,
      },
    } as any);
    return !!res;
  } catch {
    return false;
  }
};

const InlineError = ({ msg }: { msg: string }) =>
  msg ? (
    <p role="alert" className="mt-2 text-center text-xs font-medium text-red-500">
      {msg}
    </p>
  ) : null;

const BottomSheet = ({ children, onClose }: { children: React.ReactNode; onClose: () => void }) => (
  <div
    className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-[2px]"
    role="dialog"
    aria-modal="true"
    onClick={onClose}
  >
    <div
      className="pin-sheet w-full max-w-sm rounded-t-[28px] bg-white px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  </div>
);

// ─── PIN boxes (no <input> → no native keyboard) ──────────────────────────────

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
              ? "pin-breathe pa-border bg-white"
              : "border-transparent bg-slate-100";

          const dot = status === "error" ? "bg-red-500" : status === "success" ? "bg-emerald-500" : "pa-bg";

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

// ─── Keypad ───────────────────────────────────────────────────────────────────

// One key: fires on pointer-down (instant), ripples from the tap point, optional hold action
const Key = ({
  children,
  label,
  onPress,
  onHold,
  disabled,
  className = "",
}: {
  children: React.ReactNode;
  label: string;
  onPress: () => void;
  onHold?: () => void;
  disabled?: boolean;
  className?: string;
}) => {
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const idRef = useRef(0);
  const holdRef = useRef<number | null>(null);

  const stopHold = () => {
    if (holdRef.current) window.clearTimeout(holdRef.current);
    holdRef.current = null;
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={label}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        buzz();
        const r = e.currentTarget.getBoundingClientRect();
        const id = ++idRef.current;
        setRipples((p) => [...p, { id, x: e.clientX - r.left, y: e.clientY - r.top }]);
        window.setTimeout(() => setRipples((p) => p.filter((x) => x.id !== id)), 520);
        onPress();
        if (onHold) {
          stopHold();
          holdRef.current = window.setTimeout(() => {
            buzz();
            onHold();
          }, 500);
        }
      }}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      onClick={(e) => {
        if (e.detail === 0) onPress();
      }}
      className={`relative mx-auto flex h-[68px] w-[68px] touch-manipulation select-none items-center justify-center overflow-hidden rounded-full bg-transparent transition-transform duration-100 active:scale-95 disabled:pointer-events-none ${className}`}
    >
      {ripples.map((r) => (
        <span
          key={r.id}
          aria-hidden
          className="pin-ripple pa-ripple pointer-events-none absolute h-20 w-20 rounded-full"
          style={{ left: r.x - 40, top: r.y - 40 }}
        />
      ))}
      <span className="relative flex items-center justify-center">{children}</span>
    </button>
  );
};

const numeral = "font-display text-[30px] font-medium tabular-nums text-slate-900 disabled:text-slate-300";

const NumericKeypad = ({
  onDigit,
  onBackspace,
  onClear,
  onSubmit,
  onBio,
  bioReady,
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
  onBio: () => void;
  bioReady: boolean;
  canSubmit: boolean;
  busy: boolean;
  done: boolean;
  mode: "create" | "enter";
  disabled?: boolean;
}) => {
  const digit = (d: string) => (
    <Key key={d} label={`Digit ${d}`} disabled={disabled} onPress={() => onDigit(d)} className={numeral}>
      {d}
    </Key>
  );

  const showBio = mode === "enter" && bioReady && !canSubmit && !done && !busy;
  const actionEnabled = !disabled && (canSubmit || showBio);

  return (
    <div
      className="pin-keys grid grid-cols-3 gap-y-1 px-6"
      role="group"
      aria-label="PIN keypad"
      onContextMenu={(e) => e.preventDefault()}
    >
      {ORDERED.slice(0, 9).map(digit)}

      {/* Bottom-left: biometric, or the submit key once it has something to do */}
      <Key
        label={showBio ? "Unlock with biometrics" : mode === "create" ? "Set PIN" : "Unlock"}
        disabled={!actionEnabled && !done}
        onPress={() => (showBio ? onBio() : onSubmit())}
        className={
          done
            ? "bg-emerald-500 text-white"
            : canSubmit
            ? "pa-bg pa-glow text-white"
            : showBio
            ? "pa-text"
            : "text-slate-300"
        }
      >
        {done ? (
          <CheckCircle2 className="h-7 w-7" />
        ) : busy ? (
          <Loader2 className="h-6 w-6 animate-spin" />
        ) : mode === "create" ? (
          <Check className="h-7 w-7" strokeWidth={2.5} />
        ) : canSubmit ? (
          <UnlockIcon className="h-6 w-6" strokeWidth={2.25} />
        ) : showBio ? (
          <Fingerprint className="h-8 w-8" strokeWidth={1.6} />
        ) : (
          <Lock className="h-6 w-6" strokeWidth={1.75} />
        )}
      </Key>

      {digit("0")}

      {/* Tap = delete one, hold = clear the field */}
      <Key
        label="Delete last digit"
        disabled={disabled}
        onPress={onBackspace}
        onHold={onClear}
        className="text-slate-500"
      >
        <Delete className="h-7 w-7" strokeWidth={1.6} />
      </Key>
    </div>
  );
};

// ─── Page ─────────────────────────────────────────────────────────────────────

const RING_R = 56;
const RING_C = 2 * Math.PI * RING_R;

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
  const read = (k: string) => {
    try {
      return user ? localStorage.getItem(`${k}:${user.id}`) || "" : "";
    } catch {
      return "";
    }
  };
  const [firstName, setFirstName] = useState<string>(() => read("pinName"));
  const [avatarUrl, setAvatarUrl] = useState<string>(() => read("pinAvatar"));
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [lastUnlock, setLastUnlock] = useState<number>(() => Number(read("pinLast")) || 0);
  const ready = mode !== "loading";
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  // In create mode: which step the boxes are on
  const [activeField, setActiveField] = useState<"pin" | "confirm">("pin");
  const [busy, setBusy] = useState(false);
  const [pinStatus, setPinStatus] = useState<BoxStatus>("idle");
  const [confirmStatus, setConfirmStatus] = useState<BoxStatus>("idle");
  const [leaving, setLeaving] = useState(false);

  // Inline errors (shown under the boxes instead of a toast)
  const [pinError, setPinError] = useState("");
  const [confirmError, setConfirmError] = useState("");

  // Lockout
  const [lockUntil, setLockUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // Biometrics + sheets
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioEnrolled, setBioEnrolled] = useState(() => !!read("pinBio"));
  const [offer, setOffer] = useState<string | null>(null);
  const [offerBusy, setOfferBusy] = useState(false);

  // Forgot-PIN flow: confirm → email code → (verified) create a new PIN
  const [resetStep, setResetStep] = useState<ResetStep>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [resendAt, setResendAt] = useState(0);
  const codeTriesRef = useRef(0);
  // True once the emailed code has been checked; stops the page falling back to "enter" mode
  const resetVerifiedRef = useRef(false);
  const [resetVerified, setResetVerified] = useState(false);

  const submittingRef = useRef(false);
  const greeting = useMemo(greetingForNow, []);
  const mood = useMemo(moodForNow, []);
  // Sleepy z's only from midnight to 5 a.m. (device time)
  const sleepy = useMemo(() => new Date().getHours() < 5, []);

  const lockedOut = lockUntil > now;
  const secondsLeft = Math.max(0, Math.ceil((lockUntil - now) / 1000));
  const resendLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const bioReady = bioAvailable && bioEnrolled;

  // Clear sensitive state when leaving the page
  useEffect(() => {
    return () => {
      setPin("");
      setConfirmPin("");
    };
  }, []);

  useEffect(() => {
    void bioSupported().then(setBioAvailable);
  }, []);

  // Tick while locked or while the resend timer runs
  const tickUntil = Math.max(lockUntil, resendAt);
  useEffect(() => {
    if (tickUntil <= Date.now()) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= tickUntil) window.clearInterval(id);
    }, 500);
    return () => window.clearInterval(id);
  }, [tickUntil]);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      // Double-check the session before sending the person to login
      let cancelled = false;
      void supabase.auth.getSession().then(({ data, error }) => {
        if (cancelled || data.session) return;
        if (error?.name === "AuthRetryableFetchError") {
          toast({ title: "Connection problem", description: "Check your internet and refresh." });
          return;
        }
        navigate("/login", { replace: true });
      });
      return () => {
        cancelled = true;
      };
    }

    let cached: string | null = null;
    try {
      cached = localStorage.getItem(`hasPinSetup:${user.id}`);
      const n = localStorage.getItem(`pinName:${user.id}`);
      if (n) setFirstName(n);
      const a = localStorage.getItem(`pinAvatar:${user.id}`);
      if (a) setAvatarUrl(a);
      const l = Number(localStorage.getItem(`pinLast:${user.id}`));
      if (l) setLastUnlock(l);
      if (!resetVerifiedRef.current) setBioEnrolled(!!localStorage.getItem(bioKey(user.id)));
    } catch {
      /* ignore */
    }
    const f = readFails(user.id);
    setNow(Date.now());
    if (!resetVerifiedRef.current) setLockUntil(f.lockUntil);
    if (!resetVerifiedRef.current) {
      if (cached === "1") setMode("enter");
      else if (cached === "0") setMode("create");
    }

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

      // Mid-reset: the person already proved they own the email, keep them on "create"
      if (resetVerifiedRef.current) return;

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

  // Create mode: step 1 complete → move to the confirm step
  useEffect(() => {
    if (
      mode === "create" &&
      activeField === "pin" &&
      pin.length === PIN_LENGTH &&
      confirmPin.length === 0 &&
      pinStatus === "idle"
    ) {
      // Short beat so the last dot is seen before the boxes reset for step 2
      const t = window.setTimeout(() => setActiveField("confirm"), 220);
      return () => window.clearTimeout(t);
    }
  }, [pin, mode, activeField, confirmPin.length, pinStatus]);

  // Auto-submit when the last digit is entered via the keypad
  useEffect(() => {
    if (!ready || busy || submittingRef.current || lockedOut) return;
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

  // ── Forgot PIN: email a 6-digit code ──────────────────────────────────────

  const openReset = () => {
    setCodeInput("");
    setCodeError("");
    setResetStep("confirm");
  };

  const closeReset = () => {
    if (resetBusy) return;
    setResetStep(null);
    setCodeInput("");
    setCodeError("");
  };

  // Makes a code, saves it in public.pin_reset_codes, then emails it
  const sendResetCode = async () => {
    if (!user || resetBusy) return;
    setResetBusy(true);
    setCodeError("");
    try {
      const uid = user.id;

      // Older unused codes stop working as soon as a new one is requested
      await (supabase as any)
        .from("pin_reset_codes")
        .update({ used_at: new Date().toISOString() })
        .eq("user_id", uid)
        .is("used_at", null);

      const code = makeCode();
      const expiresAt = new Date(Date.now() + CODE_TTL_MIN * 60 * 1000).toISOString();
      const { error: insErr } = await (supabase as any)
        .from("pin_reset_codes")
        .insert({ user_id: uid, code, expires_at: expiresAt });
      if (insErr) throw insErr;

      const { data: prof } = await (supabase as any)
        .from("profiles")
        .select("first_name,email")
        .eq("id", uid)
        .maybeSingle();
      const em: string = prof?.email || user.email || "";
      if (!em) throw new Error("No email on file");

      await sendEmail({
        email: em,
        first_name: prof?.first_name || firstName || "",
        subject: "Your PIN Reset Code — Flexiq Verve",
        message: `Your Flexiq Verve PIN reset code is: ${code}\n\nThis code expires in ${CODE_TTL_MIN} minutes and can be used once. Do not share it with anyone.\n\nIf you did not ask to reset your PIN, ignore this email and contact us at ${SUPPORT_EMAIL}.\n\nKind Regards,\nFlexiq Verve Support Team`,
      });

      codeTriesRef.current = 0;
      setSentTo(maskEmail(em));
      setCodeInput("");
      setNow(Date.now());
      setResendAt(Date.now() + RESEND_SECONDS * 1000);
      setResetStep("code");
    } catch (e) {
      console.error("Could not send PIN reset code:", e);
      setCodeError("Couldn't send the code. Check your connection and try again.");
    } finally {
      setResetBusy(false);
    }
  };

  // Checks the code against the table; on success the page switches to "create new PIN"
  const verifyResetCode = async () => {
    if (!user || resetBusy || codeInput.length !== CODE_LENGTH) return;
    if (codeTriesRef.current >= MAX_CODE_TRIES) {
      setCodeError("Too many wrong codes. Request a new code.");
      return;
    }
    setResetBusy(true);
    setCodeError("");
    try {
      const uid = user.id;
      const { data, error } = await (supabase as any)
        .from("pin_reset_codes")
        .select("id")
        .eq("user_id", uid)
        .eq("code", codeInput)
        .is("used_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;

      if (!data) {
        codeTriesRef.current += 1;
        setCodeInput("");
        setCodeError(
          codeTriesRef.current >= MAX_CODE_TRIES
            ? "Too many wrong codes. Request a new code."
            : "That code is wrong or has expired."
        );
        return;
      }

      const { error: useErr } = await (supabase as any)
        .from("pin_reset_codes")
        .update({ used_at: new Date().toISOString() })
        .eq("id", data.id);
      if (useErr) throw useErr;

      // Old PIN, fingerprint setup and lockout no longer apply
      try {
        localStorage.removeItem(bioKey(uid));
        localStorage.removeItem(`pinBioAsk:${uid}`);
      } catch {
        /* ignore */
      }
      writeFails(uid, { count: 0, round: 0, lockUntil: 0 });
      setLockUntil(0);
      setBioEnrolled(false);

      resetVerifiedRef.current = true;
      setResetVerified(true);
      setPin("");
      setConfirmPin("");
      setPinError("");
      setConfirmError("");
      setPinStatus("idle");
      setConfirmStatus("idle");
      setActiveField("pin");
      submittingRef.current = false;
      setMode("create");
      setResetStep(null);
      toast({ title: "Email verified", description: "Choose a new PIN." });
    } catch (e) {
      console.error("Could not verify PIN reset code:", e);
      setCodeError("Couldn't check the code. Please try again.");
    } finally {
      setResetBusy(false);
    }
  };

  // Slide the sheet away, then go
  const leaveTo = (path: string) => {
    setLeaving(true);
    window.setTimeout(() => {
      setBusy(false);
      navigate(path, { replace: true });
    }, 380);
  };

  const askedAboutBio = () => {
    try {
      return localStorage.getItem(`pinBioAsk:${user!.id}`) === "1";
    } catch {
      return false;
    }
  };

  const goTo = (path: string, canOffer: boolean) => {
    if (canOffer && bioAvailable && !bioEnrolled && !askedAboutBio()) {
      setOffer(path);
      return;
    }
    leaveTo(path);
  };

  const enableBio = async () => {
    const uid = user!.id;
    const path = offer!;
    setOfferBusy(true);
    try {
      const id = await bioEnroll(uid, user!.email || "", firstName);
      localStorage.setItem(bioKey(uid), id);
      setBioEnrolled(true);
      toast({ title: "Biometric unlock is on" });
    } catch {
      toast({ title: "Couldn't turn on biometric unlock", description: "You can keep using your PIN." });
    } finally {
      try {
        localStorage.setItem(`pinBioAsk:${uid}`, "1");
      } catch {
        /* ignore */
      }
      setOfferBusy(false);
      setOffer(null);
      leaveTo(path);
    }
  };

  const skipBio = () => {
    const path = offer!;
    try {
      localStorage.setItem(`pinBioAsk:${user!.id}`, "1");
    } catch {
      /* ignore */
    }
    setOffer(null);
    leaveTo(path);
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

  // Counts a wrong PIN and locks the keypad for a while after too many
  const registerFail = () => {
    const uid = user!.id;
    const f = readFails(uid);
    let { count, round, lockUntil: lu } = f;
    count += 1;
    if (count >= MAX_ATTEMPTS) {
      round += 1;
      const secs = Math.min(30 * 2 ** (round - 1), 600);
      lu = Date.now() + secs * 1000;
      count = 0;
    }
    writeFails(uid, { count, round, lockUntil: lu });
    setNow(Date.now());
    setLockUntil(lu);
    return { remaining: MAX_ATTEMPTS - count, locked: lu > Date.now() };
  };

  const markUnlocked = () => {
    sessionStorage.setItem("flexiq_pin_ok", "1");
    try {
      writeFails(user!.id, { count: 0, round: 0, lockUntil: 0 });
      localStorage.setItem(`pinLast:${user!.id}`, String(Date.now()));
    } catch {
      /* ignore */
    }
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
      .select("id,pin,application_status")
      .maybeSingle();

    if (error || !saved?.pin) {
      console.error("PIN was not saved:", error ?? "no row updated (check RLS policies on profiles)");
      // Keep the cache honest only for a first PIN; during a reset the old PIN still exists
      if (!resetVerifiedRef.current) {
        try {
          localStorage.setItem(`hasPinSetup:${user!.id}`, "0");
        } catch {
          /* ignore */
        }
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
    // A reset, not a first PIN? Check BEFORE markUnlocked() records this unlock
    let isReset = resetVerifiedRef.current;
    try {
      if (localStorage.getItem(`pinLast:${user!.id}`)) isReset = true;
    } catch {
      /* ignore */
    }
    resetVerifiedRef.current = false;
    setResetVerified(false);
    markUnlocked();
    toast({ title: isReset ? "PIN changed" : "PIN set" });

    // Best-effort email: "PIN changed" after a reset, "PIN set" for the first PIN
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
          subject: isReset
            ? "Your Account PIN Has Been Changed — Flexiq Verve"
            : "Your Account PIN Has Been Set — Flexiq Verve",
          message: isReset
            ? `Your Flexiq Verve account PIN was successfully reset on ${new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}. Please use your new PIN the next time you unlock your account. Your old PIN no longer works.\n\nIf you did not make this change, please contact us immediately at ${SUPPORT_EMAIL} and change your account password.\n\nKind Regards,\nFlexiq Verve Support Team`
            : `Your Flexiq Verve account PIN has been successfully created. Your account is now secured with a PIN. Do not share your PIN or login credentials with anyone for your security.\n\nIf you did not set this PIN, please contact us immediately at ${SUPPORT_EMAIL}.\n\nKind Regards,\nFlexiq Verve Support Team`,
        });
      }
    } catch {
      /* ignore */
    }

    // Approval status came back with the saved PIN, so no second request can fail here
    // First PIN follows the approval status; a reset goes straight to the dashboard
    const dest = isReset ? "/dashboard" : destinationFor(saved.application_status);
    window.setTimeout(() => goTo(dest, true), 450);
  };

  const doEnter = async (pinValue: string) => {
    if (submittingRef.current) return;
    if (readFails(user!.id).lockUntil > Date.now()) return;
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

    if (data.pin !== pinValue) {
      const r = registerFail();
      return failPin(
        r.locked
          ? "Too many attempts."
          : `Incorrect PIN. ${r.remaining} ${r.remaining === 1 ? "attempt" : "attempts"} left.`
      );
    }

    setPinStatus("success");
    markUnlocked();
    const dest = destinationFor(data.application_status);
    // Brief green confirmation before moving on
    window.setTimeout(() => goTo(dest, true), 450);
  };

  const onBio = async () => {
    if (!bioReady || submittingRef.current || busy || lockedOut) return;
    const credId = (() => {
      try {
        return localStorage.getItem(bioKey(user!.id));
      } catch {
        return null;
      }
    })();
    if (!credId) return;

    submittingRef.current = true;
    const ok = await bioVerify(credId);
    if (!ok) {
      submittingRef.current = false;
      return;
    }

    setBusy(true);
    const { data, error } = await (supabase as any)
      .from("profiles")
      .select("pin,application_status")
      .eq("id", user!.id)
      .maybeSingle();
    if (error || !data) {
      setBusy(false);
      submittingRef.current = false;
      toast({ title: "Could not check your account", description: "Please try again." });
      return;
    }

    setPin("••••");
    setPinStatus("success");
    markUnlocked();
    const dest = destinationFor(data.application_status);
    window.setTimeout(() => goTo(dest, false), 450);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (mode === "create") void doCreate(pin, confirmPin);
    else void doEnter(pin);
  };

  const buttonDone = pinStatus === "success";
  const locked =
    busy || buttonDone || confirmStatus === "success" || lockedOut || !!offer || leaving || resetStep !== null;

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
    !lockedOut &&
    pin.length === PIN_LENGTH &&
    (mode !== "create" || confirmPin.length === PIN_LENGTH);

  // Physical keyboard support (desktop). Does not touch any input, so no phone keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (resetStep !== null) return; // the reset sheet has its own input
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
  const lockMsg = `Too many attempts. Try again in ${Math.floor(secondsLeft / 60)}:${String(
    secondsLeft % 60
  ).padStart(2, "0")}.`;
  const boxError = lockedOut ? lockMsg : confirming ? confirmError : pinError;
  const boxLabel = mode !== "create" ? "PIN" : confirming ? "Confirm PIN" : "New PIN";

  // Ring around the avatar: fills as digits go in (across both steps when creating)
  const ringStatus: BoxStatus = lockedOut ? "error" : boxStatus;
  const ringFraction =
    ringStatus === "success"
      ? 1
      : mode === "create"
      ? (pin.length + confirmPin.length) / (PIN_LENGTH * 2)
      : pin.length / PIN_LENGTH;
  const ringColor = ringStatus === "error" ? "#ef4444" : ringStatus === "success" ? "#10b981" : "var(--pa)";

  const title = !ready
    ? "\u00A0"
    : mode === "create"
    ? confirming
      ? "Confirm your PIN."
      : resetVerified
      ? "Choose a new PIN."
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
      : resetVerified
      ? "Email verified. Pick 4 digits to replace your old PIN."
      : "Choose 4 digits to secure your account."
    : "Enter your PIN to open your account.";

  return (
    <div className="pin-root relative mx-auto flex min-h-[100dvh] w-full flex-col overflow-hidden">
      <style>{`
        /* Self-contained colours: this page no longer depends on the app theme tokens
           (--primary, --foreground, bg-navy ...), so a theme change can't turn it grey.
           Change --pa / --pa-rgb to match your brand colour. */
        .pin-root {
          --pa: #2563eb;
          --pa-rgb: 37, 99, 235;
          color-scheme: light;
          background-color: #0b1226;
          color: #0f172a;
        }
        .pa-bg { background-color: var(--pa); }
        .pa-text { color: var(--pa); }
        .pa-border { border-color: var(--pa); }
        .pa-soft { background-color: rgba(var(--pa-rgb), 0.1); }
        .pa-ripple { background-color: rgba(var(--pa-rgb), 0.25); }
        .pa-glow { box-shadow: 0 10px 15px -3px rgba(var(--pa-rgb), 0.3), 0 4px 6px -4px rgba(var(--pa-rgb), 0.3); }
        .pin-root button:focus-visible,
        .pin-root input:focus-visible { outline: 2px solid rgba(var(--pa-rgb), 0.5); outline-offset: 2px; }

        @keyframes pin-pop { 0% { transform: scale(0.4); } 60% { transform: scale(1.3); } 100% { transform: scale(1); } }
        @keyframes pin-shake {
          10%, 90% { transform: translateX(-2px); }
          20%, 80% { transform: translateX(3px); }
          30%, 50%, 70% { transform: translateX(-6px); }
          40%, 60% { transform: translateX(6px); }
        }
        @keyframes pin-breathe {
          0%, 100% { box-shadow: inset 0 -3px 0 rgba(15,23,42,0.06), 0 0 0 0 rgba(var(--pa-rgb), 0.35); }
          50%      { box-shadow: inset 0 -3px 0 rgba(15,23,42,0.06), 0 0 0 7px rgba(var(--pa-rgb), 0); }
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
        @keyframes pin-step { from { opacity: 0; transform: translateX(18px); } to { opacity: 1; transform: translateX(0); } }
        @keyframes pin-ripple { from { transform: scale(0); opacity: 0.55; } to { transform: scale(2.2); opacity: 0; } }
        @keyframes pin-sheet { from { transform: translateY(100%); } to { transform: translateY(0); } }

        /* ── Open animation ── */
        @keyframes pin-open-hero { from { opacity: 0; transform: scale(1.1); } to { opacity: 1; transform: scale(1); } }
        @keyframes pin-open-sheet { from { opacity: 0; transform: translateY(70px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes pin-open-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes pin-open-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes pin-open-avatar {
          0%   { opacity: 0; transform: scale(0.55); }
          70%  { opacity: 1; transform: scale(1.06); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes pin-open-key { from { opacity: 0; transform: translateY(12px) scale(0.85); } to { opacity: 1; transform: translateY(0) scale(1); } }

        .pin-pop { animation: pin-pop 0.22s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
        .pin-shake { animation: pin-shake 0.45s cubic-bezier(0.36, 0.07, 0.19, 0.97) both; }
        .pin-breathe { animation: pin-breathe 1.4s ease-in-out infinite; }
        .pin-blob { animation: pin-blob 7s ease-in-out infinite; }
        .pin-zzz { animation: pin-zzz 2.8s ease-in-out infinite; }
        .pin-step { animation: pin-step 0.22s ease-out both; }
        .pin-ripple { animation: pin-ripple 0.5s ease-out both; }
        .pin-sheet { animation: pin-sheet 0.28s cubic-bezier(0.22, 1, 0.36, 1) both; }

        .pin-open-hero { animation: pin-open-hero 0.9s cubic-bezier(0.22, 1, 0.36, 1) backwards; }
        .pin-open-sheet { animation: pin-open-sheet 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.08s backwards; }
        .pin-open-rise { animation: pin-open-rise 0.5s cubic-bezier(0.22, 1, 0.36, 1) backwards; }
        .pin-open-fade { animation: pin-open-fade 0.5s ease-out backwards; }
        .pin-open-avatar { animation: pin-open-avatar 0.6s cubic-bezier(0.34, 1.4, 0.64, 1) 0.3s backwards; }
        .pin-keys > * { animation: pin-open-key 0.4s cubic-bezier(0.22, 1, 0.36, 1) backwards; }
        .pin-keys > *:nth-child(1)  { animation-delay: 0.55s; }
        .pin-keys > *:nth-child(2)  { animation-delay: 0.59s; }
        .pin-keys > *:nth-child(3)  { animation-delay: 0.63s; }
        .pin-keys > *:nth-child(4)  { animation-delay: 0.67s; }
        .pin-keys > *:nth-child(5)  { animation-delay: 0.71s; }
        .pin-keys > *:nth-child(6)  { animation-delay: 0.75s; }
        .pin-keys > *:nth-child(7)  { animation-delay: 0.79s; }
        .pin-keys > *:nth-child(8)  { animation-delay: 0.83s; }
        .pin-keys > *:nth-child(9)  { animation-delay: 0.87s; }
        .pin-keys > *:nth-child(10) { animation-delay: 0.91s; }
        .pin-keys > *:nth-child(11) { animation-delay: 0.95s; }
        .pin-keys > *:nth-child(12) { animation-delay: 0.99s; }

        @media (prefers-reduced-motion: reduce) {
          .pin-pop, .pin-shake, .pin-breathe, .pin-blob, .pin-zzz, .pin-step, .pin-ripple, .pin-sheet,
          .pin-open-hero, .pin-open-sheet, .pin-open-rise, .pin-open-fade, .pin-open-avatar, .pin-keys > * { animation: none; }
        }
      `}</style>

      {/* ── Hero: the brand photo under a navy wash, tinted by time of day ──── */}
      <div
        className={`relative flex-1 basis-[22%] min-h-[150px] transition-opacity duration-300 ${
          leaving ? "opacity-70" : ""
        }`}
      >
        <div
          className="pin-open-hero absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${BG_IMAGE})` }}
        />
        <div
          className="pin-open-fade absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(8,14,32,0.78) 0%, rgba(8,14,32,0.6) 55%, rgba(8,14,32,0.82) 100%)",
          }}
        />
        <div className="pin-open-fade absolute inset-0" style={{ background: mood }} />

        <div
          className="pin-open-rise relative z-10 flex items-center justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))]"
          style={{ animationDelay: "0.2s" }}
        >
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
      <div
        style={{ zoom: SHEET_ZOOM }}
        className={`pin-open-sheet relative bg-white pb-[max(1.25rem,env(safe-area-inset-bottom))] transition-all duration-300 ease-in ${
          leaving ? "translate-y-8 opacity-0" : ""
        }`}
      >
        <svg
          aria-hidden
          viewBox="0 0 390 40"
          preserveAspectRatio="none"
          className="absolute -top-[39px] left-0 h-[40px] w-full"
          style={{ fill: "#ffffff" }}
        >
          <path d="M0 40V24C0 12 10 6 26 6C84 6 118 18 204 18C292 18 330 2 366 5C381 6 390 16 390 28V40Z" />
        </svg>

        {/* Identity row: avatar with progress ring + greeting */}
        <div className="relative flex items-start gap-5 px-6">
          <div className="relative -mt-14 shrink-0">
            {/* sleepy z's: drift away the moment the person starts typing */}
            <div
              aria-hidden
              className={`pa-text pointer-events-none absolute -top-9 left-12 font-display font-bold transition-opacity duration-200 ${
                !sleepy || typing || !ready ? "opacity-0" : "opacity-100"
              }`}
            >
              <span className="pin-zzz absolute left-0 top-3 text-base" style={{ animationDelay: "0s" }}>z</span>
              <span className="pin-zzz absolute left-4 top-0 text-xl" style={{ animationDelay: "0.9s" }}>z</span>
              <span className="pin-zzz absolute left-9 -top-3 text-2xl" style={{ animationDelay: "1.8s" }}>Z</span>
            </div>

            <div className="pin-open-avatar relative h-[104px] w-[104px]">
              {/* progress ring */}
              <svg
                aria-hidden
                viewBox="0 0 118 118"
                className="pointer-events-none absolute -inset-[7px] h-[118px] w-[118px] -rotate-90"
              >
                <circle cx="59" cy="59" r={RING_R} fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="3" />
                <circle
                  cx="59"
                  cy="59"
                  r={RING_R}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={RING_C}
                  strokeDashoffset={RING_C * (1 - ringFraction)}
                  style={{ transition: "stroke-dashoffset 0.25s ease-out, stroke 0.2s" }}
                />
              </svg>

              <div
                className="pin-blob flex h-[104px] w-[104px] items-center justify-center bg-white shadow-[0_18px_40px_-14px_rgba(8,14,32,0.45)]"
                style={{ borderRadius: "58% 42% 54% 46% / 50% 56% 44% 50%" }}
              >
                <div
                  className={`pa-soft flex items-center justify-center overflow-hidden ${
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
                    <span className="pa-text font-display text-4xl font-bold">{initial}</span>
                  ) : (
                    <BrandLogo className="h-9 w-auto object-contain" />
                  )}
                </div>
              </div>

              {ringStatus === "success" && (
                <span className="pin-pop absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-white shadow-md ring-2 ring-white">
                  <Check className="h-4 w-4" strokeWidth={3} />
                </span>
              )}
            </div>
          </div>

          <div className="pin-open-rise min-w-0 flex-1 pt-5" style={{ animationDelay: "0.42s" }}>
            <h1 className="font-display text-[26px] font-bold leading-[1.1] tracking-tight text-slate-900 [overflow-wrap:anywhere]">
              {title}
            </h1>
            <p className="mt-2 text-sm leading-snug text-slate-500">{subtitle}</p>
            {ready && mode === "enter" && lastUnlock > 0 && (
              <p className="mt-1.5 text-xs text-slate-400">Last unlock here: {formatLast(lastUnlock)}</p>
            )}
          </div>
        </div>

        {/* PIN boxes */}
        <div className="pin-open-rise mt-7 px-6" style={{ animationDelay: "0.5s" }}>
          {mode === "create" && (
            <div className="mb-4 flex justify-center gap-1.5" aria-label={`Step ${confirming ? 2 : 1} of 2`}>
              <span className="pa-bg h-1 w-8 rounded-full" />
              <span
                className={`h-1 w-8 rounded-full transition-colors duration-200 ${
                  confirming ? "pa-bg" : "bg-slate-200"
                }`}
              />
            </div>
          )}
          <div key={confirming ? "confirm" : "pin"} className={mode === "create" ? "pin-step" : ""}>
            <PinBoxes value={boxValue} label={boxLabel} status={boxStatus} active={ready && !locked} />
          </div>
          <div className="min-h-[20px]">
            <InlineError msg={boxError} />
          </div>
        </div>

        {/* Keypad */}
        <div className="mt-6 min-h-[292px]">
          {ready && (
            <NumericKeypad
              onDigit={onDigit}
              onBackspace={onBackspace}
              onClear={onClear}
              onSubmit={() => handleSubmit()}
              onBio={() => void onBio()}
              bioReady={bioReady}
              canSubmit={canSubmit}
              busy={busy && !buttonDone}
              done={buttonDone}
              mode={mode === "create" ? "create" : "enter"}
              disabled={locked}
            />
          )}
        </div>

        {/* Same 3 columns as the keypad: Log out under the 0, Forgot PIN under the delete key */}
        <div
          className="pin-open-fade mt-3 grid grid-cols-3 items-end px-6 text-sm text-slate-500"
          style={{ animationDelay: "1.05s" }}
        >
          <p className="col-start-2 min-w-0 text-center leading-snug [overflow-wrap:anywhere]">
            <span className="block">{displayName ? `Not ${displayName}?` : "Not you?"}</span>
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="pa-text font-semibold underline-offset-4 hover:underline focus-visible:underline"
            >
              Log out
            </button>
          </p>
          {mode === "enter" && (
            <button
              type="button"
              onClick={openReset}
              className="pa-text col-start-3 justify-self-center whitespace-nowrap font-semibold underline-offset-4 hover:underline focus-visible:underline"
            >
              Forgot PIN?
            </button>
          )}
        </div>
      </div>

      {/* ── Offer biometric unlock after a successful PIN ───────────────────── */}
      {offer && (
        <BottomSheet onClose={skipBio}>
          <div className="pa-soft pa-text mb-4 flex h-14 w-14 items-center justify-center rounded-2xl">
            <Fingerprint className="h-8 w-8" strokeWidth={1.5} />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-900">Unlock faster</h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Use Face ID or your fingerprint instead of typing your PIN. Your PIN still works any time.
          </p>
          <div className="mt-5 space-y-2">
            <button
              type="button"
              disabled={offerBusy}
              onClick={() => void enableBio()}
              className="pa-bg flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-semibold text-white transition active:brightness-90 disabled:opacity-70"
            >
              {offerBusy && <Loader2 className="h-4 w-4 animate-spin" />} Turn on
            </button>
            <button
              type="button"
              disabled={offerBusy}
              onClick={skipBio}
              className="h-12 w-full rounded-2xl bg-transparent font-semibold text-slate-500 transition active:bg-slate-100"
            >
              Not now
            </button>
          </div>
        </BottomSheet>
      )}

      {/* ── Forgot PIN: step 1, confirm and send the code ───────────────────── */}
      {resetStep === "confirm" && (
        <BottomSheet onClose={closeReset}>
          <div className="pa-soft pa-text mb-4 flex h-14 w-14 items-center justify-center rounded-2xl">
            <MailCheck className="h-7 w-7" strokeWidth={1.75} />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-900">Reset your PIN?</h2>
          <p className="mt-1.5 text-sm text-slate-500">
            We'll email you a {CODE_LENGTH}-digit code. Enter it here, then choose a new PIN. You stay signed in.
          </p>
          <InlineError msg={codeError} />
          <div className="mt-5 space-y-2">
            <button
              type="button"
              disabled={resetBusy}
              onClick={() => void sendResetCode()}
              className="pa-bg flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-semibold text-white transition active:brightness-90 disabled:opacity-70"
            >
              {resetBusy && <Loader2 className="h-4 w-4 animate-spin" />} Email me a code
            </button>
            <button
              type="button"
              disabled={resetBusy}
              onClick={closeReset}
              className="h-12 w-full rounded-2xl bg-transparent font-semibold text-slate-500 transition active:bg-slate-100"
            >
              Cancel
            </button>
          </div>
        </BottomSheet>
      )}

      {/* ── Forgot PIN: step 2, enter the emailed code ──────────────────────── */}
      {resetStep === "code" && (
        <BottomSheet onClose={closeReset}>
          <h2 className="font-display text-xl font-bold text-slate-900">Enter your code</h2>
          <p className="mt-1.5 text-sm text-slate-500">
            We sent a {CODE_LENGTH}-digit code to {sentTo}. It expires in {CODE_TTL_MIN} minutes.
          </p>
          <input
            autoFocus
            value={codeInput}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={CODE_LENGTH}
            placeholder="••••••"
            aria-label="6-digit code"
            onChange={(e) => {
              setCodeInput(e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH));
              if (codeError) setCodeError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void verifyResetCode();
            }}
            className="mt-5 h-14 w-full rounded-2xl border-2 border-transparent bg-slate-100 text-center font-display text-3xl font-medium tabular-nums tracking-[0.5em] text-slate-900 placeholder:text-slate-300 focus:border-[var(--pa)] focus:bg-white focus:outline-none"
          />
          <div className="min-h-[20px]">
            <InlineError msg={codeError} />
          </div>
          <div className="mt-3 space-y-2">
            <button
              type="button"
              disabled={resetBusy || codeInput.length !== CODE_LENGTH}
              onClick={() => void verifyResetCode()}
              className="pa-bg flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-semibold text-white transition active:brightness-90 disabled:opacity-50"
            >
              {resetBusy && <Loader2 className="h-4 w-4 animate-spin" />} Verify code
            </button>
            <button
              type="button"
              disabled={resetBusy || resendLeft > 0}
              onClick={() => void sendResetCode()}
              className="h-12 w-full rounded-2xl bg-transparent font-semibold text-slate-500 transition active:bg-slate-100 disabled:opacity-60"
            >
              {resendLeft > 0 ? `Send a new code in ${resendLeft}s` : "Send a new code"}
            </button>
          </div>
        </BottomSheet>
      )}
    </div>
  );
};

export default Pin;
