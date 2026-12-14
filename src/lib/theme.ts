// src/lib/theme.ts
// Runtime theme engine: primary color, light/dark/system, corner radius, text size.
// Works with shadcn-style CSS variables (--primary, --primary-foreground, --ring, --radius).

export type ThemeMode = "light" | "dark" | "system";
export type TextSize = "sm" | "md" | "lg";

export interface ThemePrefs {
  mode: ThemeMode;
  color: string; // hex, e.g. "#16a34a"
  radius: number; // rem
  textSize: TextSize;
}

export const DEFAULT_THEME: ThemePrefs = {
  mode: "system",
  color: "#16a34a",
  radius: 1,
  textSize: "md",
};

export const PRESET_COLORS: { name: string; hex: string }[] = [
  { name: "Emerald", hex: "#16a34a" },
  { name: "Ocean", hex: "#2563eb" },
  { name: "Violet", hex: "#7c3aed" },
  { name: "Rose", hex: "#e11d48" },
  { name: "Amber", hex: "#d97706" },
  { name: "Teal", hex: "#0d9488" },
  { name: "Orange", hex: "#ea580c" },
  { name: "Slate", hex: "#475569" },
];

const KEY = "app-theme-v1";
const TEXT_PX: Record<TextSize, string> = { sm: "15px", md: "16px", lg: "18px" };

export const isValidHex = (v: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());

function hexToRgb(hex: string) {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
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
  const dark = resolveMode(prefs.mode) === "dark";
  const safeHex = isValidHex(prefs.color) ? prefs.color : DEFAULT_THEME.color;
  const { r, g, b } = hexToRgb(safeHex);
  const { h, s, l } = rgbToHsl(r, g, b);

  // keep the color readable on dark surfaces
  const L = dark ? Math.max(l, 48) : l;
  const primary = `${h} ${s}% ${L}%`;
  const fg = relLuminance(hslToRgb(h, s, L)) > 0.4 ? "0 0% 9%" : "0 0% 100%";

  root.style.setProperty("--primary", primary);
  root.style.setProperty("--primary-foreground", fg);
  root.style.setProperty("--ring", primary);
  root.style.setProperty(
    "--gradient-primary",
    `linear-gradient(135deg, hsl(${h} ${s}% ${L}%), hsl(${(h + 28) % 360} ${s}% ${Math.max(L - 10, 22)}%))`
  );
  root.style.setProperty("--radius", `${prefs.radius}rem`);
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
