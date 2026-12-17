import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftRight,
  ArrowRightLeft,
  Banknote,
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

// Full-screen menu for phones and tablets (the desktop sidebar is unchanged).
// Follows the dashboard theme (light / dark), has a search box, coloured icon tiles,
// round chevron buttons, an expandable Send Money group and a Dark mode switch.

type Item = {
  key: string;
  label: string;
  sub?: string;
  icon: LucideIcon;
  /** tailwind gradient for the icon tile */
  grad: string;
  to?: string;
  /** blocked while the account is frozen (same rule as the sidebar) */
  frozenBlocked?: boolean;
  /** "Feature not available" toast instead of navigating */
  unavailable?: boolean;
  children?: Item[];
};

type Section = { title: string; items: Item[] };

const SECTIONS: Section[] = [
  {
    title: "Transfers",
    items: [
      {
        key: "send",
        label: "Send Money",
        sub: "Digital, wire and FX",
        icon: Send,
        grad: "from-rose-400 to-red-600",
        children: [
          { key: "send-digital", label: "Digital Payments", icon: Smartphone, grad: "from-rose-400 to-red-600", to: "/dashboard/send" },
          { key: "send-wire", label: "Wire Transfer", icon: Building2, grad: "from-rose-400 to-red-600", to: "/dashboard/send/wire", frozenBlocked: true },
          { key: "send-fx", label: "FX Transfer", icon: ArrowRightLeft, grad: "from-rose-400 to-red-600", to: "/dashboard/send/fx", frozenBlocked: true },
        ],
      },
      { key: "local", label: "Bank Transfer", sub: "Local bank or Flexiq Verve", icon: Repeat, grad: "from-blue-400 to-indigo-600", to: "/dashboard/local", frozenBlocked: true },
    ],
  },
  {
    title: "Money",
    items: [
      { key: "home", label: "Dashboard", sub: "Your balance and activity", icon: Home, grad: "from-sky-400 to-blue-600", to: "/dashboard" },
      { key: "wallets", label: "Wallets", sub: "Currency balances", icon: WalletCards, grad: "from-violet-400 to-indigo-600", to: "/dashboard/wallets" },
      { key: "add", label: "Add money", sub: "Top up your account", icon: Wallet, grad: "from-emerald-400 to-green-600", to: "/dashboard/receive" },
      { key: "convert", label: "Convert", sub: "Swap between currencies", icon: ArrowLeftRight, grad: "from-cyan-400 to-teal-600", to: "/dashboard/convert", frozenBlocked: true },
      { key: "locks", label: "Lock funds", sub: "Save without spending", icon: Lock, grad: "from-amber-400 to-orange-600", to: "/dashboard/locks", frozenBlocked: true },
    ],
  },
  {
    title: "Services",
    items: [
      { key: "cards", label: "Cards", sub: "Virtual and physical cards", icon: CreditCard, grad: "from-fuchsia-400 to-purple-600", to: "/dashboard/cards" },
      { key: "loans", label: "Quick Loans", sub: "Borrow in minutes", icon: Banknote, grad: "from-lime-400 to-green-600", to: "/dashboard/loans", frozenBlocked: true },
      { key: "bills", label: "Bill Payment", sub: "Airtime, power and more", icon: FileText, grad: "from-slate-400 to-slate-600", unavailable: true },
      { key: "fin", label: "Financial Services", sub: "Investments and more", icon: Landmark, grad: "from-yellow-400 to-amber-600", to: "/dashboard/financial-services", frozenBlocked: true },
    ],
  },
  {
    title: "Account",
    items: [
      { key: "tx", label: "Transactions", sub: "History and receipts", icon: Receipt, grad: "from-teal-400 to-emerald-600", to: "/dashboard/transactions" },
      { key: "settings", label: "Settings", sub: "Security, PIN and limits", icon: Settings, grad: "from-zinc-400 to-zinc-600", to: "/dashboard/settings" },
      { key: "support", label: "Support", sub: "Chat with our team", icon: Headphones, grad: "from-pink-400 to-rose-600", to: "/dashboard/support" },
    ],
  },
];

const QUICK = ["tx", "wallets", "support"];

