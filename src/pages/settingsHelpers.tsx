import { useState, type ComponentType, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AlertTriangle, ChevronLeft, ChevronRight, X } from "lucide-react";

export const ADMIN_EMAIL = "support@flexiqverve.com";
export const PIN_LENGTH = 4;
export type Icon = ComponentType<{ className?: string }>;
export type View = "home" | "profile" | "security" | "password" | "change-pin" | "forgot-pin" | "appearance" | "notifications" | "privacy" | "region";
export type ModalKind = null | "logout" | "logoutAll" | "deactivate";

export function usePref<T>(key: string, initial: T): [T, (v: T) => void] {
  const [val, setVal] = useState<T>(() => {
    try { const raw = localStorage.getItem(`pref:${key}`); return raw !== null ? (JSON.parse(raw) as T) : initial; } catch { return initial; }
  });
  const set = (v: T) => { setVal(v); try { localStorage.setItem(`pref:${key}`, JSON.stringify(v)); } catch {} };
  return [val, set];
}

export const Toggle = ({ checked, onChange, label, locked }: { checked: boolean; onChange?: (v: boolean) => void; label: string; locked?: boolean }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={locked}
    onClick={() => { if (!locked && onChange) onChange(!checked); }}
    className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-muted-foreground/25", locked && "cursor-not-allowed opacity-70")}>
    <span className={cn("absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform", checked && "translate-x-5")} />
  </button>
);

export const Row = ({ icon: IconCmp, title, hint, right, onClick, danger }: { icon: Icon; title: string; hint?: string; right?: ReactNode; onClick?: () => void; danger?: boolean }) => {
  const body = (
    <>
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", danger ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary")}>
        <IconCmp className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-[15px] font-semibold", danger && "text-destructive")}>{title}</span>
        {hint && <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{hint}</span>}
      </span>
      {right}
      {onClick && !right && (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ChevronRight className="h-4 w-4" />
        </span>
      )}
    </>
  );
  const cls = "flex w-full items-center gap-4 px-4 py-3.5 text-left";
  return onClick ? <button type="button" onClick={onClick} className={cn(cls, "transition-colors hover:bg-muted/50")}>{body}</button> : <div className={cls}>{body}</div>;
};

export const Group = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section>
    {title && <h3 className="mb-2 px-2 text-xs font-semibold text-muted-foreground">{title}</h3>}
    <div className="divide-y divide-border/50 overflow-hidden rounded-3xl border border-border/60 bg-card shadow-card">{children}</div>
  </section>
);

export const Segmented = <T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; icon?: Icon }[]; onChange: (v: T) => void }) => (
  <div className="grid gap-1 rounded-2xl bg-muted p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
    {options.map((o) => (
      <button key={o.value} type="button" onClick={() => onChange(o.value)}
        className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-medium", value === o.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground")}>
        {o.icon && <o.icon className="h-4 w-4" />}{o.label}
      </button>
    ))}
  </div>
);

export const ConfirmModal = ({ open, title, children, confirmLabel, danger, loading, onConfirm, onCancel }: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string;
  danger?: boolean; loading?: boolean; onConfirm: () => void; onCancel: () => void;
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/60 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] pt-4 backdrop-blur-sm sm:items-center sm:pb-8" onClick={onCancel}>
      <div role="dialog" aria-modal="true" className="relative mb-2 w-full max-w-md rounded-3xl border border-border/60 bg-background p-6 shadow-elev" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onCancel} aria-label="Close" className="absolute right-4 top-4 p-1 text-muted-foreground"><X className="h-4 w-4" /></button>
        <div className="mb-4 flex items-center gap-3">
          <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl", danger ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-500")}>
            <AlertTriangle className="h-5 w-5" />
          </span>
          <h3 className="font-display text-lg font-bold">{title}</h3>
        </div>
        <div className="space-y-2 text-sm text-muted-foreground">{children}</div>
        <div className="mt-6 flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onCancel}>Cancel</Button>
          <Button disabled={loading} variant={danger ? "destructive" : "default"} className={cn("flex-1", !danger && "bg-gradient-primary")} onClick={onConfirm}>
            {loading ? "Please wait…" : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};

