import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { BrandLogo } from "@/components/BrandLogo";
import { useAccount, useVerification } from "@/hooks/useAccount";
import { useUnreadNotifications } from "@/hooks/useUnreadNotifications";
import { useTier } from "@/hooks/useTier";
import { TierBadge } from "@/components/SettingsWidgets";
import {
  Banknote,
  BadgeCheck,
  Bell,
  ChevronDown,
  CreditCard,
  FileText,
  Headphones,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MoonStar,
  Receipt,
  Repeat,
  Search,
  Send,
  Settings,
  Sun,
  Wallet,
  WalletCards,
  ArrowRightLeft,
  Smartphone,
  Building2,
  ArrowLeftRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useRef, useState, useTransition } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { NotificationsPanel } from "@/components/NotificationsPanel";
import { useRealtimeProfile } from "@/hooks/useRealtimeProfile";
import { BottomGlassNav } from "@/components/dashboard/BottomGlassNav";
import { FullScreenMenu } from "@/components/dashboard/FullScreenMenu";
import { showFrozenToast } from "@/lib/frozenToast";
import { applyTheme, loadTheme, saveTheme } from "@/lib/theme";
import { syncThemeMode } from "@/lib/systemTheme";

// The header's name + photo are remembered, so the header paints complete on the very first frame
// (right after the PIN screen) instead of showing a placeholder and loading the photo again.
type HeaderCache = { initials: string | null; avatarUrl: string | null };
const headerKey = (id?: string) => `headerProfile:${id}`;
const readHeader = (id?: string): HeaderCache => {
  if (!id) return { initials: null, avatarUrl: null };
  try {
    const c = JSON.parse(localStorage.getItem(headerKey(id)) || "null");
    if (c && typeof c === "object") return { initials: c.initials || null, avatarUrl: c.avatarUrl || null };
  } catch {
    /* ignore */
  }
  try {
    // the PIN screen already saved these
    const name = localStorage.getItem(`pinName:${id}`);
    const avatar = localStorage.getItem(`pinAvatar:${id}`);
    return { initials: name ? name[0].toUpperCase() : null, avatarUrl: avatar || null };
  } catch {
    return { initials: null, avatarUrl: null };
  }
};
const writeHeader = (id: string, c: HeaderCache) => {
  try {
    localStorage.setItem(headerKey(id), JSON.stringify(c));
  } catch {
    /* ignore */
  }
};

// Light/dark comes from ONE place (Settings > Appearance, saved in flexiq:theme).
// The class on <html> is set before first paint; this just follows it.
const useIsDark = () => {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const el = document.documentElement;
    const update = () => setDark(el.classList.contains("dark"));
    update();
    const obs = new MutationObserver(update);
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return dark;
};

// Same order as the bottom bar, so a page slides left/right the way the tabs sit.
const TAB_ORDER = [
  "/dashboard/send",
  "/dashboard/receive",
  "/dashboard",
  "/dashboard/loans",
  "/dashboard/cards",
];

const tabRank = (path: string) => {
  const p = path.replace(/\/$/, "");
  if (p.startsWith("/dashboard/local")) return 0;
  const i = TAB_ORDER.findIndex((t) =>
    t === "/dashboard" ? p === t : p === t || p.startsWith(t + "/")
  );
  return i < 0 ? 2 : i; // pages outside the bar behave like Home
};

// Same three brand tones as the mobile menu, so both menus read as one product
const TONE = {
  brand: "bg-gradient-primary",
  blue: "bg-gradient-to-br from-sky-400 to-blue-600",
  violet: "bg-gradient-to-br from-violet-400 to-indigo-600",
  slate: "bg-gradient-to-br from-slate-500 to-slate-700",
};

type NavEntry = {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
  to?: string;
  end?: boolean;
  frozenBlocked?: boolean;
  unavailable?: boolean;
  badge?: number;
  kw?: string;
};

