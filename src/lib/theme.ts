/**
 * Theme preferences for Flexiq Verve.
 * Persists to localStorage and applies CSS variables on :root.
 * Official brand primary: #4AABF0 / hsl(206 85% 62%).
 * Secondary color is fully supported.
 */

export type ThemeMode = "light" | "dark" | "system";
export type TextSize = "sm" | "md" | "lg";

export type ThemePrefs = {
  mode: ThemeMode;
  /** Primary brand hex, e.g. #4AABF0 */
  color: string;
  /** Secondary / accent hex */
  secondary: string;
  fontSize: TextSize;
};

export type ThemeDef = {
  id: string;
  name: string;
  primary: string;
  secondary: string;
};

const STORAGE_KEY = "flexiq:theme";

/** Official Flexiq Verve brand primary — never indigo/violet/purple as default. */
export const BRAND_PRIMARY = "#4AABF0";

/** Legacy defaults that must never be restored as "default". */
const LEGACY_PRIMARY = new Set([
  "#6366f1", "#6366F1",
  "#8b5cf6", "#8B5CF6",
  "#7c3aed", "#7C3AED",
  "#4f46e5", "#4F46E5",
]);

export const PRESET_COLORS: { name: string; hex: string }[] = [
  { name: "Brand Blue", hex: BRAND_PRIMARY },
  { name: "Sky", hex: "#38bdf8" },
  { name: "Blue", hex: "#3b82f6" },
  { name: "Cyan", hex: "#06b6d4" },
  { name: "Teal", hex: "#14b8a6" },
  { name: "Emerald", hex: "#10b981" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Rose", hex: "#f43f5e" },
];

export const SECONDARY_PRESETS: { name: string; hex: string }[] = [
  { name: "Mint", hex: "#2dd4bf" },
  { name: "Sky", hex: "#38bdf8" },
  { name: "Coral", hex: "#fb7185" },
  { name: "Lime", hex: "#a3e635" },
  { name: "Orange", hex: "#fb923c" },
  { name: "Fuchsia", hex: "#e879f9" },
  { name: "Slate", hex: "#94a3b8" },
  { name: "Gold", hex: "#fbbf24" },
];

export const THEMES: ThemeDef[] = [
  { id: "brand", name: "Brand Blue", primary: BRAND_PRIMARY, secondary: "#2dd4bf" },
  { id: "ocean", name: "Ocean", primary: "#3b82f6", secondary: "#38bdf8" },
  { id: "sunset", name: "Sunset", primary: "#f43f5e", secondary: "#fb923c" },
  { id: "forest", name: "Forest", primary: "#10b981", secondary: "#a3e635" },
  { id: "teal", name: "Teal", primary: "#14b8a6", secondary: "#2dd4bf" },
];

export const DEFAULT_THEME: ThemePrefs = {
  mode: "system",
  color: BRAND_PRIMARY,
  secondary: "#2dd4bf",
  fontSize: "md",
};

export function isValidHex(v: string): boolean {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v.trim());
}

function normalizePrimary(hex: string | undefined | null): string {
  if (!hex || !isValidHex(hex)) return DEFAULT_THEME.color;
  const t = hex.trim();
  // Old purple/indigo defaults → official brand blue
  if (LEGACY_PRIMARY.has(t)) return BRAND_PRIMARY;
  return t;
}

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: l * 100 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let hue = 0;
  switch (max) {
    case r:
      hue = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      break;
    case g:
      hue = ((b - r) / d + 2) / 6;
      break;
    default:
      hue = ((r - g) / d + 4) / 6;
  }
  return { h: hue * 360, s: s * 100, l: l * 100 };
}

function hslString({ h, s, l }: { h: number; s: number; l: number }) {
  return `${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}%`;
}