export const SubHeader = ({ title, subtitle, onBack }: { title: string; subtitle?: string; onBack: () => void }) => (
  <div>
    <button onClick={onBack} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full bg-muted"><ChevronLeft className="h-5 w-5" /></button>
    <h1 className="mt-5 font-display text-2xl font-bold sm:text-3xl">{title}</h1>
    {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
  </div>
);

export const POPULAR_LANGS = [
  { code: "en", label: "English", flag: "🇺🇸" },
  { code: "es", label: "Español", flag: "🇪🇸" },
  { code: "fr", label: "Français", flag: "🇫🇷" },
  { code: "de", label: "Deutsch", flag: "🇩🇪" },
  { code: "it", label: "Italiano", flag: "🇮🇹" },
  { code: "pt", label: "Português", flag: "🇵🇹" },
  { code: "nl", label: "Nederlands", flag: "🇳🇱" },
  { code: "pl", label: "Polski", flag: "🇵🇱" },
  { code: "hu", label: "Magyar", flag: "🇭🇺" },
  { code: "ro", label: "Română", flag: "🇷🇴" },
  { code: "sv", label: "Svenska", flag: "🇸🇪" },
  { code: "el", label: "Ελληνικά", flag: "🇬🇷" },
  { code: "cs", label: "Čeština", flag: "🇨🇿" },
  { code: "uk", label: "Українська", flag: "🇺🇦" },
  { code: "ru", label: "Русский", flag: "🇷🇺" },
  { code: "tr", label: "Türkçe", flag: "🇹🇷" },
  { code: "ar", label: "العربية", flag: "🇸🇦" },
  { code: "he", label: "עברית", flag: "🇮🇱" },
  { code: "hi", label: "हिन्दी", flag: "🇮🇳" },
  { code: "bn", label: "বাংলা", flag: "🇧🇩" },
  { code: "zh-CN", label: "中文 (简体)", flag: "🇨🇳" },
  { code: "ja", label: "日本語", flag: "🇯🇵" },
  { code: "ko", label: "한국어", flag: "🇰🇷" },
  { code: "vi", label: "Tiếng Việt", flag: "🇻🇳" },
  { code: "th", label: "ไทย", flag: "🇹🇭" },
  { code: "id", label: "Bahasa Indonesia", flag: "🇮🇩" },
  { code: "sw", label: "Kiswahili", flag: "🇰🇪" },
];
// Listed in this order, after the ones above
export const MORE_LANGS = [
  { code: "af", label: "Afrikaans", flag: "🇿🇦" },
  { code: "am", label: "Amharic", flag: "🇪🇹" },
  { code: "az", label: "Azerbaijani", flag: "🇦🇿" },
  { code: "be", label: "Belarusian", flag: "🇧🇾" },
  { code: "bg", label: "Bulgarian", flag: "🇧🇬" },
  { code: "hr", label: "Croatian", flag: "🇭🇷" },
  { code: "da", label: "Danish", flag: "🇩🇰" },
  { code: "fi", label: "Finnish", flag: "🇫🇮" },
  { code: "no", label: "Norwegian", flag: "🇳🇴" },
  { code: "ur", label: "Urdu", flag: "🇵🇰" },
  { code: "zu", label: "Zulu", flag: "🇿🇦" },
  { code: "ha", label: "Hausa", flag: "🇳🇬" },
  { code: "yo", label: "Yorùbá", flag: "🇳🇬" },
  { code: "ig", label: "Igbo", flag: "🇳🇬" },
];
export const popularCodes = new Set(POPULAR_LANGS.map((l) => l.code));
export const LANGS = [...POPULAR_LANGS, ...MORE_LANGS];

export const SELECT_CLS =
  "mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring [color-scheme:light_dark] [&_option]:bg-background [&_option]:text-foreground";