const sidebarSections = (unread: number): { title: string; items: NavEntry[] }[] => [
  {
    title: "Main",
    items: [
      { key: "home", label: "Dashboard", icon: LayoutDashboard, tone: TONE.blue, to: "/dashboard", end: true, kw: "home balance overview" },
      { key: "wallets", label: "Wallets", icon: WalletCards, tone: TONE.blue, to: "/dashboard/wallets", kw: "currency usd eur gbp ngn" },
      { key: "add", label: "Add money", icon: Wallet, tone: TONE.blue, to: "/dashboard/receive", kw: "deposit fund receive top up crypto" },
      { key: "convert", label: "Convert", icon: ArrowLeftRight, tone: TONE.blue, to: "/dashboard/convert", frozenBlocked: true, kw: "exchange swap fx rate" },
      { key: "locks", label: "Lock funds", icon: Lock, tone: TONE.blue, to: "/dashboard/locks", frozenBlocked: true, kw: "savings vault save" },
    ],
  },
  {
    title: "Send and pay",
    items: [
      { key: "local", label: "Bank Transfer", icon: Repeat, tone: TONE.brand, to: "/dashboard/local", frozenBlocked: true, kw: "local routing account beneficiary" },
      { key: "cards", label: "Cards", icon: CreditCard, tone: TONE.violet, to: "/dashboard/cards", kw: "virtual debit freeze" },
      { key: "bills", label: "Bill Payment", icon: FileText, tone: TONE.violet, unavailable: true, kw: "airtime data electricity utility tv" },
      { key: "fin", label: "Financial Services", icon: Landmark, tone: TONE.violet, to: "/dashboard/financial-services", frozenBlocked: true, kw: "invest insurance" },
      { key: "loans", label: "Quick Loans", icon: Banknote, tone: TONE.violet, to: "/dashboard/loans", frozenBlocked: true, kw: "borrow credit" },
    ],
  },
  {
    title: "Account",
    items: [
      { key: "tx", label: "Transactions", icon: Receipt, tone: TONE.slate, to: "/dashboard/transactions", kw: "history statement receipt pdf" },
      { key: "notif", label: "Notifications", icon: Bell, tone: TONE.slate, to: "/dashboard/notifications", badge: unread, kw: "inbox alerts messages" },
      { key: "settings", label: "Settings", icon: Settings, tone: TONE.slate, to: "/dashboard/settings", kw: "pin password security biometric language limit profile" },
    ],
  },
];

