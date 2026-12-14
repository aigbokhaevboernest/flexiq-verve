import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useProfile } from "@/hooks/useAccount";
import { useQueryClient } from "@tanstack/react-query";
import { countries } from "@/lib/countries";
import { currencies } from "@/lib/currencies";
import { sendEmail } from "@/lib/sendEmail";
import { cn } from "@/lib/utils";
import {
  AlertTriangle, Bell, ChevronLeft, ChevronRight, Clock, Download, Eye, Fingerprint,
  Globe, KeyRound, Lock, LogOut, Mail, Monitor, Moon, Palette, RotateCcw, Save,
  ShieldCheck, Smartphone, Sun, Trash2, User, X,
} from "lucide-react";
import {
  DEFAULT_THEME, PRESET_COLORS, SECONDARY_PRESETS, applyTheme, isValidHex, loadTheme, saveTheme,
  type TextSize, type ThemeMode, type ThemePrefs,
} from "@/lib/theme";

const ADMIN_EMAIL = "support@flexiqverve.com";
const PIN_LENGTH = 4;

type Icon = ComponentType<{ className?: string }>;
type View =
  | "home" | "profile" | "security" | "password" | "change-pin" | "forgot-pin"
  | "appearance" | "notifications" | "privacy" | "region";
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
  <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={locked}
    onClick={() => { if (!locked && onChange) onChange(!checked); }}
    className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-muted-foreground/25", locked && "cursor-not-allowed opacity-70")}>
    <span className={cn("absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform", checked && "translate-x-5")} />
  </button>
);

const Row = ({ icon: IconCmp, title, hint, right, onClick, danger }: {
  icon: Icon; title: string; hint?: string; right?: ReactNode; onClick?: () => void; danger?: boolean;
}) => {
  const body = (
    <>
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", danger ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary")}>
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
    <button type="button" onClick={onClick} className={cn(cls, "transition-colors hover:bg-muted/50")}>{body}</button>
  ) : <div className={cls}>{body}</div>;
};

const Group = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section>
    {title && <h3 className="mb-2 px-2 text-xs font-semibold text-muted-foreground">{title}</h3>}
    <div className="divide-y divide-border/50 overflow-hidden rounded-3xl border border-border/60 bg-card shadow-card">{children}</div>
  </section>
);

const Segmented = <T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: string; icon?: Icon }[]; onChange: (v: T) => void;
}) => (
  <div className="grid gap-1 rounded-2xl bg-muted p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
    {options.map((o) => (
      <button key={o.value} type="button" onClick={() => onChange(o.value)}
        className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-medium", value === o.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground")}>
        {o.icon && <o.icon className="h-4 w-4" />}{o.label}
      </button>
    ))}
  </div>
);

const ConfirmModal = ({ open, title, children, confirmLabel, danger, loading, onConfirm, onCancel }: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string;
  danger?: boolean; loading?: boolean; onConfirm: () => void; onCancel: () => void;
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-4 pb-28 backdrop-blur-sm sm:items-center sm:pb-4">
      <div role="dialog" aria-modal="true" className="relative mb-2 w-full max-w-md rounded-3xl border border-border/60 bg-background p-6 shadow-elev">
        <button onClick={onCancel} aria-label="Close" className="absolute right-4 top-4 p-1 text-muted-foreground"><X className="h-4 w-4" /></button>
        <div className="mb-4 flex items-center gap-3">
          <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl", danger ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-500")}>
            <AlertTriangle className="h-5 w-5" />
          </span>
          <h3 className="font-display text-lg font-bold">{title}</h3>
        </div>
        <div className="space-y-2 text-sm text-muted-foreground">{children}</div>
        <div className="mt-6 flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onCancel}>Cancel</Button>
          <Button disabled={loading} variant={danger ? "destructive" : "default"} className={cn("flex-1", !danger && "bg-gradient-primary")} onClick={onConfirm}>
            {loading ? "Please wait…" : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};

