import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeftRight,
  ChevronRight,
  Eye,
  EyeOff,
  Landmark,
  PiggyBank,
  Plus,
  Snowflake,
  TrendingUp,
} from "lucide-react";
import FitAmount from "@/components/FitAmount";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Flag,
  PrimaryBadge,
  formatMoney as formatWalletMoney,
} from "@/lib/walletCurrencies";

const NO_SCROLLBAR = "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/* ───────────────────────── Hero (no card: the theme colour fades into the page) ───────────────────────── */

type HeroProps = {
  firstName: string;
  profileReady: boolean;
  accountType: string;
  lastFour: string;
  balanceText: string; // already formatted, e.g. "$7,837.42"
  balanceKnown: boolean;
  hidden: boolean;
  onToggleHidden: () => void;
  isFrozen: boolean;
  /** Goes back to the classic dashboard */
  onSwitch: () => void;
  /** The quick action buttons (Send, Add money, Bills, Convert) */
  children: ReactNode;
};

export const FocusHome = ({
  firstName,
  profileReady,
  accountType,
  lastFour,
  balanceText,
  balanceKnown,
  hidden,
  onToggleHidden,
  isFrozen,
  onSwitch,
  children,
}: HeroProps) => (
  <section
    aria-label="Total balance"
    data-focus-hero
    // Bleeds to the edges of the page and up to the top bar, so there is no box around it
    className="relative -mx-4 -mt-4 text-white sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8"
  >
    <div
      aria-hidden
      className="absolute inset-0"
      style={{
        // Theme colour behind the content, then a long soft fade to transparent: it lands exactly on
        // whatever the page background is, so there is no edge where the hero ends.
        background:
          "linear-gradient(180deg, hsl(var(--card-surface-dark)) 0%, hsl(var(--card-surface)) 42%, hsl(var(--card-surface)) calc(100% - 190px), hsl(var(--card-surface) / 0.72) calc(100% - 140px), hsl(var(--card-surface) / 0.4) calc(100% - 90px), hsl(var(--card-surface) / 0.14) calc(100% - 45px), hsl(var(--card-surface) / 0) 100%)",
      }}
    />

    {/* Same side padding as the page, then the same max width as the sections below it */}
    <div className="relative px-4 pb-[110px] pt-6 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-6xl">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 truncate text-sm text-white/75">
            {firstName ? (
              <>Welcome back, {firstName} 👋</>
            ) : profileReady ? (
              <>Welcome back 👋</>
            ) : (
              <Skeleton className="inline-block h-4 w-40 bg-white/25 align-middle" />
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onSwitch}
              className="flex h-9 items-center gap-1.5 rounded-full border border-white/30 px-3 text-xs font-semibold transition-colors hover:bg-white/15 active:scale-95"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" /> Dashboard
            </button>
            <button
              type="button"
              onClick={onToggleHidden}
              aria-label={hidden ? "Show balance" : "Hide balance"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 active:scale-95"
            >
              {hidden ? (
                <EyeOff className="h-[18px] w-[18px]" />
              ) : (
                <Eye className="h-[18px] w-[18px]" />
              )}
            </button>
          </div>
        </div>

        <p className="mt-6 text-sm font-medium text-white/70">
          Total available
        </p>

        {/* Fixed-height slot: showing or hiding the amount never moves what is below it */}
        <div
          className="mt-1 flex h-14 items-center overflow-hidden tabular-nums"
          translate="no"
        >
          {!balanceKnown ? (
            <Skeleton className="h-10 w-56 bg-white/25" />
          ) : (
            <div className="notranslate w-full min-w-0">
              <FitAmount
                variant="hero"
                text={hidden ? "••••••" : balanceText}
                title={balanceText}
              />
            </div>
          )}
        </div>

        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm capitalize text-white/70">
          <Landmark className="h-3.5 w-3.5" />
          <span>{accountType || "Personal"}</span>
          <span className="text-white/40">·</span>
          <span className="tracking-widest">•••• {lastFour}</span>
          {isFrozen && (
            <span
              className="ml-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold normal-case text-white"
              style={{ backgroundColor: "#ff8503" }}
            >
              <Snowflake className="h-3 w-3" /> Account Frozen
            </span>
          )}
        </p>

        {/* Quick actions sit straight under the balance */}
        <div className="mt-6 grid max-w-md grid-cols-4 gap-2 sm:gap-4">
          {children}
        </div>
      </div>
    </div>
  </section>
);

/** One quick action: a round icon button with its label underneath */
export const HeroAction = ({
  icon: Icon,
  label,
  primary = false,
  faint = false,
  className = "",
}: {
  icon: any;
  label: string;
  primary?: boolean;
  faint?: boolean;
  className?: string;
}) => (
  <span
    className={`group flex flex-col items-center gap-2 text-center ${faint ? "opacity-50" : ""} ${className}`}
  >
    <span
      className={`flex h-14 w-14 items-center justify-center rounded-full transition-transform group-active:scale-90 ${
        primary
          ? "bg-white text-[hsl(var(--card-surface-darker))] shadow-lg shadow-black/15"
          : "bg-white/20 text-white ring-1 ring-white/25 group-hover:bg-white/30"
      }`}
    >
      <Icon className="h-[22px] w-[22px]" />
    </span>
    <span className="whitespace-nowrap text-xs font-medium text-white">
      {label}
    </span>
  </span>
);

/* ───────────────────────── Active currency wallets ───────────────────────── */

export type HomeWallet = {
  id: string;
  currency: string;
  balance: number;
  primary?: boolean;
};

export const SectionTitle = ({
  title,
  to,
  linkLabel,
}: {
  title: string;
  to?: string;
  linkLabel?: string;
}) => (
  <div className="mb-3 flex items-center justify-between">
    <h2 className="font-display text-lg font-bold">{title}</h2>
    {to && (
      <Link
        to={to}
        className="inline-flex items-center text-sm font-medium text-primary"
      >
        {linkLabel || "See all"}
        <ChevronRight className="h-4 w-4" />
      </Link>
    )}
  </div>
);

export const WalletStrip = ({
  wallets,
  lastFour,
  hidden,
  loading,
  onOpen,
  addTo,
}: {
  wallets: HomeWallet[];
  lastFour: string;
  hidden: boolean;
  loading: boolean;
  onOpen: (w: HomeWallet) => void;
  addTo: string;
}) => (
  <section aria-label="Currency wallets">
    <SectionTitle title="Wallets" to={addTo} />
    <div
      className={`-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:scroll-px-0 sm:px-0 ${NO_SCROLLBAR}`}
    >
      {loading ? (
        <>
          <Skeleton className="h-[156px] w-[188px] shrink-0 rounded-3xl" />
          <Skeleton className="h-[156px] w-[188px] shrink-0 rounded-3xl" />
        </>
      ) : (
        wallets.map((w) => {
          const text = formatWalletMoney(Number(w.balance), w.currency);
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => onOpen(w)}
              className="flex h-[156px] w-[188px] shrink-0 snap-start flex-col justify-between rounded-3xl border border-border/50 bg-muted/50 p-4 text-left transition-transform active:scale-[0.98]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2.5">
                  <Flag currency={w.currency} className="h-9 w-9" />
                  <span className="text-[15px] font-semibold text-foreground/85">
                    {w.currency}
                  </span>
                </span>
                {w.primary && <PrimaryBadge />}
              </div>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Landmark className="h-3.5 w-3.5" />
                  <span>·· {lastFour}</span>
                </p>
                <p
                  translate="no"
                  title={text}
                  className="notranslate mt-1 truncate text-xl font-bold tabular-nums"
                >
                  {hidden ? "••••••" : text}
                </p>
              </div>
            </button>
          );
        })
      )}

      {!loading && (
        <Link
          to={addTo}
          className="flex h-[156px] w-[120px] shrink-0 snap-start flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-border text-muted-foreground transition-colors hover:bg-muted/40"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
            <Plus className="h-5 w-5" />
          </span>
          <span className="text-xs font-medium">Add wallet</span>
        </Link>
      )}
    </div>
  </section>
);

