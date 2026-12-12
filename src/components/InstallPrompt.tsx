import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion, type Variants } from "framer-motion";
import { Check, Share, SquarePlus, X } from "lucide-react";

/* ───────────── Settings ───────────── */
const APP_NAME = "Flexiq Verve";
const LOGO_SRC = `${import.meta.env.BASE_URL}logo.png`; // file must be in /public/logo.png
const ACCENT_BTN = "hsl(206 85% 38%)"; // brand blue: banner colour and button text
const BANNER_BG = "hsl(206 85% 34% / 0.82)"; // banner: full colour, see-through
const SHOW_DELAY_MS = 3000; // wait this long after the page loads before showing
const COLLAPSE_AFTER_MS = 8000; // no interaction -> shrink to a logo bubble
const HIDE_AFTER_MS = 12000; // bubble untouched -> disappears (this visit only)
const RETRY_MS = 2000; // re-check every 2s if another dialog is blocking
const MAX_RETRIES = 30; // stop retrying after ~60s
const SNOOZE_DAYS = 30; // "Not now" / X hides the prompt for this many days
// Only these pages may show the prompt. Everything else (send, withdraw,
// wallets, support, ...) never shows it.
const ALLOWED_PATHS = ["/dashboard", "/login", "/signup", "/pin", "/pending"];
/* ──────────────────────────────────── */

const EASE = [0.22, 1, 0.36, 1] as const;
const KEY_INSTALLED = "install-prompt-installed"; // localStorage: set once the app is installed
const KEY_SNOOZE = "install-prompt-snooze-until"; // localStorage: timestamp (ms) until which it stays hidden
const KEY_SHOWN = "install-prompt-shown"; // sessionStorage: once per visit (session)

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
const ssGet = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ssSet = (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch {} };

const isSnoozed = () => {
  const until = Number(lsGet(KEY_SNOOZE));
  return Number.isFinite(until) && until > Date.now();
};
const snooze = () => lsSet(KEY_SNOOZE, String(Date.now() + SNOOZE_DAYS * 24 * 60 * 60 * 1000));

const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches ||
  (navigator as any).standalone === true;

const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); // iPadOS

// Don't open on top of another modal (send, withdraw, code verification...)
const otherDialogOpen = () => !!document.querySelector('[role="dialog"], [role="alertdialog"]');

type Leave = "up" | "shrink";

// Banner animation: slides in from the top the first time; when it comes back from
// the bubble it grows out of the top-right corner. It leaves upward (dismiss) or
// shrinks into the corner (collapse to bubble).
const cardVariants: Variants = {
  enter: (l: Leave) => (l === "shrink" ? { opacity: 0, scale: 0.15, y: -6 } : { y: "-130%" }),
  show: { opacity: 1, scale: 1, y: 0 },
  leave: (l: Leave) => (l === "shrink" ? { opacity: 0, scale: 0.15, y: -6 } : { y: "-130%" }),
};

