import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { readPayRequest } from "@/lib/payRequest";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { BrandLogo } from "@/components/BrandLogo";
import { useAccount } from "@/hooks/useAccount";
import { useUnreadNotifications } from "@/hooks/useUnreadNotifications";
import { useTier } from "@/hooks/useTier";
import { TierBadge } from "@/components/SettingsWidgets";
import {
  Banknote,
  Bell,
  ChevronDown,
  CreditCard,
  FileText,
  Headphones,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  MoonStar,
  Receipt,
  Repeat,
  Search,
  Send,
  Settings,
  Sun,
  Wallet,
  WalletCards,
  Bitcoin,
  ArrowRightLeft,
  Smartphone,
  Building2,
  ArrowLeftRight, QrCode
} from "lucide-react";
import { AnnouncementBanner } from "@/components/AnnouncementBanner";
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
import { MenuIcon } from "@/components/MenuIcon";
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
    title: "Transfers",
    // Send Money (collapsible) is rendered first in this group
    items: [
      { key: "local", label: "Bank Transfer", icon: Repeat, tone: TONE.brand, to: "/dashboard/local", frozenBlocked: true, kw: "local routing account beneficiary flexiq" },
      { key: "request", label: "Request money", icon: QrCode, tone: TONE.brand, to: "/dashboard/request", kw: "ask get paid link qr" },
    ],
  },
  {
    title: "Money",
    items: [
      { key: "home", label: "Dashboard", icon: LayoutDashboard, tone: TONE.blue, to: "/dashboard", end: true, kw: "home balance overview" },
      { key: "add", label: "Add money", icon: Wallet, tone: TONE.blue, to: "/dashboard/receive", kw: "deposit fund receive top up crypto" },
      { key: "loans", label: "Quick Loans", icon: Banknote, tone: TONE.violet, to: "/dashboard/loans", frozenBlocked: true, kw: "borrow credit" },
      { key: "wallets", label: "Wallets", icon: WalletCards, tone: TONE.blue, to: "/dashboard/wallets", kw: "currency usd eur gbp ngn" },
      { key: "locks", label: "Lock funds", icon: Lock, tone: TONE.blue, to: "/dashboard/locks", frozenBlocked: true, kw: "savings vault save" },
      { key: "convert", label: "Convert", icon: ArrowLeftRight, tone: TONE.blue, to: "/dashboard/convert", frozenBlocked: true, kw: "exchange swap fx rate" },
      { key: "crypto", label: "Crypto", icon: Bitcoin, tone: TONE.violet, to: "/dashboard/crypto", kw: "bitcoin btc eth usdt usdc coin" },
    ],
  },
  {
    title: "Services",
    items: [
      { key: "cards", label: "Cards", icon: CreditCard, tone: TONE.violet, to: "/dashboard/cards", kw: "virtual debit freeze" },
      { key: "bills", label: "Bill Payment", icon: FileText, tone: TONE.violet, unavailable: true, kw: "airtime data electricity utility tv" },
      { key: "fin", label: "Financial Services", icon: Landmark, tone: TONE.violet, to: "/dashboard/financial-services", frozenBlocked: true, kw: "invest insurance" },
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
  const { data: tierData } = useTier();
  const tier = Math.min(3, Math.max(1, Number(tierData ?? (profile as any)?.tier) || 1));
  const unread = useUnreadNotifications();
  const frozen = !!(profile as any)?.frozen;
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

  // Labels stay mounted and fade, so the sidebar glides instead of popping.
  const fade = `transition-opacity duration-150 ${expanded ? "opacity-100 delay-75" : "pointer-events-none opacity-0"}`;
  const rowClass = (active: boolean) =>
    `group flex w-full items-center gap-3 overflow-hidden whitespace-nowrap rounded-xl px-2 py-1.5 text-[13.5px] transition-colors ${
      active
        ? "bg-primary/10 font-semibold text-primary"
        : "font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
    }`;

  const Badge = ({ n }: { n: number }) =>
    n > 0 ? (
      <span className={`ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white ${fade}`}>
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
          <span className={`truncate ${fade}`}>{item.label}</span>
          <span className={`ml-auto rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground ${fade}`}>
            Soon
          </span>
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
        <span className={`truncate ${fade}`}>{item.label}</span>
        <Badge n={item.badge || 0} />
      </NavLink>
    );
  };

  const sendMoney = (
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
                      <span className={fade}>Send Money</span>
                      <ChevronDown
                        className={`ml-auto h-4 w-4 text-muted-foreground transition-[transform,opacity] duration-300 ease-out ${fade} ${sendOpen ? "rotate-180" : ""}`}
                      />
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
  );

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
      {/* Profile (name + tier on one line, "View profile" under it) + support button.
          Absolutely placed so it can glide between the open and collapsed layouts. */}
      <div
        className={`relative h-[68px] shrink-0 border-b border-sidebar-border`}
      >
        {/* Collapsed rail: no profile photo, only the support button at the top */}
        <NavLink
          to="/dashboard/profile"
          onClick={() => onNavigate?.()}
          title={fullName}
          aria-hidden={!expanded}
          tabIndex={expanded ? 0 : -1}
          className={`absolute top-3 flex h-11 items-center overflow-hidden rounded-2xl transition-[left,right,padding,background-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-muted ${
            expanded
              ? "left-3 right-[64px] gap-2.5 bg-muted/60 p-1 pr-2 opacity-100"
              : "pointer-events-none left-[14px] right-[14px] gap-0 bg-transparent p-0 opacity-0"
          }`}
        >
          <span
            className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-primary text-sm font-semibold text-primary-foreground h-9 w-9`}
          >
            {avatarUrl ? (
              <>
                {initials && <span className="absolute inset-0 flex items-center justify-center">{initials}</span>}
                <img src={avatarUrl} alt="" className="relative h-full w-full object-cover" decoding="sync" />
              </>
            ) : (
              initials || "?"
            )}
          </span>
          <span className={`min-w-0 flex-1 ${fade}`}>
            <span className="flex items-center gap-1.5 leading-4">
              <span className="truncate text-[13px] font-semibold text-foreground">{fullName}</span>
              <TierBadge level={tier} iconOnly />
            </span>
            <span className="block truncate text-[11px] leading-4 text-muted-foreground">View profile</span>
          </span>
        </NavLink>
        <NavLink
          to="/dashboard/support"
          onClick={() => onNavigate?.()}
          aria-label="Support"
          title="Support"
          className={({ isActive }) =>
            `absolute flex h-11 w-11 items-center justify-center rounded-2xl transition-[right,top,background-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              expanded ? "right-3 top-3" : "right-[14px] top-3"
            } ${isActive ? "bg-primary/10 text-primary" : "bg-muted/60 text-foreground hover:bg-muted"}`
          }
        >
          <Headphones className="h-[18px] w-[18px]" />
        </NavLink>
      </div>

      <div className="relative z-10 shrink-0 border-b border-sidebar-border bg-sidebar px-3 pb-3 pt-3">
        <div className="relative h-10">
          <button
            type="button"
            onClick={onExpand}
            aria-label="Search the menu"
            title="Search"
            tabIndex={expanded ? -1 : 0}
            className={`absolute inset-0 flex items-center justify-center rounded-xl border border-border bg-muted/40 text-muted-foreground transition-opacity duration-200 hover:bg-muted ${
              expanded ? "pointer-events-none opacity-0" : "opacity-100 delay-75"
            }`}
          >
            <Search className="h-4 w-4" />
          </button>
          <div className={`absolute inset-0 ${fade}`}>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search the menu"
              tabIndex={expanded ? 0 : -1}
              className="h-10 w-full rounded-xl border border-border bg-muted/40 pl-9 pr-12 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-border px-1.5 text-[10px] text-muted-foreground">
              Ctrl K
            </kbd>
          </div>
        </div>
      </div>

      <nav className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
              <div className="relative mt-1 h-8">
                <p className={`absolute bottom-1 left-2 whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-muted-foreground ${fade}`}>
                  {section.title}
                </p>
                <div
                  className={`absolute inset-x-3 top-1/2 border-t border-sidebar-border transition-opacity duration-200 ${
                    expanded ? "opacity-0" : "opacity-100 delay-75"
                  }`}
                />
              </div>
              <div className="space-y-0.5">
                {section.title === "Transfers" ? (
                  <>
                    {sendMoney}
                    {section.items.map((i) => renderItem(i))}
                  </>
                ) : (
                  section.items.map((i) => renderItem(i))
                )}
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
          className="flex h-11 w-full items-center justify-center overflow-hidden rounded-xl bg-destructive/10 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/15"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span
            className={`overflow-hidden whitespace-nowrap transition-[max-width,margin,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              expanded ? "ml-2 max-w-[80px] opacity-100" : "ml-0 max-w-0 opacity-0"
            }`}
          >
            Log out
          </span>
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
  // A request link opened before signing in ends up here; carry on to the payment
  const goTo = useNavigate();
  const { pathname: here } = useLocation();
  useEffect(() => {
    if (here === "/dashboard" && readPayRequest()) goTo("/dashboard/local", { replace: true });
  }, [here, goTo]);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Desktop sidebar: open by default; the menu icon collapses it to an icon rail and back.
  // The choice is remembered.
  const PIN_KEY = "flexiq:sidebar-open";
  const [pinned, setPinned] = useState(() => {
    try {
      // open by default; only a saved "0" keeps it collapsed
      return localStorage.getItem(PIN_KEY) !== "0";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(PIN_KEY, pinned ? "1" : "0");
    } catch {}
  }, [pinned]);
  // Hover opens the collapsed rail as an overlay (the page does not move);
  // clicking the menu icon pins it open and the page slides across.
  const [hover, setHover] = useState(false);
  const leaveTimer = useRef<number>();
  const onEnter = () => {
    window.clearTimeout(leaveTimer.current);
    setHover(true);
  };
  const onLeave = () => {
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setHover(false), 90);
  };
  const railOpen = pinned;
  const sideOpen = pinned || hover;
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
      {/* Hovering the collapsed rail dulls everything outside the menu */}
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-0 z-[45] hidden bg-black/40 transition-opacity duration-200 ease-out lg:block ${
          hover && !pinned ? "opacity-100" : "opacity-0"
        }`}
      />
      <aside
        onMouseEnter={onEnter}
        onMouseLeave={onLeave}
        className={`fixed inset-y-0 left-0 z-50 hidden overflow-hidden border-r border-sidebar-border bg-sidebar transition-[width] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-[width] lg:block ${
          sideOpen ? "w-64" : "w-[72px]"
        } ${hover && !pinned ? "shadow-2xl" : ""}`}
      >
        <SidebarContent
          initials={initials}
          avatarUrl={avatarUrl}
          expanded={sideOpen}
          onExpand={() => setPinned(true)}
        />
      </aside>

      <div className={`transition-[padding] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${railOpen ? "lg:pl-64" : "lg:pl-[72px]"}`}>
        <header data-app-header className="sticky top-0 z-40 flex h-16 transform-gpu items-center gap-3 border-b border-border/60 bg-background/80 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
            <MenuIcon className="!h-6 !w-6" />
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
            <MenuIcon className="!h-6 !w-6" />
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

            <div className="relative">
              {/* Avatar button — shows photo if available, falls back to initials */}
              <button
                type="button"
                aria-label="View profile"
                onClick={() => startTransition(() => navigate("/dashboard/profile"))}
                className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-primary/10 font-display text-base font-bold text-primary transition-smooth hover:scale-105 hover:shadow-glow focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {avatarUrl ? (
                  <>
                    {/* initials sit under the photo, so there is never an empty circle while it decodes */}
                    {initials && <span className="absolute inset-0 flex items-center justify-center">{initials.charAt(0)}</span>}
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
                  initials.charAt(0)
                ) : (
                  <Skeleton className="h-5 w-5 rounded-full bg-primary/20" />
                )}
              </button>
              {/* Christmas hat, December only */}
              {new Date().getMonth() === 11 && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 32 26"
                  className="pointer-events-none absolute -left-2 -top-2.5 h-5 w-6 -rotate-[18deg] drop-shadow-sm"
                >
                  <path d="M5 20C6 9 13 2 21 3c5 1 7 5 7 10l-4-4c0 4 1 8 2 11z" fill="#d61f2c" />
                  <rect x="2" y="18" width="27" height="7" rx="3.5" fill="#fff" stroke="#d9d9d9" />
                  <circle cx="27.5" cy="14" r="3.8" fill="#fff" stroke="#d9d9d9" />
                </svg>
              )}
            </div>
          </div>
        </header>

        {/* Extra bottom padding on mobile only while the floating glass bar is showing.
            overflow-x-clip keeps the slide from creating a sideways scrollbar. */}
        <main
          className={`overflow-x-clip p-4 sm:p-6 lg:p-8 ${
            hideBottomNav ? "pb-8 sm:pb-8" : "pb-28 sm:pb-28 md:pb-6"
          }`}
        >
          <AnnouncementBanner className="mb-4 rounded-2xl" />
          <motion.div
            key={pathname}
            initial={firstPage.current ? false : { opacity: 0.2, x: direction.current * 28 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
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