/* ───────────────────────── Checking / savings / retirement ───────────────────────── */

export type HomeAccountType = "checking" | "savings" | "retirement";
const ACCOUNT_META: Record<HomeAccountType, { name: string; icon: any }> = {
  checking: { name: "Checking", icon: Landmark },
  savings: { name: "Savings", icon: PiggyBank },
  retirement: { name: "Retirement", icon: TrendingUp },
};

export const AccountsStrip = ({
  types,
  states,
  currency,
  hidden,
  formatMoney,
  onOpen,
  opening,
}: {
  types: HomeAccountType[];
  states: Record<HomeAccountType, { opened: boolean; balance: number }>;
  currency: string;
  hidden: boolean;
  formatMoney: (amount: number, currency?: string) => string;
  onOpen: (t: HomeAccountType) => void;
  opening: boolean;
}) => (
  <section aria-label="Accounts">
    <SectionTitle title="Accounts" />
    <div
      className={`-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:scroll-px-0 sm:px-0 ${NO_SCROLLBAR}`}
    >
      {types.map((t) => {
        const meta = ACCOUNT_META[t];
        const Icon = meta.icon;
        const s = states[t];
        const text = formatMoney(s.balance, currency);
        return (
          <div
            key={t}
            className="flex h-[92px] min-w-[250px] flex-1 snap-start items-center gap-3 rounded-3xl border border-border/50 bg-muted/50 p-4"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary">
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{meta.name}</p>
              {s.opened ? (
                <p
                  translate="no"
                  title={text}
                  className="notranslate truncate text-base font-bold tabular-nums"
                >
                  {hidden ? "••••••" : text}
                </p>
              ) : (
                <p className="whitespace-nowrap text-xs text-muted-foreground">
                  Not opened
                </p>
              )}
            </div>
            {!s.opened && (
              <button
                type="button"
                disabled={opening}
                onClick={() => onOpen(t)}
                className="shrink-0 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity disabled:opacity-60"
              >
                Open
              </button>
            )}
          </div>
        );
      })}
    </div>
  </section>
);
