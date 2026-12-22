import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useProfile, useVerification } from "@/hooks/useAccount";
import { useTier } from "@/hooks/useTier";
import { useQueryClient } from "@tanstack/react-query";
import { countries } from "@/lib/countries";
import { currencies } from "@/lib/currencies";
import { sendEmail } from "@/lib/sendEmail";
import { cn } from "@/lib/utils";
import {
  Award, Bell, Check, Clock, Eye, Fingerprint, Globe, KeyRound, Lock, LogOut, Mail, Monitor,
  ChevronDown, Moon, Palette, RotateCcw, ShieldCheck, Smartphone, Sun, Trash2, TriangleAlert, User,
} from "lucide-react";
import {
  DEFAULT_THEME, PRESET_COLORS, SECONDARY_PRESETS, THEMES, applyTheme, isValidHex, loadTheme, saveTheme,
  type ThemePrefs,
} from "@/lib/theme";
import { syncThemeMode } from "@/lib/systemTheme";
import { usePasskey } from "@/lib/passkey";
import { toast as sonnerToast } from "sonner";
import {
  ADMIN_EMAIL, usePref, Toggle, Row, Group, Segmented, SubHeader,
  LANGS, POPULAR_LANGS, MORE_LANGS, popularCodes, type View,
} from "./settingsHelpers";
import { ChangePinModal, ForgotPinModal, Modal } from "@/components/PinModals";
import {
  ProfileHeader, SecurityGauge, TextSizeSlider, TierPanel, TIERS, type GaugeItem,
} from "@/components/SettingsWidgets";
import { readLoginActivity, recordLoginActivity } from "@/lib/loginActivity";
import { TierRequestCard } from "@/components/TierRequestCard";
import { setLangCookie, clearLangCookie } from "@/components/LanguageSwitcher";

type SView = View | "tier";
const sb = supabase as any;

// Selects: explicit colours so the dropdown and its options stay readable in every theme
const SELECT_CLS =
  "h-11 w-full rounded-xl border border-input bg-card px-3 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/40 [color-scheme:light] dark:[color-scheme:dark]";
const OPT = "bg-card text-foreground";

const POPULAR_CURRENCIES = ["USD", "EUR", "GBP", "NGN", "GHS", "KES", "ZAR", "CAD", "AUD", "INR", "AED", "CNY", "JPY"];

// Applies the language right away through the Google Translate widget (no refresh)
const applyLanguage = (code: string) => {
  try { localStorage.setItem("lang_user_choice", code); } catch { /* ignore */ }
  // Same cookie handling as the floating switcher, so the two never disagree.
  clearLangCookie();
  if (code === "en") return false; // the caller reloads, which restores the original English page
  setLangCookie(code);
  const combo = document.querySelector<HTMLSelectElement>("select.goog-te-combo");
  if (combo) {
    combo.value = code;
    combo.dispatchEvent(new Event("change"));
    return true;
  }
  return false; // widget not mounted on this page
};

const slide = {
  enter: (d: number) => ({ opacity: 0, x: d * 32 }),
  center: { opacity: 1, x: 0 },
  exit: (d: number) => ({ opacity: 0, x: d * -32 }),
};

const ConfirmDialog = ({
  open, title, body, confirmLabel, danger, loading, onConfirm, onCancel,
}: {
  open: boolean; title: string; body: string; confirmLabel: string; danger?: boolean;
  loading?: boolean; onConfirm: () => void; onCancel: () => void;
}) => (
  <Modal open={open} onClose={onCancel}>
    <span className={cn("mb-4 flex h-12 w-12 items-center justify-center rounded-2xl", danger ? "bg-red-500/10 text-red-500" : "bg-amber-500/10 text-amber-500")}>
      <TriangleAlert className="h-6 w-6" />
    </span>
    <h2 className="font-display text-xl font-bold">{title}</h2>
    <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
    <div className="mt-6 grid grid-cols-2 gap-2">
      <Button variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
      <Button variant={danger ? "destructive" : "default"} onClick={onConfirm} disabled={loading}>{loading ? "Please wait…" : confirmLabel}</Button>
    </div>
  </Modal>
);

const FIELD_DEFS = [
  { id: "gender", label: "Gender", names: ["gender", "sex"] },
  { id: "dob", label: "Date of birth", names: ["date_of_birth", "dob", "birth_date"], type: "date" },
  { id: "address", label: "Address", names: ["address", "address_line1", "street_address", "street"] },
  { id: "city", label: "City", names: ["city", "town"] },
] as const;

