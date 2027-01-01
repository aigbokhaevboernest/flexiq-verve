import { sumTransactions, txDirection } from "@/lib/txStats";
import { TX_STATUS, txStatusKey } from "@/lib/txStatus";
import { FlowStatsCard } from "@/components/dashboard/FlowStatsCard";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  WalletCards,
  ArrowUpRight,
  Banknote,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  Landmark,
  Receipt,
  Send,
  Snowflake,
  TrendingUp,
  Wallet,
  HandCoins,
  Lock,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAccount, useOpenAccount, formatMoney } from "@/hooks/useAccount";
import type { SecondaryAccountType } from "@/hooks/useAccount";
import { getSecondaryAccountTypes } from "@/lib/accountTypes";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/EmptyState";
import AttentionStrip from "@/components/dashboard/AttentionStrip";
import AccountCarousel from "@/components/dashboard/AccountCarousel";
import { SendChooserModal } from "@/components/dashboard/SendChooserModal";
import FitAmount from "@/components/FitAmount";
import CardFace, { cardThemes } from "@/components/cards/CardFace";
import {
  FocusHome,
  HeroAction,
  WalletStrip,
  AccountsStrip,
  SectionTitle,
} from "@/components/dashboard/FocusHome";
import HomeStylePicker, { HomeStyleButton } from "@/components/dashboard/HomeStylePicker";

const STYLE_KEY = "flexiq:home-style";

// Dashboard card is shown small: drawn at 340px wide, scaled to ~72%
const CARD_W = 340;
const CARD_SCALE = 0.72;

const quickActions: Array<{
  icon: any;
  label: string;
  to: string;
  disabled?: boolean;
  /** "send" opens the Local / Digital / Wire / FX chooser instead of navigating */
  action?: "send";
  /** Stays faint when the account is frozen/suspended, but still navigates */
  allowWhenFrozen?: boolean;
}> = [
  { icon: Send, label: "Send", to: "/dashboard/send", action: "send" },
  { icon: Wallet, label: "Add money", to: "/dashboard/receive", allowWhenFrozen: true },
  { icon: HandCoins, label: "Request", to: "/dashboard/request" },
  { icon: ArrowLeftRight, label: "Convert", to: "/dashboard/convert" },
];

/**
 * Primary card theme: the app theme colour (see applyTheme) with white text in both light and
 * dark mode. Solid colors only — no
 * gradients, blur or stacked translucent layers.
 */
const cardTheme = {
  surface: "bg-[hsl(var(--card-surface))] text-white border border-white/10",
  muted: "text-white/70",
  eyeBtn: "border border-white/30 hover:bg-white/15",
  tile: "bg-white/15 hover:bg-white/20",
  iconChip: "bg-white/20 text-white",
  skeleton: "bg-white/25",
  // Darker shade of the theme colour behind "Lock funds"
  footer:
    "bg-[hsl(var(--card-surface-dark))] border-t border-white/15 hover:bg-[hsl(var(--card-surface-darker))]",
};

/** Mask account number — show only last 4 digits: •••• •••• 7890 */
const maskAccountNumber = (raw?: string | null): string => {
  if (!raw) return "—";
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return raw;
  const last4 = digits.slice(-4);
  const hiddenCount = digits.length - 4;
  // Group masked digits in blocks of 4 for readability
  const maskedBlocks = "•".repeat(hiddenCount).match(/.{1,4}/g) || [];
  return [...maskedBlocks, last4].join(" ");
};

