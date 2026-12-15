import { loadTheme, type ThemePrefs } from "@/lib/theme";

// Makes Light / Dark / System apply instantly and keeps "System" following the device,
// without a refresh. Independent of applyTheme, so it also fixes mode drift.

const query = () => window.matchMedia("(prefers-color-scheme: dark)");

export const resolveDark = (mode: ThemePrefs["mode"]) =>
  mode === "dark" || (mode === "system" && query().matches);

export const syncThemeMode = (mode: ThemePrefs["mode"]) => {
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
