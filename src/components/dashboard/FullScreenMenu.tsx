import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ArrowRightLeft,
  BadgeCheck,
  Banknote,
  Bell,
  Fingerprint,
  Languages,
  Building2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  FileText,
  Headphones,
  Home,
  Landmark,
  Lock,
  LogOut,
  MoonStar,
  Receipt,
  Repeat,
  Search,
  Send,
  Settings,
  Smartphone,
  Sun,
  Wallet,
  WalletCards,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useAccount } from "@/hooks/useAccount";
import { showFrozenToast } from "@/lib/frozenToast";
import { useTier } from "@/hooks/useTier";
import { useVerification } from "@/hooks/useAccount";
import { TierBadge } from "@/components/SettingsWidgets";
import { supabase } from "@/integrations/supabase/client";
import { usePref, Toggle, POPULAR_LANGS, MORE_LANGS } from "@/pages/settingsHelpers";

// Full-screen menu for phones and tablets (the desktop sidebar is unchanged).
// Follows the dashboard theme (light / dark), has a search box, coloured icon tiles,
// round chevron buttons, an expandable Send Money group and a Dark mode switch.

type Item = {
  key: string;
  label: string;
  sub?: string;
  icon: LucideIcon;
  /** tile colour class: one of the group tones below */
  grad: string;
  /** extra words the search also matches */
  kw?: string;
  to?: string;
  /** blocked while the account is frozen (same rule as the sidebar) */
  frozenBlocked?: boolean;
  /** "Feature not available" toast instead of navigating (menu stays open) */
  unavailable?: boolean;
  /** number shown in a small badge */
  badge?: number;
  children?: Item[];
};

type Section = { title: string; items: Item[] };

// Three brand tones (plus a neutral) so the colour only tells the groups apart
const TONE = {
  brand: "bg-gradient-primary",
  blue: "bg-gradient-to-br from-sky-400 to-blue-600",
  violet: "bg-gradient-to-br from-violet-400 to-indigo-600",
  slate: "bg-gradient-to-br from-slate-500 to-slate-700",
};

const sections = (notifBadge: number): Section[] => [
  {
    title: "Transfers",
    items: [
      {
        key: "send",
        label: "Send Money",
        sub: "Digital, wire and FX",
        icon: Send,
        grad: TONE.brand,
        kw: "transfer payment paypal cash app zelle international swift iban",
        children: [
          { key: "send-digital", label: "Digital Payments", icon: Smartphone, grad: TONE.brand, to: "/dashboard/send", kw: "paypal cash app zelle venmo" },
          { key: "send-wire", label: "Wire Transfer", icon: Building2, grad: TONE.brand, to: "/dashboard/send/wire", frozenBlocked: true, kw: "swift iban international bank" },
          { key: "send-fx", label: "FX Transfer", icon: ArrowRightLeft, grad: TONE.brand, to: "/dashboard/send/fx", frozenBlocked: true, kw: "foreign exchange currency abroad" },
        ],
      },
      { key: "local", label: "Bank Transfer", sub: "Local bank or Flexiq Verve", icon: Repeat, grad: TONE.brand, to: "/dashboard/local", frozenBlocked: true, kw: "local routing account beneficiary" },
    ],
  },
  {
    title: "Money",
    items: [
      { key: "home", label: "Dashboard", sub: "Your balance and activity", icon: Home, grad: TONE.blue, to: "/dashboard", kw: "home balance overview" },
      { key: "add", label: "Add money", sub: "Top up your account", icon: Wallet, grad: TONE.blue, to: "/dashboard/receive", kw: "deposit fund receive top up crypto" },
      { key: "convert", label: "Convert", sub: "Swap between currencies", icon: ArrowLeftRight, grad: TONE.blue, to: "/dashboard/convert", frozenBlocked: true, kw: "exchange swap fx rate" },
      { key: "locks", label: "Lock funds", sub: "Save without spending", icon: Lock, grad: TONE.blue, to: "/dashboard/locks", frozenBlocked: true, kw: "savings vault save" },
    ],
  },
  {
    title: "Services",
    items: [
      { key: "cards", label: "Cards", sub: "Virtual and physical cards", icon: CreditCard, grad: TONE.violet, to: "/dashboard/cards", kw: "virtual debit freeze" },
      { key: "bills", label: "Bill Payment", sub: "Airtime, power and more", icon: FileText, grad: TONE.violet, unavailable: true, kw: "airtime data electricity utility tv" },
      { key: "fin", label: "Financial Services", sub: "Investments and more", icon: Landmark, grad: TONE.violet, to: "/dashboard/financial-services", frozenBlocked: true, kw: "invest insurance" },
    ],
  },
  {
    title: "Account",
    items: [
      { key: "tx", label: "Transactions", sub: "History and receipts", icon: Receipt, grad: TONE.slate, to: "/dashboard/transactions", kw: "history statement receipt pdf" },
      { key: "notif", label: "Notifications", sub: "Messages and activity", icon: Bell, grad: TONE.slate, to: "/dashboard/notifications", badge: notifBadge, kw: "inbox alerts messages" },
      { key: "settings", label: "Settings", sub: "Security, PIN and limits", icon: Settings, grad: TONE.slate, to: "/dashboard/settings", kw: "pin password security biometric language limit profile" },
    ],
  },
];

