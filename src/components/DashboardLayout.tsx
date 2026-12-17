import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { BrandLogo } from "@/components/BrandLogo";
import { useAccount } from "@/hooks/useAccount";
import {
  Banknote,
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

const SidebarContent = ({ onNavigate }: { onNavigate?: () => void }) => {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { pathname } = useLocation();
  const { data: profile } = useAccount();
  const frozen = !!(profile as any)?.frozen;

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

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-smooth ${
      isActive
        ? "bg-gradient-primary text-primary-foreground shadow-md"
        : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
    }`;

  return (
    <div className="flex h-full flex-col font-sans">
      {/* Slightly dull header so the light logo stays readable on white/light themes */}
      <div className="flex h-16 items-center border-b border-sidebar-border bg-slate-200/90 px-5 dark:bg-sidebar">
        <BrandLogo className="h-9 w-auto object-contain" />
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <NavLink to="/dashboard" end onClick={onNavigate} className={linkClass}>
          <LayoutDashboard className="h-4 w-4" /> Dashboard
        </NavLink>

        {/* Send Money group */}
        <Collapsible open={sendOpen} onOpenChange={setSendOpen}>
          <CollapsibleTrigger
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-smooth ${
              sendActive
                ? "text-primary"
                : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            }`}
          >
            <Send className="h-4 w-4" /> Send Money
            <ChevronDown
              className={`ml-auto h-4 w-4 transition-transform duration-300 ease-out ${sendOpen ? "rotate-180" : ""}`}
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="overflow-hidden data-[state=open]:animate-[collapsible-down_400ms_cubic-bezier(0.32,0.72,0,1)] data-[state=closed]:animate-[collapsible-up_320ms_cubic-bezier(0.32,0.72,0,1)]">
            <div className="ml-4 mt-1 space-y-0.5 border-l-2 border-primary/30 pl-3">
              {sendItems.map((s) => (
                <NavLink
                  key={s.to}
                  to={s.to}
                  end
                  onClick={
                    s.to === "/dashboard/send"
                      ? () => onNavigate?.()
                      : handleFrozenNav
                  }
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200 ${
                      isActive
                        ? "bg-primary/10 text-primary"
                        : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <s.icon
                        className={`h-4 w-4 shrink-0 ${isActive ? "text-primary" : "text-muted-foreground"}`}
                      />
                      <span>{s.label}</span>
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>

        <NavLink to="/dashboard/local" onClick={handleFrozenNav} className={linkClass}>
          <Repeat className="h-4 w-4" /> Bank Transfer
        </NavLink>
        <NavLink to="/dashboard/wallets" onClick={onNavigate} className={linkClass}>
          <WalletCards className="h-4 w-4" /> Wallets
        </NavLink>
        <NavLink to="/dashboard/convert" onClick={handleFrozenNav} className={linkClass}>
          <ArrowLeftRight className="h-4 w-4" /> Convert
        </NavLink>
        <NavLink to="/dashboard/receive" onClick={onNavigate} className={linkClass}>
          <Wallet className="h-4 w-4" /> Add money
        </NavLink>
        <NavLink to="/dashboard/locks" onClick={handleFrozenNav} className={linkClass}>
          <Lock className="h-4 w-4" /> Lock funds
        </NavLink>
        <NavLink to="/dashboard/loans" onClick={handleFrozenNav} className={linkClass}>
          <Banknote className="h-4 w-4" /> Quick Loans
        </NavLink>
        <NavLink to="/dashboard/cards" onClick={onNavigate} className={linkClass}>
          <CreditCard className="h-4 w-4" /> Cards
        </NavLink>
        <NavLink to="/dashboard/transactions" onClick={onNavigate} className={linkClass}>
          <Receipt className="h-4 w-4" /> Transactions
        </NavLink>
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            toast.error("Feature not available", { description: "Please contact support." });
          }}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-sidebar-foreground/60 transition-smooth hover:bg-sidebar-accent/50"
        >
          <FileText className="h-4 w-4" /> Bill Payment
        </button>
        <NavLink to="/dashboard/financial-services" onClick={handleFrozenNav} className={linkClass}>
          <Landmark className="h-4 w-4" /> Financial Services
        </NavLink>
        <NavLink to="/dashboard/settings" onClick={onNavigate} className={linkClass}>
          <Settings className="h-4 w-4" /> Settings
        </NavLink>
        <NavLink to="/dashboard/support" onClick={onNavigate} className={linkClass}>
          <Headphones className="h-4 w-4" /> Support
        </NavLink>
      </nav>
      <div className="border-t border-sidebar-border p-3">
        <button
          onClick={async () => {
            onNavigate?.();
            await signOut();
            navigate("/login", { replace: true });
          }}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-smooth hover:bg-destructive/10 hover:text-destructive"
        >
          <LogOut className="h-4 w-4" /> Logout
        </button>
      </div>
    </div>
  );
};

export const DashboardLayout = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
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
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-sidebar-border bg-sidebar lg:block">
        <SidebarContent />
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-40 flex h-16 transform-gpu items-center gap-3 border-b border-border/60 bg-background/80 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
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
