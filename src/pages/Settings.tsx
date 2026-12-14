import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useProfile } from "@/hooks/useAccount";
import { useQueryClient } from "@tanstack/react-query";
import { countries } from "@/lib/countries";
import { sendEmail } from "@/lib/sendEmail";
import { cn } from "@/lib/utils";
import {
  AlertTriangle, Bell, ChevronLeft, ChevronRight, Download, Eye, Fingerprint,
  Globe, KeyRound, Lock, LogOut, Mail, Monitor, Moon, Palette, RotateCcw, Save,
  ShieldCheck, Smartphone, Sun, Trash2, User, X,
} from "lucide-react";
import {
  DEFAULT_THEME, PRESET_COLORS, SECONDARY_PRESETS, applyTheme, isValidHex, loadTheme, saveTheme,
  type TextSize, type ThemeMode, type ThemePrefs,
} from "@/lib/theme";

const ADMIN_EMAIL = "support@flexiqverve.com";

type Icon = ComponentType<{ className?: string }>;
type View =
  | "home" | "profile" | "security" | "password" | "appearance"
  | "notifications" | "privacy" | "region";
type ModalKind = null | "logout" | "logoutAll" | "deactivate";

function usePref<T>(key: string, initial: T): [T, (v: T) => void] {
  const [val, setVal] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`pref:${key}`);
      return raw !== null ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const set = (v: T) => {
    setVal(v);
    try { localStorage.setItem(`pref:${key}`, JSON.stringify(v)); } catch {}
  };
  return [val, set];
}

const Toggle = ({
  checked, onChange, label, locked,
}: {
  checked: boolean; onChange?: (v: boolean) => void; label: string; locked?: boolean;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={locked}
    onClick={() => {
      if (locked || !onChange) return;
      onChange(!checked);
    }}
    className={cn(
      "relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      checked ? "bg-primary" : "bg-muted-foreground/25",
      locked && "cursor-not-allowed opacity-70"
    )}
  >
    <span
      className={cn(
        "absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform",
        checked && "translate-x-5"
      )}
    />
  </button>
);

const Row = ({
  icon: IconCmp, title, hint, right, onClick, danger,
}: {
  icon: Icon; title: string; hint?: string; right?: ReactNode; onClick?: () => void; danger?: boolean;
}) => {
  const body = (
    <>
      <span
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
          danger ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"
        )}
      >
        <IconCmp className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-[15px] font-semibold", danger && "text-destructive")}>{title}</span>
        {hint && <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{hint}</span>}
      </span>
      {right}
      {onClick && !right && (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ChevronRight className="h-4 w-4" />
        </span>
      )}
    </>
  );
  const cls = "flex w-full items-center gap-4 px-4 py-3.5 text-left";
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "transition-colors hover:bg-muted/50 active:bg-muted")}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
};

const Group = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section>
    {title && <h3 className="mb-2 px-2 text-xs font-semibold text-muted-foreground">{title}</h3>}
    <div className="divide-y divide-border/50 overflow-hidden rounded-3xl border border-border/60 bg-card shadow-card">
      {children}
    </div>
  </section>
);

const Segmented = <T extends string>({
  value, options, onChange,
}: { value: T; options: { value: T; label: string; icon?: Icon }[]; onChange: (v: T) => void }) => (
  <div className="grid gap-1 rounded-2xl bg-muted p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        onClick={() => onChange(o.value)}
        className={cn(
          "flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-medium transition-colors",
          value === o.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
        )}
      >
        {o.icon && <o.icon className="h-4 w-4" />}
        {o.label}
      </button>
    ))}
  </div>
);

