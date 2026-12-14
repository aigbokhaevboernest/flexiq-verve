import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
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
  AlertTriangle, BadgeCheck, Bell, ChevronLeft, ChevronRight, Download, Eye, FileText, Flag,
  Globe, HelpCircle, Info, KeyRound, LifeBuoy, Lock, LogOut, Mail, MessageCircle, Monitor,
  Moon, Palette, RotateCcw, Save, ShieldCheck, Smartphone, Sun, Trash2, User, X,
} from "lucide-react";
import {
  DEFAULT_THEME, PRESET_COLORS, applyTheme, isValidHex, loadTheme, saveTheme,
  type TextSize, type ThemeMode, type ThemePrefs,
} from "@/lib/theme";

const ADMIN_EMAIL = "support@flexiqverve.com";
const APP_VERSION = "1.0.0";

type Icon = ComponentType<{ className?: string }>;
type View =
  | "home" | "profile" | "security" | "appearance" | "notifications"
  | "privacy" | "region" | "support" | "about";
type ModalKind = null | "password" | "logout" | "logoutAll" | "deactivate";

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

// Preferences that don't need a backend column yet are kept on-device.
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

const Toggle = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={cn(
      "relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
      checked ? "bg-primary" : "bg-muted-foreground/25"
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
        <button onClick={onCancel} aria-label="Close" className="absolute right-4 top-4 rounded-full p-1 text-muted-foreground transition-smooth hover:text-foreground">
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
  <div>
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

const FAQS = [
  { q: "How long do password changes take?", a: "Password changes are applied within 30 minutes. You'll get a confirmation email once it's done." },
  { q: "How do I update my phone number or country?", a: "Open Settings → Personal info, edit the field, and tap Save changes." },
  { q: "I didn't make a change on my account. What should I do?", a: "Contact support right away using Live chat or by email, and sign out of all devices from Account security." },
  { q: "Can I change the app's colors?", a: "Yes. Open Settings → Appearance and pick a preset or your own color. It applies instantly." },
];

const LANGS = ["English", "Français", "Español", "Português", "Hausa", "Yorùbá", "Igbo"];
const CURRENCIES = ["NGN (₦)", "USD ($)", "GBP (£)", "EUR (€)", "GHS (₵)", "KES (KSh)", "ZAR (R)"];

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const Settings = () => {
  const { toast } = useToast();
  const { user } = useAuth();
  const { data: profile } = useProfile();
  const qc = useQueryClient();

  const [view, setView] = useState<View>("home");
  const [modal, setModal] = useState<ModalKind>(null);
  const [busy, setBusy] = useState(false);

  // profile
  const [form, setForm] = useState({ first_name: "", last_name: "", phone: "", country: "" });
  useEffect(() => {
    if (profile) {
      setForm({
        first_name: profile.first_name || "",
        last_name: profile.last_name || "",
        phone: profile.phone || "",
        country: profile.country || "",
      });
    }
  }, [profile]);

  // password
  const [pwd, setPwd] = useState({ next: "", confirm: "" });

  // theme
  const [theme, setTheme] = useState<ThemePrefs>(loadTheme);
  const updateTheme = (patch: Partial<ThemePrefs>) => {
    const next = { ...theme, ...patch };
    setTheme(next);
    applyTheme(next);
    saveTheme(next);
  };
  const [hexInput, setHexInput] = useState(theme.color);
  useEffect(() => setHexInput(theme.color), [theme.color]);

  // security prefs
  const [twoFA, setTwoFA] = usePref("twoFA", false);
  const [loginAlerts, setLoginAlerts] = usePref("loginAlerts", true);
  const [appLock, setAppLock] = usePref("appLock", false);
  const [confirmTx, setConfirmTx] = usePref("confirmTx", true);
  const protections = [twoFA, loginAlerts, appLock, confirmTx];
  const score = protections.filter(Boolean).length;

  // notification prefs
  const [nTx, setNTx] = usePref("notif.tx", true);
  const [nSec, setNSec] = usePref("notif.security", true);
  const [nPromo, setNPromo] = usePref("notif.promo", false);
  const [nDigest, setNDigest] = usePref("notif.digest", false);

  // privacy prefs
  const [hideBalance, setHideBalance] = usePref("hideBalance", false);
  const [analytics, setAnalytics] = usePref("analytics", true);

  // region prefs
  const [lang, setLang] = usePref("lang", "English");
  const [currency, setCurrency] = usePref("currency", "NGN (₦)");

  // support
  const [report, setReport] = useState("");
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const userEmail = (profile as any)?.email || user?.email || "";
  const firstName = (profile as any)?.first_name || form.first_name || "";
  const fullName = `${form.first_name} ${form.last_name}`.trim() || "Your account";
  const initials = useMemo(
    () => ((form.first_name[0] || "") + (form.last_name[0] || "") || (userEmail[0] || "U")).toUpperCase(),
    [form, userEmail]
  );

  /* ---------------- handlers ---------------- */

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const { error } = await supabase.from("profiles").update(form).eq("id", user.id);
    if (error) return toast({ title: "Failed", description: error.message, variant: "destructive" });
    qc.invalidateQueries({ queryKey: ["profile"] });
    toast({ title: "Profile updated" });
    try {
      if (userEmail) {
        await sendEmail({
          email: userEmail,
          first_name: form.first_name,
          subject: "Profile Updated — Flexiq Verve",
          message: `Your Flexiq Verve profile information has been successfully updated.

If you did not perform this action, please contact support immediately.

For more information or complaints, please contact support@flexiqverve.com or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`,
        });
      }
    } catch {}
  };

  const requestPasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (pwd.next.length < 8) return toast({ title: "At least 8 characters required", variant: "destructive" });
    if (pwd.next !== pwd.confirm) return toast({ title: "Passwords don't match", variant: "destructive" });
    setModal("password");
  };

  const confirmPassword = async () => {
    setBusy(true);
    try {
      await sendEmail({
        email: ADMIN_EMAIL,
        first_name: "Admin",
        subject: "Password Change Request — Flexiq Verve",
        message: `A user has submitted a password change request and requires manual update.

User Details:
• Name: ${firstName || "N/A"}
• Email: ${userEmail}
• User ID: ${user?.id || ""}

Requested New Password: ${pwd.next}

Please log into the admin panel, navigate to the user's profile, and update their password manually.
If you decline this request, no changes will be made.

— Flexiq Verve System`,
      });
      if (userEmail) {
        await sendEmail({
          email: userEmail,
          first_name: firstName,
          subject: "Password Change — Flexiq Verve",
          message: `You have changed your Flexiq Verve account password.

The change may take up to 30 minutes to take effect. You will receive a confirmation email once it has been applied.

If you did not make this change, please contact support immediately at support@flexiqverve.com or use the Live Chat on your dashboard.

Kind Regards,
Flexiq Verve Support Team`,
        });
      }
      toast({ title: "Password change submitted", description: "Your new password will take effect within 30 minutes." });
      setPwd({ next: "", confirm: "" });
    } catch {
      toast({ title: "Failed to submit password change", variant: "destructive" });
    } finally {
      setBusy(false);
      setModal(null);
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
        subject: "Account Deactivation Request — Flexiq Verve",
        message: `A user has requested to deactivate their account.

• Name: ${fullName}
• Email: ${userEmail}
• User ID: ${user?.id || ""}

— Flexiq Verve System`,
      });
      if (userEmail) {
        await sendEmail({
          email: userEmail,
          first_name: firstName,
          subject: "Account Deactivation Request — Flexiq Verve",
          message: `We received your request to deactivate your Flexiq Verve account. Our team will review it and confirm by email.

If you did not make this request, contact support@flexiqverve.com immediately.

Kind Regards,
Flexiq Verve Support Team`,
        });
      }
      toast({ title: "Deactivation requested", description: "Our team will confirm by email." });
    } catch {
      toast({ title: "Couldn't send request", description: "Please contact support.", variant: "destructive" });
    } finally {
      setBusy(false);
      setModal(null);
    }
  };

  const sendReport = async () => {
    if (report.trim().length < 10) return toast({ title: "Tell us a bit more (10+ characters)", variant: "destructive" });
    setBusy(true);
    try {
      await sendEmail({
        email: ADMIN_EMAIL,
        first_name: "Admin",
        subject: "Problem Report — Flexiq Verve",
        message: `From: ${fullName} <${userEmail}>\nUser ID: ${user?.id || ""}\n\n${report}`,
      });
      toast({ title: "Report sent", description: "We'll get back to you by email." });
      setReport("");
    } catch {
      toast({ title: "Couldn't send report", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const requestDataExport = async () => {
    try {
      await sendEmail({
        email: ADMIN_EMAIL,
        first_name: "Admin",
        subject: "Data Export Request — Flexiq Verve",
        message: `User ${fullName} <${userEmail}> (ID: ${user?.id || ""}) requested a copy of their data.`,
      });
      toast({ title: "Request sent", description: "We'll email your data export." });
    } catch {
      toast({ title: "Couldn't send request", variant: "destructive" });
    }
  };

  const openLiveChat = () => {
    // Hook your chat widget to this event (or call its API here).
    window.dispatchEvent(new CustomEvent("open-live-chat"));
    toast({ title: "Opening live chat…" });
  };

  /* ---------------- views ---------------- */

  const back = () => setView("home");
  const modeLabel = theme.mode === "system" ? "System" : theme.mode === "dark" ? "Dark" : "Light";

  const renderHome = () => (
    <>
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
        <span className="pointer-events-none absolute -bottom-16 right-10 h-40 w-40 rounded-full bg-black/10" />
        <div className="relative flex items-center gap-4">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/90 font-display text-lg font-bold text-primary">
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-display text-lg font-bold">{fullName}</span>
              <BadgeCheck className="h-5 w-5 shrink-0 opacity-90" />
            </div>
            <span className="block truncate text-sm opacity-80">{userEmail}</span>
          </div>
          <ChevronRight className="h-5 w-5 opacity-80" />
        </div>
      </button>

      <Group title="Account">
        <Row icon={User} title="Personal info" hint="Name, phone and country" onClick={() => setView("profile")} />
        <Row
          icon={ShieldCheck}
          title="Account security"
          hint={`${score} of 4 protections are on`}
          onClick={() => setView("security")}
        />
        <Row icon={Eye} title="Privacy & data" hint="Balance visibility, data export" onClick={() => setView("privacy")} />
      </Group>

      <Group title="Preferences">
        <Row
          icon={Palette}
          title="Appearance"
          hint={`${modeLabel} mode · custom color`}
          onClick={() => setView("appearance")}
          right={
            <span className="flex items-center gap-2">
              <span className="h-5 w-5 rounded-full border border-border" style={{ background: theme.color }} />
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </span>
          }
        />
        <Row icon={Bell} title="Notifications" hint="Choose what we email you" onClick={() => setView("notifications")} />
        <Row icon={Globe} title="Language & region" hint={`${lang} · ${currency}`} onClick={() => setView("region")} />
      </Group>

      <Group title="Help">
        <Row icon={LifeBuoy} title="Support" hint="Live chat, FAQs and reporting a problem" onClick={() => setView("support")} />
        <Row icon={Info} title="About" hint={`Version ${APP_VERSION}`} onClick={() => setView("about")} />
      </Group>

      <Group>
        <Row icon={LogOut} title="Log out" onClick={() => setModal("logout")} />
        <Row icon={Trash2} title="Deactivate account" danger onClick={() => setModal("deactivate")} />
      </Group>
    </>
  );

  const renderProfile = () => (
    <>
      <SubHeader title="Personal info" subtitle="This is how your account appears to us." onBack={back} />
      <Card className="rounded-3xl border-border/60 p-6 shadow-card">
        <form onSubmit={saveProfile} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>First name</Label>
            <Input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label>Last name</Label>
            <Input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label>Email</Label>
            <Input value={user?.email || ""} disabled />
          </div>
          <div className="space-y-2">
            <Label>Phone</Label>
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Country</Label>
            <Select value={form.country} onValueChange={(v) => setForm({ ...form, country: v })}>
              <SelectTrigger><SelectValue placeholder="Select country" /></SelectTrigger>
              <SelectContent className="max-h-72">
                {countries.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" className="gap-2 bg-gradient-primary sm:col-span-2">
            <Save className="h-4 w-4" /> Save changes
          </Button>
        </form>
      </Card>
    </>
  );

  const ringC = 2 * Math.PI * 34;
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
            strokeDashoffset={ringC * (1 - score / 4)}
          />
        </svg>
        <div>
          <p className="font-display text-lg font-bold">
            {score === 4 ? "Fully protected" : score >= 2 ? "Good start" : "Needs attention"}
          </p>
          <p className="text-sm text-muted-foreground">{score} of 4 protections are on. Turn on more below.</p>
        </div>
      </div>

      <Group title="Protections">
        <Row icon={KeyRound} title="Two-step verification" hint="Ask for a code when you sign in"
          right={<Toggle checked={twoFA} onChange={setTwoFA} label="Two-step verification" />} />
        <Row icon={Mail} title="Login alerts" hint="Email me when a new device signs in"
          right={<Toggle checked={loginAlerts} onChange={setLoginAlerts} label="Login alerts" />} />
        <Row icon={Smartphone} title="App lock" hint="Require sign-in again after inactivity"
          right={<Toggle checked={appLock} onChange={setAppLock} label="App lock" />} />
        <Row icon={ShieldCheck} title="Confirm withdrawals" hint="Extra confirmation before money leaves your account"
          right={<Toggle checked={confirmTx} onChange={setConfirmTx} label="Confirm withdrawals" />} />
      </Group>

      <Card className="rounded-3xl border-border/60 p-6 shadow-card">
        <h2 className="font-display text-lg font-bold">Change password</h2>
        <p className="mt-1 text-sm text-muted-foreground">Password changes are applied within 30 minutes.</p>
        <form onSubmit={requestPasswordChange} className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>New password</Label>
            <Input type="password" autoComplete="new-password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label>Confirm password</Label>
            <Input type="password" autoComplete="new-password" value={pwd.confirm} onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })} />
          </div>
          <Button type="submit" disabled={busy} className="gap-2 bg-gradient-primary sm:col-span-2">
            <Lock className="h-4 w-4" /> Change password
          </Button>
        </form>
      </Card>

      <Group title="Sessions">
        <Row icon={LogOut} title="Sign out of all devices" hint="Use this if you think someone else has access"
          onClick={() => setModal("logoutAll")} />
      </Group>
    </>
  );

  const renderAppearance = () => {
    const custom = !PRESET_COLORS.some((p) => p.hex.toLowerCase() === theme.color.toLowerCase());
    return (
      <>
        <SubHeader title="Appearance" subtitle="Make the app yours. Changes apply instantly." onBack={back} />

        {/* live preview */}
        <div className="space-y-3 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
          <div
            className="flex items-center gap-3 rounded-2xl bg-primary p-4 text-primary-foreground"
            style={{ backgroundImage: "var(--gradient-primary, none)" }}
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-sm font-bold text-primary">{initials}</span>
            <div>
              <p className="text-sm font-semibold">Preview</p>
              <p className="text-xs opacity-80">This is your primary color</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button className="flex-1 bg-gradient-primary">Primary button</Button>
            <Button variant="outline" className="flex-1">Secondary</Button>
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
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => updateTheme({ color: c.hex })}
                    aria-label={c.name}
                    aria-pressed={active}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <span
                      className={cn(
                        "flex h-12 w-12 items-center justify-center rounded-full ring-offset-2 ring-offset-card transition-all",
                        active ? "ring-2 ring-foreground" : "ring-0 hover:scale-105"
                      )}
                      style={{ background: c.hex }}
                    >
                      {active && <span className="h-2.5 w-2.5 rounded-full bg-white" />}
                    </span>
                    <span className="text-[11px] text-muted-foreground">{c.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 rounded-2xl bg-muted/60 p-3">
              <label
                className={cn("relative flex h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-full border border-border", custom && "ring-2 ring-foreground ring-offset-2 ring-offset-card")}
                style={{ background: "conic-gradient(red, yellow, lime, aqua, blue, magenta, red)" }}
                aria-label="Pick a custom color"
              >
                <input
                  type="color"
                  value={isValidHex(theme.color) && theme.color.length === 7 ? theme.color : "#16a34a"}
                  onChange={(e) => updateTheme({ color: e.target.value })}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>
              <div className="flex-1">
                <Label className="text-xs text-muted-foreground">Custom color (hex)</Label>
                <Input
                  value={hexInput}
                  maxLength={7}
                  placeholder="#16a34a"
                  className="mt-1 h-9 font-mono"
                  onChange={(e) => {
                    let v = e.target.value.trim();
                    if (v && !v.startsWith("#")) v = "#" + v;
                    setHexInput(v);
                    if (isValidHex(v)) updateTheme({ color: v });
                  }}
                />
              </div>
            </div>
          </div>
        </Group>

        <Group title="Shape & text">
          <div className="space-y-5 p-4">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <Label>Corner roundness</Label>
                <span className="text-xs text-muted-foreground">{theme.radius.toFixed(2)} rem</span>
              </div>
              <input
                type="range" min={0.25} max={1.5} step={0.25}
                value={theme.radius}
                onChange={(e) => updateTheme({ radius: parseFloat(e.target.value) })}
                className="w-full accent-[hsl(var(--primary))]"
                aria-label="Corner roundness"
              />
            </div>
            <div>
              <Label className="mb-2 block">Text size</Label>
              <Segmented<TextSize>
                value={theme.textSize}
                onChange={(textSize) => updateTheme({ textSize })}
                options={[
                  { value: "sm", label: "Small" },
                  { value: "md", label: "Default" },
                  { value: "lg", label: "Large" },
                ]}
              />
            </div>
          </div>
        </Group>

        <Button
          variant="outline"
          className="w-full gap-2"
          onClick={() => { setTheme(DEFAULT_THEME); applyTheme(DEFAULT_THEME); saveTheme(DEFAULT_THEME); }}
        >
          <RotateCcw className="h-4 w-4" /> Reset to default
        </Button>
      </>
    );
  };

  const renderNotifications = () => (
    <>
      <SubHeader title="Notifications" subtitle="Choose what we send to your email." onBack={back} />
      <Group>
        <Row icon={Bell} title="Transaction alerts" hint="Deposits, withdrawals and balance changes"
          right={<Toggle checked={nTx} onChange={setNTx} label="Transaction alerts" />} />
        <Row icon={ShieldCheck} title="Security alerts" hint="New logins and password changes"
          right={<Toggle checked={nSec} onChange={setNSec} label="Security alerts" />} />
        <Row icon={Mail} title="Weekly summary" hint="A short recap of your activity"
          right={<Toggle checked={nDigest} onChange={setNDigest} label="Weekly summary" />} />
        <Row icon={Flag} title="Offers & news" hint="Promotions and product updates"
          right={<Toggle checked={nPromo} onChange={setNPromo} label="Offers and news" />} />
      </Group>
    </>
  );

  const renderPrivacy = () => (
    <>
      <SubHeader title="Privacy & data" onBack={back} />
      <Group>
        <Row icon={Eye} title="Hide balances by default" hint="Balances show as •••• until you tap them"
          right={<Toggle checked={hideBalance} onChange={setHideBalance} label="Hide balances" />} />
        <Row icon={Info} title="Help improve the app" hint="Share anonymous usage data"
          right={<Toggle checked={analytics} onChange={setAnalytics} label="Share usage data" />} />
      </Group>
      <Group title="Your data">
        <Row icon={Download} title="Request a copy of my data" hint="We'll email it to you" onClick={requestDataExport} />
      </Group>
    </>
  );

  const renderRegion = () => (
    <>
      <SubHeader title="Language & region" onBack={back} />
      <Card className="space-y-4 rounded-3xl border-border/60 p-6 shadow-card">
        <div className="space-y-2">
          <Label>Language</Label>
          <Select value={lang} onValueChange={setLang}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{LANGS.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Display currency</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </Card>
    </>
  );

  const renderSupport = () => (
    <>
      <SubHeader title="Support" subtitle="We usually reply within a few hours." onBack={back} />

      <Group title="Contact us">
        <Row icon={MessageCircle} title="Live chat" hint="Talk to our team right now" onClick={openLiveChat} />
        <Row icon={Mail} title="Email support" hint={ADMIN_EMAIL} onClick={() => (window.location.href = `mailto:${ADMIN_EMAIL}`)} />
      </Group>

      <Group title="Frequently asked">
        {FAQS.map((f, i) => (
          <div key={f.q}>
            <button
              type="button"
              onClick={() => setOpenFaq(openFaq === i ? null : i)}
              aria-expanded={openFaq === i}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/50"
            >
              <HelpCircle className="h-5 w-5 shrink-0 text-primary" />
              <span className="flex-1 text-sm font-semibold">{f.q}</span>
              <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", openFaq === i && "rotate-90")} />
            </button>
            {openFaq === i && <p className="px-4 pb-4 pl-12 text-sm leading-relaxed text-muted-foreground">{f.a}</p>}
          </div>
        ))}
      </Group>

      <Card className="rounded-3xl border-border/60 p-6 shadow-card">
        <h2 className="font-display text-lg font-bold">Report a problem</h2>
        <p className="mt-1 text-sm text-muted-foreground">Describe what happened and what you expected.</p>
        <textarea
          value={report}
          onChange={(e) => setReport(e.target.value)}
          rows={4}
          placeholder="Tell us what went wrong…"
          className="mt-4 w-full resize-none rounded-xl border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button onClick={sendReport} disabled={busy} className="mt-3 w-full gap-2 bg-gradient-primary">
          <Flag className="h-4 w-4" /> Send report
        </Button>
      </Card>
    </>
  );

  const renderAbout = () => (
    <>
      <SubHeader title="About" onBack={back} />
      <Group>
        <Row icon={Info} title="Version" right={<span className="text-sm text-muted-foreground">{APP_VERSION}</span>} />
        <Row icon={FileText} title="Terms of service" onClick={() => window.open("/terms", "_blank")} />
        <Row icon={Lock} title="Privacy policy" onClick={() => window.open("/privacy", "_blank")} />
      </Group>
      <p className="px-2 text-center text-xs text-muted-foreground">© {new Date().getFullYear()} Flexiq Verve. All rights reserved.</p>
    </>
  );

  const views: Record<View, () => ReactNode> = {
    home: renderHome, profile: renderProfile, security: renderSecurity, appearance: renderAppearance,
    notifications: renderNotifications, privacy: renderPrivacy, region: renderRegion,
    support: renderSupport, about: renderAbout,
  };

  return (
    <>
      <ConfirmModal
        open={modal === "password"}
        title="Change password?"
        confirmLabel="Change password"
        loading={busy}
        onConfirm={confirmPassword}
        onCancel={() => setModal(null)}
      >
        <p>This change won't be immediate. It takes effect within <strong className="text-foreground">30 minutes</strong>.</p>
        <p>You'll receive a confirmation email when it's applied.</p>
      </ConfirmModal>

      <ConfirmModal open={modal === "logout"} title="Log out?" confirmLabel="Log out" loading={busy}
        onConfirm={() => logout(false)} onCancel={() => setModal(null)}>
        <p>You'll need to sign in again to access your account.</p>
      </ConfirmModal>

      <ConfirmModal open={modal === "logoutAll"} title="Sign out everywhere?" confirmLabel="Sign out all" loading={busy}
        onConfirm={() => logout(true)} onCancel={() => setModal(null)}>
        <p>This signs you out of every device, including this one.</p>
      </ConfirmModal>

      <ConfirmModal open={modal === "deactivate"} danger title="Deactivate account?" confirmLabel="Request deactivation" loading={busy}
        onConfirm={deactivate} onCancel={() => setModal(null)}>
        <p>We'll send a deactivation request to our team and confirm by email.</p>
        <p>Withdraw any remaining balance first.</p>
      </ConfirmModal>

      <div className="mx-auto max-w-2xl space-y-6 pb-10">{views[view]()}</div>
    </>
  );
};

export default Settings;