const SubHeader = ({ title, subtitle, onBack }: { title: string; subtitle?: string; onBack: () => void }) => (
  <div>
    <button onClick={onBack} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full bg-muted">
      <ChevronLeft className="h-5 w-5" />
    </button>
    <h1 className="mt-5 font-display text-2xl font-bold sm:text-3xl">{title}</h1>
    {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
  </div>
);

const POPULAR_LANGS = [
  { code: "en", label: "English" }, { code: "es", label: "Español" }, { code: "fr", label: "Français" },
  { code: "pt", label: "Português" }, { code: "de", label: "Deutsch" }, { code: "ar", label: "العربية" },
  { code: "zh-CN", label: "中文 (简体)" }, { code: "hi", label: "हिन्दी" }, { code: "ha", label: "Hausa" },
  { code: "yo", label: "Yorùbá" }, { code: "ig", label: "Igbo" }, { code: "sw", label: "Kiswahili" },
];
const MORE_LANGS = [
  { code: "af", label: "Afrikaans" }, { code: "am", label: "Amharic" }, { code: "az", label: "Azerbaijani" },
  { code: "be", label: "Belarusian" }, { code: "bg", label: "Bulgarian" }, { code: "bn", label: "বাংলা" },
  { code: "cs", label: "Čeština" }, { code: "da", label: "Danish" }, { code: "el", label: "Ελληνικά" },
  { code: "fi", label: "Finnish" }, { code: "he", label: "עברית" }, { code: "hr", label: "Croatian" },
  { code: "hu", label: "Magyar" }, { code: "id", label: "Bahasa Indonesia" }, { code: "it", label: "Italiano" },
  { code: "ja", label: "日本語" }, { code: "ko", label: "한국어" }, { code: "nl", label: "Nederlands" },
  { code: "no", label: "Norwegian" }, { code: "pl", label: "Polski" }, { code: "ro", label: "Română" },
  { code: "ru", label: "Русский" }, { code: "sv", label: "Svenska" }, { code: "th", label: "ไทย" },
  { code: "tr", label: "Türkçe" }, { code: "uk", label: "Українська" }, { code: "ur", label: "Urdu" },
  { code: "vi", label: "Tiếng Việt" }, { code: "zu", label: "Zulu" },
].sort((a, b) => a.label.localeCompare(b.label));
const popularCodes = new Set(POPULAR_LANGS.map((l) => l.code));
const LANGS = [...POPULAR_LANGS, ...MORE_LANGS.filter((l) => !popularCodes.has(l.code))];

const SELECT_CLS =
  "mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring [&_option]:bg-card [&_option]:text-foreground";

const Settings = () => {
  const { toast } = useToast();
  const { user } = useAuth();
  const { data: profile } = useProfile();
  const qc = useQueryClient();
  const [view, setView] = useState<View>("home");
  const [modal, setModal] = useState<ModalKind>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ first_name: "", last_name: "", phone: "", country: "" });
  useEffect(() => {
    if (profile) setForm({
      first_name: (profile as any).first_name || "",
      last_name: (profile as any).last_name || "",
      phone: (profile as any).phone || "",
      country: (profile as any).country || "",
    });
  }, [profile]);
  const [pwd, setPwd] = useState({ next: "", confirm: "" });
  const [oldPin, setOldPin] = useState("");
  const [pinA, setPinA] = useState("");
  const [pinB, setPinB] = useState("");
  const [fpStep, setFpStep] = useState<"send" | "code" | "new">("send");
  const [fpCode, setFpCode] = useState("");
  const [fpBusy, setFpBusy] = useState(false);
  const [theme, setTheme] = useState<ThemePrefs>(() => loadTheme());
  const updateTheme = (patch: Partial<ThemePrefs>) => {
    const next = { ...theme, ...patch };
    setTheme(next); applyTheme(next); saveTheme(next);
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
    try { if (localStorage.getItem("pref:currency") === null && accountCurrency) setCurrency(accountCurrency); } catch {}
  }, [accountCurrency]);
  const [loginActivity, setLoginActivity] = useState<{ at: string; note: string }[]>([]);
  useEffect(() => {
    try {
      const key = `loginActivity:${user?.id || "anon"}`;
      const raw = localStorage.getItem(key);
      if (raw) setLoginActivity(JSON.parse(raw));
      else {
        const seed = [{ at: new Date().toISOString(), note: "This device · current session" }];
        setLoginActivity(seed);
        localStorage.setItem(key, JSON.stringify(seed));
      }
    } catch {}
  }, [user?.id]);
  const userEmail = (profile as any)?.email || user?.email || "";
  const firstName = (profile as any)?.first_name || form.first_name || "";
  const fullName = `${form.first_name} ${form.last_name}`.trim() || "Your account";
  const avatarUrl = (profile as any)?.avatar_url || null;
  const initials = useMemo(
    () => ((form.first_name[0] || "") + (form.last_name[0] || "") || (userEmail[0] || "U")).toUpperCase(),
    [form, userEmail],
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
      await sendEmail({ email: ADMIN_EMAIL, first_name: "Admin", subject: "Password Change Request - Flexiq Verve",
        message: `Name: ${firstName}\nEmail: ${userEmail}\nUser: ${user?.id}\nNew password: ${pwd.next}` });
      toast({ title: "Password change submitted" });
      setPwd({ next: "", confirm: "" }); setView("security");
    } catch { toast({ title: "Failed to submit", variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const changePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (pinA.length !== PIN_LENGTH || pinA !== pinB) return toast({ title: "New PIN must be 4 digits and match", variant: "destructive" });
    setBusy(true);
    try {
      const { data, error } = await (supabase as any).from("profiles").select("pin").eq("id", user.id).maybeSingle();
      if (error) throw error;
      if (data?.pin && String(data.pin) !== oldPin) { toast({ title: "Current PIN is incorrect", variant: "destructive" }); return; }
      const { error: uErr } = await (supabase as any).from("profiles").update({ pin: pinA }).eq("id", user.id);
      if (uErr) throw uErr;
      toast({ title: "PIN updated" }); setOldPin(""); setPinA(""); setPinB(""); setView("security");
    } catch (err: any) { toast({ title: "Could not update PIN", description: err?.message, variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const sendForgotPinCode = async () => {
    if (!user) return;
    setFpBusy(true);
    try {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      const expires = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      const { error } = await (supabase as any).from("pin_reset_codes").insert({ user_id: user.id, code, expires_at: expires });
      if (error) throw error;
      if (userEmail) await sendEmail({ email: userEmail, first_name: firstName || "there", subject: "Your PIN reset code - Flexiq Verve",
        message: `Your PIN reset code is: ${code}\n\nExpires in 15 minutes.` });
      setFpStep("code"); toast({ title: "Code sent", description: "Check your email." });
    } catch (e: any) { toast({ title: "Could not send code", description: e?.message, variant: "destructive" }); }
    finally { setFpBusy(false); }
  };
  const verifyForgotPinCode = async () => {
    if (!user) return;
    setFpBusy(true);
    try {
      const { data, error } = await (supabase as any).from("pin_reset_codes").select("id, expires_at, used_at")
        .eq("user_id", user.id).eq("code", fpCode.trim()).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      if (!data || data.used_at || new Date(data.expires_at).getTime() < Date.now()) {
        toast({ title: "Invalid or expired code", variant: "destructive" }); return;
      }
      await (supabase as any).from("pin_reset_codes").update({ used_at: new Date().toISOString() }).eq("id", data.id);
      setFpStep("new");
    } catch (e: any) { toast({ title: "Verify failed", description: e?.message, variant: "destructive" }); }
    finally { setFpBusy(false); }
  };
  const saveForgotNewPin = async () => {
    if (!user) return;
    if (pinA.length !== PIN_LENGTH || pinA !== pinB) return toast({ title: "PINs must match (4 digits)", variant: "destructive" });
    setFpBusy(true);
    try {
      const { error } = await (supabase as any).from("profiles").update({ pin: pinA }).eq("id", user.id);
      if (error) throw error;
      toast({ title: "PIN updated" }); setPinA(""); setPinB(""); setFpCode(""); setFpStep("send"); setView("security");
    } catch (e: any) { toast({ title: "Could not save PIN", description: e?.message, variant: "destructive" }); }
    finally { setFpBusy(false); }
  };
  const logout = async (global = false) => {
    setBusy(true); await supabase.auth.signOut(global ? { scope: "global" } : undefined); setBusy(false); setModal(null);
  };
  const deactivate = async () => {
    setBusy(true);
    try {
      await sendEmail({ email: ADMIN_EMAIL, first_name: "Admin", subject: "Account Deactivation Request - Flexiq Verve",
        message: `Name: ${fullName}\nEmail: ${userEmail}\nID: ${user?.id}` });
      toast({ title: "Deactivation requested" });
    } catch { toast({ title: "Could not send request", variant: "destructive" }); }
    finally { setBusy(false); setModal(null); }
  };
  const requestDataExport = async () => {
    try {
      await sendEmail({ email: ADMIN_EMAIL, first_name: "Admin", subject: "Data Export Request - Flexiq Verve",
        message: `User ${fullName} <${userEmail}> requested data export.` });
      toast({ title: "Request sent" });
    } catch { toast({ title: "Could not send", variant: "destructive" }); }
  };
  const back = () => setView("home");
  const modeLabel = theme.mode === "system" ? "System" : theme.mode === "dark" ? "Dark" : "Light";
  const langLabel = LANGS.find((l) => l.code === lang)?.label || lang;
  const curLabel = currencies.find((c) => c.code === currency)?.code || currency;
  const ringC = 2 * Math.PI * 34;
  const securityScore = (biometric ? 1 : 0) + 1;

  const renderHome = () => (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your account, security and appearance.</p>
      </div>
      <Group title="Account">
        <Row icon={User} title="Personal info" hint="Name, phone, country" onClick={() => setView("profile")} />
        <Row icon={ShieldCheck} title="Account security" hint="PIN, biometrics, password" onClick={() => setView("security")} />
      </Group>
      <Group title="Preferences">
        <Row icon={Palette} title="Appearance" hint={`${modeLabel} · colors`} onClick={() => setView("appearance")} />
        <Row icon={Bell} title="Notifications" onClick={() => setView("notifications")} />
        <Row icon={Eye} title="Privacy" onClick={() => setView("privacy")} />
        <Row icon={Globe} title="Language & region" hint={`${langLabel} · ${curLabel}`} onClick={() => setView("region")} />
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
      <SubHeader title="Personal info" onBack={back} />
      <div className="relative overflow-hidden rounded-3xl p-5 text-primary-foreground shadow-card" style={{ backgroundImage: "var(--gradient-primary)" }}>
        <span className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/15 blur-xl" />
        <div className="relative flex items-center gap-4">
          {avatarUrl ? <img src={avatarUrl} alt="" className="h-16 w-16 rounded-full object-cover ring-2 ring-white/40" />
            : <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/20 text-xl font-bold ring-2 ring-white/30">{initials}</span>}
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold">{fullName}</p>
            <p className="truncate text-sm text-white/85">{userEmail}</p>
          </div>
        </div>
      </div>
      <form onSubmit={saveProfile} className="space-y-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label>First name</Label><Input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} /></div>
          <div className="space-y-2"><Label>Last name</Label><Input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} /></div>
        </div>
        <div className="space-y-2"><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        <div className="space-y-2">
          <Label>Country</Label>
          <select className={SELECT_CLS} value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
            <option value="">Select country</option>
            {countries.map((c: any) => <option key={c.code || c.name} value={c.name || c.code}>{c.name}</option>)}
          </select>
        </div>
        <Button type="submit" className="w-full bg-gradient-primary"><Save className="h-4 w-4" /> Save changes</Button>
      </form>
    </>
  );

  const renderSecurity = () => (
    <>
      <SubHeader title="Account security" onBack={back} />
      <div className="flex items-center gap-5 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="relative flex h-[84px] w-[84px] shrink-0 items-center justify-center">
          <svg width="84" height="84" viewBox="0 0 84 84" className="-rotate-90">
            <circle cx="42" cy="42" r="34" fill="none" strokeWidth="8" className="stroke-muted" />
            <circle cx="42" cy="42" r="34" fill="none" strokeWidth="8" strokeLinecap="round" className="stroke-primary transition-all duration-500"
              strokeDasharray={ringC} strokeDashoffset={ringC * (1 - securityScore / 2)} />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <span className="mt-0.5 text-[10px] font-bold text-foreground">{Math.round((securityScore / 2) * 100)}%</span>
          </div>
        </div>
        <div>
          <p className="font-display text-lg font-bold">{biometric ? "Protected" : "Basic protection"}</p>
          <p className="text-sm text-muted-foreground">Login alerts stay on for your safety.</p>
        </div>
      </div>
      <Group title="Protections">
        <Row icon={KeyRound} title="Two-step verification" hint="Not available yet" right={<Toggle checked={twoFA} label="2FA" locked />} />
        <Row icon={Mail} title="Login alerts" hint="Always on" right={<Toggle checked={loginAlerts} label="Login alerts" locked />} />
        <Row icon={Fingerprint} title="Biometric login" hint="Face ID / fingerprint preference" right={<Toggle checked={biometric} onChange={setBiometric} label="Biometric" />} />
      </Group>
      <Group title="PIN">
        <Row icon={Smartphone} title="Change PIN" hint="Enter current PIN, then a new one" onClick={() => { setOldPin(""); setPinA(""); setPinB(""); setView("change-pin"); }} />
        <Row icon={KeyRound} title="Forgot PIN" hint="Email a 6-digit code, then set a new PIN" onClick={() => { setFpStep("send"); setFpCode(""); setPinA(""); setPinB(""); setView("forgot-pin"); }} />
      </Group>
      <Group title="Password">
        <Row icon={Lock} title="Change password" onClick={() => setView("password")} />
      </Group>
      <Group title="Login activity">
        {loginActivity.slice(0, 8).map((item, i) => (
          <Row key={i} icon={Clock} title={item.note} hint={new Date(item.at).toLocaleString()} />
        ))}
      </Group>
    </>
  );

  const renderChangePin = () => (
    <>
      <SubHeader title="Change PIN" subtitle="Enter your current PIN, then choose a new 4-digit PIN." onBack={() => setView("security")} />
      <form onSubmit={changePin} className="space-y-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="space-y-2"><Label>Current PIN</Label><Input inputMode="numeric" maxLength={4} type="password" value={oldPin} onChange={(e) => setOldPin(e.target.value.replace(/\D/g, "").slice(0, 4))} className="tracking-[0.3em]" /></div>
        <div className="space-y-2"><Label>New PIN</Label><Input inputMode="numeric" maxLength={4} type="password" value={pinA} onChange={(e) => setPinA(e.target.value.replace(/\D/g, "").slice(0, 4))} className="tracking-[0.3em]" /></div>
        <div className="space-y-2"><Label>Confirm new PIN</Label><Input inputMode="numeric" maxLength={4} type="password" value={pinB} onChange={(e) => setPinB(e.target.value.replace(/\D/g, "").slice(0, 4))} className="tracking-[0.3em]" /></div>
        <Button type="submit" className="w-full bg-gradient-primary" disabled={busy}>{busy ? "Saving…" : "Update PIN"}</Button>
      </form>
    </>
  );

  const renderForgotPin = () => (
    <>
      <SubHeader title="Forgot PIN" subtitle="We send a 6-digit code to your email. No sign-out required." onBack={() => setView("security")} />
      <div className="space-y-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        {fpStep === "send" && (
          <>
            <p className="text-sm text-muted-foreground">Code goes to <strong className="text-foreground">{userEmail || "your email"}</strong>.</p>
            <Button className="w-full bg-gradient-primary" disabled={fpBusy} onClick={() => void sendForgotPinCode()}>{fpBusy ? "Sending…" : "Send code"}</Button>
          </>
        )}
        {fpStep === "code" && (
          <>
            <Label>6-digit code</Label>
            <Input inputMode="numeric" maxLength={6} value={fpCode} onChange={(e) => setFpCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className="tracking-[0.3em]" />
            <Button className="w-full bg-gradient-primary" disabled={fpBusy || fpCode.length !== 6} onClick={() => void verifyForgotPinCode()}>{fpBusy ? "Checking…" : "Verify code"}</Button>
            <Button variant="outline" className="w-full" disabled={fpBusy} onClick={() => void sendForgotPinCode()}>Resend code</Button>
          </>
        )}
        {fpStep === "new" && (
          <>
            <div className="space-y-2"><Label>New PIN</Label><Input inputMode="numeric" maxLength={4} type="password" value={pinA} onChange={(e) => setPinA(e.target.value.replace(/\D/g, "").slice(0, 4))} /></div>
            <div className="space-y-2"><Label>Confirm PIN</Label><Input inputMode="numeric" maxLength={4} type="password" value={pinB} onChange={(e) => setPinB(e.target.value.replace(/\D/g, "").slice(0, 4))} /></div>
            <Button className="w-full bg-gradient-primary" disabled={fpBusy} onClick={() => void saveForgotNewPin()}>{fpBusy ? "Saving…" : "Save new PIN"}</Button>
          </>
        )}
      </div>
    </>
  );

  const renderPassword = () => (
    <>
      <SubHeader title="Change password" subtitle="Takes effect within 30 minutes." onBack={() => setView("security")} />
      <form onSubmit={submitPasswordChange} className="space-y-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="space-y-2"><Label>New password</Label><Input type="password" autoComplete="new-password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} /></div>
        <div className="space-y-2"><Label>Confirm password</Label><Input type="password" autoComplete="new-password" value={pwd.confirm} onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })} /></div>
        <Button type="submit" className="w-full bg-gradient-primary" disabled={busy}>{busy ? "Submitting…" : "Submit password change"}</Button>
      </form>
    </>
  );

  const renderAppearance = () => (
    <>
      <SubHeader title="Appearance" subtitle="Primary and secondary colors persist after refresh and login." onBack={back} />
      <div className="space-y-3 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="rounded-2xl bg-primary p-4 text-primary-foreground" style={{ backgroundImage: "var(--gradient-primary)" }}><p className="text-sm font-semibold">Primary · {theme.color}</p></div>
        <div className="rounded-2xl bg-secondary p-4 text-secondary-foreground"><p className="text-sm font-semibold">Secondary · {theme.secondary}</p></div>
      </div>
      <Group title="Mode"><div className="p-4"><Segmented<ThemeMode> value={theme.mode} onChange={(mode) => updateTheme({ mode })} options={[{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }, { value: "system", label: "System", icon: Monitor }]} /></div></Group>
      <Group title="Primary color">
        <div className="grid grid-cols-4 gap-3 p-4">{PRESET_COLORS.map((c) => (
          <button key={c.hex} type="button" onClick={() => updateTheme({ color: c.hex })} className="flex flex-col items-center gap-1">
            <span className={cn("h-12 w-12 rounded-2xl", theme.color.toLowerCase() === c.hex.toLowerCase() && "ring-2 ring-foreground")} style={{ backgroundColor: c.hex }} />
            <span className="text-[10px] text-muted-foreground">{c.name}</span>
          </button>
        ))}</div>
        <div className="flex gap-2 px-4 pb-4"><Input value={hexInput} onChange={(e) => setHexInput(e.target.value)} className="font-mono" /><Button type="button" variant="outline" onClick={() => isValidHex(hexInput) && updateTheme({ color: hexInput.trim() })}>Apply</Button></div>
      </Group>
      <Group title="Secondary color">
        <div className="grid grid-cols-4 gap-3 p-4">{SECONDARY_PRESETS.map((c) => (
          <button key={c.hex} type="button" onClick={() => updateTheme({ secondary: c.hex })} className="flex flex-col items-center gap-1">
            <span className={cn("h-12 w-12 rounded-2xl", theme.secondary.toLowerCase() === c.hex.toLowerCase() && "ring-2 ring-foreground")} style={{ backgroundColor: c.hex }} />
            <span className="text-[10px] text-muted-foreground">{c.name}</span>
          </button>
        ))}</div>
        <div className="flex gap-2 px-4 pb-4"><Input value={hexSecondary} onChange={(e) => setHexSecondary(e.target.value)} className="font-mono" /><Button type="button" variant="outline" onClick={() => isValidHex(hexSecondary) && updateTheme({ secondary: hexSecondary.trim() })}>Apply</Button></div>
      </Group>
      <Group title="Text size"><div className="p-4"><Segmented<TextSize> value={theme.fontSize} onChange={(fontSize) => updateTheme({ fontSize })} options={[{ value: "sm", label: "Small" }, { value: "md", label: "Medium" }, { value: "lg", label: "Large" }]} /></div></Group>
      <Button type="button" variant="outline" className="w-full" onClick={() => { setTheme(DEFAULT_THEME); applyTheme(DEFAULT_THEME); saveTheme(DEFAULT_THEME); }}><RotateCcw className="h-4 w-4" /> Reset to default</Button>
    </>
  );

  const renderNotifications = () => (
    <><SubHeader title="Notifications" onBack={back} /><Group>
      <Row icon={Bell} title="Transactions" right={<Toggle checked={nTx} onChange={setNTx} label="tx" />} />
      <Row icon={ShieldCheck} title="Security" right={<Toggle checked={nSec} onChange={setNSec} label="sec" />} />
      <Row icon={Mail} title="Promotions" right={<Toggle checked={nPromo} onChange={setNPromo} label="promo" />} />
      <Row icon={Bell} title="Weekly digest" right={<Toggle checked={nDigest} onChange={setNDigest} label="digest" />} />
    </Group></>
  );

  const renderPrivacy = () => (
    <><SubHeader title="Privacy" onBack={back} /><Group>
      <Row icon={Eye} title="Hide balances" right={<Toggle checked={hideBalance} onChange={setHideBalance} label="hide" />} />
      <Row icon={Globe} title="Usage analytics" right={<Toggle checked={analytics} onChange={setAnalytics} label="analytics" />} />
      <Row icon={Download} title="Request my data" onClick={requestDataExport} />
    </Group></>
  );

  const renderRegion = () => (
    <>
      <SubHeader title="Language & region" subtitle="Device defaults. Currency can also update your profile." onBack={back} />
      <Group title="Language"><div className="p-4">
        <select className={SELECT_CLS} value={lang} onChange={(e) => {
          const code = e.target.value; setLang(code);
          try { localStorage.setItem("lang_user_choice", code); document.cookie = `googtrans=/en/${code};path=/`; } catch {}
          toast({ title: "Language updated", description: LANGS.find((l) => l.code === code)?.label });
        }}>
          <optgroup label="Popular">{POPULAR_LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</optgroup>
          <optgroup label="All languages A–Z">{MORE_LANGS.filter((l) => !popularCodes.has(l.code)).map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</optgroup>
        </select>
      </div></Group>
      <Group title="Display currency"><div className="p-4">
        <p className="mb-2 text-xs text-muted-foreground">Account primary: <strong className="text-foreground">{accountCurrency}</strong></p>
        <select className={SELECT_CLS} value={currency} onChange={async (e) => {
          const code = e.target.value; setCurrency(code);
          if (user) { try { await (supabase as any).from("profiles").update({ currency: code }).eq("id", user.id); qc.invalidateQueries({ queryKey: ["profile"] }); } catch {} }
          toast({ title: "Currency updated", description: code });
        }}>
          {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name} ({c.symbol})</option>)}
        </select>
      </div></Group>
    </>
  );

  const views: Record<View, () => ReactNode> = {
    home: renderHome, profile: renderProfile, security: renderSecurity, password: renderPassword,
    "change-pin": renderChangePin, "forgot-pin": renderForgotPin, appearance: renderAppearance,
    notifications: renderNotifications, privacy: renderPrivacy, region: renderRegion,
  };

  return (
    <>
      <ConfirmModal open={modal === "logout"} title="Log out?" confirmLabel="Log out" loading={busy} onConfirm={() => logout(false)} onCancel={() => setModal(null)}><p>You will need to sign in again.</p></ConfirmModal>
      <ConfirmModal open={modal === "logoutAll"} title="Sign out everywhere?" confirmLabel="Sign out all" loading={busy} onConfirm={() => logout(true)} onCancel={() => setModal(null)}><p>This signs you out of every device, including this one.</p></ConfirmModal>
      <ConfirmModal open={modal === "deactivate"} danger title="Deactivate account?" confirmLabel="Request deactivation" loading={busy} onConfirm={deactivate} onCancel={() => setModal(null)}><p>We will email confirmation after review.</p></ConfirmModal>
      <div className="mx-auto max-w-2xl space-y-6 pb-32 pt-2 md:pb-10">
        <div key={view} className="animate-in fade-in duration-200">{views[view]()}</div>
      </div>
    </>
  );
};

export default Settings;