const Settings = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useAuth();
  const { data: profile } = useProfile();
  const qc = useQueryClient();
  const { data: verification } = useVerification();
  const { data: tierData } = useTier();
  const p = profile as any;

  const [view, setViewState] = useState<SView>("home");
  const [dir, setDir] = useState(1);
  const go = useCallback((v: SView) => { setDir(1); setViewState(v); }, []);
  const back = useCallback((to: SView = "home") => { setDir(-1); setViewState(to); }, []);

  const [modal, setModal] = useState<null | "logout" | "logoutAll" | "deactivate" | "resetTheme">(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [pinModal, setPinModal] = useState<null | "change" | "forgot" | "txChange" | "txForgot">(null);
  const [busy, setBusy] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [txCustom, setTxCustom] = useState(false);

  // ── profile form ──
  const colOf = useMemo(() => {
    const out: Record<string, string | undefined> = {};
    FIELD_DEFS.forEach((f) => { out[f.id] = p ? f.names.find((n) => n in p) : undefined; });
    return out;
  }, [p]);
  const [form, setForm] = useState({ first_name: "", last_name: "", phone: "", country: "" });
  const [extra, setExtra] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!p) return;
    setForm({ first_name: p.first_name || "", last_name: p.last_name || "", phone: p.phone || "", country: p.country || "" });
    const e: Record<string, string> = {};
    FIELD_DEFS.forEach((f) => { const c = colOf[f.id]; if (c) e[f.id] = String(p[c] ?? "").slice(0, f.id === "dob" ? 10 : 200); });
    setExtra(e);
  }, [p, colOf]);

  const countryList = useMemo(() => {
    const raw: any[] = Array.isArray(countries) ? (countries as any[]) : Object.values((countries as any) || {});
    let names: string[] = raw.map((c) => (typeof c === "string" ? c : c?.name ?? c?.label ?? c?.country ?? "")).filter(Boolean);
    if (!names.length) {
      try {
        const dn = new Intl.DisplayNames(["en"], { type: "region" });
        const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        for (const x of A) for (const y of A) { try { const n = dn.of(x + y); if (n && n !== x + y) names.push(n); } catch { /* skip */ } }
      } catch { /* ignore */ }
    }
    if (form.country && !names.includes(form.country)) names.push(form.country);
    return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));
  }, [form.country]);

  // ── theme ──
  const [theme, setTheme] = useState<ThemePrefs>(() => loadTheme());
  const updateTheme = (patch: Partial<ThemePrefs>) => {
    const next = { ...theme, ...patch };
    setTheme(next);
    applyTheme(next);
    saveTheme(next);
    syncThemeMode(next.mode); // makes Light / Dark / System apply instantly, no refresh
  };
  const [hexInput, setHexInput] = useState(theme.color);
  const [hexSecondary, setHexSecondary] = useState(theme.secondary);
  useEffect(() => setHexInput(theme.color), [theme.color]);
  useEffect(() => setHexSecondary(theme.secondary), [theme.secondary]);

  // ── prefs ──
  // Biometric login = a passkey on THIS browser (same switch as the full-screen menu)
  const { on: biometric, busy: bioBusy, setEnabled: setBiometricOn } = usePasskey(user, form.first_name);

  // Two-step verification: when on, every sign-in asks for a code we email
  const [twoStep, setTwoStep] = useState(false);
  const [twoStepBusy, setTwoStepBusy] = useState(false);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    void sb.from("profiles").select("two_step_enabled").eq("id", user.id).maybeSingle().then(({ data }: any) => {
      if (alive) setTwoStep(data?.two_step_enabled === true);
    });
    return () => { alive = false; };
  }, [user]);
  const changeTwoStep = async (next: boolean) => {
    if (!user || twoStepBusy) return;
    setTwoStepBusy(true);
    setTwoStep(next); // switch moves straight away
    const { error } = await sb.from("profiles").update({ two_step_enabled: next }).eq("id", user.id);
    setTwoStepBusy(false);
    if (error) {
      setTwoStep(!next);
      sonnerToast.error("Couldn't update two-step verification", { description: "Please try again." });
      return;
    }
    qc.setQueryData(["two-step", user.id], next);
    // This sign-in is already confirmed, so turning it on doesn't ask for a code right now
    try { if (next) localStorage.setItem(`flexiq:2fa:${user.id}`, "1"); } catch { /* ignore */ }
    sonnerToast.success(next ? "Two-step verification is on" : "Two-step verification is off", {
      description: next ? "We'll email you a code every time you sign in." : undefined,
    });
  };
  const [nTx, setNTx] = usePref("notif.tx", true);
  const [nSec, setNSec] = usePref("notif.security", true);
  const [nPromo, setNPromo] = usePref("notif.promo", false);
  const [nDigest, setNDigest] = usePref("notif.digest", false);
  const [hideBalance, setHideBalance] = usePref("hideBalance", false);
  const [analytics, setAnalytics] = usePref("analytics", true);
  const accountCurrency = String(p?.currency || "NGN").toUpperCase();
  const [lang, setLang] = usePref("lang", "en");
  const [currency, setCurrency] = usePref("currency", accountCurrency);
  useEffect(() => { try { if (localStorage.getItem("pref:currency") === null && accountCurrency) setCurrency(p?.display_currency || accountCurrency); } catch { /* ignore */ } }, [accountCurrency, p?.display_currency]);
  // Language copied from the profile onto a new device (local choice wins if one exists)
  const hydrated = useRef(false);
  useEffect(() => {
    if (!p || hydrated.current) return;
    hydrated.current = true;
    try {
      if (p.language && localStorage.getItem("pref:lang") === null) { setLang(p.language); applyLanguage(p.language); }
    } catch { /* ignore */ }
  }, [p]);

  // ── derived ──
  const userEmail = p?.email || user?.email || "";
  const firstName = p?.first_name || form.first_name || "";
  const fullName = `${form.first_name} ${form.last_name}`.trim() || "Your account";
  const avatarUrl = p?.avatar_url || null;
  const initials = useMemo(() => ((form.first_name[0] || "") + (form.last_name[0] || "") || (userEmail[0] || "U")).toUpperCase(), [form, userEmail]);
  // Badge only when ID.me / KYC verification is approved
  const approved = String((verification as any)?.status || "").trim().toLowerCase() === "approved";
  const emailVerified = !!((user as any)?.email_confirmed_at || (user as any)?.confirmed_at);
  const langLabel = LANGS.find((l) => l.code === lang)?.label || lang;
  const modeLabel = theme.mode === "system" ? "System" : theme.mode === "dark" ? "Dark" : "Light";

  const refreshPin = useCallback(async () => {
    if (!user) return;
    const { data } = await sb.from("profiles").select("pin,transaction_pin").eq("id", user.id).maybeSingle();
    setHasPin(!!data?.pin);
    setTxCustom(!!data?.transaction_pin);
  }, [user]);
  useEffect(() => { void refreshPin(); }, [refreshPin]);
  useEffect(() => { if (user) recordLoginActivity(user.id, user.email || ""); }, [user]);

  // Opening the tier page always fetches the latest tier and limits,
  // so an admin approval or a limits change shows up without a refresh
  useEffect(() => {
    if (view !== "tier") return;
    qc.invalidateQueries({ queryKey: ["tier"] });
    qc.invalidateQueries({ queryKey: ["tier-limits"] });
    qc.invalidateQueries({ queryKey: ["profile"] });
  }, [view, qc]);

  const flags = {
    infoOk: !!(form.first_name && form.last_name && form.phone && form.country),
    pinOk: hasPin,
    kycInfoOk: !!(extra.dob && extra.address),
    approved,
  };
  const tierLevel = Math.min(3, Math.max(1, Number(tierData ?? p?.tier) || 1)); // set by an admin in the database
  const tierName = TIERS[tierLevel - 1].name;

  const gaugeItems: GaugeItem[] = [
    { label: "PIN set", done: hasPin, hint: "Create a PIN to lock your account." },
    { label: "Biometric login", done: biometric, hint: "Turn on biometric login for faster, safer unlocks." },
    { label: "Email verified", done: emailVerified, hint: "Verify your email address." },
    { label: "Login alerts", done: true, hint: "" },
  ];
  const gaugeDone = gaugeItems.filter((i) => i.done).length;
  const lastLogin = user ? readLoginActivity(user.id)[0] : undefined;

  // ── actions ──
  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const payload: Record<string, any> = { ...form };
    FIELD_DEFS.forEach((f) => { const c = colOf[f.id]; if (c) payload[c] = extra[f.id] || null; });
    const { error } = await sb.from("profiles").update(payload).eq("id", user.id);
    if (error) return toast({ title: "Couldn't save", description: error.message, variant: "destructive" });
    qc.invalidateQueries({ queryKey: ["profile"] });
    toast({ title: "Profile updated" });
  };

  const [pwd, setPwd] = useState({ next: "", confirm: "" });
  const submitPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwd.next.length < 8) return toast({ title: "Use at least 8 characters", variant: "destructive" });
    if (pwd.next !== pwd.confirm) return toast({ title: "Passwords don't match", variant: "destructive" });
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pwd.next });
      if (error) throw error;
      // Sign-in checks profiles.plain_password (see the admin-actions function), so keep it in sync,
      // exactly like the "Forgot password" flow on the login page does.
      if (!user) throw new Error("You're signed out. Sign in again and retry.");
      const { error: syncErr } = await sb.from("profiles").update({ plain_password: pwd.next }).eq("id", user.id);
      if (syncErr) throw new Error("Your password was changed but we couldn't finish updating it for sign-in. Please change it once more.");
      try {
        await sendEmail({ email: userEmail, first_name: firstName || "there", subject: "Your password was changed — Flexiq Verve",
          message: "Your Flexiq Verve password was just changed. If this wasn't you, contact support@flexiqverve.com immediately." });
      } catch { /* best effort */ }
      toast({ title: "Password updated" });
      setPwd({ next: "", confirm: "" });
      back("security");
    } catch (err: any) {
      toast({ title: "Couldn't update password", description: err?.message, variant: "destructive" });
    } finally { setBusy(false); }
  };

  const useLoginPinForTransfers = async () => {
    if (!user) return;
    const { error } = await sb.from("profiles").update({ transaction_pin: null }).eq("id", user.id);
    if (error) return toast({ title: "Couldn't update", description: error.message, variant: "destructive" });
    toast({ title: "Using your login PIN for transfers" });
    void refreshPin();
  };

  const logout = async (global = false) => {
    setBusy(true);
    await supabase.auth.signOut(global ? { scope: "global" } : undefined);
    setBusy(false); setModal(null);
  };
  const deactivate = async () => {
    setBusy(true);
    try {
      await sendEmail({ email: ADMIN_EMAIL, first_name: "Admin", subject: "Account Deactivation Request - Flexiq Verve",
        message: `Name: ${fullName}\nEmail: ${userEmail}\nID: ${user?.id}` });
      toast({ title: "Deactivation requested", description: "We'll confirm by email after review." });
    } catch { toast({ title: "Couldn't send request", variant: "destructive" }); }
    finally { setBusy(false); setModal(null); }
  };

  // ── views ──
  const renderHome = () => (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your account, security and how the app looks.</p>
      </div>
      <Group title="Account">
        <Row icon={User} title="Personal info" hint="Name, contact and address" onClick={() => go("profile")} />
        <Row icon={Award} title="Account tier" hint={`Tier ${tierLevel} · ${tierName}`} onClick={() => go("tier")} />
        <Row icon={ShieldCheck} title="Account security" hint={`${gaugeDone} of ${gaugeItems.length} protections on`} onClick={() => go("security")} />
      </Group>
      <Group title="Preferences">
        <Row icon={Palette} title="Appearance" hint={`${modeLabel} theme · colours · text size`} onClick={() => go("appearance")} />
        <Row icon={Bell} title="Notifications" onClick={() => go("notifications")} />
        <Row icon={Eye} title="Privacy" onClick={() => go("privacy")} />
        <Row icon={Globe} title="Language & region" hint={`${langLabel} · ${currency}`} onClick={() => go("region")} />
      </Group>
      <Group title="Session">
        <Row icon={LogOut} title="Log out" onClick={() => setModal("logout")} danger />
        <Row icon={LogOut} title="Sign out everywhere" hint="Every device" onClick={() => setModal("logoutAll")} danger />
        <Row icon={Trash2} title="Deactivate account" onClick={() => setModal("deactivate")} danger />
      </Group>
    </div>
  );

  const renderSecurity = () => (
    <>
      <SubHeader title="Account security" onBack={() => back()} />
      <SecurityGauge items={gaugeItems} />
      <Group title="Protections">
        <Row icon={KeyRound} title="Two-step verification" hint={twoStep ? "On. We email you a code every time you sign in." : "Ask for a code from your email every time you sign in"} right={<Toggle checked={twoStep} onChange={(v) => void changeTwoStep(v)} label="Two-step verification" locked={twoStepBusy} />} />
        <Row icon={Mail} title="Login alerts" hint="Always on. We email you when a new device signs in." right={<Toggle checked label="Login alerts" locked />} />
        <Row icon={Fingerprint} title="Biometric login" hint={bioBusy ? "Waiting for your device…" : biometric ? "Passkey active on this browser" : "Create a passkey with Face ID or fingerprint"} right={<Toggle checked={biometric} onChange={(v) => void setBiometricOn(v)} label="Biometric" locked={bioBusy} />} />
      </Group>
      <Group title="PIN">
        <Row icon={Smartphone} title="Change PIN" hint="Enter your current PIN, then a new one" onClick={() => setPinModal("change")} />
        <Row icon={KeyRound} title="Forgot PIN" hint="Get a 6-digit code by email" onClick={() => setPinModal("forgot")} />
      </Group>
      <Group title="Transaction PIN">
        <Row icon={Lock} title="Change transaction PIN" hint={txCustom ? "Custom PIN set" : "Same as your login PIN right now"} onClick={() => setPinModal("txChange")} />
        <Row icon={KeyRound} title="Reset transaction PIN" hint="Get a 6-digit code by email" onClick={() => setPinModal("txForgot")} />
        {txCustom && <Row icon={RotateCcw} title="Use my login PIN again" hint="Remove the separate transaction PIN" onClick={() => void useLoginPinForTransfers()} />}
      </Group>
      <Group title="Password">
        <Row icon={Lock} title="Change password" onClick={() => go("password")} />
      </Group>
      <Group title="Activity">
        <Row
          icon={Clock} title="Login activity"
          hint={lastLogin ? `Latest: ${new Date(lastLogin.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · ${lastLogin.device}` : "See where you've signed in"}
          onClick={() => navigate("/dashboard/login-activity")}
        />
      </Group>
    </>
  );

  const renderTier = () => (
    <>
      <SubHeader title="Account tier" subtitle="Your tier is set by our team." onBack={() => back()} />
      <TierPanel level={tierLevel} flags={flags} currency={accountCurrency} />
      {user && <TierRequestCard userId={user.id} tier={tierLevel} email={userEmail} name={fullName} adminEmail={ADMIN_EMAIL} />}
    </>
  );

  const renderProfile = () => (
    <>
      <SubHeader title="Personal info" onBack={() => back()} />
      <ProfileHeader name={fullName} handle={p?.username ? `@${p.username}` : userEmail} avatarUrl={avatarUrl} initials={initials} verified={approved} tier={tierLevel} />
      <form onSubmit={saveProfile} className="space-y-4 overflow-hidden rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="space-y-2"><Label>Email</Label><Input value={userEmail} disabled readOnly /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label>First name</Label><Input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} /></div>
          <div className="space-y-2"><Label>Last name</Label><Input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} /></div>
        </div>
        <div className="space-y-2"><Label>Phone</Label><Input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        {colOf.gender && (
          <div className="space-y-2">
            <Label>Gender</Label>
            <select className={SELECT_CLS} value={extra.gender || ""} onChange={(e) => setExtra({ ...extra, gender: e.target.value })}>
              <option className={OPT} value="">Select gender</option>
              {["Female", "Male", "Other", "Prefer not to say"].map((g) => <option className={OPT} key={g} value={g}>{g}</option>)}
              {extra.gender && !["Female", "Male", "Other", "Prefer not to say"].includes(extra.gender) && <option className={OPT} value={extra.gender}>{extra.gender}</option>}
            </select>
          </div>
        )}
        {colOf.dob && (
          <div className="space-y-2"><Label>Date of birth</Label><Input type="date" value={extra.dob || ""} onChange={(e) => setExtra({ ...extra, dob: e.target.value })} style={{ WebkitAppearance: "none", appearance: "none", minWidth: 0, maxWidth: "100%" }} className="block w-full min-w-0 max-w-full text-left [color-scheme:light] dark:[color-scheme:dark] [&::-webkit-date-and-time-value]:text-left [&::-webkit-datetime-edit]:p-0 [&::-webkit-date-and-time-value]:min-h-[1.5em]" /></div>
        )}
        {colOf.address && (
          <div className="space-y-2"><Label>Address</Label><Input value={extra.address || ""} onChange={(e) => setExtra({ ...extra, address: e.target.value })} /></div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {colOf.city && (
            <div className="space-y-2"><Label>City</Label><Input value={extra.city || ""} onChange={(e) => setExtra({ ...extra, city: e.target.value })} /></div>
          )}
          <div className="space-y-2">
            <Label>Country</Label>
            <select className={SELECT_CLS} value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
              <option className={OPT} value="">Select country</option>
              {countryList.map((name) => <option className={OPT} key={name} value={name}>{name}</option>)}
            </select>
          </div>
        </div>
        <Button type="submit" className="w-full bg-gradient-primary">Save changes</Button>
      </form>
    </>
  );

  const renderPassword = () => (
    <>
      <SubHeader title="Change password" subtitle="Use at least 8 characters." onBack={() => back("security")} />
      <form onSubmit={submitPasswordChange} className="space-y-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="space-y-2"><Label>New password</Label><Input type="password" autoComplete="new-password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} /></div>
        <div className="space-y-2"><Label>Confirm password</Label><Input type="password" autoComplete="new-password" value={pwd.confirm} onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })} /></div>
        <Button type="submit" className="w-full bg-gradient-primary" disabled={busy}>{busy ? "Updating…" : "Update password"}</Button>
      </form>
    </>
  );

  const ColorPicker = ({ title, presets, current, hex, setHex, apply }: {
    title: string; presets: { hex: string; name: string }[]; current: string; hex: string;
    setHex: (v: string) => void; apply: (v: string) => void;
  }) => (
    <Group title={title}>
      <div className="grid grid-cols-4 gap-3 p-4">
        {presets.map((c) => {
          const on = current.toLowerCase() === c.hex.toLowerCase();
          return (
            <button key={c.hex} type="button" onClick={() => apply(c.hex)} className="flex flex-col items-center gap-1.5 active:scale-95 transition-transform" aria-pressed={on}>
              <span className={cn("flex h-12 w-12 items-center justify-center rounded-2xl shadow-sm transition-all", on && "scale-105 ring-2 ring-foreground ring-offset-2 ring-offset-card")} style={{ backgroundColor: c.hex }}>
                {on && <Check className="h-5 w-5 text-white drop-shadow" strokeWidth={3} />}
              </span>
              <span className="text-[10px] text-muted-foreground">{c.name}</span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2 px-4 pb-4">
        <label className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-border" style={{ backgroundColor: isValidHex(hex) ? hex : current }}>
          <input type="color" value={isValidHex(hex) && hex.length === 7 ? hex : "#6366f1"} onChange={(e) => { setHex(e.target.value); apply(e.target.value); }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={`${title} picker`} />
        </label>
        <Input
          value={hex}
          onChange={(e) => { const v = e.target.value; setHex(v); if (isValidHex(v.trim())) apply(v.trim()); }}
          className="font-mono" placeholder="#4AABF0" aria-label={`${title} hex`}
        />
      </div>
    </Group>
  );

  const ModeTile = ({ mode, label, icon: Icon }: { mode: ThemePrefs["mode"]; label: string; icon: any }) => {
    const on = theme.mode === mode;
    const light = mode === "light";
    const split = mode === "system";
    return (
      <button type="button" onClick={() => updateTheme({ mode })} aria-pressed={on}
        className={cn("flex flex-col items-center gap-2 rounded-2xl border-2 p-2.5 transition-all active:scale-95", on ? "border-primary bg-primary/5" : "border-transparent bg-muted")}>
        <span className="relative flex h-20 w-full overflow-hidden rounded-xl border border-border/60">
          <span className={cn("flex-1 p-1.5", split || light ? "bg-white" : "bg-slate-900")}>
            <span className={cn("mb-1 block h-1.5 w-3/5 rounded-full", split || light ? "bg-slate-300" : "bg-slate-600")} />
            <span className="block h-4 rounded-md bg-primary/70" />
          </span>
          {split && (
            <span className="flex-1 bg-slate-900 p-1.5">
              <span className="mb-1 block h-1.5 w-3/5 rounded-full bg-slate-600" />
              <span className="block h-4 rounded-md bg-primary/70" />
            </span>
          )}
        </span>
        <span className="flex items-center gap-1.5 text-xs font-semibold"><Icon className="h-3.5 w-3.5" />{label}</span>
      </button>
    );
  };

  // How readable white text is on the chosen primary colour (WCAG contrast ratio)
  const whiteContrast = (hex: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return 21;
    const n = parseInt(m[1], 16);
    const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return 1.05 / (L + 0.05);
  };
  const lowContrast = whiteContrast(theme.color) < 3;
  const themeMatch = THEMES.find((t) => t.primary.toLowerCase() === theme.color.toLowerCase() && t.secondary.toLowerCase() === theme.secondary.toLowerCase());

  const resetTheme = () => {
    setTheme(DEFAULT_THEME); applyTheme(DEFAULT_THEME); saveTheme(DEFAULT_THEME); syncThemeMode(DEFAULT_THEME.mode);
    setHexInput(DEFAULT_THEME.color); setHexSecondary(DEFAULT_THEME.secondary);
    setModal(null);
  };

  const renderAppearance = () => (
    <>
      <SubHeader title="Appearance" subtitle="Changes apply instantly." onBack={() => back()} />

      {/* live preview: uses the real theme classes, so it changes as you pick */}
      <div className="rounded-3xl border border-border/60 bg-card p-4 shadow-sm">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Preview</p>
        <div className="relative overflow-hidden rounded-2xl bg-gradient-primary p-4 text-primary-foreground shadow-lg">
          <span className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-white/10" />
          <p className="text-xs text-white/80">Total balance</p>
          <p className="mt-0.5 font-display text-2xl font-bold tabular-nums">$12,480.00</p>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button type="button" className="flex-1 bg-gradient-primary">Send money</Button>
          <Button type="button" variant="outline" className="flex-1">Add money</Button>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: theme.secondary }} aria-label="Secondary colour">
            <Check className="h-4 w-4" strokeWidth={3} />
          </span>
        </div>
      </div>

      <Group title="Mode">
        <div className="grid grid-cols-3 gap-3 p-4">
          {ModeTile({ mode: "light", label: "Light", icon: Sun })}
          {ModeTile({ mode: "dark", label: "Dark", icon: Moon })}
          {ModeTile({ mode: "system", label: "System", icon: Monitor })}
        </div>
      </Group>

      <Group title="Colour theme">
        <div className="grid grid-cols-3 gap-3 p-4">
          {THEMES.map((t) => {
            const on = themeMatch?.id === t.id;
            return (
              <button
                key={t.id} type="button" aria-pressed={on}
                onClick={() => { updateTheme({ color: t.primary, secondary: t.secondary }); setHexInput(t.primary); setHexSecondary(t.secondary); }}
                className={cn("flex flex-col items-center gap-2 rounded-2xl border-2 p-3 transition-all active:scale-95", on ? "border-primary bg-primary/5" : "border-transparent bg-muted")}
              >
                <span className="relative flex h-12 w-12 overflow-hidden rounded-full shadow-sm ring-1 ring-black/5">
                  <span className="flex-1" style={{ backgroundColor: t.primary }} />
                  <span className="flex-1" style={{ backgroundColor: t.secondary }} />
                  {on && <span className="absolute inset-0 flex items-center justify-center"><Check className="h-5 w-5 text-white drop-shadow" strokeWidth={3} /></span>}
                </span>
                <span className="text-xs font-semibold">{t.name}</span>
              </button>
            );
          })}
          <button
            type="button" aria-expanded={customOpen} onClick={() => setCustomOpen((v) => !v)}
            className={cn("flex flex-col items-center gap-2 rounded-2xl border-2 p-3 transition-all active:scale-95", !themeMatch ? "border-primary bg-primary/5" : "border-transparent bg-muted")}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[conic-gradient(from_0deg,#f43f5e,#f59e0b,#10b981,#3b82f6,#a855f7,#f43f5e)] shadow-sm">
              <Palette className="h-5 w-5 text-white drop-shadow" />
            </span>
            <span className="flex items-center gap-1 text-xs font-semibold">Custom <ChevronDown className={cn("h-3 w-3 transition-transform", customOpen && "rotate-180")} /></span>
          </button>
        </div>
        {lowContrast && (
          <p role="alert" className="mx-4 mb-4 flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-400">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            This colour is very light, so white text on buttons may be hard to read. A darker shade is easier on the eyes.
          </p>
        )}
      </Group>

      <AnimatePresence initial={false}>
        {customOpen && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28 }} className="space-y-4 overflow-hidden">
            {ColorPicker({ title: "Main colour", presets: PRESET_COLORS, current: theme.color, hex: hexInput, setHex: setHexInput, apply: (c) => updateTheme({ color: c }) })}
            {ColorPicker({ title: "Accent colour", presets: SECONDARY_PRESETS, current: theme.secondary, hex: hexSecondary, setHex: setHexSecondary, apply: (c) => updateTheme({ secondary: c }) })}
          </motion.div>
        )}
      </AnimatePresence>

      <Group title="Text size"><TextSizeSlider value={theme.fontSize as any} onChange={(fontSize) => updateTheme({ fontSize })} /></Group>
      <Button type="button" variant="outline" className="w-full" onClick={() => setModal("resetTheme")}>
        <RotateCcw className="h-4 w-4" /> Reset to default
      </Button>
    </>
  );

  const renderNotifications = () => (
    <>
      <SubHeader title="Notifications" subtitle="Choose what we tell you about." onBack={() => back()} />
      <Group>
        <Row icon={Bell} title="Transactions" hint="Money in, money out" right={<Toggle checked={nTx} onChange={setNTx} label="Transactions" />} />
        <Row icon={ShieldCheck} title="Security" hint="Sign-ins and PIN changes" right={<Toggle checked={nSec} onChange={setNSec} label="Security" />} />
        <Row icon={Mail} title="Promotions" hint="Offers and new features" right={<Toggle checked={nPromo} onChange={setNPromo} label="Promotions" />} />
        <Row icon={Mail} title="Weekly digest" hint="A summary every Monday" right={<Toggle checked={nDigest} onChange={setNDigest} label="Digest" />} />
      </Group>
    </>
  );

  const renderPrivacy = () => (
    <>
      <SubHeader title="Privacy" onBack={() => back()} />
      <Group>
        <Row icon={Eye} title="Hide balances" hint="Show •••• instead of amounts" right={<Toggle checked={hideBalance} onChange={setHideBalance} label="Hide balances" />} />
        <Row icon={Globe} title="Analytics" hint="Help us improve the app" right={<Toggle checked={analytics} onChange={setAnalytics} label="Analytics" />} />
      </Group>
    </>
  );

  const allLangs = useMemo(() => {
    const seen = new Set<string>();
    const rest = [...(MORE_LANGS as any[]), ...(LANGS as any[])]
      .filter((l) => !popularCodes.has(l.code) && !seen.has(l.code) && seen.add(l.code))
      .sort((a, b) => String(a.label).localeCompare(String(b.label)));
    return rest;
  }, []);

  const allCurrencies = useMemo(() => {
    const byCode = new Map((currencies as any[]).map((c) => [c.code, c]));
    const top = POPULAR_CURRENCIES.map((c) => byCode.get(c)).filter(Boolean) as any[];
    const rest = (currencies as any[]).filter((c) => !POPULAR_CURRENCIES.includes(c.code)).sort((a, b) => a.code.localeCompare(b.code));
    return { top, rest };
  }, []);

  const renderRegion = () => (
    <>
      <SubHeader title="Language & region" onBack={() => back()} />
      <Group title="Language">
        <div className="space-y-2 p-4">
          <select className={SELECT_CLS} value={lang} onChange={(e) => {
            const code = e.target.value;
            setLang(code);
            if (user) void sb.from("profiles").update({ language: code }).eq("id", user.id);
            const applied = applyLanguage(code);
            toast({ title: "Language updated", description: LANGS.find((l) => l.code === code)?.label });
            if (!applied) window.setTimeout(() => window.location.reload(), 350); // translate widget not on this page
          }}>
            <optgroup label="Popular">{POPULAR_LANGS.map((l) => <option className={OPT} key={l.code} value={l.code}>{l.label}</option>)}</optgroup>
            <optgroup label="All languages A–Z">{allLangs.map((l: any) => <option className={OPT} key={l.code} value={l.code}>{l.label}</option>)}</optgroup>
          </select>
          <p className="text-xs text-muted-foreground">Applies right away. Switching back to English reloads the page.</p>
        </div>
      </Group>
      <Group title="Display currency">
        <div className="space-y-2 p-4">
          <p className="text-xs text-muted-foreground">Account currency: <strong translate="no" className="text-foreground">{accountCurrency}</strong></p>
          <select className={SELECT_CLS} value={currency} onChange={async (e) => {
            const code = e.target.value;
            setCurrency(code);
            if (user) { try { await sb.from("profiles").update({ display_currency: code }).eq("id", user.id); qc.invalidateQueries({ queryKey: ["profile"] }); } catch { /* ignore */ } }
            toast({ title: "Currency updated", description: code });
          }}>
            <optgroup label="Popular">{allCurrencies.top.map((c: any) => <option className={OPT} key={c.code} value={c.code}>{`${c.code} — ${c.name} (${c.symbol})`}</option>)}</optgroup>
            <optgroup label="All currencies A–Z">{allCurrencies.rest.map((c: any) => <option className={OPT} key={c.code} value={c.code}>{`${c.code} — ${c.name} (${c.symbol})`}</option>)}</optgroup>
          </select>
        </div>
      </Group>
    </>
  );

  const views: Record<SView, () => ReactNode> = {
    home: renderHome, profile: renderProfile, security: renderSecurity, password: renderPassword,
    "change-pin": renderSecurity, "forgot-pin": renderSecurity, tier: renderTier, appearance: renderAppearance,
    notifications: renderNotifications, privacy: renderPrivacy, region: renderRegion,
  } as Record<SView, () => ReactNode>;

  return (
    <>
      <style>{`
        @keyframes settings-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        .settings-stagger > * { animation: settings-rise .45s cubic-bezier(.22,1,.36,1) both; }
        .settings-stagger > *:nth-child(1){animation-delay:.04s} .settings-stagger > *:nth-child(2){animation-delay:.09s}
        .settings-stagger > *:nth-child(3){animation-delay:.14s} .settings-stagger > *:nth-child(4){animation-delay:.19s}
        .settings-stagger > *:nth-child(5){animation-delay:.24s} .settings-stagger > *:nth-child(6){animation-delay:.29s}
        .settings-stagger > *:nth-child(n+7){animation-delay:.34s}
        @media (prefers-reduced-motion: reduce){ .settings-stagger > * { animation: none; } }
      `}</style>

      <ConfirmDialog open={modal === "resetTheme"} title="Reset appearance?" body="Mode, colours and text size go back to the defaults." confirmLabel="Reset" loading={false} onConfirm={resetTheme} onCancel={() => setModal(null)} />
      <ConfirmDialog open={modal === "logout"} title="Log out?" body="You'll need to sign in again." confirmLabel="Log out" loading={busy} onConfirm={() => logout(false)} onCancel={() => setModal(null)} />
      <ConfirmDialog open={modal === "logoutAll"} title="Sign out everywhere?" body="This signs you out of every device, including this one." confirmLabel="Sign out all" loading={busy} onConfirm={() => logout(true)} onCancel={() => setModal(null)} />
      <ConfirmDialog open={modal === "deactivate"} danger title="Deactivate account?" body="We'll review your request and confirm by email." confirmLabel="Request deactivation" loading={busy} onConfirm={deactivate} onCancel={() => setModal(null)} />

      {user && (
        <>
          <ChangePinModal open={pinModal === "change"} onClose={() => setPinModal(null)} userId={user.id} onDone={() => void refreshPin()} />
          <ChangePinModal kind="transaction" open={pinModal === "txChange"} onClose={() => setPinModal(null)} userId={user.id} onDone={() => void refreshPin()} />
          <ForgotPinModal kind="transaction" open={pinModal === "txForgot"} onClose={() => setPinModal(null)} userId={user.id} email={userEmail} firstName={firstName} onDone={() => void refreshPin()} />
          <ForgotPinModal open={pinModal === "forgot"} onClose={() => setPinModal(null)} userId={user.id} email={userEmail} firstName={firstName} onDone={() => void refreshPin()} />
        </>
      )}

      <div className="mx-auto max-w-2xl overflow-x-hidden pb-40 pt-2 md:pb-10">
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div
            key={view}
            custom={dir}
            variants={slide}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ type: "spring", stiffness: 380, damping: 34, mass: 0.8 }}
            className="settings-stagger space-y-6"
          >
            {views[view]()}
          </motion.div>
        </AnimatePresence>
      </div>
    </>
  );
};

export default Settings;
