import type { ReactNode } from "react";
import { Check, Circle, Lock, Medal, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { TIERS, TIER_STYLE, tierMeta, type Tier } from "@/lib/tiers";
import { defaultLimits, useTierLimits } from "@/hooks/useTierLimits";
import { useDailyLimit } from "@/hooks/useDailyLimit";

// Re-exported so existing imports keep working
export { TIERS, TIER_STYLE };

// ─── Profile header (use on Settings → Personal info AND on Profile.tsx) ─────
const SEAL = Array.from({ length: 16 }).map((_, i) => {
  const a = (i * Math.PI) / 8;
  const r = i % 2 ? 9.2 : 11.2;
  return `${12 + r * Math.cos(a)},${12 + r * Math.sin(a)}`;
}).join(" ");

export const ProfileHeader = ({
  name, email, handle: handleProp, avatarUrl, initials, verified = false,
  tierLabel, tier, badges, avatarAction, action,
}: {
  name: string;
  email?: string;
  handle?: string;
  avatarUrl?: string | null;
  initials: string;
  verified?: boolean;
  tierLabel?: string;
  tier?: number;
  badges?: ReactNode;
  avatarAction?: ReactNode;
  action?: ReactNode;
}) => {
  const handle = handleProp ?? (email ? `@${email.split("@")[0].toLowerCase()}` : "");
  const meta = tier ? tierMeta(tier) : null;
  const label = tierLabel ?? (meta ? `Tier ${meta.level} · ${meta.name}` : undefined);
  return (
    <div
      className="relative overflow-hidden px-5 py-6 text-primary-foreground shadow-card"
      style={{ backgroundImage: "var(--gradient-primary)", borderRadius: "44px 34px 46px 30px / 36px 40px 34px 44px" }}
    >
      {/* fine engraved pattern */}
      <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.16]" preserveAspectRatio="xMidYMid slice" viewBox="0 0 400 160">
        {Array.from({ length: 14 }).map((_, i) => (
          <circle key={i} cx={330} cy={30} r={14 + i * 14} fill="none" stroke="#fff" strokeWidth="0.8" />
        ))}
        {Array.from({ length: 10 }).map((_, i) => (
          <circle key={`b${i}`} cx={40} cy={150} r={10 + i * 12} fill="none" stroke="#fff" strokeWidth="0.8" />
        ))}
      </svg>
      <span className="pointer-events-none absolute -right-10 -top-12 h-44 w-44 rounded-full bg-white/20 blur-3xl" />
      <span className="pointer-events-none absolute -bottom-16 left-10 h-40 w-40 rounded-full bg-black/15 blur-3xl" />

      <div className="relative flex items-center gap-4">
        {/* avatar with halo */}
        <div className="relative shrink-0">
          <span className="absolute -inset-2 rounded-full bg-white/15" />
          <span className="absolute -inset-1 rounded-full bg-white/20" />
          <div
            className="relative flex h-[76px] w-[76px] items-center justify-center overflow-hidden bg-white/25 ring-2 ring-white/60"
            style={{ borderRadius: "56% 44% 52% 48% / 48% 54% 46% 52%" }}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="font-display text-2xl font-bold">{initials}</span>
            )}
          </div>
          {avatarAction && <div className="absolute -bottom-1 -right-1 z-10">{avatarAction}</div>}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate font-display text-xl font-bold leading-tight">{name}</p>
            {verified && (
              <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" aria-label="Verified">
                <polygon points={SEAL} fill="#34d399" />
                <path d="M8 12.4l2.8 2.8L16.2 9.6" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </div>
          <p className="truncate text-sm text-white/75">{handle}</p>
          {(label || badges) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {label && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold",
                    meta ? "text-slate-900 shadow-sm" : "bg-white/20 backdrop-blur"
                  )}
                  style={meta ? { backgroundImage: meta.grad } : undefined}
                >
                  <Medal className="h-3 w-3" /> {label}
                </span>
              )}
              {badges}
            </div>
          )}
        </div>
        {action}
      </div>
    </div>
  );
};

