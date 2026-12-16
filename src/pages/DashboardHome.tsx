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
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAccount, useOpenAccount, formatMoney } from "@/hooks/useAccount";
import type { SecondaryAccountType } from "@/hooks/useAccount";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/EmptyState";
import AccountCarousel from "@/components/dashboard/AccountCarousel";
import { SendChooserModal } from "@/components/dashboard/SendChooserModal";
import FitAmount from "@/components/FitAmount";
import CardFace, { cardThemes } from "@/components/cards/CardFace";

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
  { icon: FileText, label: "Bills", to: "/dashboard/bills", disabled: true
},
  { icon: ArrowLeftRight, label: "Convert", to: "/dashboard/convert" },
];

/**
 * Primary card theme: one solid blue with white text in both light and dark
 * mode (mid blue stays visible on dark pages). Solid colors only — no
 * gradients, blur or stacked translucent layers.
 */
const cardTheme = {
  surface: "bg-[#3d76ca] text-white border border-white/10",
  muted: "text-white/70",
  eyeBtn: "border border-white/30 hover:bg-white/15",
  tile: "bg-white/15 hover:bg-white/20",
  iconChip: "bg-white/20 text-white",
  skeleton: "bg-white/25",
  // Darker shade of the same blue behind "View currency wallet"
  footer:
    "bg-[#2f62b3] border-t border-white/15 hover:bg-[#2a58a3]",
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

/**
 * Determine which secondary account cards to show in the carousel, based
 * on the account type chosen at signup. Pool is {checking, savings,
 * retirement} — business is never a secondary card.
 *
 * Rule: always exactly 2 secondary cards, never duplicating the signup type.
 *  - signup = "checking"   -> secondary = ["savings", "retirement"]
 *  - signup = "savings"    -> secondary = ["checking", "retirement"]
 *  - signup = "retirement" -> secondary = ["checking", "savings"]
 *  - signup = "business" | anything else/unknown
 *                           -> secondary = ["checking", "savings"]
 *
 * Matching is case-insensitive since the exact stored casing of
 * account_type is unconfirmed.
 */
const getSecondaryAccountTypes = (
  accountType: string | null | undefined
): SecondaryAccountType[] => {
  const normalized = (accountType || "").trim().toLowerCase();
  const pool: SecondaryAccountType[] = ["checking", "savings", "retirement"];

  if (pool.includes(normalized as SecondaryAccountType)) {
    return pool.filter((t) => t !== normalized) as SecondaryAccountType[];
  }

  // business, personal, empty/unknown -> retirement excluded entirely
  return ["checking", "savings"];
};

const DashboardHome = () => {
  const [hidden, setHidden] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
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
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, queryClient]);

  const { data: txs } = useQuery({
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

  // Freeze / unfreeze the card on top. Same rule as the Cards page: show the change
  // instantly, confirm with the database, roll back and show the real error if the row wasn't updated.
  const [freezing, setFreezing] = useState(false);
  const toggleFreeze = async (card: any, nextFrozen: boolean) => {
    if (!user || !card?.id || freezing) return;
    const key = ["cards", user.id];
    const prev = queryClient.getQueryData<any[]>(key);
    setFreezing(true);
    queryClient.setQueryData<any[]>(key, (old) =>
      (old || []).map((c) => (c.id === card.id ? { ...c, frozen: nextFrozen } : c))
    );
    const { data, error } = await (supabase as any)
      .from("cards")
      .update({ frozen: nextFrozen })
      .eq("id", card.id)
      .select("id");
    setFreezing(false);
    if (error || !data || data.length === 0) {
      queryClient.setQueryData(key, prev);
      toast.error("Couldn't update card", {
        description: error?.message || "The change wasn't saved. Please try again or contact support.",
      });
      return;
    }
    toast.success(nextFrozen ? "Card frozen" : "Card unfrozen");
    queryClient.invalidateQueries({ queryKey: key });
  };

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ["stats", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase
        .from("transactions")
        .select("amount,type,status")
        .eq("user_id", user!.id);

      const inSum = (data || [])
        .filter((t) =>
          Number(t.amount) > 0 ||
          t.type === "transfer_in" ||
          t.type === "deposit" ||
          t.type === "refund" ||
          t.type === "loan_disbursement"
        )
        .reduce((s, t) => s + Math.abs(Number(t.amount)), 0);

      const outSum = (data || [])
        .filter((t) =>
          Number(t.amount) < 0 ||
          t.type === "transfer_out" ||
          t.type === "bill_payment" ||
          t.type === "fx"
        )
        .reduce((s, t) => s + Math.abs(Number(t.amount)), 0);

      return { inSum, outSum, net: inSum - outSum };
    },
  });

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

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">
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
                  onClick={goToWallets}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") goToWallets();
                  }}
                  className={`flex shrink-0 cursor-pointer items-center justify-center gap-2 px-6 text-sm font-medium leading-none transition-colors ${cardTheme.footer} ${
                    isFrozen ? "h-9" : "h-11"
                  }`}
                >
                  <WalletCards className="h-4 w-4 shrink-0" />
                  <span>View currency wallet</span>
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

                {top && (() => {
                  const blocked = top.status === "blocked" || top.status === "deleted";
                  const cardFrozen = top.frozen === true || (!!top.status && top.status !== "active" && !blocked);
                  const locked = isFrozen || blocked;
                  const label = isFrozen
                    ? "Account frozen"
                    : blocked
                    ? top.status === "blocked" ? "Card blocked" : "Card removed"
                    : cardFrozen
                    ? "Unfreeze card"
                    : "Freeze card";
                  return (
                    <button
                      type="button"
                      disabled={locked || freezing}
                      onClick={() => void toggleFreeze(top, !cardFrozen)}
                      className={`mx-auto mt-3 inline-flex h-9 items-center gap-2 rounded-full px-4 text-xs font-semibold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 ${
                        cardFrozen || locked
                          ? "bg-[#ff8503]/15 text-[#ff8503]"
                          : "bg-primary/10 text-primary hover:bg-primary/15"
                      }`}
                    >
                      <Snowflake className={`h-3.5 w-3.5 ${freezing ? "animate-spin" : ""}`} />
                      {label}
                    </button>
                  );
                })()}
              </>
            );
          })()}
        </Card>
      </div>

      {/* Credit / Debit / Net in one card */}
      {(() => {
        const cur = currency || "USD";
        const inSum = Number(stats?.inSum ?? 0);
        const outSum = Math.abs(Number(stats?.outSum ?? 0));
        const net = Number(stats?.net ?? 0);
        const total = inSum + outSum;
        const inPct = total > 0 ? Math.round((inSum / total) * 100) : 50;
        const cols = [
          { label: "Credit", value: inSum, icon: ArrowDownLeft, tone: "text-success", chip: "bg-success/15 text-success" },
          { label: "Debit", value: outSum, icon: ArrowUpRight, tone: "text-foreground", chip: "bg-rose-500/15 text-rose-500" },
          { label: "Net", value: Math.abs(net), icon: TrendingUp, tone: net >= 0 ? "text-success" : "text-rose-500", chip: "bg-primary/10 text-primary", sign: net < 0 ? "−" : "" },
        ];
        return (
          <Card className="overflow-hidden rounded-3xl border-border/60 px-2 pb-4 pt-4 shadow-card">
            <div className="grid grid-cols-3 divide-x divide-border/60">
              {cols.map((c) => {
                const Icon = c.icon;
                return (
                  <div key={c.label} className="min-w-0 px-3">
                    <div className="flex items-center gap-1.5">
                      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${c.chip}`}>
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
                    </div>
                    {statsLoading || stats == null ? (
                      <Skeleton className="mt-2 h-5 w-full max-w-[90px]" />
                    ) : (
                      <p
                        title={formatMoney(c.value, cur)}
                        className={`mt-2 truncate font-display text-[15px] font-bold tabular-nums ${c.tone}`}
                      >
                        {(c as any).sign}
                        {formatMoney(c.value, cur)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            {/* money in vs money out */}
            <div className="mx-3 mt-4 h-1.5 overflow-hidden rounded-full bg-rose-500/25">
              <div
                className="h-full rounded-full bg-success transition-all duration-700"
                style={{ width: statsLoading || stats == null ? "0%" : `${inPct}%` }}
              />
            </div>
          </Card>
        );
      })()}

      <Card className="rounded-3xl border-border/60 p-6 shadow-card">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">Recent activity</h2>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/dashboard/transactions">View all</Link>
          </Button>
        </div>
        <div className="mt-4 divide-y divide-border/60">
          {(txs || []).length === 0 && (
            <EmptyState
              icon={Receipt}
              title="No transactions yet"
              description="Your activity will show here as you spend, send, or receive money."
              ctaLabel="Send Money"
              ctaTo="/dashboard/send"
            />
          )}
          {(txs || []).map((t: any) => {
            const positive = Number(t.amount) > 0;
            const displayStatus =
              t.status === "awaiting_code"
                ? "pending"
                : t.status === "rejected"
                ? "processing"
                : t.status;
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
                    {t.type === "transfer_in" ? "Credit" : t.type === "transfer_out" ? "Debit" : t.type.replace(/_/g, " ")} • {new Date(t.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`font-display text-sm font-bold ${positive ? "text-success" : ""}`}>
                    {positive ? "+" : "−"}
                    {formatMoney(Math.abs(Number(t.amount)), t.currency || currency || "USD")}
                  </p>
                  {/* Stable status badge — inline styles avoid purple background contrast issues */}
                  <p
                    className="text-xs capitalize font-medium"
                    style={{
                      color:
                        displayStatus === "pending" ? "#f59e0b" :
                        displayStatus === "processing" ? "#f59e0b" :
                        displayStatus === "failed" ? "#ef4444" :
                        displayStatus === "completed" ? "#10b981" :
                        "#94a3b8",
                    }}
                  >
                    {displayStatus.replace(/_/g, " ")}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <SendChooserModal open={sendOpen} onOpenChange={setSendOpen} />
    </div>
  );
};

export default DashboardHome;
