import { sumTransactions, txDirection } from "@/lib/txStats";
import { TX_STATUS, txStatusKey } from "@/lib/txStatus";
import { FlowStatsCard } from "@/components/dashboard/FlowStatsCard";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronRight,
  FileText,
  Receipt,
  Send,
  Snowflake,
  Wallet,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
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
import { HomeHero, HeroAction, WalletStrip, AccountsStrip } from "@/components/dashboard/HomeHero";
import { SendChooserModal } from "@/components/dashboard/SendChooserModal";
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

  const { data: statRows, isLoading: statsLoading } = useQuery({
    queryKey: ["stats", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase
        .from("transactions")
        .select("amount,type,status,currency")
        .eq("user_id", user!.id);

      return (data || []) as any[];
    },
  });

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

  // Currency wallets shown under the hero (same table and query key as the Wallets page).
  const { data: walletRows = [], isLoading: walletsLoading } = useQuery<
    Array<{ id: string; currency: string; balance: number }>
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

  const primaryCurrency = currency ? String(currency).toUpperCase() : null;
  const walletTiles = useMemo(
    () =>
      walletRows.map((w) => {
        const code = String(w.currency).toUpperCase();
        const isPrimary = !!primaryCurrency && code === primaryCurrency;
        // The primary wallet shows the total across all accounts, same as the Wallets page
        return { id: w.id, currency: code, balance: isPrimary ? balanceValue : Number(w.balance), primary: isPrimary };
      }),
    [walletRows, primaryCurrency, balanceValue],
  );

  const openWallet = (w: { currency: string }) => {
    if (isFrozen) return handleFrozenAction();
    navigate(`/dashboard/wallets/${w.currency}`);
  };

  // One round quick-action button. Same rules as before: frozen accounts stay faint (Add money
  // still opens), Bills is "not available", and Send opens the Local / Digital / Wire / FX chooser.
  const renderAction = (a: (typeof quickActions)[number]) => {
    const primary = a.action === "send";

    if (isFrozen && a.allowWhenFrozen) {
      return (
        <Link key={a.label} to={a.to} className="rounded-2xl outline-none">
          <HeroAction icon={a.icon} label={a.label} faint />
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
          className="cursor-not-allowed rounded-2xl outline-none"
        >
          <HeroAction icon={a.icon} label={a.label} faint />
        </button>
      );
    }

    if (a.action === "send") {
      return (
        <button key={a.label} type="button" onClick={() => setSendOpen(true)} className="rounded-2xl outline-none">
          <HeroAction icon={a.icon} label={a.label} primary={primary} />
        </button>
      );
    }

    return (
      <Link key={a.label} to={a.to} className="rounded-2xl outline-none">
        <HeroAction icon={a.icon} label={a.label} />
      </Link>
    );
  };

  return (
    <div className="space-y-7">
      {/* data-balance-card: kept as a marker for the balance area */}
      <div data-balance-card>
        <HomeHero
          firstName={firstName}
          profileReady={profileReady}
          accountType={(profile as any)?.account_type || "Personal"}
          lastFour={lastFour}
          balanceText={currency ? formatMoney(balanceValue, currency) : ""}
          balanceKnown={!!balanceKnown && !!currency}
          hidden={hidden}
          onToggleHidden={() => setHidden((h) => !h)}
          isFrozen={isFrozen}
        >
          {quickActions.map(renderAction)}
        </HomeHero>
      </div>

      {/* Pulled up into the fade at the bottom of the hero so the two blend together */}
      <div className="relative z-10 mx-auto -mt-14 w-full max-w-6xl space-y-7">
        {isFrozen && (
          <div
            className="flex items-center gap-3 rounded-2xl px-5 py-4"
            style={{
              border: "1.5px solid #A7E8FF",
              backgroundColor: "rgba(167, 232, 255, 0.25)",
            }}
          >
            <Snowflake className="h-6 w-6 shrink-0" style={{ color: "#0B6E99" }} aria-hidden />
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

        <WalletStrip
          wallets={walletTiles}
          lastFour={lastFour}
          hidden={hidden}
          loading={!user || walletsLoading || profLoading}
          onOpen={openWallet}
          addTo="/dashboard/wallets"
        />

        <AccountsStrip
          types={secondaryAccountTypes}
          states={accountStates}
          currency={currency || "USD"}
          hidden={hidden}
          formatMoney={formatMoney}
          onOpen={handleOpenAccount}
          opening={openAccount.isPending}
        />

        {/* Credit / Debit / Net in one card (figures shrink to fit, never cut off) */}
        <FlowStatsCard
          currency={currency || "USD"}
          inSum={Number(stats?.inSum ?? 0)}
          outSum={Math.abs(Number(stats?.outSum ?? 0))}
          net={Number(stats?.net ?? 0)}
          loading={statsLoading || stats == null}
        />

        <div className="grid gap-5 lg:grid-cols-3">
        <Card className="rounded-3xl border-border/60 p-6 shadow-card lg:col-span-2">
          <h2 className="font-display text-lg font-bold">Recent activity</h2>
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
            {(txs || []).slice(0, 4).map((t: any) => {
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
          {(txs || []).length > 0 && (
            <Button variant="outline" className="mt-4 h-11 w-full rounded-2xl font-semibold" asChild>
              <Link to="/dashboard/transactions">
                Transaction history
                <ChevronRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          )}
        </Card>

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
      </div>

      <SendChooserModal open={sendOpen} onOpenChange={setSendOpen} />
    </div>
  );
};

export default DashboardHome;
