import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Bolt, Maximize, Check, Share, SquarePlus, X } from "lucide-react";

/* ───────────── Settings ───────────── */
const APP_NAME = "Flexiq Verve";
const LOGO_SRC = `${import.meta.env.BASE_URL}logo.png`; // file must be in /public/logo.png
const ACCENT = "hsl(206 85% 62%)"; // icons (your primary blue)
const ACCENT_SOFT = "hsl(206 85% 62% / 0.14)"; // icon circles
const ACCENT_BTN = "hsl(206 85% 42%)"; // darker blue so white button text stays readable
const RETRY_MS = 2000; // re-check every 2s if another dialog is blocking
const MAX_RETRIES = 30; // stop retrying after ~60s
const SNOOZE_DAYS = 30; // "Not now" hides the prompt for this many days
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

const BENEFITS = [
  { icon: Bolt, text: "Open your account in one tap" },
  { icon: Maximize, text: "Full screen, no browser bar" },
  { icon: Check, text: "Your Flexiq Verve icon on the home screen" },
];

export default function InstallPrompt() {
  const { pathname } = useLocation();
  const onAllowedPage = ALLOWED_PATHS.includes(pathname.replace(/\/+$/, "") || "/");

  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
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

  // Eligibility: not installed and not snoozed
  useEffect(() => {
    if (isStandalone() || lsGet(KEY_INSTALLED) || isSnoozed()) return;
    setReady(true); // no delay: show immediately
  }, []);

  // Open on an allowed page; close (without snoozing) if the user navigates away
  useEffect(() => {
    if (!onAllowedPage) {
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
    setOpen(true);
  }, [ready, deferred, ios, onAllowedPage, tick]);

  // Any manual close hides it for 30 days
  const dismiss = useCallback(() => {
    snooze();
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismiss]);

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);
    if (outcome === "accepted") {
      lsSet(KEY_INSTALLED, "1");
      setOpen(false);
    } else dismiss();
  };

  return (
    <AnimatePresence>
      {open && (
        // Non-blocking top banner: no backdrop, the page stays usable underneath.
        // z-[70] sits above BottomGlassNav (z-50) and Radix dialogs (z-50)
        <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex justify-center">
          <motion.div
            role="region"
            aria-label={`Install ${APP_NAME}`}
            className="pointer-events-auto relative w-full rounded-b-3xl bg-white px-4 pb-2 text-slate-900 shadow-2xl"
            style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
            initial={{ y: "-100%" }}
            animate={{ y: 0 }}
            exit={{ y: "-100%" }}
            transition={{ duration: 0.45, ease: EASE }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.6, bottom: 0 }}
            onDragEnd={(_, info) => {
              if (info.offset.y < -50 || info.velocity.y < -500) dismiss();
            }}
          >
            <div className="flex items-center gap-3">
              {logoFailed ? (
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-lg font-bold text-white"
                  style={{ background: ACCENT_BTN }}
                  aria-hidden="true"
                >
                  {APP_NAME.charAt(0)}
                </div>
              ) : (
                <img
                  src={LOGO_SRC}
                  alt={`${APP_NAME} logo`}
                  width={44}
                  height={44}
                  onError={() => setLogoFailed(true)}
                  className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1 shadow-sm"
                />
              )}
              <div className="min-w-0 flex-1">
                <h2 id="install-title" className="text-base font-semibold leading-tight tracking-tight">
                  Install {APP_NAME}
                </h2>
                <p className="mt-0.5 text-xs leading-snug text-slate-500">
                  Quick, secure access from your home screen.
                </p>
              </div>
              <button
                type="button"
                onClick={dismiss}
                aria-label="Close"
                className="shrink-0 self-start rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ul className="mt-3 space-y-1.5">
              {BENEFITS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-2.5 text-[13px]">
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                    style={{ background: ACCENT_SOFT, color: ACCENT_BTN }}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>

            <div className="mt-3.5">
              {deferred ? (
                <button
                  type="button"
                  onClick={install}
                  className="h-11 w-full rounded-full text-sm font-semibold text-white transition-opacity hover:opacity-90"
                  style={{ background: ACCENT_BTN }}
                >
                  Install app
                </button>
              ) : (
                // iOS: same steps in Safari, Chrome, Firefox, Edge
                <ol className="grid grid-cols-3 gap-1.5 text-center text-[11px] leading-tight text-slate-600">
                  <li className="rounded-xl bg-slate-50 px-1.5 py-2.5">
                    <Share className="mx-auto mb-1 h-4 w-4" style={{ color: ACCENT_BTN }} />
                    Tap <b>Share</b>
                  </li>
                  <li className="rounded-xl bg-slate-50 px-1.5 py-2.5">
                    <SquarePlus className="mx-auto mb-1 h-4 w-4" style={{ color: ACCENT_BTN }} />
                    Choose <b>Add to Home Screen</b>
                  </li>
                  <li className="rounded-xl bg-slate-50 px-1.5 py-2.5">
                    <Check className="mx-auto mb-1 h-4 w-4" style={{ color: ACCENT_BTN }} />
                    Tap <b>Add</b>
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={dismiss}
                className="mt-1.5 h-9 w-full rounded-full text-[13px] font-medium text-slate-500 hover:bg-slate-50"
              >
                Not now
              </button>
            </div>

            <div className="mx-auto mt-1.5 h-1 w-9 rounded-full bg-slate-200" />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
