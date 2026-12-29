import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { BrandLogo } from "@/components/BrandLogo";
import { sendEmail } from "@/lib/sendEmail";
import { ForgotPinModal } from "@/components/PinModals";
import { loadTheme, isValidHex } from "@/lib/theme";
import { recordLoginActivity } from "@/lib/loginActivity";
import { openLiveChat, useHiddenLiveChat } from "@/lib/liveChat";
import {
  Loader2,
  Check,
  Delete,
  Lock,
  Fingerprint,
  Unlock as UnlockIcon,
  MessageCircleMore,
  Menu,
} from "lucide-react";

// Photo lives in public/login-bg.JPG (name is case-sensitive)
const BG_IMAGE = "/login-bg.JPG";
const PIN_LENGTH = 4;
const MAX_ATTEMPTS = 5;
const SUPPORT_EMAIL = "support@flexiqverve.com";
const ORDERED = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
// Set by useSessionTimeout when the idle timer locks the app
const SESSION_EXPIRED_KEY = "flexiq_session_expired";
// Total length of the success scene before we navigate away
const SUCCESS_MS = 1500;
// Exit: avatar shrinks into the dashboard header corner, then we navigate
const EXIT_MS = 650;
// First PIN (goes to /pending): no flight to the header, the whole screen just fades out
const FADE_MS = 450;
// Size of the white sheet: 0.85 = the compact look on phones. On a short screen (a laptop) it
// shrinks just enough that the whole PIN screen fits without scrolling.
const SHEET_ZOOM = 0.85;
const SHEET_ZOOM_MIN = 0.5;
// Room kept above the sheet for the logo row and the avatar that overlaps the photo
const HERO_MIN = 132;
type BoxStatus = "idle" | "error" | "success";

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