export default function InstallPrompt() {
  const { pathname } = useLocation();
  const onAllowedPage = ALLOWED_PATHS.includes(pathname.replace(/\/+$/, "") || "/");

  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"full" | "bubble">("full");
  const [leave, setLeave] = useState<Leave>("up");
  const [touches, setTouches] = useState(0); // bumps on any interaction with the banner
  const [ready, setReady] = useState(false);
  const [tick, setTick] = useState(0); // bumps to re-check when another dialog blocks us
  const [logoFailed, setLogoFailed] = useState(false);
  const ios = typeof navigator !== "undefined" && isIOS();

  // Browser install event (Chrome, Edge, Android, Samsung Internet)
  useEffect(() => {
    const onBefore = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setLeave("up");
      setOpen(false);
      setDeferred(null);
      lsSet(KEY_INSTALLED, "1");
    };
    window.addEventListener("beforeinstallprompt", onBefore);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBefore);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // Eligibility: not installed and not snoozed, then wait SHOW_DELAY_MS
  useEffect(() => {
    if (isStandalone() || lsGet(KEY_INSTALLED) || isSnoozed()) return;
    const t = setTimeout(() => setReady(true), SHOW_DELAY_MS);
    return () => clearTimeout(t);
  }, []);

  // Open on an allowed page; close (without snoozing) if the user navigates away
  useEffect(() => {
    if (!onAllowedPage) {
      setLeave("up");
      setOpen(false);
      return;
    }
    if (!ready || !(deferred || ios)) return;
    if (ssGet(KEY_SHOWN)) return; // once per session
    if (otherDialogOpen()) {
      // Another modal is up: check again shortly instead of giving up for the session
      if (tick >= MAX_RETRIES) return;
      const t = setTimeout(() => setTick((n) => n + 1), RETRY_MS);
      return () => clearTimeout(t);
    }
    ssSet(KEY_SHOWN, "1");
    setMode("full");
    setLeave("up");
    setOpen(true);
  }, [ready, deferred, ios, onAllowedPage, tick]);

  // Idle timers: banner -> bubble -> gone. Any touch on the banner restarts the clock.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(
      () => {
        if (mode === "full") {
          setLeave("shrink");
          setMode("bubble");
        } else {
          setLeave("up");
          setOpen(false); // disappears for this visit only, no 30-day snooze
        }
      },
      mode === "full" ? COLLAPSE_AFTER_MS : HIDE_AFTER_MS
    );
    return () => clearTimeout(t);
  }, [open, mode, touches]);

  const touch = useCallback(() => setTouches((n) => n + 1), []);

  // Any manual close hides it for 30 days
  const dismiss = useCallback(() => {
    snooze();
    setLeave("up");
    setOpen(false);
  }, []);

  const expand = useCallback(() => {
    setLeave("shrink");
    setMode("full");
  }, []);

  useEffect(() => {
    if (!open || mode !== "full") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, mode, dismiss]);

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);
    if (outcome === "accepted") {
      lsSet(KEY_INSTALLED, "1");
      setLeave("up");
      setOpen(false);
    } else dismiss();
  };

  const logo = (size: string, radius: string, extra = "") =>
    logoFailed ? (
      <div
        className={`flex ${size} shrink-0 items-center justify-center ${radius} bg-white text-base font-bold ${extra}`}
        style={{ color: ACCENT_BTN }}
        aria-hidden="true"
      >
        {APP_NAME.charAt(0)}
      </div>
    ) : (
      <img
        src={LOGO_SRC}
        alt={`${APP_NAME} logo`}
        onError={() => setLogoFailed(true)}
        className={`${size} shrink-0 ${radius} bg-white object-contain ${extra}`}
      />
    );

  return (
    <AnimatePresence custom={leave}>
      {open && mode === "full" && (
        // Non-blocking floating banner at the top: side margins, no backdrop,
        // the page stays usable. z-[70] sits above BottomGlassNav / Radix dialogs (z-50)
        <div
          key="banner"
          className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex justify-center px-3"
          style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
        >
          <motion.div
            role="region"
            aria-label={`Install ${APP_NAME}`}
            className="pointer-events-auto relative w-full max-w-sm rounded-2xl px-3 py-2.5 text-white shadow-xl ring-1 ring-white/20 backdrop-blur-lg"
            style={{ background: BANNER_BG, transformOrigin: "100% 0%" }}
            custom={leave}
            variants={cardVariants}
            initial="enter"
            animate="show"
            exit="leave"
            transition={{ duration: 0.4, ease: EASE }}
            onPointerDown={touch}
            onPointerEnter={touch}
            onFocus={touch}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.6, bottom: 0 }}
            onDragEnd={(_, info) => {
              if (info.offset.y < -40 || info.velocity.y < -500) dismiss();
            }}
          >
            <div className="flex items-center gap-2.5">
              {logo("h-9 w-9", "rounded-lg", "border border-slate-200 object-contain p-0.5 shadow-sm")}
              <div className="min-w-0 flex-1">
                <h2 id="install-title" className="text-sm font-semibold leading-tight tracking-tight">
                  Install {APP_NAME}
                </h2>
                <p className="text-[11px] leading-snug text-white/90">
                  Quick, secure access from your home screen.
                </p>
              </div>
              <button
                type="button"
                onClick={dismiss}
                aria-label="Close"
                className="shrink-0 self-start rounded-full p-1 text-white/80 hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2">
              {deferred ? (
                <button
                  type="button"
                  onClick={install}
                  className="h-9 w-full rounded-full text-sm font-semibold transition-opacity hover:opacity-90"
                  style={{ background: "#fff", color: ACCENT_BTN }}
                >
                  Install app
                </button>
              ) : (
                // iOS: same steps in Safari, Chrome, Firefox, Edge
                <ol className="grid grid-cols-3 gap-1.5 text-center text-[10px] leading-tight text-white">
                  <li className="rounded-lg bg-white/15 px-1 py-1.5">
                    <Share className="mx-auto mb-0.5 h-3.5 w-3.5" />
                    Menu <b>≡</b> then <b>Share</b>
                  </li>
                  <li className="rounded-lg bg-white/15 px-1 py-1.5">
                    <SquarePlus className="mx-auto mb-0.5 h-3.5 w-3.5" />
                    <b>Add to Home Screen</b>
                  </li>
                  <li className="rounded-lg bg-white/15 px-1 py-1.5">
                    <Check className="mx-auto mb-0.5 h-3.5 w-3.5" />
                    Tap <b>Add</b>
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={dismiss}
                className="mt-1 h-7 w-full rounded-full text-xs font-medium text-white/90 hover:bg-white/10"
              >
                Not now
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {open && mode === "bubble" && (
        // Logo-only bubble on the right. Tap to open the banner again.
        <motion.button
          key="bubble"
          type="button"
          onClick={expand}
          aria-label={`Install ${APP_NAME}`}
          className="fixed right-3 z-[70] h-12 w-12 rounded-full bg-white p-1 shadow-lg"
          style={{
            top: "max(0.5rem, env(safe-area-inset-top))",
            transformOrigin: "100% 0%",
            border: `2px solid ${ACCENT_BTN}`,
          }}
          initial={{ opacity: 0, scale: 0.3 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.3 }}
          whileTap={{ scale: 0.92 }}
          transition={{ duration: 0.35, ease: EASE }}
        >
          {logo("h-full w-full", "rounded-full")}
        </motion.button>
      )}
    </AnimatePresence>
  );
}