function resolveMode(mode: ThemeMode): "light" | "dark" {
  if (mode === "light" || mode === "dark") return mode;
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function loadTheme(): ThemePrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_THEME };
    const parsed = JSON.parse(raw) as Partial<ThemePrefs>;
    const color = normalizePrimary(parsed.color);
    return {
      mode: parsed.mode === "light" || parsed.mode === "dark" || parsed.mode === "system" ? parsed.mode : DEFAULT_THEME.mode,
      color,
      secondary: isValidHex(parsed.secondary || "") ? parsed.secondary! : DEFAULT_THEME.secondary,
      fontSize: parsed.fontSize === "sm" || parsed.fontSize === "lg" ? parsed.fontSize : "md",
    };
  } catch {
    return { ...DEFAULT_THEME };
  }
}

export function saveTheme(prefs: ThemePrefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore quota */
  }
}

export function themeSwatch(hex: string) {
  return { backgroundColor: hex };
}

export function applyTheme(prefs: ThemePrefs) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const resolved = resolveMode(prefs.mode);

  root.classList.toggle("dark", resolved === "dark");
  root.dataset.theme = resolved;
  root.dataset.themeMode = prefs.mode;

  const primary = hexToHsl(prefs.color);
  const secondary = hexToHsl(prefs.secondary);
  const glow = { ...primary, l: Math.min(primary.l + 12, 85) };

  root.style.setProperty("--primary", hslString(primary));
  root.style.setProperty("--primary-foreground", primary.l > 55 ? "230 35% 12%" : "0 0% 100%");
  root.style.setProperty("--primary-glow", hslString(glow));
  root.style.setProperty("--ring", hslString(primary));
  root.style.setProperty("--sidebar-primary", hslString(primary));
  root.style.setProperty("--sidebar-accent-foreground", hslString(primary));
  root.style.setProperty("--sidebar-ring", hslString(primary));

  // Primary balance card: the theme colour, held dark enough for white text.
  // The default brand blue keeps the card's original look (#3d76ca).
  const isBrand = prefs.color.trim().toLowerCase() === BRAND_PRIMARY.toLowerCase();
  const cardL = Math.min(primary.l, 48);
  const cardS = Math.max(45, Math.min(primary.s, 78));
  const cardSurface = isBrand ? "214 58% 52%" : hslString({ h: primary.h, s: cardS, l: cardL });
  const cardDark = isBrand ? "216 58% 44%" : hslString({ h: primary.h, s: cardS, l: Math.max(cardL - 8, 18) });
  const cardDarker = isBrand ? "216 59% 40%" : hslString({ h: primary.h, s: cardS, l: Math.max(cardL - 12, 14) });
  root.style.setProperty("--card-surface", cardSurface);
  root.style.setProperty("--card-surface-dark", cardDark);
  root.style.setProperty("--card-surface-darker", cardDarker);

  // Secondary: keep a soft surface tint + readable foreground
  const softSecondary = {
    h: secondary.h,
    s: Math.min(secondary.s, 70),
    l: resolved === "dark" ? 22 : 92,
  };
  const secondaryFg = {
    h: secondary.h,
    s: Math.min(secondary.s + 10, 80),
    l: resolved === "dark" ? 85 : 22,
  };
  root.style.setProperty("--secondary", hslString(softSecondary));
  root.style.setProperty("--secondary-foreground", hslString(secondaryFg));
  root.style.setProperty("--accent", hslString(secondary));
  root.style.setProperty(
    "--accent-foreground",
    secondary.l > 55 ? "230 35% 12%" : "0 0% 100%",
  );

  root.style.setProperty(
    "--gradient-primary",
    `linear-gradient(135deg, hsl(${hslString(primary)}), hsl(${hslString(glow)}))`,
  );

  const fontMap: Record<TextSize, string> = { sm: "15px", md: "16px", lg: "17px" };
  root.style.fontSize = fontMap[prefs.fontSize] || fontMap.md;
}

/** Apply saved theme as early as possible (import side-effect safe). */
export function bootstrapTheme() {
  try {
    applyTheme(loadTheme());
  } catch {
    /* ignore */
  }
}

if (typeof window !== "undefined") {
  bootstrapTheme();
  // Re-apply when OS scheme changes while mode is system
  try {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const prefs = loadTheme();
      if (prefs.mode === "system") applyTheme(prefs);
    };
    mq.addEventListener?.("change", onChange);
  } catch {
    /* ignore */
  }
}