const SidebarContent = ({
  onNavigate,
  initials,
  avatarUrl,
  expanded = true,
  onExpand,
}: {
  onNavigate?: () => void;
  initials: string | null;
  avatarUrl: string | null;
  /** false = icon-only rail (desktop). */
  expanded?: boolean;
  onExpand?: () => void;
}) => {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { pathname } = useLocation();
  const { data: profile } = useAccount();
  const { data: verification } = useVerification();
  const { data: tierData } = useTier();
  const tier = Math.min(3, Math.max(1, Number(tierData ?? (profile as any)?.tier) || 1));
  const unread = useUnreadNotifications();
  const frozen = !!(profile as any)?.frozen;
  const verified = verification?.status === "approved";
  const fullName =
    `${(profile as any)?.first_name || ""} ${(profile as any)?.last_name || ""}`.trim() || "Your account";

  const [query, setQuery] = useState("");
  const [confirmLogout, setConfirmLogout] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  // Ctrl/Cmd + K jumps to search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onExpand?.();
        window.setTimeout(() => searchRef.current?.focus(), 80);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleFrozenNav = (e: React.MouseEvent) => {
    if (frozen) {
      e.preventDefault();
      showFrozenToast();
    } else {
      onNavigate?.();
    }
  };

  const sendItems = [
    { to: "/dashboard/send", label: "Digital Payments", icon: Smartphone },
    { to: "/dashboard/send/wire", label: "Wire Transfer", icon: Building2 },
    { to: "/dashboard/send/fx", label: "FX Transfer", icon: ArrowRightLeft },
  ];
  const sendActive = sendItems.some((i) => pathname.startsWith(i.to));
  const [sendOpen, setSendOpen] = useState(sendActive);

  const Tile = ({ tone, icon: Icon, dot }: { tone: string; icon: NavEntry["icon"]; dot?: boolean }) => (
    <span
      className={`relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-[10px] text-white shadow-[0_6px_12px_-6px_rgba(0,0,0,0.35)] ring-1 ring-white/20 ${tone}`}
    >
      <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent" />
      <Icon className="relative h-4 w-4" />
      {dot && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-sidebar" />}
    </span>
  );

  const rowClass = (active: boolean) =>
    `group flex w-full items-center rounded-xl py-1.5 text-[13.5px] transition-colors ${
      expanded ? "gap-3 px-2.5" : "justify-center px-0"
    } ${
      active
        ? "bg-primary/10 font-semibold text-primary"
        : "font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
    }`;

  const Badge = ({ n }: { n: number }) =>
    n > 0 ? (
      <span className="ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">
        {n > 9 ? "9+" : n}
      </span>
    ) : null;

  const renderItem = (item: NavEntry) => {
    if (item.unavailable) {
      return (
        <button
          key={item.key}
          type="button"
          onClick={() => {
            onNavigate?.();
            toast.error("Feature not available", { description: "Please contact support." });
          }}
          title={item.label}
          aria-label={item.label}
          className={`${rowClass(false)} text-sidebar-foreground/70`}
        >
          <Tile tone={item.tone} icon={item.icon} />
          {expanded && <span className="truncate">{item.label}</span>}
          {expanded && (
            <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              Soon
            </span>
          )}
        </button>
      );
    }
    return (
      <NavLink
        key={item.key}
        to={item.to!}
        end={item.end}
        onClick={item.frozenBlocked ? handleFrozenNav : () => onNavigate?.()}
        title={item.label}
        aria-label={item.label}
        className={({ isActive }) => rowClass(isActive)}
      >
        <Tile tone={item.tone} icon={item.icon} dot={!expanded && (item.badge || 0) > 0} />
        {expanded && <span className="truncate">{item.label}</span>}
        {expanded && <Badge n={item.badge || 0} />}
      </NavLink>
    );
  };

  const q = query.trim().toLowerCase();
  const sections = sidebarSections(unread);
  const searchPool: NavEntry[] = [
    ...sections.flatMap((s) => s.items),
    { key: "support", label: "Support", icon: Headphones, tone: TONE.brand, to: "/dashboard/support", kw: "help chat contact" },
    { key: "send-digital", label: "Digital Payments", icon: Smartphone, tone: TONE.brand, to: "/dashboard/send", kw: "paypal cash app zelle venmo send money" },
    { key: "send-wire", label: "Wire Transfer", icon: Building2, tone: TONE.brand, to: "/dashboard/send/wire", frozenBlocked: true, kw: "swift iban international bank send money" },
    { key: "send-fx", label: "FX Transfer", icon: ArrowRightLeft, tone: TONE.brand, to: "/dashboard/send/fx", frozenBlocked: true, kw: "foreign exchange currency abroad send money" },
  ];
  const results = q ? searchPool.filter((i) => `${i.label} ${i.kw || ""}`.toLowerCase().includes(q)) : [];

  return (
    <div className="flex h-full flex-col font-sans">
      {/* Profile (with tier) + support button, no logo up here */}
      <div
        className={`flex border-b border-sidebar-border px-3 py-3 ${
          expanded ? "items-center gap-2" : "flex-col items-center gap-2"
        }`}
      >
        <NavLink
          to="/dashboard/profile"
          onClick={() => onNavigate?.()}
          title={fullName}
          className={`flex min-w-0 items-center rounded-2xl transition-colors hover:bg-muted ${
            expanded ? "flex-1 gap-3 bg-muted/60 p-2" : "justify-center p-0"
          }`}
        >
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-primary text-sm font-semibold text-primary-foreground">
            {avatarUrl ? (
              <>
                {initials && <span className="absolute inset-0 flex items-center justify-center">{initials}</span>}
                <img src={avatarUrl} alt="" className="relative h-full w-full object-cover" decoding="sync" />
              </>
            ) : (
              initials || "?"
            )}
          </span>
          <span className={`min-w-0 ${expanded ? "" : "hidden"}`}>
            <span className="flex items-center gap-1 text-sm font-semibold text-foreground">
              <span className="truncate">{fullName}</span>
              {verified && <BadgeCheck className="h-4 w-4 shrink-0 text-primary" aria-label="Verified" />}
            </span>
            <span className="mt-0.5 flex items-center gap-2">
              <TierBadge level={tier} />
              <span className="truncate text-xs text-muted-foreground">View profile</span>
            </span>
          </span>
        </NavLink>
        <NavLink
          to="/dashboard/support"
          onClick={() => onNavigate?.()}
          aria-label="Support"
          title="Support"
          className={({ isActive }) =>
            `flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-colors ${
              isActive ? "bg-primary/10 text-primary" : "bg-muted/60 text-foreground hover:bg-muted"
            }`
          }
        >
          <Headphones className="h-[18px] w-[18px]" />
        </NavLink>
      </div>

      <div className="px-3 pt-3">
        {!expanded && (
          <button
            type="button"
            onClick={onExpand}
            aria-label="Search the menu"
            title="Search"
            className="flex h-10 w-full items-center justify-center rounded-xl border border-border bg-muted/40 text-muted-foreground transition hover:bg-muted"
          >
            <Search className="h-4 w-4" />
          </button>
        )}
        <div className={`relative ${expanded ? "" : "hidden"}`}>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search the menu"
            className="h-10 w-full rounded-xl border border-border bg-muted/40 pl-9 pr-12 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
          />
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-border px-1.5 text-[10px] text-muted-foreground">
            Ctrl K
          </kbd>
        </div>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1 [scrollbar-gutter:stable]">
        {q ? (
          <div className="mt-2 space-y-0.5">
            {results.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">Nothing matches “{query}”.</p>
            ) : (
              results.map((i) => renderItem(i))
            )}
          </div>
        ) : (
          sections.map((section) => (
            <div key={section.title}>
              {expanded ? (
                <p className="px-2.5 pb-1.5 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {section.title}
                </p>
              ) : (
                <div className="mx-3 mb-1.5 mt-3 border-t border-sidebar-border" />
              )}
              <div className="space-y-0.5">
                {section.title === "Send and pay" && (
                  <Collapsible open={expanded && sendOpen} onOpenChange={setSendOpen}>
                    <CollapsibleTrigger
                      className={rowClass(sendActive && !(expanded && sendOpen))}
                      title="Send Money"
                      aria-label="Send Money"
                      onClick={() => {
                        if (!expanded) {
                          setSendOpen(true);
                          onExpand?.();
                        }
                      }}
                    >
                      <Tile tone={TONE.brand} icon={Send} />
                      {expanded && <span>Send Money</span>}
                      {expanded && (
                        <ChevronDown
                          className={`ml-auto h-4 w-4 text-muted-foreground transition-transform duration-300 ease-out ${sendOpen ? "rotate-180" : ""}`}
                        />
                      )}
                    </CollapsibleTrigger>
                    <CollapsibleContent className="overflow-hidden data-[state=open]:animate-[collapsible-down_400ms_cubic-bezier(0.32,0.72,0,1)] data-[state=closed]:animate-[collapsible-up_320ms_cubic-bezier(0.32,0.72,0,1)]">
                      <div className="ml-[22px] mt-0.5 space-y-0.5 border-l-2 border-primary/20 pl-3">
                        {sendItems.map((s) => (
                          <NavLink
                            key={s.to}
                            to={s.to}
                            end
                            onClick={s.to === "/dashboard/send" ? () => onNavigate?.() : handleFrozenNav}
                            className={({ isActive }) =>
                              `flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
                                isActive
                                  ? "bg-primary/10 text-primary"
                                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                              }`
                            }
                          >
                            <s.icon className="h-4 w-4 shrink-0" />
                            <span>{s.label}</span>
                          </NavLink>
                        ))}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}
                {section.items.map((i) => renderItem(i))}
              </div>
            </div>
          ))
        )}
      </nav>

      <div className="shrink-0 border-t border-sidebar-border p-3">
        <button
          type="button"
          onClick={() => setConfirmLogout(true)}
          title="Log out"
          aria-label="Log out"
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-destructive/10 px-3 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/15"
        >
          <LogOut className="h-4 w-4" /> {expanded && "Log out"}
        </button>
      </div>

      {createPortal(
<AnimatePresence>
        {confirmLogout && (
          <motion.div
            className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setConfirmLogout(false)}
          >
            <motion.div
              role="alertdialog"
              aria-label="Log out?"
              className="w-full max-w-sm rounded-3xl bg-card p-5 shadow-2xl"
              initial={{ y: 16, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 16, opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                <LogOut className="h-6 w-6" />
              </span>
              <h3 className="mt-3 text-center font-display text-lg font-bold">Log out?</h3>
              <p className="mt-1 text-center text-sm text-muted-foreground">
                You'll need your details and PIN to sign back in.
              </p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setConfirmLogout(false)}
                  className="h-11 rounded-2xl bg-muted text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setConfirmLogout(false);
                    onNavigate?.();
                    await signOut();
                    navigate("/login", { replace: true });
                  }}
                  className="h-11 rounded-2xl bg-destructive text-sm font-semibold text-destructive-foreground"
                >
                  Log out
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>,
        document.body,
      )}
    </div>
  );
};

export const DashboardLayout = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  // Desktop rail: icons only. Opens on hover, or stays open when the hamburger is clicked.
  // The page always slides over with it, so nothing is ever covered.
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const hoverTimer = useRef<number | undefined>(undefined);
  // Small delays: opens only when the pointer really rests on the rail (not when it just
  // passes by), and closes a moment after it leaves, so the page doesn't twitch.
  const hoverIn = () => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setHovered(true), 120);
  };
  const hoverOut = () => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setHovered(false), 220);
  };
  const railOpen = pinned || hovered;
  const dark = useIsDark();
  const { user } = useAuth();
  const [initials, setInitials] = useState<string | null>(() => readHeader(user?.id).initials);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(() => readHeader(user?.id).avatarUrl);
  const [, startTransition] = useTransition();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // No bottom nav anywhere under /dashboard/support (the live chat lives there instead)
  const hideBottomNav = pathname.startsWith("/dashboard/support");

  // Slide direction: +1 = new page enters from the right, -1 = from the left.
  const prevRank = useRef(tabRank(pathname));
  const direction = useRef(1);
  const rank = tabRank(pathname);
  if (rank !== prevRank.current) {
    direction.current = rank > prevRank.current ? 1 : -1;
    prevRank.current = rank;
  }

  // The first page after unlocking just appears; only later page changes slide.
  const firstPage = useRef(true);
  useEffect(() => {
    firstPage.current = false;
  }, []);

  useRealtimeProfile();

  // Fetch initials + avatar_url together, re-run when user changes
  useEffect(() => {
    if (!user) return;

    const fetchProfile = async () => {
      const { data } = await supabase
        .from("profiles")
        .select("first_name,last_name,avatar_url")
        .eq("id", user.id)
        .maybeSingle();

      const f = data?.first_name?.[0];
      const l = data?.last_name?.[0];
      const nextInitials = f || l ? ((f || "") + (l || "")).toUpperCase() : null;
      const nextAvatar = data?.avatar_url || null;
      // same value = no state change = the photo is never reloaded
      setInitials(nextInitials);
      setAvatarUrl(nextAvatar);
      writeHeader(user.id, { initials: nextInitials, avatarUrl: nextAvatar });
    };

    fetchProfile();

    // Listen for profile updates (e.g. after photo upload) and refresh avatar
    const channel = supabase
      .channel("layout-profile-watch")
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
          filter: `id=eq.${user.id}`,
        },
        () => {
          fetchProfile();
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const toggleTheme = () => {
    // same saved theme as Settings > Appearance, so the two can never disagree
    const prefs = { ...loadTheme(), mode: (dark ? "light" : "dark") as "light" | "dark" };
    saveTheme(prefs);
    applyTheme(prefs);
    syncThemeMode(prefs.mode);
  };

  return (
    <div
      className="min-h-screen bg-muted/40 font-sans"
      style={{ fontFamily: "'Inter', ui-sans-serif, system-ui, -apple-system, sans-serif" }}
    >
      <aside
        onMouseEnter={hoverIn}
        onMouseLeave={hoverOut}
        onFocusCapture={hoverIn}
        onBlurCapture={hoverOut}
        className={`fixed inset-y-0 left-0 z-50 hidden overflow-hidden border-r border-sidebar-border bg-sidebar transition-[width,box-shadow] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] lg:block ${
          railOpen ? "w-64" : "w-[72px]"
        }`}
      >
        <SidebarContent
          initials={initials}
          avatarUrl={avatarUrl}
          expanded={railOpen}
          onExpand={() => setPinned(true)}
        />
      </aside>

      <div className={`transition-[padding] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${railOpen ? "lg:pl-64" : "lg:pl-[72px]"}`}>
        <header className="sticky top-0 z-40 flex h-16 transform-gpu items-center gap-3 border-b border-border/60 bg-background/80 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          {/* Desktop: pin the sidebar open / closed */}
          <Button
            variant="ghost"
            size="icon"
            className="hidden lg:inline-flex"
            aria-label={pinned ? "Collapse sidebar" : "Expand sidebar"}
            aria-pressed={pinned}
            onClick={() => setPinned((v) => !v)}
          >
            <Menu className="h-5 w-5" />
          </Button>
          {/* Phones and tablets: the menu opens full screen */}
          <div className="lg:hidden">
            <FullScreenMenu
              open={mobileOpen}
              onClose={() => setMobileOpen(false)}
              dark={dark}
              onToggleTheme={toggleTheme}
              avatarUrl={avatarUrl}
              initials={initials}
            />
          </div>

          <div className="relative hidden flex-1 max-w-md md:block">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search transactions, contacts…" />
          </div>

          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
              {dark ? <Sun className="h-4 w-4" /> : <MoonStar className="h-4 w-4" />}
            </Button>
            <NotificationsPanel />

            {/* Avatar button — shows photo if available, falls back to initials */}
            <button
              type="button"
              aria-label="View profile"
              onClick={() => startTransition(() => navigate("/dashboard/profile"))}
              className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-gradient-coral text-sm font-bold text-white transition-smooth hover:scale-105 hover:shadow-glow focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {avatarUrl ? (
                <>
                  {/* initials sit under the photo, so there is never an empty circle while it decodes */}
                  {initials && <span className="absolute inset-0 flex items-center justify-center">{initials}</span>}
                  <img
                    src={avatarUrl}
                    alt="Profile"
                    className="relative h-full w-full object-cover"
                    loading="eager"
                    decoding="sync"
                    // If image fails to load (e.g. deleted from storage), fall back to initials
                    onError={() => setAvatarUrl(null)}
                  />
                </>
              ) : initials ? (
                initials
              ) : (
                <Skeleton className="h-5 w-5 rounded-full bg-white/30" />
              )}
            </button>
          </div>
        </header>

        {/* Extra bottom padding on mobile only while the floating glass bar is showing.
            overflow-x-clip keeps the slide from creating a sideways scrollbar. */}
        <main
          className={`overflow-x-clip p-4 sm:p-6 lg:p-8 ${
            hideBottomNav ? "pb-8 sm:pb-8" : "pb-28 sm:pb-28 md:pb-6"
          }`}
        >
          <motion.div
            key={pathname}
            initial={firstPage.current ? false : { opacity: 0, x: direction.current * 48 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>

      {/* Mobile glass bottom bar (hidden on Support). The Menu tab opens the same
          full-screen menu as the hamburger; the bar slides away while it is open. */}
      {!hideBottomNav && (
        <BottomGlassNav
          hidden={mobileOpen}
          menuOpen={mobileOpen}
          onOpenMenu={() => setMobileOpen(true)}
        />
      )}
    </div>
  );
};
