import { loadTheme, type ThemePrefs } from "@/lib/theme";

// Light / Dark / System that applies instantly and follows the device,
// but ONLY on logged-in pages. Public pages (landing, login, register, ...)
// always keep the default look, whatever the user saved in Settings.
//
// Add a path here if another logged-in page should follow the theme.
const THEMED_PREFIXES = ["/dashboard", "/pin", "/pending"];

const isThemedPath = () => {
  const path = window.location.pathname;
  return THEMED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
};

const query = () => window.matchMedia("(prefers-color-scheme: dark)");

export const resolveDark = (mode: ThemePrefs["mode"]) =>
  mode === "dark" || (mode === "system" && query().matches);

const clearMode = () => {
  const el = document.documentElement;
  el.classList.remove("dark", "light");
  el.style.colorScheme = "";
};

export const syncThemeMode = (mode: ThemePrefs["mode"]) => {
  if (!isThemedPath()) {
    clearMode(); // public page: default look
    return;
  }
  const dark = resolveDark(mode);
  const el = document.documentElement;
  el.classList.toggle("dark", dark);
  el.classList.toggle("light", !dark);
  el.style.colorScheme = dark ? "dark" : "light";
};

let started = false;

// Call once at startup (main.tsx).
export const initSystemThemeSync = () => {
  if (started || typeof window === "undefined") return;
  started = true;

  const run = () => syncThemeMode(loadTheme().mode);
  run();

  // The app is a single-page app, so re-check whenever the route changes
  (["pushState", "replaceState"] as const).forEach((k) => {
    const original = history[k];
    history[k] = function (this: History, ...args: Parameters<History["pushState"]>) {
      const result = original.apply(this, args);
      window.dispatchEvent(new Event("locationchange"));
      return result;
    } as typeof history.pushState;
  });
  window.addEventListener("locationchange", run);
  window.addEventListener("popstate", run);

  const mq = query();
  if (mq.addEventListener) mq.addEventListener("change", run);
  else (mq as any).addListener?.(run); // older Safari

  // iOS often skips the media-query event while the page is in the background
  window.addEventListener("pageshow", run);
  window.addEventListener("storage", run);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) run();
  });
};