const IconTile = ({ icon: Icon, grad, size = "md" }: { icon: LucideIcon; grad: string; size?: "md" | "lg" }) => (
  <span
    className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br text-white shadow-[0_8px_16px_-6px_rgba(0,0,0,0.35)] ring-1 ring-white/20 ${grad} ${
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
  const { signOut } = useAuth();
  const { data: profile } = useAccount();
  const frozen = !!(profile as any)?.frozen;
  const [query, setQuery] = useState("");
  const [sendOpen, setSendOpen] = useState(pathname.startsWith("/dashboard/send"));

  const fullName =
    `${(profile as any)?.first_name || ""} ${(profile as any)?.last_name || ""}`.trim() || "Your account";

  // lock page scroll + Escape to close while open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const all = useMemo(() => {
    const flat: Item[] = [];
    SECTIONS.forEach((s) =>
      s.items.forEach((i) => {
        if (i.children) i.children.forEach((c) => flat.push(c));
        else flat.push(i);
      })
    );
    return flat;
  }, []);

  const q = query.trim().toLowerCase();
  const results = q ? all.filter((i) => `${i.label} ${i.sub || ""}`.toLowerCase().includes(q)) : [];

  const isActive = (to?: string) => {
    if (!to) return false;
    if (to === "/dashboard") return pathname === "/dashboard";
    if (to === "/dashboard/send") return pathname === "/dashboard/send";
    return pathname === to || pathname.startsWith(to + "/");
  };

  const go = (item: Item) => {
    if (item.unavailable) {
      onClose();
      toast.error("Feature not available", { description: "Please contact support." });
      return;
    }
    if (item.frozenBlocked && frozen) {
      onClose();
      showFrozenToast();
      return;
    }
    if (item.to) {
      onClose();
      navigate(item.to);
    }
  };

  const Chevron = () => (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-primary">
      <ChevronRight className="h-4 w-4" strokeWidth={2.4} />
    </span>
  );

  const Row = ({ item, nested = false }: { item: Item; nested?: boolean }) => {
    const active = isActive(item.to);
    return (
      <button
        type="button"
        onClick={() => go(item)}
        className={`flex w-full items-center gap-3.5 px-4 text-left transition-colors active:bg-muted/70 ${
          nested ? "py-2.5 pl-6" : "py-3"
        } ${active ? "bg-primary/10" : "hover:bg-muted/40"}`}
      >
        {nested ? (
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-muted ${active ? "text-primary" : "text-muted-foreground"}`}>
            <item.icon className="h-4 w-4" />
          </span>
        ) : (
          <IconTile icon={item.icon} grad={item.grad} />
        )}
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] font-semibold ${active ? "text-primary" : "text-foreground"}`}>{item.label}</span>
          {item.sub && !nested && <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>}
        </span>
        <Chevron />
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
        >
          {/* top bar */}
          <div className="relative flex items-center justify-center px-4 pb-3 pt-[calc(env(safe-area-inset-top)+14px)]">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close menu"
              className="absolute left-4 flex h-10 w-10 items-center justify-center rounded-full bg-muted text-foreground transition active:scale-90"
            >
              <X className="h-5 w-5" strokeWidth={2.4} />
            </button>
            <h2 className="font-display text-lg font-bold tracking-tight">Menu</h2>
            <button
              type="button"
              onClick={onToggleTheme}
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
              onClick={() => {
                onClose();
                navigate("/dashboard/profile");
              }}
              className="relative flex w-full items-center gap-3.5 overflow-hidden rounded-3xl bg-gradient-primary p-4 text-left text-primary-foreground shadow-lg transition active:scale-[0.99]"
            >
              <span className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/10" />
              <span className="pointer-events-none absolute -bottom-12 right-10 h-28 w-28 rounded-full bg-white/10" />
              <span className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/20 text-lg font-bold ring-2 ring-white/60">
                {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" /> : initials || "•"}
              </span>
              <span className="relative min-w-0 flex-1">
                <span className="block truncate font-display text-base font-bold">{fullName}</span>
                <span className="block text-xs text-white/80">View profile</span>
              </span>
              <ChevronRight className="relative h-5 w-5 text-white/80" />
            </button>

            {/* search */}
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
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
                  {QUICK.map((k, idx) => {
                    const item = all.find((i) => i.key === k)!;
                    return (
                      <motion.button
                        key={k}
                        type="button"
                        onClick={() => go(item)}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.08 + idx * 0.05, duration: 0.3 }}
                        className="flex flex-col items-center gap-2 rounded-3xl border border-border/60 bg-card px-2 py-4 shadow-sm transition active:scale-95"
                      >
                        <IconTile icon={item.icon} grad={item.grad} size="lg" />
                        <span className="text-xs font-semibold">{item.label}</span>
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

                {/* logout */}
                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.4, duration: 0.3 }}
                  onClick={async () => {
                    onClose();
                    await signOut();
                    navigate("/login", { replace: true });
                  }}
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
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document === "undefined" ? null : createPortal(node, document.body);
};

export default FullScreenMenu;
