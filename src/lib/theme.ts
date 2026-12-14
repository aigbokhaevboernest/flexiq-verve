// src/lib/theme.ts
// Full-app color themes (Blue, Purple, Green, ...) + optional custom color,
// light/dark mode, corner radius and text size. Uses shadcn-style CSS variables.

export type ThemeMode = "light" | "dark" | "system";
export type TextSize = "sm" | "md" | "lg";

export interface ThemeDef {
  id: string;
  name: string;
  hex: string; // primary
  to: string; // gradient end color
}

export const THEMES: ThemeDef[] = [
  { id: "ocean", name: "Ocean Blue", hex: "#2563eb", to: "#06b6d4" },
  { id: "purple", name: "Royal Purple", hex: "#7c3aed", to: "#d946ef" },
  { id: "emerald", name: "Emerald Green", hex: "#16a34a", to: "#0d9488" },
  { id: "indigo", name: "Deep Indigo", hex: "#4f46e5", to: "#7c3aed" },
  { id: "rose", name: "Rose Red", hex: "#e11d48", to: "#f97316" },
  { id: "sunset", name: "Sunset Orange", hex: "#ea580c", to: "#f59e0b" },
  { id: "teal", name: "Teal Lagoon", hex: "#0d9488", to: "#2563eb" },
  { id: "fuchsia", name: "Candy Pink", hex: "#c026d3", to: "#ec4899" },
  { id: "gold", name: "Golden Amber", hex: "#d97706", to: "#eab308" },
  { id: "slate", name: "Midnight Slate", hex: "#475569", to: "#1e293b" },
];

export interface ThemePrefs {
  mode: ThemeMode;
  themeId: string; // a THEMES id, or "custom"
  color: string; // active primary (hex)
  radius: number; // rem
  textSize: TextSize;
}

export const DEFAULT_THEME: ThemePrefs = {
  mode: "system",
  themeId: "ocean",
  color: "#2563eb",
  radius: 1,
  textSize: "md",
};

const KEY = "app-theme-v2";
const TEXT_PX: Record<TextSize, string> = { sm: "15px", md: "16px", lg: "18px" };

export const isValidHex = (v: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());
export const themeSwatch = (t: ThemeDef) => `linear-gradient(135deg, ${t.hex}, ${t.to})`;

function hexToRgb(hex: string) {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

const hexToHsl = (hex: string) => {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHsl(r, g, b);
};

function hslToRgb(h: number, s: number, l: number) {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 };
}

function relLuminance({ r, g, b }: { r: number; g: number; b: number }) {
  const c = [r, g, b].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function resolveMode(mode: ThemeMode): "light" | "dark" {
  if (mode !== "system") return mode;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(prefs: ThemePrefs) {
  const root = document.documentElement;
  const set = (k: string, v: string) => root.style.setProperty(k, v);
  const dark = resolveMode(prefs.mode) === "dark";

  const def = THEMES.find((t) => t.id === prefs.themeId);
  const hex = isValidHex(prefs.color) ? prefs.color : DEFAULT_THEME.color;
  const { h, s, l } = hexToHsl(hex);

  // Primary (lifted on dark surfaces so it stays readable)
  const L = dark ? Math.max(l, 52) : l;
  const primary = `${h} ${s}% ${L}%`;
  const fg = relLuminance(hslToRgb(h, s, L)) > 0.4 ? "0 0% 9%" : "0 0% 100%";

  // Gradient end: the theme's own partner color, or a hue shift for custom colors
  const end = def ? hexToHsl(def.to) : { h: (h + 28) % 360, s, l: Math.max(l - 10, 22) };
  const endL = dark ? Math.max(end.l, 40) : end.l;

  set("--primary", primary);
  set("--primary-foreground", fg);
  set("--ring", primary);
  set("--gradient-primary", `linear-gradient(135deg, hsl(${primary}), hsl(${end.h} ${end.s}% ${endL}%))`);

  // Tinted surfaces so the WHOLE app feels like the chosen theme
  const sS = Math.max(10, Math.min(Math.round(s * 0.5), 32));
  if (dark) {
    set("--background", `${h} ${sS}% 6%`);
    set("--foreground", `${h} 20% 96%`);
    set("--card", `${h} ${sS}% 9%`);
    set("--card-foreground", `${h} 20% 96%`);
    set("--popover", `${h} ${sS}% 9%`);
    set("--popover-foreground", `${h} 20% 96%`);
    set("--secondary", `${h} ${sS}% 15%`);
    set("--secondary-foreground", `${h} 20% 96%`);
    set("--muted", `${h} ${sS}% 15%`);
    set("--muted-foreground", `${h} 10% 65%`);
    set("--accent", `${h} ${sS}% 18%`);
    set("--accent-foreground", `${h} 40% 92%`);
    set("--border", `${h} ${sS}% 18%`);
    set("--input", `${h} ${sS}% 18%`);
  } else {
    set("--background", `${h} ${sS}% 98%`);
    set("--foreground", `${h} 25% 9%`);
    set("--card", "0 0% 100%");
    set("--card-foreground", `${h} 25% 9%`);
    set("--popover", "0 0% 100%");
    set("--popover-foreground", `${h} 25% 9%`);
    set("--secondary", `${h} ${sS}% 95%`);
    set("--secondary-foreground", `${h} 25% 12%`);
    set("--muted", `${h} ${sS}% 95%`);
    set("--muted-foreground", `${h} 10% 42%`);
    set("--accent", `${h} ${sS + 8}% 93%`);
    set("--accent-foreground", `${h} ${s}% 22%`);
    set("--border", `${h} ${sS}% 90%`);
    set("--input", `${h} ${sS}% 90%`);
  }

  set("--radius", `${prefs.radius}rem`);
  root.style.fontSize = TEXT_PX[prefs.textSize];
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
}

export function loadTheme(): ThemePrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_THEME, ...JSON.parse(raw) };
  } catch {}
  return DEFAULT_THEME;
}

export function saveTheme(prefs: ThemePrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {}
}

/** Call once at app start (main.tsx). Returns a cleanup function. */
export function initTheme() {
  applyTheme(loadTheme());
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  const onChange = () => {
    const p = loadTheme();
    if (p.mode === "system") applyTheme(p);
  };
  mq?.addEventListener?.("change", onChange);
  return () => mq?.removeEventListener?.("change", onChange);
}