const DashboardHome = () => {
  const [hidden, setHidden] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  // Home style ("classic" or "focus"), remembered on this device
  const [homeStyle, setHomeStyle] = useState(() => {
    try { return localStorage.getItem(STYLE_KEY) === "focus" ? "focus" : "classic"; } catch { return "classic"; }
  });
  const reduceMotion = useReducedMotion();
  const [pickerOpen, setPickerOpen] = useState(false);
  // Opens the chooser instead of switching straight away
  const switchStyle = () => setPickerOpen(true);
  const saveStyle = (next: "classic" | "focus") => {
    setHomeStyle(next);
    try { localStorage.setItem(STYLE_KEY, next); } catch { /* ignore */ }
    setPickerOpen(false);
  };
  const [cardIndex, setCardIndex] = useState(0);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: profile, isLoading: profLoading } = useAccount();
  const openAccount = useOpenAccount();
  const queryClient = useQueryClient();

  const isFrozen = profile?.frozen === true;

  const handleFrozenAction = () => {
    toast("Account unavailable", {
      description: "Your account has been frozen. Please contact support.",
      duration: 5000,
      icon: <Snowflake className="h-4 w-4" style={{ color: "#0B6E99" }} />,
      style: {
        background: "#ffffff",
        color: "#0f172a",
        border: "1.5px solid #A7E8FF",
        boxShadow: "0 8px 24px rgba(167,232,255,0.45)",
      },
      classNames: {
        title: "text-slate-900 font-bold",
        description: "text-slate-600",
      },
    });
  };

  useEffect(() => {
    if (profLoading) return;
    if (!profile) return;
    if ((profile as any)?.status === "blocked") {
      toast.error("Account blocked", {
        description: "Your account has been blocked. Please contact support.",
        duration: 3000,
      });
      setTimeout(() => {
        supabase.auth.signOut().then(() => {
          window.location.href = "/login";
        });
      }, 3000);
    }
  }, [profLoading]);

  useEffect(() => {
    if (!user) return;
    const cacheKey = `profileCache:${user.id}`;
    const channel = supabase
      .channel("profile-realtime")
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
          filter: `id=eq.${user.id}`,
        },
        () => {
          try { localStorage.removeItem(cacheKey); } catch {}
          queryClient.invalidateQueries({ queryKey: ["profile", user.id] });
          queryClient.invalidateQueries({ queryKey: ["stats", user.id] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transactions", filter: `user_id=eq.${user.id}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["stats", user.id] });
          queryClient.invalidateQueries({ queryKey: ["recent-tx", user.id] });
          queryClient.invalidateQueries({ queryKey: ["transactions", user.id] });
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, queryClient]);

  const { data: txs, isPending: txsLoading } = useQuery({
    queryKey: ["recent-tx", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase
        .from("transactions")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(6);
      return data || [];
    },
  });

  // Same query key as the Cards page, so both share one cache.
  const { data: cards = [], isLoading: cardLoading } = useQuery<any[]>({
    queryKey: ["cards", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("cards")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at");
      return data || [];
    },
  });

  const { data: walletRows = [], isLoading: walletsLoading } = useQuery<
    { id: string; currency: string; balance: number }[]
  >({
    queryKey: ["currency-wallets", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("currency_wallets")
        .select("id,currency,balance")
        .eq("user_id", user!.id)
        .order("created_at");
      if (error) throw error;
      return data || [];
    },
  });

  const { data: statRows, isLoading: statsLoading } = useQuery({
    queryKey: ["stats", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase
        .from("transactions")
        .select("amount,type,status,currency,description,metadata")
        .eq("user_id", user!.id);

      return (data || []) as any[];
    },
  });

  // This month's money in / out, for the line under the balance
  const { data: monthRows } = useQuery({
    queryKey: ["month-stats", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const start = new Date();
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      const { data } = await supabase
        .from("transactions")
        .select("amount,type,status,currency,description,metadata")
        .eq("user_id", user!.id)
        .gte("created_at", start.toISOString());
      return (data || []) as any[];
    },
  });
  const monthStats = useMemo(
    () => (monthRows ? sumTransactions(monthRows, (profile as any)?.currency || null) : undefined),
    [monthRows, profile],
  );
  const monthLine = monthStats ? (
    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs opacity-80" translate="no">
      <span>↓ {hidden ? "••••" : formatMoney(monthStats.inSum, ((profile as any)?.currency as string) || "USD")} in</span>
      <span>↑ {hidden ? "••••" : formatMoney(Math.abs(monthStats.outSum), ((profile as any)?.currency as string) || "USD")} out</span>
      <span className="opacity-70">this month</span>
    </p>
  ) : null;

  const stats = useMemo(
    () => (statRows ? sumTransactions(statRows, (profile as any)?.currency || null) : undefined),
    [statRows, profile],
  );

  const profileReady = !!profile && !profLoading;
  const firstName = (profile as any)?.first_name?.trim() || "";
  const currency = (profile as any)?.currency || null;
  const accountNumber = (profile as any)?.account_number || null;
  const balanceKnown = profile && (profile as any).balance != null;

  // Per-account persisted state, sourced straight from the profile row —
  // this is what makes "opened" and each balance survive a refresh, and
  // never fall back to the default placeholder once opened.
  const checkingOpened = (profile as any)?.checking_opened === true;
  const savingsOpened = (profile as any)?.savings_opened === true;
  const retirementOpened = (profile as any)?.retirement_opened === true;
  const checkingBalance = Number((profile as any)?.checking_balance ?? 0);
  const savingsBalance = Number((profile as any)?.savings_balance ?? 0);
  const retirementBalance = Number((profile as any)?.retirement_balance ?? 0);

  // Primary card balance is the aggregate of the primary account's own
  // balance plus any opened secondary accounts — recalculates automatically
  // whenever any of these change (e.g. an admin funds a secondary account).
  const balanceValue = useMemo(() => {
    const own = balanceKnown ? Number((profile as any).balance) : 0;
    const checkingPart = checkingOpened ? checkingBalance : 0;
    const savingsPart = savingsOpened ? savingsBalance : 0;
    const retirementPart = retirementOpened ? retirementBalance : 0;
    return own + checkingPart + savingsPart + retirementPart;
  }, [
    balanceKnown,
    profile,
    checkingOpened,
    savingsOpened,
    retirementOpened,
    checkingBalance,
    savingsBalance,
    retirementBalance,
  ]);

  // Stable masked account number — only recomputes when accountNumber changes, no flicker
  const maskedAccountNumber = useMemo(() => maskAccountNumber(accountNumber), [accountNumber]);
  const lastFour = useMemo(
    () => (accountNumber ? String(accountNumber).replace(/\D/g, "").slice(-4) : "----"),
    [accountNumber]
  );

  // Which secondary cards to show alongside the primary card, based on the
  // signup account_type. Always 2, never duplicates signup type, never
  // shows business as a secondary card.
  const secondaryAccountTypes = useMemo(
    () => getSecondaryAccountTypes((profile as any)?.account_type),
    [(profile as any)?.account_type]
  );

  const accountStates = useMemo(
    () => ({
      checking: { opened: checkingOpened, balance: checkingBalance },
      savings: { opened: savingsOpened, balance: savingsBalance },
      retirement: { opened: retirementOpened, balance: retirementBalance },
    }),
    [
      checkingOpened,
      checkingBalance,
      savingsOpened,
      savingsBalance,
      retirementOpened,
      retirementBalance,
    ]
  );

  const handleOpenAccount = (type: SecondaryAccountType) => {
    openAccount.mutate(type, {
      onError: () => {
        toast.error("Couldn't open account", {
          description: "Please try again in a moment.",
        });
      },
    });
  };

  const goToWallets = () => navigate("/dashboard/wallets");
  const goToLocks = () => navigate("/dashboard/locks");

  // Money in/out and recent transactions, shown under both home styles
  const renderActivity = () => (
    <>
      {/* Credit / Debit / Net in one card (figures shrink to fit, never cut off) */}
      <FlowStatsCard
        currency={currency || "USD"}
        inSum={Number(stats?.inSum ?? 0)}
        outSum={Math.abs(Number(stats?.outSum ?? 0))}
        net={Number(stats?.net ?? 0)}
        loading={statsLoading || stats == null}
      />

      <Card className="rounded-3xl border-border/60 p-6 shadow-card">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">Recent activity</h2>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/dashboard/transactions">View all</Link>
          </Button>
        </div>
        <div className="mt-4 divide-y divide-border/60">
          {txsLoading && (
            <div className="space-y-3 py-2" role="status" aria-label="Loading">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-10 w-10 rounded-xl" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-2/3" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          )}
          {!txsLoading && (txs || []).length === 0 && (
            <EmptyState
              icon={Receipt}
              title="No transactions yet"
              description="Your activity will show here as you spend, send, or receive money."
              ctaLabel="Send Money"
              ctaTo="/dashboard/send"
            />
          )}
          {(txs || []).map((t: any) => {
            const positive = txDirection(t) === "in";
            const displayStatus = txStatusKey(t);
            return (
              <div key={t.id} className="flex items-center gap-4 py-4">
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${positive ? "bg-success/15 text-success" : "bg-muted text-foreground/70"}`}>
                  {positive ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="break-words text-sm font-medium">
                    {t.description || t.recipient_name || (t.type === "transfer_in" ? "Credit" : t.type === "transfer_out" ? "Debit" : t.type.replace(/_/g, " "))}
                  </p>
                  <p className="text-xs text-muted-foreground capitalize">
                    <span>{t.type === "transfer_in" ? "Credit" : t.type === "transfer_out" ? "Debit" : t.type.replace(/_/g, " ")}</span> • {new Date(t.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`font-display text-sm font-bold ${positive ? "text-success" : ""}`}>
                    {positive ? "+" : "−"}
                    <span translate="no" className="notranslate">{formatMoney(Math.abs(Number(t.amount)), t.currency || currency || "USD")}</span>
                  </p>
                  {/* Stable status badge — inline styles avoid purple background contrast issues */}
                  <p
                    className="text-xs capitalize font-medium"
                    style={{
                      color:
                        displayStatus === "pending" ? "#f59e0b" :
                        displayStatus === "processing" ? "#3b82f6" :
                        displayStatus === "failed" ? "#ef4444" :
                        displayStatus === "completed" ? "#10b981" :
                        "#94a3b8",
                    }}
                  >
                    {TX_STATUS[displayStatus].label}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </>
  );

  const renderFocus = () => {
    const primary = currency ? String(currency).toUpperCase() : null;
    const homeWallets = walletRows.map((w) => ({
      ...w,
      primary: w.currency === primary,
      // The primary wallet shows the account total, as on the Wallets page
      balance: w.currency === primary ? balanceValue : Number(w.balance),
    }));

    const openedTypes = secondaryAccountTypes.filter((t) => accountStates[t].opened);
    const closedTypes = secondaryAccountTypes.filter((t) => !accountStates[t].opened);
    const card = cards[0];
    const cardLast4 = String(card?.card_number || (profile as any)?.card_number || "")
      .replace(/\D/g, "")
      .slice(-4);
    const cardActive = !isFrozen && !card?.frozen && (!card?.status || card.status === "active");

    return (
      <div>
        <FocusHome
          firstName={firstName}
          profileReady={profileReady}
          accountType={(profile as any)?.account_type || "Personal"}
          lastFour={lastFour}
          balanceText={balanceKnown && currency ? formatMoney(balanceValue, currency) : ""}
          balanceKnown={!!(balanceKnown && currency)}
          hidden={hidden}
          onToggleHidden={() => setHidden((h) => !h)}
          isFrozen={isFrozen}
          onSwitch={switchStyle}
          monthLine={monthLine}
        >
          {quickActions.map((a, i) => {
            const blocked = (isFrozen && !a.allowWhenFrozen) || a.disabled;
            const inner = (
              <HeroAction
                icon={a.icon}
                label={a.label}
                primary={i === 0}
                faint={isFrozen || a.disabled}
              />
            );
            if (blocked || a.action === "send") {
              return (
                <button
                  key={a.label}
                  type="button"
                  onClick={() => {
                    if (isFrozen) handleFrozenAction();
                    else if (a.disabled)
                      toast.error("Feature not available", {
                        description: "Please contact support for assistance.",
                      });
                    else setSendOpen(true);
                  }}
                >
                  {inner}
                </button>
              );
            }
            return (
              <Link key={a.label} to={a.to}>
                {inner}
              </Link>
            );
          })}
        </FocusHome>

        <div className="relative mt-6 space-y-6">
          <AttentionStrip />
          {/* Money in / out / net as three chips */}
          <Link to="/dashboard/transactions" className="grid grid-cols-3 gap-2.5">
            {[
              { label: "Money in", value: Number(stats?.inSum ?? 0), tone: "text-success" },
              { label: "Money out", value: Math.abs(Number(stats?.outSum ?? 0)), tone: "" },
              { label: "Net", value: Number(stats?.net ?? 0), tone: "" },
            ].map((x) => (
              <span key={x.label} className="min-w-0 rounded-2xl border border-border/50 bg-card p-3">
                <span className="block text-xs text-muted-foreground">{x.label}</span>
                {statsLoading || !stats ? (
                  <Skeleton className="mt-1 h-4 w-16" />
                ) : (
                  <span translate="no" className={`notranslate mt-1 block break-words text-sm font-bold tabular-nums ${x.tone}`}>
                    {hidden ? "••••" : formatMoney(x.value, currency || "USD")}
                  </span>
                )}
              </span>
            ))}
          </Link>

          <Link
            to="/dashboard/cards"
            className="flex items-center gap-3 rounded-2xl border border-border/50 bg-background p-4 text-sm"
          >
            <CreditCard className="h-5 w-5 shrink-0 text-primary" />
            <span className="mr-auto font-medium">
              {cardLast4 ? `Card •••• ${cardLast4}` : "Your cards"}
            </span>
            {card && (
              <span
                className={`text-xs font-semibold ${
                  card.status === "pending" ? "rounded-full bg-amber-500/15 px-2.5 py-1 text-amber-600" : cardActive ? "text-success" : "text-muted-foreground"
                }`}
              >
                {card.status === "pending" ? "Awaiting activation" : cardActive ? "Active" : "Inactive"}
              </span>
            )}
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>
          <WalletStrip
            wallets={homeWallets}
            lastFour={lastFour}
            hidden={hidden}
            loading={walletsLoading || profLoading}
            onOpen={(w) => (isFrozen ? handleFrozenAction() : navigate(`/dashboard/wallets/${w.currency}`))}
            addTo="/dashboard/wallets"
          />
          {openedTypes.length > 0 && (
            <AccountsStrip
              types={openedTypes}
              states={accountStates}
              currency={currency || "USD"}
              hidden={hidden}
              formatMoney={formatMoney}
              onOpen={handleOpenAccount}
              opening={openAccount.isPending}
            />
          )}
          {closedTypes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-border p-3">
              <span className="mr-auto text-sm text-muted-foreground">Open another account</span>
              {closedTypes.map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={openAccount.isPending}
                  onClick={() => (isFrozen ? handleFrozenAction() : handleOpenAccount(t))}
                  className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold capitalize text-primary-foreground disabled:opacity-60"
                >
                  {t}
                </button>
              ))}
            </div>
          )}

          <section aria-label="Recent activity">
            <SectionTitle title="Recent activity" to="/dashboard/transactions" linkLabel="View all" />
            {txsLoading && (
              <div className="space-y-3 py-2" role="status" aria-label="Loading">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="h-10 w-10 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-2/3" />
                      <Skeleton className="h-3 w-1/3" />
                    </div>
                    <Skeleton className="h-4 w-16" />
                  </div>
                ))}
              </div>
            )}
            {!txsLoading && (txs || []).length === 0 && (
              <p className="py-3 text-sm text-muted-foreground">No transactions yet.</p>
            )}
            {(() => {
              const dayLabel = (iso: string) => {
                const d = new Date(iso);
                const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
                const diff = Math.round((startOf(new Date()) - startOf(d)) / 86400000);
                return diff === 0 ? "Today" : diff === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
              };
              const groups: { label: string; rows: any[] }[] = [];
              (txs || []).slice(0, 5).forEach((t: any) => {
                const label = dayLabel(t.created_at);
                const last = groups[groups.length - 1];
                if (last && last.label === label) last.rows.push(t);
                else groups.push({ label, rows: [t] });
              });
              return groups.map((g) => (
                <div key={g.label} className="mb-4 last:mb-0">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</p>
                  <div className="divide-y divide-border/60 rounded-2xl border border-border/50 bg-card px-4">
                    {g.rows.map((t: any) => {
                      const positive = txDirection(t) === "in";
                      return (
                        <div key={t.id} className="flex items-center gap-3 py-3.5 text-sm">
                          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${positive ? "bg-success/15 text-success" : "bg-muted text-foreground/70"}`}>
                            {positive ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold">
                              {t.description || t.recipient_name || (positive ? "Credit" : "Debit")}
                            </p>
                            <p className="text-xs text-muted-foreground">{TX_STATUS[txStatusKey(t)].label}</p>
                          </div>
                          <span translate="no" className={`notranslate shrink-0 font-bold tabular-nums ${positive ? "text-success" : ""}`}>
                            {positive ? "+" : "−"}
                            {hidden ? "••••" : formatMoney(Math.abs(Number(t.amount)), t.currency || currency || "USD")}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ));
            })()}
          </section>
        </div>
      </div>
    );
  };

  const renderClassic = () => (
    <div className="space-y-6">
      <div className="relative">
        <div className="absolute right-0 top-0"><HomeStyleButton label="Classic" tone="light" onClick={switchStyle} /></div>
        <p className="pr-14 text-sm text-muted-foreground">
          {firstName ? (
            <>Welcome back, {firstName} 👋</>
          ) : profileReady ? (
            <>Welcome back 👋</>
          ) : (
            <Skeleton className="inline-block h-4 w-44 align-middle" />
          )}
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold sm:text-3xl">
          Your financial overview
        </h1>
      </div>

      <AttentionStrip />

      {isFrozen && (
        <div
          className="flex items-center gap-3 rounded-2xl px-5 py-4"
          style={{
            border: "1.5px solid #A7E8FF",
            backgroundColor: "rgba(167, 232, 255, 0.25)",
          }}
        >
          <Snowflake
            className="h-6 w-6 shrink-0"
            style={{ color: "#0B6E99" }}
            aria-hidden
          />
          <div>
            <p className="text-sm font-semibold" style={{ color: "#0B6E99" }}>
              Account Frozen
            </p>
            <p className="text-xs" style={{ color: "#1A7FA8" }}>
              Your account has been frozen. All transactions and features are
              disabled. Please contact support.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* data-balance-card: kept as a marker for the balance card */}
        <div className="lg:col-span-2 min-w-0" data-balance-card>
          <AccountCarousel
            secondaryTypes={secondaryAccountTypes}
            accountStates={accountStates}
            onOpenAccount={handleOpenAccount}
            maskedAccountNumber={maskedAccountNumber}
            currency={currency || "USD"}
            formatMoney={formatMoney}
            primarySlide={
              <div
                className={`flex h-full flex-col overflow-hidden rounded-3xl shadow-elev ${cardTheme.surface}`}
              >
                {/* Main content. Compact spacing so nothing is clipped and there's no dead space. */}
                <div className="flex min-h-0 flex-1 flex-col justify-evenly px-5 py-2 sm:px-6">
                  <div>
                  {/* Header: icon chip + account name/number, eye toggle on the right */}
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${cardTheme.iconChip}`}
                      >
                        <Landmark className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-lg font-medium capitalize leading-tight">
                          {(profile as any)?.account_type || "Personal"}
                        </p>
                        <p className={`mt-0.5 text-sm ${cardTheme.muted}`}>
                          {!profileReady ? (
                            <Skeleton
                              className={`inline-block h-3 w-20 align-middle ${cardTheme.skeleton}`}
                            />
                          ) : (
                            <>●●●● {lastFour}</>
                          )}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={hidden ? "Show balance" : "Hide balance"}
                      onClick={() => setHidden((h) => !h)}
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-smooth ${cardTheme.eyeBtn}`}
                    >
                      {hidden ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>

                  {isFrozen && (
                    <span
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-white"
                      style={{ backgroundColor: "#ff8503" }}
                    >
                      <Snowflake className="h-3.5 w-3.5" />
                      Account Frozen
                    </span>
                  )}

                  </div>

                  <div>
                  {/* Balance */}
                  <p className={`text-base ${cardTheme.muted}`}>Available balance</p>
                  {/* Fixed-height slot: the amount and the hidden bullets share it, so toggling
                      hide/show never changes the card height or moves the controls below. */}
                  <div className="mt-0.5 flex h-12 items-center overflow-hidden tabular-nums">
                    {!balanceKnown || !currency ? (
                      <Skeleton className={`h-10 w-56 ${cardTheme.skeleton}`} />
                    ) : (
                      <div className="w-full min-w-0">
                        <FitAmount
                          variant="hero"
                          text={hidden ? "••••••" : formatMoney(balanceValue, currency)}
                          title={formatMoney(balanceValue, currency)}
                        />
                      </div>
                    )}
                  </div>
                  {monthLine}

                  </div>

                  <div className="grid grid-cols-4 gap-2 sm:gap-3">
                    {quickActions.map((a) => {
                      const Icon = a.icon;
                      const cls = `group flex flex-col items-center gap-1.5 rounded-2xl p-2.5 text-center transition-smooth ${cardTheme.tile}`;
                      const inner = (
                        <>
                          <span
                            className={`flex h-9 w-9 items-center justify-center rounded-xl ${cardTheme.iconChip}`}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="whitespace-nowrap text-xs font-medium">{a.label}</span>
                        </>
                      );

                      // Add money: faint when frozen/suspended, but still opens the add-funds page
                      if (isFrozen && a.allowWhenFrozen) {
                        return (
                          <Link key={a.label} to={a.to} className={cls + " opacity-50"}>
                            {inner}
                          </Link>
                        );
                      }

                      if (isFrozen || a.disabled) {
                        return (
                          <button
                            key={a.label}
                            type="button"
                            onClick={
                              isFrozen
                                ? handleFrozenAction
                                : () => {
                                    toast.error("Feature not available", {
                                      description: "Please contact support for assistance.",
                                    });
                                  }
                            }
                            className={cls + " cursor-not-allowed opacity-50"}
                          >
                            {inner}
                          </button>
                        );
                      }

                      // Send: choose Local / Digital / Wire / FX first
                      if (a.action === "send") {
                        return (
                          <button
                            key={a.label}
                            type="button"
                            onClick={() => setSendOpen(true)}
                            className={cls}
                          >
                            {inner}
                          </button>
                        );
                      }

                      return (
                        <Link key={a.label} to={a.to} className={cls}>
                          {inner}
                        </Link>
                      );
                    })}
                  </div>
                </div>

                <div
                  role="link"
                  tabIndex={0}
                  onClick={goToLocks}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") goToLocks();
                  }}
                  className={`flex shrink-0 cursor-pointer items-center justify-center gap-2 px-6 text-sm font-medium leading-none transition-colors ${cardTheme.footer} ${
                    isFrozen ? "h-9" : "h-11"
                  }`}
                >
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>Lock funds</span>
                  <motion.span
                    className="flex shrink-0"
                    animate={{ x: [0, 4, 0] }}
                    transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </motion.span>
                </div>
              </div>
            }
          />
        </div>

        {/* Your card: swipeable stack, same behaviour as the Cards page */}
        <Card className="relative flex flex-col overflow-hidden rounded-3xl border-border/60 px-4 pb-3 pt-4 shadow-card">
          <div className="absolute right-2 top-2 z-20">
            <Button variant="ghost" size="sm" className="h-7 rounded-full bg-background/70 px-2 text-[11px] backdrop-blur" asChild>
              <Link to="/dashboard/cards">
                Manage
                <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
          {(() => {
            const total = cards.length;
            const top = total > 0 ? cards[cardIndex % total] : null;
            const loading = cardLoading || profLoading;
            const fallbackCard = {
              card_number: (profile as any)?.card_number,
              expiry: (profile as any)?.expiry,
            };
            const isInactive = (c: any) =>
              isFrozen || !!c?.frozen || (!!c?.status && c.status !== "active");

            const nextCard = () => setCardIndex((i) => (i + 1) % total);

            // Label drawn on the card itself (same wording as the Cards page)
            const cardOverlay = (c: any): string | null => {
              if (isFrozen) return "Account frozen";
              if (c?.status === "pending") return "Awaiting activation";
              if (c?.status === "blocked") return "Card blocked";
              if (c?.status === "deleted") return "Card removed";
              if (c?.frozen === true || (!!c?.status && c.status !== "active")) return "Card frozen";
              return null;
            };

            return (
              <>
                {/* The card is drawn at its normal 340px design width and scaled down, so the
                    text, chip and pill keep their proportions at any size. */}
                <div
                  className="relative mx-auto mt-5"
                  style={{
                    width: CARD_W * CARD_SCALE,
                    height: CARD_W * CARD_SCALE / 1.586,
                    marginBottom: `${Math.min(Math.max(total - 1, 0), 2) * 10}px`,
                  }}
                >
                  <div
                    className="absolute left-0 top-0 origin-top-left"
                    style={{
                      width: CARD_W,
                      height: CARD_W / 1.586,
                      transform: `scale(${CARD_SCALE})`,
                    }}
                  >
                  {total === 0 ? (
                    <div className="absolute inset-0 rounded-2xl shadow-2xl">
                      <CardFace
                        card={fallbackCard}
                        holderFallback={firstName}
                        inactive={isFrozen}
                        overlayLabel={isFrozen ? "Account frozen" : null}
                        loading={loading}
                      />
                    </div>
                  ) : (
                    <AnimatePresence initial={false}>
                      {cards.map((c: any, idx: number) => {
                        const offset = (idx - cardIndex + total) % total;
                        if (offset > 2) return null;
                        const isTop = offset === 0;
                        return (
                          <motion.div
                            key={c.id}
                            drag={isTop && total > 1 ? "x" : false}
                            dragConstraints={{ left: 0, right: 0 }}
                            onDragEnd={(_, info) => {
                              if (Math.abs(info.offset.x) > 100) nextCard();
                            }}
                            initial={{ scale: 1 - offset * 0.05, y: offset * 14, opacity: 1, x: 0, rotate: 0 }}
                            animate={{ scale: 1 - offset * 0.05, y: offset * 14, opacity: 1 - offset * 0.2, x: 0, rotate: 0 }}
                            exit={{ x: 400, opacity: 0, rotate: 12, transition: { duration: 0.55, ease: [0.4, 0, 0.2, 1] } }}
                            whileDrag={{ rotate: 6, cursor: "grabbing" }}
                            transition={{ duration: 0.55, ease: [0.4, 0, 0.2, 1] }}
                            className={`absolute inset-0 rounded-2xl shadow-2xl ${
                              isTop && total > 1 ? "cursor-grab" : ""
                            }`}
                            style={{ zIndex: total - offset }}
                          >
                            <CardFace
                              card={c}
                              index={idx}
                              holderFallback={firstName}
                              inactive={isInactive(c)}
                              overlayLabel={isTop ? cardOverlay(c) : null}
                            />
                          </motion.div>
                        );
                      })}
                    </AnimatePresence>
                  )}
                  </div>
                </div>

                {total > 1 && (
                  <>
                    <div className="mt-2 flex items-center justify-center gap-1.5">
                      {cards.map((c: any, i: number) => {
                        const isActiveDot = i === cardIndex % total;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setCardIndex(i)}
                            aria-label={`Show card ${i + 1}`}
                            className={`h-1.5 rounded-full transition-all ${
                              isActiveDot ? "w-4" : "w-1.5 bg-muted"
                            }`}
                            // Active dot takes the accent color of the card on top
                            style={
                              isActiveDot
                                ? { backgroundColor: cardThemes[i % cardThemes.length].accent }
                                : undefined
                            }
                          />
                        );
                      })}
                    </div>
                    <p className="mt-1 text-center text-[11px] text-muted-foreground">
                      Swipe card or tap a dot · {(cardIndex % total) + 1} of {total}
                    </p>
                  </>
                )}

              </>
            );
          })()}
        </Card>
      </div>

      {renderActivity()}
    </div>
  );

  // Old style slides out, new one slides in (a plain fade if the device asks for less motion)
  // Straight sideways slide: the new screen enters from one side, the old one leaves through the other
  const offset = homeStyle === "focus" ? 36 : -36;
  return (
    <>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={homeStyle}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: offset }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -offset }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {homeStyle === "focus" ? renderFocus() : renderClassic()}
        </motion.div>
      </AnimatePresence>
      <SendChooserModal open={sendOpen} onOpenChange={setSendOpen} />
      <HomeStylePicker open={pickerOpen} current={homeStyle as "classic" | "focus"} onClose={() => setPickerOpen(false)} onSave={saveStyle} />
    </>
  );
};

export default DashboardHome;