// Quick tiles (not repeated in the lists)
const QUICK_ITEMS: Item[] = [
  { key: "wallets", label: "Wallets", icon: WalletCards, grad: TONE.blue, to: "/dashboard/wallets", sub: "Currency balances", kw: "currency usd eur gbp ngn" },
  { key: "loans", label: "Quick Loans", icon: Banknote, grad: TONE.violet, to: "/dashboard/loans", frozenBlocked: true, sub: "Borrow in minutes", kw: "borrow credit" },
  { key: "support", label: "Support", icon: Headphones, grad: TONE.brand, to: "/dashboard/support", sub: "Chat with our team", kw: "help chat contact" },
];

// ── Passkey (biometric login) helpers ──
// A passkey is bound to this browser/device, so "is it on?" is answered by whether
// a credential id was saved here for the signed-in user.
const passkeyStoreKey = (userId?: string) => `passkey:${userId || "anon"}`;

const readPasskey = (userId?: string): boolean => {
  try {
    return !!localStorage.getItem(passkeyStoreKey(userId));
  } catch {
    return false;
  }
};

const toB64Url = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const IconTile = ({ icon: Icon, grad, size = "md" }: { icon: LucideIcon; grad: string; size?: "md" | "lg" }) => (
  <span
    className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl text-white shadow-[0_8px_16px_-6px_rgba(0,0,0,0.35)] ring-1 ring-white/20 ${grad} ${
      size === "lg" ? "h-14 w-14" : "h-11 w-11"
    }`}
  >
    {/* soft highlight */}
    <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent" />
    <Icon className={`relative ${size === "lg" ? "h-6 w-6" : "h-5 w-5"}`} strokeWidth={2.1} />
  </span>
);

export const FullScreenMenu = ({
  open,
  onClose,
  dark,
  onToggleTheme,
  avatarUrl,
  initials,
}: {
  open: boolean;
  onClose: () => void;
  dark: boolean;
  onToggleTheme: () => void;
  avatarUrl: string | null;
  initials: string | null;
}) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const { data: profile } = useAccount();
  const { data: tierData } = useTier();
  const { data: verification } = useVerification();
  const frozen = !!(profile as any)?.frozen;
  const [query, setQuery] = useState("");
  const [sendOpen, setSendOpen] = useState(pathname.startsWith("/dashboard/send"));
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [biometric, setBiometric] = usePref("biometric", false);
  const [lang] = usePref("lang", "en");
  const dragControls = useDragControls();

  // ── passkey state: on only if a passkey was created on THIS browser ──
  const [passkeyOn, setPasskeyOn] = useState<boolean>(() => readPasskey(user?.id));
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  // Re-check every time the menu opens (or the user changes)
  useEffect(() => {
    if (!open) return;
    const has = readPasskey(user?.id);
    setPasskeyOn(has);
    // keep the saved preference in line with what this browser really has
    if (has !== !!biometric) setBiometric(has);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user?.id]);

  const fullName =
    `${(profile as any)?.first_name || ""} ${(profile as any)?.last_name || ""}`.trim() || "Your account";
  const tier = Math.min(3, Math.max(1, Number(tierData ?? (profile as any)?.tier) || 1));
  const verified = verification?.status === "approved";
  const langLabel =
    [...POPULAR_LANGS, ...MORE_LANGS].find((l: any) => l.code === lang)?.label || "English";

  const onToggleBiometric = async (next: boolean) => {
    if (passkeyBusy) return;

    // Turning off: forget the passkey on this browser
    if (!next) {
      try {
        localStorage.removeItem(passkeyStoreKey(user?.id));
      } catch {
        /* ignore */
      }
      setPasskeyOn(false);
      setBiometric(false);
      toast.success("Biometric login turned off on this browser");
      return;
    }

    // Turning on: if a passkey already exists here, just switch on
    if (readPasskey(user?.id)) {
      setPasskeyOn(true);
      setBiometric(true);
      return;
    }

    // Otherwise prompt the device to create a passkey (Face ID / fingerprint / screen lock)
    try {
      const supported =
        typeof window !== "undefined" &&
        !!window.PublicKeyCredential &&
        (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.());
      if (!supported) {
        toast.error("Passkeys aren't available here", {
          description: "This browser or device doesn't support Face ID, fingerprint or screen-lock sign-in.",
        });
        return;
      }

      setPasskeyBusy(true);
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: "Flexiq", id: window.location.hostname },
          user: {
            id: new TextEncoder().encode(user?.id || "user"),
            name: user?.email || fullName,
            displayName: fullName,
          },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 },
          ],
          authenticatorSelection: {
            authenticatorAttachment: "platform",
            userVerification: "required",
            residentKey: "preferred",
          },
          timeout: 60_000,
          attestation: "none",
        },
      })) as PublicKeyCredential | null;

      if (!cred) throw new Error("No credential returned");

      try {
        localStorage.setItem(passkeyStoreKey(user?.id), toB64Url(cred.rawId));
      } catch {
        /* ignore */
      }
      setPasskeyOn(true);
      setBiometric(true);
      toast.success("Passkey created", { description: "You can now sign in with your biometrics on this browser." });
    } catch (err: any) {
      setPasskeyOn(false);
      setBiometric(false);
      if (err?.name === "NotAllowedError" || err?.name === "AbortError") {
        toast("Passkey setup cancelled");
      } else if (err?.name === "InvalidStateError") {
        toast.error("A passkey already exists for this account on this device");
      } else {
        toast.error("Couldn't create a passkey", { description: "Please try again." });
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  // ── unread badge for Notifications: items newer than the last time the list was opened ──
  const SEEN_KEY = "menu:notif-seen";
  const readSeen = () => {
    try {
      const raw = localStorage.getItem(SEEN_KEY);
      if (raw) return Number(raw);
      localStorage.setItem(SEEN_KEY, String(Date.now())); // first run: start counting from now
    } catch {
      /* ignore */
    }
    return Date.now();
  };
  const [seenAt, setSeenAt] = useState<number>(readSeen);
  useEffect(() => {
    if (pathname.startsWith("/dashboard/notifications")) {
      const now = Date.now();
      try {
        localStorage.setItem(SEEN_KEY, String(now));
      } catch {
        /* ignore */
      }
      setSeenAt(now);
    }
  }, [pathname]);
  const { data: noteTimes = [] } = useQuery<number[]>({
    queryKey: ["menu-notif-times", user?.id],
    enabled: !!user,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("notifications")
        .select("created_at")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(50);
      return (data || []).map((n: any) => new Date(n.created_at).getTime());
    },
  });
  const unread = noteTimes.filter((t) => t > seenAt).length;

  const SECTIONS = useMemo(() => sections(unread), [unread]);

  // ── closing: X / Escape / Back button / swipe down all end up here ──
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pushed = useRef(false);
  const closeMenu = () => {
    if (pushed.current) {
      pushed.current = false;
      window.history.back(); // the popstate listener below closes it
    } else {
      onClose();
    }
  };

  useEffect(() => {
    if (!open) return;
    // One history entry while the menu is open, so the phone's Back button closes the menu
    window.history.pushState({ fsMenu: true }, "");
    pushed.current = true;
    const onPop = () => {
      pushed.current = false;
      onCloseRef.current();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setConfirmLogout(false);
    }
  }, [open]);

  const all = useMemo(() => {
    const flat: Item[] = [...QUICK_ITEMS];
    SECTIONS.forEach((sec) =>
      sec.items.forEach((i) => {
        if (i.children) i.children.forEach((c) => flat.push(c));
        else flat.push(i);
      })
    );
    return flat;
  }, [SECTIONS]);

  const q = query.trim().toLowerCase();
  const results = q ? all.filter((i) => `${i.label} ${i.sub || ""} ${i.kw || ""}`.toLowerCase().includes(q)) : [];

  const isActive = (to?: string) => {
    if (!to) return false;
    if (to === "/dashboard") return pathname === "/dashboard";
    if (to === "/dashboard/send") return pathname === "/dashboard/send";
    return pathname === to || pathname.startsWith(to + "/");
  };

  // Leaves the menu and goes somewhere: the menu's history entry is replaced, not stacked
  const leave = (to?: string) => {
    const hadEntry = pushed.current;
    pushed.current = false;
    onClose();
    if (to) navigate(to, { replace: hadEntry });
    else if (hadEntry) window.history.back();
  };

  const go = (item: Item) => {
    // Bill Payment: stay on the menu and just show the toast
    if (item.unavailable) {
      toast.error("Feature not available", { description: "Bill payments are coming soon." });
      return;
    }
    if (item.frozenBlocked && frozen) {
      leave();
      showFrozenToast();
      return;
    }
    if (item.to) leave(item.to);
  };

  const doLogout = async () => {
    pushed.current = false;
    onClose();
    await signOut();
    navigate("/login", { replace: true });
  };

  const Chevron = ({ locked }: { locked?: boolean }) => (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-primary">
      {locked ? <Lock className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-4 w-4" strokeWidth={2.4} />}
    </span>
  );

  const Row = ({ item, nested = false }: { item: Item; nested?: boolean }) => {
    const active = isActive(item.to);
    const locked = !!item.frozenBlocked && frozen;
    const soon = !!item.unavailable;
    const dim = locked || soon;
    return (
      <button
        type="button"
        onClick={() => go(item)}
        className={`flex w-full items-center gap-3.5 px-4 text-left transition-colors active:bg-muted/70 ${
          nested ? "py-2.5 pl-6" : "py-3"
        } ${active ? "bg-primary/10" : "hover:bg-muted/40"} ${dim ? "opacity-55" : ""}`}
      >
        <span className={`relative ${dim ? "grayscale" : ""}`}>
          {nested ? (
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-muted ${active ? "text-primary" : "text-muted-foreground"}`}>
              <item.icon className="h-4 w-4" />
            </span>
          ) : (
            <IconTile icon={item.icon} grad={item.grad} />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className={`truncate text-[15px] font-semibold ${active ? "text-primary" : "text-foreground"}`}>{item.label}</span>
            {soon && (
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                Coming soon
              </span>
            )}
          </span>
          {item.sub && !nested && <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>}
        </span>
        {!!item.badge && item.badge > 0 && (
          <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">
            {item.badge > 9 ? "9+" : item.badge}
          </span>
        )}
        <Chevron locked={locked} />
      </button>
    );
  };

  const node = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="fullscreen-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className="fixed inset-0 z-[80] flex flex-col bg-background font-sans text-foreground"
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 28 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          // swipe down from the top bar to close
          drag="y"
          dragControls={dragControls}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 120 || info.velocity.y > 700) closeMenu();
          }}
        >
          {/* top bar (drag handle) */}
          <div
            onPointerDown={(e) => dragControls.start(e)}
            style={{ touchAction: "none" }}
            className="relative flex items-center justify-center px-4 pb-3 pt-[calc(env(safe-area-inset-top)+14px)]"
          >
            <span className="absolute left-1/2 top-[calc(env(safe-area-inset-top)+4px)] h-1 w-10 -translate-x-1/2 rounded-full bg-muted-foreground/30" />
            <button
              type="button"
              onClick={closeMenu}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label="Close menu"
              className="absolute left-4 flex h-10 w-10 items-center justify-center rounded-full bg-muted text-foreground transition active:scale-90"
            >
              <X className="h-5 w-5" strokeWidth={2.4} />
            </button>
            <h2 className="font-display text-lg font-bold tracking-tight">Menu</h2>
            <button
              type="button"
              onClick={onToggleTheme}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label="Toggle theme"
              className="absolute right-4 flex h-10 w-10 items-center justify-center rounded-full bg-muted text-foreground transition active:scale-90"
            >
              {dark ? <Sun className="h-[18px] w-[18px]" /> : <MoonStar className="h-[18px] w-[18px]" />}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+24px)]">
            {/* profile card */}
            <button
              type="button"
              onClick={() => leave("/dashboard/profile")}
              className="relative flex w-full items-center gap-3.5 overflow-hidden rounded-3xl bg-gradient-primary p-4 text-left text-primary-foreground shadow-lg transition active:scale-[0.99]"
            >
              <span className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/10" />
              <span className="pointer-events-none absolute -bottom-12 right-10 h-28 w-28 rounded-full bg-white/10" />
              <span className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/20 text-lg font-bold ring-2 ring-white/60">
                {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" /> : initials || "•"}
              </span>
              <span className="relative min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-display text-base font-bold">{fullName}</span>
                  {verified && <BadgeCheck className="h-[18px] w-[18px] shrink-0 text-white" aria-label="Verified" />}
                </span>
                <span className="mt-1 flex items-center gap-2">
                  <TierBadge level={tier} />
                  <span className="text-xs text-white/80">View profile</span>
                </span>
              </span>
              <ChevronRight className="relative h-5 w-5 text-white/80" />
            </button>

            {/* search */}
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search (try “swift”, “airtime”, “savings”)"
                inputMode="search"
                enterKeyHint="search"
                className="h-12 w-full rounded-2xl border border-border bg-muted/50 pl-11 pr-4 text-base outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
              />
            </div>

            {q ? (
              <div className="mt-4 overflow-hidden rounded-3xl border border-border/60 bg-card">
                {results.length === 0 ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">Nothing matches “{query}”.</p>
                ) : (
                  <div className="divide-y divide-border/60">
                    {results.map((i) => (
                      <Row key={i.key} item={i} />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* quick tiles */}
                <div className="mt-4 grid grid-cols-3 gap-3">
                  {QUICK_ITEMS.map((item, idx) => {
                    const locked = !!item.frozenBlocked && frozen;
                    return (
                      <motion.button
                        key={item.key}
                        type="button"
                        onClick={() => go(item)}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.08 + idx * 0.05, duration: 0.3 }}
                        className={`relative flex flex-col items-center gap-2 rounded-3xl border border-border/60 bg-card px-2 py-4 shadow-sm transition active:scale-95 ${locked ? "opacity-55" : ""}`}
                      >
                        <span className={locked ? "grayscale" : ""}>
                          <IconTile icon={item.icon} grad={item.grad} size="lg" />
                        </span>
                        <span className="text-xs font-semibold">{item.label}</span>
                        {locked && <Lock className="absolute right-3 top-3 h-3.5 w-3.5 text-muted-foreground" />}
                      </motion.button>
                    );
                  })}
                </div>

                {SECTIONS.map((section, si) => (
                  <motion.div
                    key={section.title}
                    className="mt-5"
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.12 + si * 0.05, duration: 0.32 }}
                  >
                    <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {section.title}
                    </p>
                    <div className="overflow-hidden rounded-3xl border border-border/60 bg-card shadow-sm">
                      <div className="divide-y divide-border/60">
                        {section.items.map((item) =>
                          item.children ? (
                            <div key={item.key}>
                              <button
                                type="button"
                                onClick={() => setSendOpen((v) => !v)}
                                aria-expanded={sendOpen}
                                className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-muted/40 active:bg-muted/70"
                              >
                                <IconTile icon={item.icon} grad={item.grad} />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[15px] font-semibold">{item.label}</span>
                                  <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>
                                </span>
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-primary">
                                  <ChevronDown className={`h-4 w-4 transition-transform duration-300 ${sendOpen ? "rotate-180" : ""}`} strokeWidth={2.4} />
                                </span>
                              </button>
                              <AnimatePresence initial={false}>
                                {sendOpen && (
                                  <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: "auto", opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                                    className="overflow-hidden bg-muted/30"
                                  >
                                    {item.children.map((c) => (
                                      <Row key={c.key} item={c} nested />
                                    ))}
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          ) : (
                            <Row key={item.key} item={item} />
                          )
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}

                {/* settings strip: biometric (passkey) + language */}
                <motion.div
                  className="mt-5"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.36, duration: 0.32 }}
                >
                  <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Preferences</p>
                  <div className="divide-y divide-border/60 overflow-hidden rounded-3xl border border-border/60 bg-card shadow-sm">
                    <div className="flex items-center gap-3.5 px-4 py-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-muted text-foreground">
                        <Fingerprint className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold">Biometric login</span>
                        <span className="block text-xs text-muted-foreground">
                          {passkeyBusy
                            ? "Waiting for your device…"
                            : passkeyOn
                            ? "Passkey active on this browser"
                            : "Create a passkey with Face ID or fingerprint"}
                        </span>
                      </span>
                      <Toggle
                        checked={passkeyOn}
                        onChange={(v: boolean) => void onToggleBiometric(v)}
                        label="Biometric login"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => leave("/dashboard/settings")}
                      className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-muted/40 active:bg-muted/70"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-muted text-foreground">
                        <Languages className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold">Language</span>
                        <span className="block truncate text-xs text-muted-foreground">{langLabel}</span>
                      </span>
                      <Chevron />
                    </button>
                  </div>
                </motion.div>

                {/* logout (asks first) */}
                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.42, duration: 0.3 }}
                  onClick={() => setConfirmLogout(true)}
                  className="mt-5 flex w-full items-center gap-3.5 rounded-3xl border border-border/60 bg-card px-4 py-3 text-left shadow-sm transition active:scale-[0.99]"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                    <LogOut className="h-5 w-5" strokeWidth={2.1} />
                  </span>
                  <span className="flex-1 text-[15px] font-semibold text-destructive">Logout</span>
                </motion.button>
              </>
            )}
          </div>

          {/* logout confirmation */}
          <AnimatePresence>
            {confirmLogout && (
              <motion.div
                className="absolute inset-0 z-10 flex items-end justify-center bg-black/50 p-4 sm:items-center"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setConfirmLogout(false)}
              >
                <motion.div
                  role="alertdialog"
                  aria-label="Log out?"
                  className="w-full max-w-sm rounded-3xl bg-card p-5 shadow-2xl"
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 40, opacity: 0 }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                    <LogOut className="h-6 w-6" />
                  </span>
                  <h3 className="mt-3 text-center font-display text-lg font-bold">Log out?</h3>
                  <p className="mt-1 text-center text-sm text-muted-foreground">You'll need your details and PIN to sign back in.</p>
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setConfirmLogout(false)}
                      className="h-12 rounded-2xl bg-muted text-sm font-semibold transition active:scale-95"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void doLogout()}
                      className="h-12 rounded-2xl bg-destructive text-sm font-semibold text-destructive-foreground transition active:scale-95"
                    >
                      Log out
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document === "undefined" ? null : createPortal(node, document.body);
};

export default FullScreenMenu;
