import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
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
  Bell, Clock, Eye, Fingerprint, Globe, KeyRound, Lock, LogOut, Mail, Monitor,
  Moon, Palette, RotateCcw, ShieldCheck, Smartphone, Sun, Trash2, User,
} from "lucide-react";
import {
  DEFAULT_THEME, PRESET_COLORS, SECONDARY_PRESETS, applyTheme, isValidHex, loadTheme, saveTheme,
  type TextSize, type ThemePrefs,
} from "@/lib/theme";
import {
  ADMIN_EMAIL, PIN_LENGTH, usePref, Toggle, Row, Group, Segmented, ConfirmModal, SubHeader,
  LANGS, POPULAR_LANGS, MORE_LANGS, popularCodes, SELECT_CLS, type View, type ModalKind,
} from "./settingsHelpers";

const Settings = () => {
  const navigate = useNavigate();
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
      first_name: (profile as any).first_name || "", last_name: (profile as any).last_name || "",
      phone: (profile as any).phone || "", country: (profile as any).country || "",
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
  const updateTheme = (patch: Partial<ThemePrefs>) => { const next = { ...theme, ...patch }; setTheme(next); applyTheme(next); saveTheme(next); };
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
  useEffect(() => { try { if (localStorage.getItem("pref:currency") === null && accountCurrency) setCurrency(accountCurrency); } catch {} }, [accountCurrency]);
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
  const initials = useMemo(() => ((form.first_name[0] || "") + (form.last_name[0] || "") || (userEmail[0] || "U")).toUpperCase(), [form, userEmail]);
  const securityScore = (biometric ? 1 : 0) + 1;
  const modeLabel = theme.mode === "system" ? "System" : theme.mode === "dark" ? "Dark" : "Light";
  const langLabel = LANGS.find((l) => l.code === lang)?.label || lang;
  const curLabel = currencies.find((c) => c.code === currency)?.code || currency;
  const back = () => setView("home");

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
      toast({ title: "Password change submitted" }); setPwd({ next: "", confirm: "" }); setView("security");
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
  const logout = async (global = false) => { setBusy(true); await supabase.auth.signOut(global ? { scope: "global" } : undefined); setBusy(false); setModal(null); };
  const deactivate = async () => {
    setBusy(true);
    try {
      await sendEmail({ email: ADMIN_EMAIL, first_name: "Admin", subject: "Account Deactivation Request - Flexiq Verve",
        message: `Name: ${fullName}\nEmail: ${userEmail}\nID: ${user?.id}` });
      toast({ title: "Deactivation requested" });
    } catch { toast({ title: "Could not send request", variant: "destructive" }); }
    finally { setBusy(false); setModal(null); }
  };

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

  const renderSecurity = () => (
    <>
      <SubHeader title="Account security" onBack={back} />
      <div className="relative overflow-hidden rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <span className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full bg-primary/10 blur-2xl" />
        <div className="relative flex items-center gap-5">
          <div className="relative flex h-[96px] w-[96px] shrink-0 items-center justify-center">
            <svg width="96" height="96" viewBox="0 0 96 96" className="-rotate-90">
              <circle cx="48" cy="48" r="38" fill="none" strokeWidth="3" className="stroke-muted/60" strokeDasharray="4 6" />
              <circle cx="48" cy="48" r="30" fill="none" strokeWidth="9" className="stroke-muted" />
              <circle cx="48" cy="48" r="30" fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-primary transition-all duration-700"
                strokeDasharray={2 * Math.PI * 30} strokeDashoffset={(2 * Math.PI * 30) * (1 - securityScore / 2)} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/15"><ShieldCheck className="h-[18px] w-[18px] text-primary" /></div>
              <span className="mt-1 text-[11px] font-bold tabular-nums text-foreground">{Math.round((securityScore / 2) * 100)}%</span>
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-bold">{biometric ? "Protected" : "Basic protection"}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">Login alerts are always on for your safety.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-semibold text-primary">Alerts on</span>
              <span className={cn("rounded-full px-2.5 py-0.5 text-[10px] font-semibold", biometric ? "bg-emerald-500/15 text-emerald-600" : "bg-muted text-muted-foreground")}>
                {biometric ? "Biometrics on" : "Biometrics off"}
              </span>
            </div>
          </div>
        </div>
      </div>
      <Group title="Protections">
        <Row icon={KeyRound} title="Two-step verification" hint="Not available yet" right={<Toggle checked={twoFA} label="2FA" locked />} />
        <Row icon={Mail} title="Login alerts" hint="Always on. Email when a new device signs in" right={<Toggle checked={loginAlerts} label="Login alerts" locked />} />
        <Row icon={Fingerprint} title="Biometric login" hint="Face ID / fingerprint when the device supports it" right={<Toggle checked={biometric} onChange={setBiometric} label="Biometric" />} />
      </Group>
      <Group title="PIN">
        <Row icon={Smartphone} title="Change PIN" hint="Enter current PIN, then a new one" onClick={() => { setOldPin(""); setPinA(""); setPinB(""); setView("change-pin"); }} />
        <Row icon={KeyRound} title="Forgot PIN" hint="Email a 6-digit code, then set a new PIN" onClick={() => { setFpStep("send"); setFpCode(""); setPinA(""); setPinB(""); setView("forgot-pin"); }} />
      </Group>
      <Group title="Password">
        <Row icon={Lock} title="Change password" onClick={() => setView("password")} />
      </Group>
      <Group title="Login activity">
        <Row icon={Clock} title="View all activity" hint="Full history on its own page" onClick={() => navigate("/dashboard/login-activity")} />
        {loginActivity.length === 0 ? (
          <div className="px-4 py-3 text-sm text-muted-foreground">No recent activity recorded on this device.</div>
        ) : loginActivity.slice(0, 8).map((item, i) => (
          <Row key={i} icon={Clock} title={item.note} hint={new Date(item.at).toLocaleString()} />
        ))}
      </Group>
    </>
  );

  const renderProfile = () => (
    <>
      <SubHeader title="Personal info" onBack={back} />
      <div className="relative overflow-hidden rounded-3xl p-6 text-primary-foreground shadow-card" style={{ backgroundImage: "var(--gradient-primary)" }}>
        <span className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/15 blur-2xl" />
        <div className="relative flex items-center gap-4">
          {avatarUrl ? <img src={avatarUrl} alt="" className="h-16 w-16 rounded-full object-cover ring-2 ring-white/50" /> : <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/20 text-xl font-bold ring-2 ring-white/40">{initials}</span>}
          <div className="min-w-0"><p className="truncate text-lg font-semibold">{fullName}</p><p className="truncate text-sm text-white/85">{userEmail}</p></div>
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
            {countries.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        <Button type="submit" className="w-full bg-gradient-primary">Save changes</Button>
      </form>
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
        {fpStep === "send" && (<>
          <p className="text-sm text-muted-foreground">Code goes to <strong className="text-foreground">{userEmail || "your email"}</strong>.</p>
          <div className="flex gap-2">
            <Button className="flex-1 bg-gradient-primary" disabled={fpBusy} onClick={() => void sendForgotPinCode()}>{fpBusy ? "Sending…" : "Send code"}</Button>
            <Button variant="outline" className="flex-1" onClick={() => setView("security")}>Cancel</Button>
          </div>
        </>)}
        {fpStep === "code" && (<>
          <Label>6-digit code</Label>
          <Input inputMode="numeric" maxLength={6} value={fpCode} onChange={(e) => setFpCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className="tracking-[0.3em]" />
          <Button className="w-full bg-gradient-primary" disabled={fpBusy || fpCode.length !== 6} onClick={() => void verifyForgotPinCode()}>{fpBusy ? "Checking…" : "Verify code"}</Button>
          <Button variant="outline" className="w-full" disabled={fpBusy} onClick={() => void sendForgotPinCode()}>Resend code</Button>
        </>)}
        {fpStep === "new" && (<>
          <div className="space-y-2"><Label>New PIN</Label><Input inputMode="numeric" maxLength={4} type="password" value={pinA} onChange={(e) => setPinA(e.target.value.replace(/\D/g, "").slice(0, 4))} /></div>
          <div className="space-y-2"><Label>Confirm PIN</Label><Input inputMode="numeric" maxLength={4} type="password" value={pinB} onChange={(e) => setPinB(e.target.value.replace(/\D/g, "").slice(0, 4))} /></div>
          <Button className="w-full bg-gradient-primary" disabled={fpBusy} onClick={() => void saveForgotNewPin()}>{fpBusy ? "Saving…" : "Save new PIN"}</Button>
        </>)}
      </div>
    </>
  );

  const renderPassword = () => (
    <>
      <SubHeader title="Change password" onBack={() => setView("security")} />
      <form onSubmit={submitPasswordChange} className="space-y-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <div className="space-y-2"><Label>New password</Label><Input type="password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} /></div>
        <div className="space-y-2"><Label>Confirm password</Label><Input type="password" value={pwd.confirm} onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })} /></div>
        <Button type="submit" className="w-full bg-gradient-primary" disabled={busy}>{busy ? "Submitting…" : "Submit request"}</Button>
      </form>
    </>
  );

  const renderAppearance = () => (
    <>
      <SubHeader title="Appearance" onBack={back} />
      <Group title="Theme mode"><div className="p-4"><Segmented value={theme.mode} onChange={(mode) => updateTheme({ mode })} options={[{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }, { value: "system", label: "System", icon: Monitor }]} /></div></Group>
      <Group title="Primary color">
        <div className="grid grid-cols-4 gap-3 p-4">{PRESET_COLORS.map((c) => (<button key={c.hex} type="button" onClick={() => updateTheme({ color: c.hex })} className="flex flex-col items-center gap-1"><span className={cn("h-12 w-12 rounded-2xl", theme.color.toLowerCase() === c.hex.toLowerCase() && "ring-2 ring-foreground")} style={{ backgroundColor: c.hex }} /><span className="text-[10px] text-muted-foreground">{c.name}</span></button>))}</div>
        <div className="flex gap-2 px-4 pb-4"><Input value={hexInput} onChange={(e) => setHexInput(e.target.value)} className="font-mono" /><Button type="button" variant="outline" onClick={() => isValidHex(hexInput) && updateTheme({ color: hexInput.trim() })}>Apply</Button></div>
      </Group>
      <Group title="Secondary color">
        <div className="grid grid-cols-4 gap-3 p-4">{SECONDARY_PRESETS.map((c) => (<button key={c.hex} type="button" onClick={() => updateTheme({ secondary: c.hex })} className="flex flex-col items-center gap-1"><span className={cn("h-12 w-12 rounded-2xl", theme.secondary.toLowerCase() === c.hex.toLowerCase() && "ring-2 ring-foreground")} style={{ backgroundColor: c.hex }} /><span className="text-[10px] text-muted-foreground">{c.name}</span></button>))}</div>
        <div className="flex gap-2 px-4 pb-4"><Input value={hexSecondary} onChange={(e) => setHexSecondary(e.target.value)} className="font-mono" /><Button type="button" variant="outline" onClick={() => isValidHex(hexSecondary) && updateTheme({ secondary: hexSecondary.trim() })}>Apply</Button></div>
      </Group>
      <Group title="Text size"><div className="p-4"><Segmented value={theme.fontSize} onChange={(fontSize) => updateTheme({ fontSize })} options={[{ value: "sm", label: "Small" }, { value: "md", label: "Medium" }, { value: "lg", label: "Large" }]} /></div></Group>
      <Button type="button" variant="outline" className="w-full" onClick={() => { setTheme(DEFAULT_THEME); applyTheme(DEFAULT_THEME); saveTheme(DEFAULT_THEME); }}><RotateCcw className="h-4 w-4" /> Reset to default</Button>
    </>
  );

  const renderNotifications = () => (
    <>
      <SubHeader title="Notifications" onBack={back} />
      <Group>
        <Row icon={Bell} title="Transactions" right={<Toggle checked={nTx} onChange={setNTx} label="Transactions" />} />
        <Row icon={ShieldCheck} title="Security" right={<Toggle checked={nSec} onChange={setNSec} label="Security" />} />
        <Row icon={Mail} title="Promotions" right={<Toggle checked={nPromo} onChange={setNPromo} label="Promotions" />} />
        <Row icon={Mail} title="Weekly digest" right={<Toggle checked={nDigest} onChange={setNDigest} label="Digest" />} />
      </Group>
    </>
  );

  const renderPrivacy = () => (
    <>
      <SubHeader title="Privacy" onBack={back} />
      <Group>
        <Row icon={Eye} title="Hide balances" right={<Toggle checked={hideBalance} onChange={setHideBalance} label="Hide balances" />} />
        <Row icon={Globe} title="Analytics" right={<Toggle checked={analytics} onChange={setAnalytics} label="Analytics" />} />
      </Group>
    </>
  );

  const renderRegion = () => (
    <>
      <SubHeader title="Language & region" onBack={back} />
      <Group title="Language">
        <div className="p-4">
          <select className={SELECT_CLS} value={lang} onChange={(e) => { const code = e.target.value; setLang(code); try { localStorage.setItem("lang_user_choice", code); document.cookie = `googtrans=/en/${code};path=/`; } catch {}; toast({ title: "Language updated", description: LANGS.find((l) => l.code === code)?.label }); }}>
            <optgroup label="Popular">{POPULAR_LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</optgroup>
            <optgroup label="All languages A–Z">{MORE_LANGS.filter((l) => !popularCodes.has(l.code)).map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</optgroup>
          </select>
        </div>
      </Group>
      <Group title="Display currency">
        <div className="p-4">
          <p className="mb-2 text-xs text-muted-foreground">Account primary: <strong className="text-foreground">{accountCurrency}</strong></p>
          <select className={SELECT_CLS} value={currency} onChange={async (e) => { const code = e.target.value; setCurrency(code); if (user) { try { await (supabase as any).from("profiles").update({ currency: code }); } catch {} } toast({ title: "Currency updated", description: code }); }}>
            {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name} ({c.symbol})</option>)}
          </select>
        </div>
      </Group>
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
      <div className="mx-auto max-w-2xl space-y-6 pb-36 pt-2 md:pb-10">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={view}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6"
          >
            {views[view]()}
          </motion.div>
        </AnimatePresence>
      </div>
    </>
  );
};

export default Settings;