// ─── Security gauge ──────────────────────────────────────────────────────────
export type GaugeItem = { label: string; done: boolean; hint: string };

export const SecurityGauge = ({ items }: { items: GaugeItem[] }) => {
  const n = items.length;
  const done = items.filter((i) => i.done).length;
  const R = 44;
  const C = 2 * Math.PI * R;
  const seg = C / n - 14;
  const ratio = done / n;
  const level = ratio === 1 ? "Fully protected" : ratio >= 0.75 ? "Strong" : ratio >= 0.5 ? "Good" : "Basic";
  const next = items.find((i) => !i.done);

  return (
    <div className="relative overflow-hidden rounded-3xl border border-border/60 bg-card p-5 shadow-card">
      <span className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-primary/10 blur-2xl" />
      <div className="relative flex items-center gap-5">
        <div className="relative h-[116px] w-[116px] shrink-0">
          <svg viewBox="0 0 112 112" className="h-full w-full -rotate-90" aria-hidden>
            <circle cx="56" cy="56" r="53" fill="none" strokeWidth="1.5" strokeDasharray="2 5" className="stroke-muted-foreground/30" />
            {items.map((it, i) => (
              <circle
                key={it.label} cx="56" cy="56" r={R} fill="none" strokeWidth="8" strokeLinecap="round"
                className={cn("transition-all duration-700", it.done ? "stroke-primary" : "stroke-muted")}
                strokeDasharray={`${seg} ${C - seg}`} strokeDashoffset={-(i * C) / n}
              />
            ))}
          </svg>
          <div className="absolute inset-[20px] flex flex-col items-center justify-center rounded-full bg-primary/10">
            <ShieldCheck className="h-7 w-7 text-primary" strokeWidth={1.75} />
            <span className="my-1 h-px w-8 bg-primary/30" />
            <span className="font-display text-sm font-bold tabular-nums">
              {done}<span className="text-muted-foreground">/{n}</span>
            </span>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl font-bold">{level}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {next ? next.hint : "Every protection is switched on."}
          </p>
        </div>
      </div>
      <div className="relative mt-5 grid grid-cols-2 gap-2">
        {items.map((it) => (
          <div key={it.label} className={cn("flex items-center gap-2 rounded-2xl px-3 py-2 text-xs font-medium", it.done ? "bg-primary/10 text-foreground" : "bg-muted text-muted-foreground")}>
            {it.done ? <Check className="h-3.5 w-3.5 text-primary" strokeWidth={3} /> : <Circle className="h-3.5 w-3.5" />}
            <span className="truncate">{it.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

// ─── Account tiers ───────────────────────────────────────────────────────────
export type TierFlags = { infoOk: boolean; pinOk: boolean; kycInfoOk: boolean; approved: boolean };

export const tierRequirements = (f: TierFlags) => ({
  2: [
    { label: "Add your name, phone and country", done: f.infoOk },
    { label: "Create your PIN", done: f.pinOk },
  ],
  3: [
    { label: "Add your date of birth and address", done: f.kycInfoOk },
    { label: "Get your account approved", done: f.approved },
  ],
} as Record<number, { label: string; done: boolean }[]>);

export const computeTier = (f: TierFlags) => {
  const req = tierRequirements(f);
  const l2 = req[2].every((r) => r.done);
  const l3 = l2 && req[3].every((r) => r.done);
  return l3 ? 3 : l2 ? 2 : 1;
};

// A null limit means UNLIMITED, so it must never be formatted as a number (it would show 0).
const money = (n: number | null | undefined, currency: string) => {
  if (n === null || n === undefined) return "Unlimited";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  } catch {
    return `${currency} ${n.toLocaleString()}`;
  }
};

// Small pill: metal colour + medal icon + tier name
export const TierBadge = ({ level, className, iconOnly = false }: { level: number; className?: string; iconOnly?: boolean }) => {
  const tier = tierMeta(level);
  return (
    <span
      title={iconOnly ? tier.name : undefined}
      aria-label={iconOnly ? tier.name : undefined}
      className={cn(
        "inline-flex items-center gap-1 rounded-full text-[11px] font-bold text-slate-900 shadow-sm",
        iconOnly ? "h-5 w-5 shrink-0 justify-center" : "px-2.5 py-1",
        className,
      )}
      style={{ backgroundImage: tier.grad }}
    >
      <Medal className="h-3 w-3" />
      {!iconOnly && tier.name}
    </span>
  );
};

// `level` is the tier an admin set. Without it, the tier is worked out from `flags`.
export const TierPanel = ({
  flags, currency, level: levelProp,
}: { flags: TierFlags; currency: string; level?: number }) => {
  const level = Math.min(TIERS.length, Math.max(1, Math.round(levelProp ?? computeTier(flags)) || 1));
  const { data: limitsData } = useTierLimits();
  const limits = limitsData ?? defaultLimits();
  // Real numbers from the database rule that blocks over-limit sends
  const { data: dl } = useDailyLimit();
  const usedPct = dl && dl.limit > 0 ? Math.min(100, Math.round((dl.used / dl.limit) * 100)) : 0;

  const tier = TIERS[level - 1];
  const lim = limits[level] ?? { daily: tier.daily, wallet: tier.wallet };
  const nextTier = TIERS[level] as Tier | undefined;
  const nextLim = nextTier ? limits[nextTier.level] ?? { daily: nextTier.daily, wallet: nextTier.wallet } : null;
  const req = tierRequirements(flags);
  const nextReqs = nextTier ? req[nextTier.level] ?? [] : [];
  const pct = nextReqs.length ? Math.round((nextReqs.filter((r) => r.done).length / nextReqs.length) * 100) : 100;

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-[32px] p-6 text-slate-900 shadow-card" style={{ backgroundImage: tier.grad }}>
        <span className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-white/40 blur-3xl" />
        <div className="relative flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-900/70">Your account tier</p>
            <p className="mt-1 font-display text-3xl font-bold">{tier.name}</p>
            <p className="mt-1 text-sm text-slate-900/75">{tier.tagline}</p>
          </div>
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/40 backdrop-blur"><Medal className="h-7 w-7" /></span>
        </div>
        {/* tier stepper */}
        <div className="relative mt-6 flex items-center">
          {TIERS.map((t, i) => (
            <div key={t.level} className="flex flex-1 items-center last:flex-none">
              <span className={cn("flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold", t.level <= level ? "bg-slate-900 text-white" : "bg-slate-900/15 text-slate-900")}>
                {t.level <= level ? <Check className="h-4 w-4" strokeWidth={3} /> : t.level}
              </span>
              {i < TIERS.length - 1 && <span className={cn("mx-1 h-0.5 flex-1 rounded-full", t.level < level ? "bg-slate-900" : "bg-slate-900/20")} />}
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-[11px] font-medium text-slate-900/75">
          {TIERS.map((t) => <span key={t.level}>{t.name}</span>)}
        </div>
      </div>

      <div className="rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <p className="text-sm font-semibold">Your limits</p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-muted p-3"><p className="text-xs text-muted-foreground">Daily sending</p><p translate="no" className="mt-1 font-display text-lg font-bold tabular-nums">{money(dl?.limit ?? lim.daily, currency)}</p></div>
          <div className="rounded-2xl bg-muted p-3"><p className="text-xs text-muted-foreground">Wallet balance</p><p translate="no" className="mt-1 font-display text-lg font-bold tabular-nums">{money(lim.wallet, currency)}</p></div>
        </div>
        {dl && (
          <div className="mt-3 rounded-2xl bg-muted p-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">Sent in the last 24 hours</span>
              <span className="font-semibold tabular-nums"><span translate="no" className="notranslate">{money(dl.used, currency)}</span> / <span translate="no" className="notranslate">{money(dl.limit, currency)}</span></span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-background">
              <div
                className={cn("h-full rounded-full transition-all duration-700", usedPct >= 100 ? "bg-destructive" : usedPct >= 80 ? "bg-amber-500" : "bg-primary")}
                style={{ width: `${usedPct}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {dl.remaining > 0
                ? `You can send up to ${money(dl.remaining, currency)} more today.`
                : "You've reached today's limit. It frees up as earlier sends pass 24 hours."}
            </p>
          </div>
        )}
        <ul className="mt-4 space-y-2">
          {tier.perks.map((p) => (
            <li key={p} className="flex items-center gap-2 text-sm"><Check className="h-4 w-4 text-primary" strokeWidth={3} />{p}</li>
          ))}
        </ul>
      </div>

      {nextTier && nextLim ? (
        <div className="rounded-3xl border border-border/60 bg-card p-5 shadow-card">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Unlock {nextTier.name}</p>
            <span className="text-xs font-semibold tabular-nums text-primary">{pct}%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-all duration-700" style={{ width: `${pct}%` }} />
          </div>
          <ul className="mt-4 space-y-2">
            {nextReqs.map((r) => (
              <li key={r.label} className={cn("flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm", r.done ? "bg-primary/10" : "bg-muted")}>
                <span className={cn("flex h-6 w-6 items-center justify-center rounded-full", r.done ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground")}>
                  {r.done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <Lock className="h-3 w-3" />}
                </span>
                <span className={r.done ? "text-muted-foreground line-through" : "font-medium"}>{r.label}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">Unlocks <span translate="no" className="notranslate">{money(nextLim.daily, currency)}</span> daily sending and {nextTier.perks[0].toLowerCase()}.</p>
        </div>
      ) : (
        <div className="rounded-3xl border border-border/60 bg-card p-5 text-center text-sm text-muted-foreground shadow-card">
          You're on our highest tier. Nothing left to unlock.
        </div>
      )}
    </div>
  );
};

// ─── Text size slider ────────────────────────────────────────────────────────
const SIZES = ["sm", "md", "lg"] as const;
const SIZE_LABEL = { sm: "Small", md: "Medium", lg: "Large" } as const;
const SIZE_PX = { sm: 14, md: 16, lg: 19 } as const;

export const TextSizeSlider = ({ value, onChange }: { value: "sm" | "md" | "lg"; onChange: (v: "sm" | "md" | "lg") => void }) => {
  const idx = Math.max(0, SIZES.indexOf(value));
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-3">
        <span className="text-xs font-semibold text-muted-foreground">A</span>
        <div className="relative h-10 flex-1">
          <div className="absolute left-0 right-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-muted" />
          <div className="absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-primary transition-all duration-200" style={{ width: `${(idx / 2) * 100}%` }} />
          {SIZES.map((s, i) => (
            <span key={s} className={cn("absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors", i <= idx ? "border-primary bg-primary" : "border-muted-foreground/40 bg-card")} style={{ left: `${(i / 2) * 100}%` }} />
          ))}
          <span className="absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-primary bg-background shadow-lg transition-all duration-200" style={{ left: `${(idx / 2) * 100}%` }} />
          <input
            type="range" min={0} max={2} step={1} value={idx}
            aria-label="Text size" aria-valuetext={SIZE_LABEL[value]}
            onChange={(e) => onChange(SIZES[Number(e.target.value)])}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>
        <span className="text-xl font-semibold text-muted-foreground">A</span>
      </div>
      <div className="flex justify-between px-6 text-[11px] font-medium text-muted-foreground">
        {SIZES.map((s) => <span key={s} className={s === value ? "text-foreground" : ""}>{SIZE_LABEL[s]}</span>)}
      </div>
      <div className="rounded-2xl bg-muted p-4" style={{ fontSize: SIZE_PX[value] }}>
        <p className="font-display font-bold">Preview</p>
        <p className="mt-1 text-muted-foreground">This is how text will look across the app.</p>
      </div>
    </div>
  );
};