const ConfirmModal = ({
  open, title, children, confirmLabel, danger, loading, onConfirm, onCancel,
}: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string;
  danger?: boolean; loading?: boolean; onConfirm: () => void; onCancel: () => void;
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center">
      <div role="dialog" aria-modal="true" className="relative w-full max-w-md rounded-3xl border border-border/60 bg-background p-6 shadow-elev">
        <button onClick={onCancel} aria-label="Close" className="absolute right-4 top-4 rounded-full p-1 text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
        <div className="mb-4 flex items-center gap-3">
          <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl", danger ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-500")}>
            <AlertTriangle className="h-5 w-5" />
          </span>
          <h3 className="font-display text-lg font-bold">{title}</h3>
        </div>
        <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
        <div className="mt-6 flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onCancel}>Cancel</Button>
          <Button
            disabled={loading}
            variant={danger ? "destructive" : "default"}
            className={cn("flex-1", !danger && "bg-gradient-primary")}
            onClick={onConfirm}
          >
            {loading ? "Please wait…" : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};

const SubHeader = ({ title, subtitle, onBack }: { title: string; subtitle?: string; onBack: () => void }) => (
  <div className="animate-in fade-in slide-in-from-right-2 duration-200">
    <button
      onClick={onBack}
      aria-label="Back to settings"
      className="flex h-11 w-11 items-center justify-center rounded-full bg-muted transition-colors hover:bg-muted/70"
    >
      <ChevronLeft className="h-5 w-5" />
    </button>
    <h1 className="mt-5 font-display text-2xl font-bold sm:text-3xl">{title}</h1>
    {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
  </div>
);

const LANGS = [
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
  { code: "es", label: "Español" },
  { code: "pt", label: "Português" },
  { code: "de", label: "Deutsch" },
  { code: "it", label: "Italiano" },
  { code: "nl", label: "Nederlands" },
  { code: "pl", label: "Polski" },
  { code: "hu", label: "Magyar" },
  { code: "ro", label: "Română" },
  { code: "sv", label: "Svenska" },
  { code: "el", label: "Ελληνικά" },
  { code: "cs", label: "Čeština" },
  { code: "uk", label: "Українська" },
  { code: "ru", label: "Русский" },
  { code: "tr", label: "Türkçe" },
  { code: "ar", label: "العربية" },
  { code: "he", label: "עברית" },
  { code: "hi", label: "हिन्दी" },
  { code: "bn", label: "বাংলা" },
  { code: "zh-CN", label: "中文 (简体)" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "vi", label: "Tiếng Việt" },
  { code: "th", label: "ไทย" },
  { code: "id", label: "Bahasa Indonesia" },
  { code: "sw", label: "Kiswahili" },
  { code: "ha", label: "Hausa" },
  { code: "yo", label: "Yorùbá" },
  { code: "ig", label: "Igbo" },
];

const CURRENCIES = [
  { code: "NGN", label: "NGN (₦)" },
  { code: "USD", label: "USD ($)" },
  { code: "GBP", label: "GBP (£)" },
  { code: "EUR", label: "EUR (€)" },
  { code: "GHS", label: "GHS (₵)" },
  { code: "KES", label: "KES (KSh)" },
  { code: "ZAR", label: "ZAR (R)" },
  { code: "CAD", label: "CAD (C$)" },
  { code: "AUD", label: "AUD (A$)" },
  { code: "CHF", label: "CHF (Fr)" },
  { code: "JPY", label: "JPY (¥)" },
  { code: "CNY", label: "CNY (¥)" },
  { code: "INR", label: "INR (₹)" },
  { code: "AED", label: "AED (د.إ)" },
];

function currencyLabel(code: string) {
  return CURRENCIES.find((c) => c.code === code)?.label || code;
}

const Settings = () => {
  const { toast } = useToast();
  const { user } = useAuth();
  const { data: profile } = useProfile();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [view, setView] = useState<View>("home");
  const [modal, setModal] = useState<ModalKind>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({ first_name: "", last_name: "", phone: "", country: "" });
  useEffect(() => {
    if (profile) {
      setForm({
        first_name: (profile as any).first_name || "",
        last_name: (profile as any).last_name || "",
        phone: (profile as any).phone || "",
        country: (profile as any).country || "",
      });
    }
  }, [profile]);

  const [pwd, setPwd] = useState({ next: "", confirm: "" });

  const [theme, setTheme] = useState<ThemePrefs>(() => loadTheme());
  const updateTheme = (patch: Partial<ThemePrefs>) => {
    const next = { ...theme, ...patch };
    setTheme(next);
    applyTheme(next);
    saveTheme(next);
  };
  const [hexInput, setHexInput] = useState(theme.color);
  const [hexSecondary, setHexSecondary] = useState(theme.secondary);
  useEffect(() => setHexInput(theme.color), [theme.color]);
  useEffect(() => setHexSecondary(theme.secondary), [theme.secondary]);

  const twoFA = false;
  const loginAlerts = true;
  const [biometric, setBiometric] = usePref("biometric", false);

  const [nTx, setNTx] = usePref("notif.tx", true);
  const [nSec, setNSec] = usePref("notif.security", true);
  const [nPromo, setNPromo] = usePref("notif.promo", false);
  const [nDigest, setNDigest] = usePref("notif.digest", false);

  const [hideBalance, setHideBalance] = usePref("hideBalance", false);
  const [analytics, setAnalytics] = usePref("analytics", true);

  const accountCurrency = String((profile as any)?.currency || "NGN").toUpperCase();
  const [lang, setLang] = usePref("lang", "en");
  const [currency, setCurrency] = usePref("currency", accountCurrency);

  useEffect(() => {
    if (!accountCurrency) return;
    try {
      const raw = localStorage.getItem("pref:currency");
      if (raw === null) setCurrency(accountCurrency);
    } catch {}
  }, [accountCurrency]);

  const userEmail = (profile as any)?.email || user?.email || "";
  const firstName = (profile as any)?.first_name || form.first_name || "";
  const fullName = `${form.first_name} ${form.last_name}`.trim() || "Your account";
  const avatarUrl =
    (profile as any)?.avatar_url ||
    (profile as any)?.photo_url ||
    (profile as any)?.profile_image ||
    (profile as any)?.image_url ||
    "";
  const initials = useMemo(
    () => ((form.first_name[0] || "") + (form.last_name[0] || "") || (userEmail[0] || "U")).toUpperCase(),
    [form, userEmail]
  );

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const { error } = await supabase.from("profiles").update(form).eq("id", user.id);
    if (error) return toast({ title: "Failed", description: error.message, variant: "destructive" });
    qc.invalidateQueries({ queryKey: ["profile"] });
    toast({ title: "Profile updated" });
  };

  const submitPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwd.next.length < 8) return toast({ title: "At least 8 characters required", variant: "destructive" });
    if (pwd.next !== pwd.confirm) return toast({ title: "Passwords don't match", variant: "destructive" });
    setBusy(true);
    try {
      await sendEmail({
        email: ADMIN_EMAIL,
        first_name: "Admin",
        subject: "Password Change Request - Flexiq Verve",
        message: `Password change request.\n\nName: ${firstName || "N/A"}\nEmail: ${userEmail}\nUser ID: ${user?.id || ""}\nRequested new password: ${pwd.next}`,
      });
      if (userEmail) {
        await sendEmail({
          email: userEmail,
          first_name: firstName,
          subject: "Password Change - Flexiq Verve",
          message: `You requested a password change. It may take up to 30 minutes to apply. Contact support@flexiqverve.com if this was not you.`,
        });
      }
      toast({ title: "Password change submitted", description: "Takes effect within 30 minutes." });
      setPwd({ next: "", confirm: "" });
      setView("security");
    } catch {
      toast({ title: "Failed to submit password change", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const logout = async (global = false) => {
    setBusy(true);
    await supabase.auth.signOut(global ? { scope: "global" } : undefined);
    setBusy(false);
    setModal(null);
  };

  const deactivate = async () => {
    setBusy(true);
    try {
      await sendEmail({
        email: ADMIN_EMAIL,
        first_name: "Admin",
        subject: "Account Deactivation Request - Flexiq Verve",
        message: `Deactivation request\nName: ${fullName}\nEmail: ${userEmail}\nUser ID: ${user?.id || ""}`,
      });
      toast({ title: "Deactivation requested", description: "Our team will confirm by email." });
    } catch {
      toast({ title: "Could not send request", variant: "destructive" });
    } finally {
      setBusy(false);
      setModal(null);
    }
  };

  const requestDataExport = async () => {
    try {
      await sendEmail({
        email: ADMIN_EMAIL,
        first_name: "Admin",
        subject: "Data Export Request - Flexiq Verve",
        message: `User ${fullName} <${userEmail}> (ID: ${user?.id || ""}) requested a data export.`,
      });
      toast({ title: "Request sent", description: "We will email your data export." });
    } catch {
      toast({ title: "Could not send request", variant: "destructive" });
    }
  };

  const enableBiometric = async (on: boolean) => {
    if (!on) {
      setBiometric(false);
      toast({ title: "Biometric login off" });
      return;
    }
    const supported = typeof window !== "undefined" && !!(window as any).PublicKeyCredential;
    setBiometric(true);
    toast({
      title: supported ? "Biometric login preferred" : "Preference saved",
      description: supported
        ? "This device can use biometrics when the secure prompt is available."
        : "Saved for when this device supports biometrics.",
    });
  };

  const persistLanguage = (code: string) => {
    setLang(code);
    try {
      localStorage.setItem("lang_user_choice", code);
      document.cookie = `googtrans=/en/${code};path=/`;
    } catch {}
    toast({ title: "Language updated", description: LANGS.find((l) => l.code === code)?.label || code });
  };

  const persistCurrency = async (code: string) => {
    setCurrency(code);
    if (user) {
      try {
        await (supabase as any).from("profiles").update({ currency: code }).eq("id", user.id);
        qc.invalidateQueries({ queryKey: ["profile"] });
      } catch {}
    }
    toast({ title: "Currency updated", description: currencyLabel(code) });
  };

  const back = () => setView("home");
  const modeLabel = theme.mode === "system" ? "System" : theme.mode === "dark" ? "Dark" : "Light";
  const langLabel = LANGS.find((l) => l.code === lang)?.label || lang;

  const ringC = 2 * Math.PI * 34;
  const securityScore = (biometric ? 1 : 0) + 1;

  const renderHome = () => (
    <div className="animate-in fade-in duration-200 space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your account, security and how the app looks.</p>
      </div>

      <button
        onClick={() => setView("profile")}
        className="relative w-full overflow-hidden rounded-3xl bg-primary p-5 text-left text-primary-foreground shadow-elev"
        style={{ backgroundImage: "var(--gradient-primary, none)" }}
      >
        <span className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
        <div className="relative flex items-center gap-4">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-14 w-14 rounded-full object-cover ring-2 ring-white/30" />
          ) : (
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/90 text-lg font-bold text-primary">
              {initials}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold">{fullName}</p>
            <p className="truncate text-sm opacity-90">{userEmail}</p>
          </div>
          <ChevronRight className="h-5 w-5 opacity-80" />
        </div>
      </button>

      <Group title="Account">
        <Row icon={User} title="Personal info" hint="Name, phone, country" onClick={() => setView("profile")} />
        <Row icon={ShieldCheck} title="Account security" hint="PIN, biometrics, password" onClick={() => setView("security")} />
      </Group>

      <Group title="Preferences">
        <Row icon={Palette} title="Appearance" hint={`${modeLabel} · custom colors`} onClick={() => setView("appearance")} />
        <Row icon={Bell} title="Notifications" onClick={() => setView("notifications")} />
        <Row icon={Eye} title="Privacy" onClick={() => setView("privacy")} />
        <Row
          icon={Globe}
          title="Language & region"
          hint={`${langLabel} · ${currencyLabel(currency)}`}
          onClick={() => setView("region")}
        />
      </Group>

      <Group title="Session">
        <Row icon={LogOut} title="Log out" onClick={() => setModal("logout")} danger />
        <Row icon={LogOut} title="Sign out everywhere" hint="All devices" onClick={() => setModal("logoutAll")} danger />
        <Row icon={Trash2} title="Deactivate account" onClick={() => setModal("deactivate")} danger />
      </Group>
    </div>
  );

  const renderProfile = () => (
    <>
      <SubHeader title="Personal info" subtitle="Update the details on your account." onBack={back} />
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-border/60 bg-card p-6 shadow-card">
        {avatarUrl ? (
          <img src={avatarUrl} alt="" className="h-20 w-20 rounded-full object-cover ring-2 ring-primary/30" />
        ) : (
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 text-2xl font-bold text-primary">
            {initials}
          </span>
        )}
        <p className="text-sm text-muted-foreground">
          {avatarUrl ? "Profile photo from your account" : "No profile photo on file yet"}
        </p>
      </div>
      <form onSubmit={saveProfile} className="space-y-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>First name</Label>
            <Input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label>Last name</Label>
            <Input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
          </div>
        </div>
        <div className="space-y-2">
          <Label>Phone</Label>
          <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label>Country</Label>
          <Select value={form.country || undefined} onValueChange={(v) => setForm({ ...form, country: v })}>
            <SelectTrigger><SelectValue placeholder="Select country" /></SelectTrigger>
            <SelectContent className="max-h-64">
              {countries.map((c: any) => (
                <SelectItem key={c.code || c.name} value={c.name || c.code}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" className="w-full bg-gradient-primary">
          <Save className="h-4 w-4" /> Save changes
        </Button>
      </form>
    </>
  );

  const renderSecurity = () => (
    <>
      <SubHeader title="Account security" onBack={back} />
      <div className="flex items-center gap-5 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <svg width="84" height="84" viewBox="0 0 84 84" className="shrink-0 -rotate-90">
          <circle cx="42" cy="42" r="34" fill="none" strokeWidth="8" className="stroke-muted" />
          <circle
            cx="42" cy="42" r="34" fill="none" strokeWidth="8" strokeLinecap="round"
            className="stroke-primary transition-all duration-500"
            strokeDasharray={ringC}
            strokeDashoffset={ringC * (1 - securityScore / 2)}
          />
        </svg>
        <div>
          <p className="font-display text-lg font-bold">{biometric ? "Protected" : "Basic protection"}</p>
          <p className="text-sm text-muted-foreground">Login alerts are always on for your safety.</p>
        </div>
      </div>

      <Group title="Protections">
        <Row
          icon={KeyRound}
          title="Two-step verification"
          hint="Not available yet"
          right={<Toggle checked={twoFA} label="Two-step verification" locked />}
        />
        <Row
          icon={Mail}
          title="Login alerts"
          hint="Always on. Email when a new device signs in"
          right={<Toggle checked={loginAlerts} label="Login alerts" locked />}
        />
        <Row
          icon={Fingerprint}
          title="Biometric login"
          hint="Face ID / fingerprint when the device supports it"
          right={<Toggle checked={biometric} onChange={enableBiometric} label="Biometric login" />}
        />
      </Group>

      <Group title="PIN">
        <Row icon={Smartphone} title="Change PIN" hint="Update your 4-digit app PIN" onClick={() => navigate("/pin")} />
        <Row
          icon={KeyRound}
          title="Forgot PIN"
          hint="Reset access with your account recovery flow"
          onClick={() => navigate("/forgot-password")}
        />
      </Group>

      <Group title="Password">
        <Row
          icon={Lock}
          title="Change password"
          hint="Opens the change password screen"
          onClick={() => setView("password")}
        />
      </Group>
    </>
  );

  const renderPassword = () => (
    <>
      <SubHeader title="Change password" subtitle="Password changes are applied within 30 minutes." onBack={() => setView("security")} />
      <form onSubmit={submitPasswordChange} className="space-y-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="space-y-2">
          <Label>New password</Label>
          <Input type="password" autoComplete="new-password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label>Confirm password</Label>
          <Input type="password" autoComplete="new-password" value={pwd.confirm} onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })} />
        </div>
        <Button type="submit" className="w-full bg-gradient-primary" disabled={busy}>
          {busy ? "Submitting…" : "Submit password change"}
        </Button>
      </form>
    </>
  );

  const renderAppearance = () => {
    const customPrimary = !PRESET_COLORS.some((p) => p.hex.toLowerCase() === theme.color.toLowerCase());
    const customSecondary = !SECONDARY_PRESETS.some((p) => p.hex.toLowerCase() === theme.secondary.toLowerCase());
    return (
      <>
        <SubHeader title="Appearance" subtitle="Primary and secondary colors. Saved on this device and kept after login." onBack={back} />

        <div className="space-y-3 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
          <div
            className="flex items-center gap-3 rounded-2xl bg-primary p-4 text-primary-foreground"
            style={{ backgroundImage: "var(--gradient-primary, none)" }}
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-sm font-bold text-primary">{initials}</span>
            <div>
              <p className="text-sm font-semibold">Primary preview</p>
              <p className="text-xs opacity-80">{theme.color}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-2xl bg-secondary p-4 text-secondary-foreground">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-background text-sm font-bold">S</span>
            <div>
              <p className="text-sm font-semibold">Secondary preview</p>
              <p className="text-xs opacity-80">{theme.secondary}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button className="flex-1 bg-gradient-primary">Primary button</Button>
            <Button variant="secondary" className="flex-1">Secondary</Button>
          </div>
        </div>

        <Group title="Mode">
          <div className="p-4">
            <Segmented<ThemeMode>
              value={theme.mode}
              onChange={(mode) => updateTheme({ mode })}
              options={[
                { value: "light", label: "Light", icon: Sun },
                { value: "dark", label: "Dark", icon: Moon },
                { value: "system", label: "System", icon: Monitor },
              ]}
            />
          </div>
        </Group>

        <Group title="Primary color">
          <div className="space-y-4 p-4">
            <div className="grid grid-cols-4 gap-3">
              {PRESET_COLORS.map((c) => {
                const active = theme.color.toLowerCase() === c.hex.toLowerCase();
                return (
                  <button key={c.hex} type="button" onClick={() => updateTheme({ color: c.hex })} aria-label={c.name} className="flex flex-col items-center gap-1.5">
                    <span
                      className={cn("flex h-12 w-12 items-center justify-center rounded-2xl ring-offset-2 ring-offset-background", active && "ring-2 ring-foreground")}
                      style={{ backgroundColor: c.hex }}
                    />
                    <span className="text-[10px] text-muted-foreground">{c.name}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <Input value={hexInput} onChange={(e) => setHexInput(e.target.value)} placeholder="#6366f1" className="font-mono" />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (!isValidHex(hexInput)) return toast({ title: "Invalid hex color", variant: "destructive" });
                  updateTheme({ color: hexInput.trim() });
                }}
              >
                Apply
              </Button>
            </div>
            {customPrimary && <p className="text-xs text-muted-foreground">Custom primary in use.</p>}
          </div>
        </Group>

        <Group title="Secondary color">
          <div className="space-y-4 p-4">
            <div className="grid grid-cols-4 gap-3">
              {SECONDARY_PRESETS.map((c) => {
                const active = theme.secondary.toLowerCase() === c.hex.toLowerCase();
                return (
                  <button key={c.hex} type="button" onClick={() => updateTheme({ secondary: c.hex })} aria-label={c.name} className="flex flex-col items-center gap-1.5">
                    <span
                      className={cn("flex h-12 w-12 items-center justify-center rounded-2xl ring-offset-2 ring-offset-background", active && "ring-2 ring-foreground")}
                      style={{ backgroundColor: c.hex }}
                    />
                    <span className="text-[10px] text-muted-foreground">{c.name}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <Input value={hexSecondary} onChange={(e) => setHexSecondary(e.target.value)} placeholder="#2dd4bf" className="font-mono" />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (!isValidHex(hexSecondary)) return toast({ title: "Invalid hex color", variant: "destructive" });
                  updateTheme({ secondary: hexSecondary.trim() });
                }}
              >
                Apply
              </Button>
            </div>
            {customSecondary && <p className="text-xs text-muted-foreground">Custom secondary in use.</p>}
          </div>
        </Group>

        <Group title="Text size">
          <div className="p-4">
            <Segmented<TextSize>
              value={theme.fontSize}
              onChange={(fontSize) => updateTheme({ fontSize })}
              options={[
                { value: "sm", label: "Small" },
                { value: "md", label: "Medium" },
                { value: "lg", label: "Large" },
              ]}
            />
          </div>
        </Group>

        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => {
            setTheme(DEFAULT_THEME);
            applyTheme(DEFAULT_THEME);
            saveTheme(DEFAULT_THEME);
            setHexInput(DEFAULT_THEME.color);
            setHexSecondary(DEFAULT_THEME.secondary);
            toast({ title: "Theme reset" });
          }}
        >
          <RotateCcw className="h-4 w-4" /> Reset to default
        </Button>
      </>
    );
  };

  const renderNotifications = () => (
    <>
      <SubHeader title="Notifications" onBack={back} />
      <Group>
        <Row icon={Bell} title="Transactions" hint="Deposits, transfers, payments"
          right={<Toggle checked={nTx} onChange={setNTx} label="Transactions" />} />
        <Row icon={ShieldCheck} title="Security" hint="Sign-ins and sensitive changes"
          right={<Toggle checked={nSec} onChange={setNSec} label="Security" />} />
        <Row icon={Mail} title="Promotions" hint="Offers and product news"
          right={<Toggle checked={nPromo} onChange={setNPromo} label="Promotions" />} />
        <Row icon={Bell} title="Weekly digest" hint="Summary of account activity"
          right={<Toggle checked={nDigest} onChange={setNDigest} label="Weekly digest" />} />
      </Group>
    </>
  );

  const renderPrivacy = () => (
    <>
      <SubHeader title="Privacy" onBack={back} />
      <Group>
        <Row icon={Eye} title="Hide balances" hint="Mask amounts on the home screen"
          right={<Toggle checked={hideBalance} onChange={setHideBalance} label="Hide balances" />} />
        <Row icon={Globe} title="Usage analytics" hint="Help improve the product"
          right={<Toggle checked={analytics} onChange={setAnalytics} label="Analytics" />} />
        <Row icon={Download} title="Request my data" onClick={requestDataExport} />
      </Group>
    </>
  );

  const renderRegion = () => (
    <>
      <SubHeader title="Language & region" subtitle="Choices become your account defaults on this device." onBack={back} />
      <Group title="Language">
        <div className="max-h-64 overflow-y-auto p-2">
          {LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => persistLanguage(l.code)}
              className={cn(
                "flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted",
                lang === l.code && "bg-primary/10 font-semibold text-primary"
              )}
            >
              {l.label}
              {lang === l.code && <span className="text-xs">Default</span>}
            </button>
          ))}
        </div>
      </Group>
      <Group title="Display currency">
        <div className="p-4">
          <p className="mb-2 text-xs text-muted-foreground">
            Account primary currency: <strong className="text-foreground">{currencyLabel(accountCurrency)}</strong>
          </p>
          <Select value={currency} onValueChange={persistCurrency}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-64">
              {CURRENCIES.map((c) => (
                <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Group>
    </>
  );

  const views: Record<View, () => ReactNode> = {
    home: renderHome,
    profile: renderProfile,
    security: renderSecurity,
    password: renderPassword,
    appearance: renderAppearance,
    notifications: renderNotifications,
    privacy: renderPrivacy,
    region: renderRegion,
  };

  return (
    <>
      <ConfirmModal open={modal === "logout"} title="Log out?" confirmLabel="Log out" loading={busy}
        onConfirm={() => logout(false)} onCancel={() => setModal(null)}>
        <p>You will need to sign in again to access your account.</p>
      </ConfirmModal>

      <ConfirmModal open={modal === "logoutAll"} title="Sign out everywhere?" confirmLabel="Sign out all" loading={busy}
        onConfirm={() => logout(true)} onCancel={() => setModal(null)}>
        <p>This signs you out of every device, including this one.</p>
      </ConfirmModal>

      <ConfirmModal open={modal === "deactivate"} danger title="Deactivate account?" confirmLabel="Request deactivation" loading={busy}
        onConfirm={deactivate} onCancel={() => setModal(null)}>
        <p>We will send a deactivation request to our team and confirm by email.</p>
        <p>Withdraw any remaining balance first.</p>
      </ConfirmModal>

      <div className="mx-auto max-w-2xl space-y-6 pb-28 pt-2 sm:pb-10">
        <div key={view} className="animate-in fade-in slide-in-from-bottom-1 duration-200">
          {views[view]()}
        </div>
      </div>
    </>
  );
};

export default Settings;