// Follow the app theme: read the live --primary token (any format), then the saved theme hex.
const parseColor = (raw: string): [number, number, number] | null => {
  const v = raw.trim();
  if (!v) return null;
  let m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (m) return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
  m = v.match(/^(?:hsla?\()?\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/i); // "243 75% 59%" or hsl(...)
  if (m) {
    const h = (+m[1] % 360) / 360, s2 = +m[2] / 100, l = +m[3] / 100;
    const f = (n: number) => {
      const k = (n + h * 12) % 12;
      return Math.round(255 * (l - s2 * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return [f(0), f(8), f(4)];
  }
  return null;
};
const themeAccent = () => {
  let rgb: [number, number, number] | null = null;
  try {
    rgb = parseColor(getComputedStyle(document.documentElement).getPropertyValue("--primary"));
  } catch {
    /* ignore */
  }
  if (!rgb) {
    try {
      const c = loadTheme().color;
      if (c && isValidHex(c)) rgb = parseColor(c.trim());
    } catch {
      /* ignore */
    }
  }
  const [r, g, b] = rgb || [74, 171, 240]; // official brand blue (#4AABF0) if no theme is readable
  return { hex: `rgb(${r}, ${g}, ${b})`, rgb: `${r}, ${g}, ${b}` };
};
const themeIsDark = () => {
  try {
    const el = document.documentElement;
    if (el.classList.contains("dark")) return true;
    if (el.classList.contains("light")) return false;
    const mode = loadTheme().mode;
    return mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  } catch {
    return false;
  }
};

// Keeps the PIN page's colours in sync when the theme changes, without a refresh
const useLiveTheme = () => {
  const [state, setState] = useState(() => ({ accent: themeAccent(), dark: themeIsDark() }));
  useEffect(() => {
    const update = () =>
      setState((prev) => {
        const accent = themeAccent();
        const dark = themeIsDark();
        return prev.dark === dark && prev.accent.hex === accent.hex ? prev : { accent, dark };
      });
    update();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) mq.addEventListener("change", update);
    else (mq as any).addListener?.(update);
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    const onVisible = () => {
      if (!document.hidden) update();
    };
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", update);
      else (mq as any).removeListener?.(update);
      observer.disconnect();
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return state;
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
    className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/55 backdrop-blur-[2px]"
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
  merge = false,
  label,
}: {
  value: string;
  length?: number;
  status?: BoxStatus;
  active?: boolean;
  merge?: boolean;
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
              style={{ "--tx": `${((length - 1) / 2 - i) * 70}px` } as React.CSSProperties}
              className={`flex h-[60px] w-[56px] items-center justify-center rounded-2xl border-2 shadow-[inset_0_-3px_0_rgba(15,23,42,0.06)] transition-colors duration-150 ${box} ${
                merge ? "pin-merge" : ""
              }`}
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
          <UnlockIcon className="h-6 w-6" strokeWidth={2.25} />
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
  useHiddenLiveChat();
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
  const [exiting, setExiting] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);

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

  // Forgot PIN uses the shared popup (email code → new PIN → confirm)
  const [forgot, setForgot] = useState<{ email: string; name: string } | null>(null);

  // Light/dark AND the accent colour follow the dashboard theme live
  const { dark, accent } = useLiveTheme();
  const submittingRef = useRef(false);
  const greeting = useMemo(greetingForNow, []);
  const mood = useMemo(moodForNow, []);
  // Sleepy z's only from midnight to 5 a.m. (device time)
  const sleepy = useMemo(() => new Date().getHours() < 5, []);

  const lockedOut = lockUntil > now;
  const secondsLeft = Math.max(0, Math.ceil((lockUntil - now) / 1000));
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

  // Idle timeout sent the person here: tell them why.
  // The flag is cleared only once the toast is really shown, so a quick remount can't swallow it.
  useEffect(() => {
    let expired = false;
    try {
      expired = sessionStorage.getItem(SESSION_EXPIRED_KEY) === "1";
    } catch {
      /* ignore */
    }
    if (!expired) return;
    const t = window.setTimeout(() => {
      try {
        sessionStorage.removeItem(SESSION_EXPIRED_KEY);
      } catch {
        /* ignore */
      }
      toast({
        title: "Session expired due to inactivity",
        description: "Enter your PIN to log in.",
        duration: 6000,
      });
    }, 150); // straight away (just long enough for the toaster to be ready)
    return () => window.clearTimeout(t);
  }, []);

  // Tick while locked or while the resend timer runs
  const tickUntil = lockUntil;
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
      setBioEnrolled(!!localStorage.getItem(bioKey(user.id)));
    } catch {
      /* ignore */
    }
    const f = readFails(user.id);
    setNow(Date.now());
    setLockUntil(f.lockUntil);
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

  // Chat bubble: opens the Chatwoot live chat (same as the Support page)
  const handleChat = async () => {
    if (await openLiveChat()) return;
    toast({
      title: "Live chat isn't available right now",
      description: `Please try again in a moment, or email ${SUPPORT_EMAIL}.`,
    });
  };

  // ── Forgot PIN ──────────────────────────────────────────────────────────
  const openForgot = async () => {
    if (!user) return;
    let email = user.email || "";
    let name = firstName;
    try {
      const { data } = await (supabase as any).from("profiles").select("first_name,email").eq("id", user.id).maybeSingle();
      email = data?.email || email;
      name = data?.first_name || name;
    } catch {
      /* use what we have */
    }
    setForgot({ email, name });
  };

  // The popup already saved the new PIN and cleared the old fingerprint/lockout state.
  // The person proved their email AND just chose the PIN, so treat the app as unlocked.
  const onForgotDone = async () => {
    setForgot(null);
    setPin("");
    setConfirmPin("");
    setPinError("");
    setLockUntil(0);
    setBioEnrolled(false);
    try {
      localStorage.setItem(`hasPinSetup:${user!.id}`, "1");
    } catch {
      /* ignore */
    }
    setPinStatus("success");
    markUnlocked();
    const { data } = await (supabase as any).rpc("my_account_state");
    window.setTimeout(() => goTo(destinationFor(data?.status), true), SUCCESS_MS);
  };

  // Slide the sheet away, then go
  const leaveTo = (path: string) => {
    setLeaving(true);
    const fromSuccess = celebrateRef.current;
    // Only the dashboard has the header corner the avatar shrinks into; /pending gets a plain fade
    const flyToHeader = fromSuccess && path.startsWith("/dashboard");
    if (flyToHeader) setExiting(true);
    else if (fromSuccess) setFadingOut(true);
    window.setTimeout(() => {
      setBusy(false);
      navigate(path, { replace: true });
    }, flyToHeader ? EXIT_MS : fromSuccess ? FADE_MS : 380);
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
    recordLoginActivity(user!.id, user!.email || "");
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

    // No profile yet (application waiting for approval): keep the PIN with the application
    let waiting = false;
    if (!error && !saved) {
      const { error: pinErr } = await (supabase as any).rpc("set_registration_pin", { _pin: pinValue });
      waiting = !pinErr;
    }

    if (!waiting && (error || !saved?.pin)) {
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
    // A reset, not a first PIN? Check BEFORE markUnlocked() records this unlock
    let isReset = false;
    try {
      if (localStorage.getItem(`pinLast:${user!.id}`)) isReset = true;
    } catch {
      /* ignore */
    }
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
    const dest = waiting ? "/pending" : isReset ? "/dashboard" : destinationFor(saved.application_status);
    window.setTimeout(() => goTo(dest, true), SUCCESS_MS);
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
    window.setTimeout(() => goTo(dest, true), SUCCESS_MS);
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
    window.setTimeout(() => goTo(dest, false), SUCCESS_MS);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (mode === "create") void doCreate(pin, confirmPin);
    else void doEnter(pin);
  };

  const buttonDone = pinStatus === "success";
  const locked =
    busy || buttonDone || confirmStatus === "success" || lockedOut || !!offer || leaving || !!forgot;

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
      if (forgot) return; // the popup has its own input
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

  // Avatar letter when there is no photo: first name, else sign-up details, else email. Never the logo.
  const meta = user?.user_metadata;
  const initialSource =
    [firstName, meta?.first_name, meta?.username, user?.email]
      .map((v) => String(v || "").trim())
      .find(Boolean) || (user ? "U" : "");
  const initial = initialSource.charAt(0).toUpperCase();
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

  // Success scene: the digit sheet slides away, then the welcome screen plays until we navigate
  const [celebrate, setCelebrate] = useState(false);
  const celebrateRef = useRef(false);
  useEffect(() => {
    const on = pinStatus === "success" || confirmStatus === "success";
    celebrateRef.current = on;
    setCelebrate(on);
  }, [pinStatus, confirmStatus]);

  // Fit the sheet to the screen height: no scrolling on laptops, nothing cut off
  const sheetRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(SHEET_ZOOM);
  const holdFit = celebrate || exiting;
  useLayoutEffect(() => {
    if (holdFit) return; // the success animation measures positions: leave the size alone
    const fit = () => {
      const el = sheetRef.current;
      if (!el) return;
      // measure at 100% so the number doesn't depend on browser zoom support
      const prev = el.style.zoom;
      el.style.zoom = "1";
      const natural = el.getBoundingClientRect().height;
      el.style.zoom = prev;
      if (!natural) return;
      const room = window.innerHeight - HERO_MIN;
      const next = Math.max(SHEET_ZOOM_MIN, Math.min(SHEET_ZOOM, room / natural));
      setZoom((z) => (Math.abs(z - next) < 0.005 ? z : Math.round(next * 100) / 100));
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
    };
  }, [holdFit, ready, mode, activeField, pinError, confirmError, lockedOut, offer, leaving]);

  // Shared-element move: measure where the avatar is and where it should land (centre of the screen).
  // Both rects come from getBoundingClientRect, so any CSS zoom cancels out in the ratio.
  const avatarRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const exitAnchorRef = useRef<HTMLDivElement>(null);
  const [fly, setFly] = useState({ x: 0, y: 0 });
  const [exitFly, setExitFly] = useState({ x: 0, y: 0, s: 1, ok: false });
  useLayoutEffect(() => {
    if (!celebrate) return;
    const a = avatarRef.current;
    const t = anchorRef.current;
    if (!a || !t) return;
    const ar = a.getBoundingClientRect();
    const tr = t.getBoundingClientRect();
    const ratio = ar.width / 104 || 1;
    setFly({
      x: (tr.left + tr.width / 2 - (ar.left + ar.width / 2)) / ratio,
      y: (tr.top + tr.height / 2 - (ar.top + ar.height / 2)) / ratio,
    });
    // Where the avatar lives in the dashboard header (top-right), for the exit
    const er = exitAnchorRef.current?.getBoundingClientRect();
    if (er && ar.width) {
      setExitFly({
        x: (er.left + er.width / 2 - (ar.left + ar.width / 2)) / ratio,
        y: (er.top + er.height / 2 - (ar.top + ar.height / 2)) / ratio,
        s: er.width / ar.width,
        ok: true,
      });
    }
  }, [celebrate]);
  const welcome =
    mode === "create"
      ? { title: "PIN created", subtitle: "Securing your account" }
      : { title: "PIN confirmed", subtitle: "Signing you in" };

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
    <div
      className={`pin-root ${dark ? "pin-dark" : ""} relative mx-auto flex h-[100dvh] w-full flex-col overflow-y-auto overflow-x-hidden transition-opacity duration-[450ms] ease-in-out ${fadingOut ? "opacity-0" : "opacity-100"}`}
      style={{ "--pa": accent.hex, "--pa-rgb": accent.rgb } as React.CSSProperties}
    >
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
        .pin-root { --pin-surface: #ffffff; }
        .pin-root.pin-dark { --pin-surface: #131a2e; color-scheme: dark; }
        .pin-dark .bg-white { background-color: var(--pin-surface); }
        .pin-dark .bg-slate-100 { background-color: #232c45; }
        .pin-dark .bg-slate-200 { background-color: #34405f; }
        .pin-dark .text-slate-900 { color: #f1f5f9; }
        .pin-dark .text-slate-500 { color: #94a3b8; }
        .pin-dark .text-slate-400 { color: #7b8aa3; }
        .pin-dark .text-slate-300 { color: #44506b; }
        .pin-dark .ring-white { --tw-ring-color: var(--pin-surface); }
        .pin-dark input { color: #f1f5f9; }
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
        @keyframes pin-close-sheet { from { transform: translateY(0); } to { transform: translateY(105%); } }
        .pin-close-sheet { animation: pin-close-sheet 0.72s cubic-bezier(0.32, 0.72, 0, 1) 0.1s both; }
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

        /* ── Success scene ── */
        @keyframes pin-merge {
          0%   { transform: translate(0, 0) scale(1); opacity: 1; }
          30%  { transform: translate(0, 0) scale(1.08); opacity: 1; }
          100% { transform: translate(var(--tx, 0px), -26px) scale(0.3); opacity: 0; }
        }
        @keyframes pin-bloom {
          from { clip-path: circle(0% at 50% 34%); }
          to   { clip-path: circle(120% at 50% 34%); }
        }
        @keyframes pin-check {
          0%   { transform: scale(0) rotate(-40deg); opacity: 0; }
          70%  { transform: scale(1.18) rotate(6deg); opacity: 1; }
          100% { transform: scale(1) rotate(0deg); opacity: 1; }
        }
        @keyframes pin-halo { 0% { transform: scale(0.95); opacity: 0.55; } 100% { transform: scale(2.4); opacity: 0; } }
        @keyframes pin-success-text { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes pin-fade-quick { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(-8px); } }
        .pin-root { --pin-exit-bg: #f3f4f6; }
        .pin-root.pin-dark { --pin-exit-bg: #0e1527; }
        .pin-merge { animation: pin-merge 0.5s cubic-bezier(0.5, 0, 0.2, 1) 0.1s both; }
        .pin-bloom { animation: pin-bloom 0.8s cubic-bezier(0.65, 0, 0.2, 1) 0.2s both; }
        .pin-check { animation: pin-check 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) 0.85s both; }
        .pin-halo { animation: pin-halo 0.9s ease-out 0.95s both; }
        .pin-success-text { animation: pin-success-text 0.5s cubic-bezier(0.22, 1, 0.36, 1) 0.7s both; }
        .pin-fade-quick { animation: pin-fade-quick 0.18s ease-in both; }

        @media (prefers-reduced-motion: reduce) {
          .pin-pop, .pin-shake, .pin-breathe, .pin-blob, .pin-zzz, .pin-step, .pin-ripple, .pin-sheet,
          .pin-merge, .pin-bloom, .pin-check, .pin-halo, .pin-success-text, .pin-fade-quick,
          .pin-open-hero, .pin-open-sheet, .pin-close-sheet, .pin-open-rise, .pin-open-fade, .pin-open-avatar, .pin-keys > * { animation: none; }
        }
      `}</style>

      {/* ── Hero: the brand photo under a navy wash, tinted by time of day ──── */}
      <div
        className={`relative flex-1 basis-[22%] min-h-[132px] transition-opacity duration-300 ${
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
          <button
            type="button"
            onClick={() => void handleChat()}
            aria-label="Open live chat"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition active:scale-95"
          >
            <MessageCircleMore className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* ── White sheet with a flowing top edge ─────────────────────────────── */}
      <div
        ref={sheetRef}
        style={{ zoom }}
        className={`pin-open-sheet relative bg-white pb-[max(1.25rem,env(safe-area-inset-bottom))] ${
          celebrate ? "" : "transition-all duration-300 ease-in"
        } ${leaving && !celebrate ? "translate-y-8 opacity-0" : ""}`}
      >
        {celebrate && (
          <div
            ref={anchorRef}
            aria-hidden
            className="pointer-events-none fixed left-1/2 top-[34%] h-[104px] w-[104px] -translate-x-1/2 -translate-y-1/2"
          />
        )}
        {celebrate && (
          <div
            ref={exitAnchorRef}
            aria-hidden
            className="pointer-events-none fixed"
            style={{
              right: (window.innerWidth >= 640 ? 24 : 16) / zoom,
              top: 14 / zoom,
              width: 36 / zoom,
              height: 36 / zoom,
            }}
          />
        )}
        <svg
          aria-hidden
          viewBox="0 0 390 40"
          preserveAspectRatio="none"
          className="absolute -top-[39px] left-0 h-[40px] w-full"
          style={{ fill: "var(--pin-surface)" }}
        >
          <path d="M0 40V24C0 12 10 6 26 6C84 6 118 18 204 18C292 18 330 2 366 5C381 6 390 16 390 28V40Z" />
        </svg>

        {/* Identity row: avatar with progress ring + greeting */}
        <div className="relative flex items-start gap-5 px-6">
          <div
            className="relative -mt-14 shrink-0"
            style={{
              zIndex: celebrate ? 60 : undefined,
              transform:
                exiting && exitFly.ok
                  ? `translate(${exitFly.x}px, ${exitFly.y}px) scale(${exitFly.s})`
                  : celebrate
                  ? `translate(${fly.x}px, ${fly.y}px) scale(1.22)`
                  : undefined,
              transition:
                exiting && exitFly.ok
                  ? `transform ${EXIT_MS - 50}ms cubic-bezier(0.65, 0, 0.25, 1)`
                  : "transform 0.85s cubic-bezier(0.32, 0.72, 0, 1) 0.18s",
              willChange: celebrate ? "transform" : undefined,
            }}
          >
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

            <div ref={avatarRef} className="pin-open-avatar relative h-[104px] w-[104px]">
              <span
                aria-hidden
                className={`absolute -bottom-0.5 -right-0.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-white ring-4 ring-white ${
                  celebrate ? (exiting ? "pin-fade-quick" : "pin-check") : "hidden"
                }`}
              >
                <Check className="h-4 w-4" strokeWidth={3} />
              </span>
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
                  ) : (
                    <span className="pa-text font-display text-4xl font-bold">{initial}</span>
                  )}
                </div>
              </div>

            </div>
          </div>

          <div
            className={`pin-open-rise min-w-0 flex-1 pt-5 transition-all duration-200 ease-in ${
              celebrate ? "translate-y-2 opacity-0" : ""
            }`}
            style={{ animationDelay: "0.42s" }}
          >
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
            <PinBoxes value={boxValue} label={boxLabel} status={boxStatus} active={ready && !locked} merge={celebrate} />
          </div>
          <div className="min-h-[20px]">
            <InlineError msg={boxError} />
          </div>
        </div>

        {/* Keypad */}
        <div className={`mt-6 min-h-[292px] transition-all duration-200 ease-in ${celebrate ? "translate-y-3 opacity-0" : ""}`}>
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
          className={`pin-open-fade mt-3 grid grid-cols-3 items-end px-6 text-sm text-slate-500 transition-all duration-200 ease-in ${
            celebrate ? "translate-y-3 opacity-0" : ""
          }`}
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
              onClick={() => void openForgot()}
              className="pa-text col-start-3 justify-self-center whitespace-nowrap font-semibold underline-offset-4 hover:underline focus-visible:underline"
            >
              Forgot PIN?
            </button>
          )}
        </div>
      </div>

      {/* Success scene: a surface blooms out from where the avatar lands, so the PIN screen melts into it */}
      {celebrate && (
        <div
          aria-hidden
          className="pin-bloom fixed inset-0 z-50"
          style={{
            background: exiting ? "var(--pin-exit-bg)" : "var(--pin-surface)",
            transition: "background-color 0.4s ease 0.1s",
          }}
        >
          {/* Header strip that slides in so the avatar lands in the same spot as on the dashboard */}
          <div
            className="absolute inset-x-0 top-0 flex h-16 items-center border-b px-5 transition-transform duration-[400ms] ease-out"
            style={{
              background: "var(--pin-surface)",
              borderColor: "rgba(128,128,128,0.22)",
              transform: exiting ? "translateY(0)" : "translateY(-100%)",
              transitionDelay: exiting ? "0.15s" : "0s",
            }}
          >
            <Menu className="h-5 w-5 text-slate-500" />
          </div>
          <span
            className={`${exiting ? "pin-fade-quick" : "pin-halo"} absolute h-[112px] w-[112px] rounded-full border-2 border-emerald-400`}
            style={{ left: "calc(50% - 56px)", top: "calc(34% - 56px)" }}
          />
          <div
            className={`${exiting ? "pin-fade-quick" : "pin-success-text"} absolute inset-x-0 px-8 text-center`}
            style={{ top: "calc(34% + 84px)" }}
          >
            <h2 className="font-display text-[26px] font-bold tracking-tight text-slate-900">{welcome.title}</h2>
            <p className="mt-1.5 text-sm text-slate-500">{welcome.subtitle}</p>
          </div>
        </div>
      )}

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

      {/* ── Forgot PIN: shared popup (code goes to the account email) ───────── */}
      {user && forgot && (
        <ForgotPinModal
          open
          kind="login"
          onClose={() => setForgot(null)}
          userId={user.id}
          email={forgot.email}
          firstName={forgot.name}
          onDone={() => void onForgotDone()}
        />
      )}
    </div>
  );
};

export default Pin;
