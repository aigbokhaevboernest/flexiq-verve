import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Bolt, Maximize, Check, Share, SquarePlus, X } from "lucide-react";

/* ───────────── Settings ───────────── */
const APP_NAME = "Flexiq Verve";
const LOGO_SRC = "/logo.png";
const ACCENT = "hsl(206 85% 62%)"; // icons (your primary blue)
const ACCENT_SOFT = "hsl(206 85% 62% / 0.14)"; // icon circles
const ACCENT_BTN = "hsl(206 85% 42%)"; // darker blue so white button text stays readable
const SHOW_DELAY_MS = 1500;
const RETRY_MS = 2000; // re-check every 2s if another dialog is blocking
const MAX_RETRIES = 30; // stop retrying after ~60s
// Only these pages may show the prompt. Everything else (send, withdraw,
// wallets, support, ...) never shows it.
const ALLOWED_PATHS = ["/dashboard", "/login", "/signup", "/pin", "/pending"];
/* ──────────────────────────────────── */

const EASE = [0.22, 1, 0.36, 1] as const;
const KEY_INSTALLED = "install-prompt-installed"; // localStorage: set once the app is installed
const KEY_SHOWN = "install-prompt-shown"; // sessionStorage: once per visit (session)

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
const ssGet = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ssSet = (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch {} };

const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches ||
  (navigator as any).standalone === true;

const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); // iPadOS

// Chrome / Firefox / Edge on iOS can't add to home screen; only Safari can.
const isIOSSafari = () => isIOS() && !/crios|fxios|edgios|opios|gsa/i.test(navigator.userAgent);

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
  const ios = typeof navigator !== "undefined" && isIOS();
  const iosSafari = typeof navigator !== "undefined" && isIOSSafari();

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

  // Eligibility: shows on every visit until the app is installed
  useEffect(() => {
    if (isStandalone() || lsGet(KEY_INSTALLED)) return;
    const t = setTimeout(() => setReady(true), SHOW_DELAY_MS);
    return () => clearTimeout(t);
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

  // Closing hides it for this visit only; it returns next visit until installed
  const dismiss = useCallback(() => setOpen(false), []);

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
        // z-[70] sits above BottomGlassNav (z-50) and Radix dialogs (z-50)
        <div className="fixed inset-0 z-[70] flex items-end justify-center">
          <motion.div
            className="absolute inset-0 bg-black/45"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={dismiss}
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-title"
            className="relative w-full max-w-md rounded-t-[28px] bg-white px-6 pt-3 text-slate-900 shadow-2xl"
            style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ duration: 0.45, ease: EASE }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 90 || info.velocity.y > 500) dismiss();
            }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200" />

            <button
              type="button"
              onClick={dismiss}
              aria-label="Close"
              className="absolute right-4 top-4 rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex flex-col items-center text-center">
              <img
                src={LOGO_SRC}
                alt={`${APP_NAME} logo`}
                className="h-20 w-20 rounded-[22px] border border-slate-200 bg-white object-contain p-2 shadow-sm"
              />
              <h2 id="install-title" className="mt-4 text-2xl font-semibold tracking-tight">
                Install {APP_NAME}
              </h2>
              <p className="mt-1.5 max-w-xs text-sm text-slate-500">
                Add the app to your home screen for quick, secure access to your account.
              </p>
            </div>

            <ul className="mt-5 space-y-2.5">
              {BENEFITS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-sm">
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-full"
                    style={{ background: ACCENT_SOFT, color: ACCENT_BTN }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>

            <div className="mt-6">
              {deferred ? (
                <button
                  type="button"
                  onClick={install}
                  className="h-12 w-full rounded-full text-base font-semibold text-white transition-opacity hover:opacity-90"
                  style={{ background: ACCENT_BTN }}
                >
                  Install app
                </button>
              ) : iosSafari ? (
                <ol className="grid grid-cols-3 gap-2 text-center text-xs text-slate-600">
                  <li className="rounded-2xl bg-slate-50 px-2 py-3">
                    <Share className="mx-auto mb-1.5 h-5 w-5" style={{ color: ACCENT_BTN }} />
                    Tap <b>Share</b> at the bottom
                  </li>
                  <li className="rounded-2xl bg-slate-50 px-2 py-3">
                    <SquarePlus className="mx-auto mb-1.5 h-5 w-5" style={{ color: ACCENT_BTN }} />
                    Choose <b>Add to Home Screen</b>
                  </li>
                  <li className="rounded-2xl bg-slate-50 px-2 py-3">
                    <Check className="mx-auto mb-1.5 h-5 w-5" style={{ color: ACCENT_BTN }} />
                    Tap <b>Add</b>
                  </li>
                </ol>
              ) : (
                <p className="rounded-2xl bg-slate-50 px-4 py-3 text-center text-sm text-slate-600">
                  To install, open this page in <b>Safari</b>, then tap Share and Add to Home Screen.
                </p>
              )}

              <button
                type="button"
                onClick={dismiss}
                className="mt-3 h-11 w-full rounded-full text-sm font-medium text-slate-500 hover:bg-slate-50"
              >
                Not now
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
