import { PageSkeleton } from "@/components/PageSkeleton";
import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useProfile, useAccount, useVerification, useIsAdmin, formatMoney } from "@/hooks/useAccount";
import { useTotalBalance } from "@/hooks/useTotalBalance";
import { useTier } from "@/hooks/useTier";
import { ProfileHeader, TierBadge } from "@/components/SettingsWidgets";
import HomeStylePicker, { readHomeStyle, writeHomeStyle, type HomeStyle } from "@/components/dashboard/HomeStylePicker";
import { AvatarCropper } from "@/components/AvatarCropper";
import {
  Settings as SettingsIcon,
  ShieldCheck,
  Mail,
  Phone,
  Globe2,
  MapPin,
  BadgeCheck,
  CalendarClock,
  Camera,
  Loader2,
  FileCheck2,
  ArrowRight,
  Fingerprint,
  Copy,
  Check,
  FileText,
  Headphones,
  Lock,
  Clock,
  LayoutDashboard,
} from "lucide-react";
import { useDailyLimit } from "@/hooks/useDailyLimit";
import { Flag } from "@/lib/walletCurrencies";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

const Row = ({
  label,
  value,
  icon: Icon,
  copy,
  trailing,
}: {
  label: string;
  value?: ReactNode;
  icon?: any;
  /** text to copy when the copy button is tapped */
  copy?: string | null;
  trailing?: ReactNode;
}) => {
  const [copied, setCopied] = useState(false);
  const doCopy = async () => {
    if (!copy) return;
    try {
      await navigator.clipboard.writeText(copy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard not available */
    }
  };
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/50 py-3 last:border-0">
      <div className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
        {Icon && <Icon className="h-4 w-4" />} {label}
      </div>
      <div className="flex min-w-0 items-center justify-end gap-2 text-right text-sm font-medium break-all">
        {value || <span className="text-muted-foreground">—</span>}
        {trailing}
        {copy && value ? (
          <button
            type="button"
            onClick={doCopy}
            aria-label={`Copy ${label}`}
            className="tap flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition hover:text-primary active:scale-90"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        ) : null}
      </div>
    </div>
  );
};

const VerifiedTick = ({ label }: { label: string }) => (
  <span
    title={label}
    aria-label={label}
    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white"
  >
    <Check className="h-3 w-3" strokeWidth={3} />
  </span>
);

// "Member for 3 months" / "12 days" / "1 year, 2 months"
const memberFor = (from: Date) => {
  const now = new Date();
  let months = (now.getFullYear() - from.getFullYear()) * 12 + (now.getMonth() - from.getMonth());
  if (now.getDate() < from.getDate()) months -= 1;
  if (months < 1) {
    const days = Math.max(0, Math.floor((now.getTime() - from.getTime()) / 86400000));
    return days === 0 ? "Joined today" : `Member for ${days} day${days === 1 ? "" : "s"}`;
  }
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [y ? `${y} year${y === 1 ? "" : "s"}` : "", m ? `${m} month${m === 1 ? "" : "s"}` : ""].filter(Boolean);
  return `Member for ${parts.join(", ")}`;
};

const fmtDateTime = (raw?: string | null) => {
  const d = raw ? new Date(raw) : null;
  return d && !isNaN(d.getTime())
    ? d.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })
    : undefined;
};

const Profile = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data: profile } = useProfile();
  const { data: account } = useAccount();
  const { total: totalBalance } = useTotalBalance();
  const { data: verification } = useVerification();
  const [styleOpen, setStyleOpen] = useState(false);
  const [homeStyle, setHomeStyle] = useState<HomeStyle>(readHomeStyle);
  const { data: isAdmin } = useIsAdmin();
  const { data: tierData } = useTier();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: dailyLimit } = useDailyLimit();
  const { data: walletRows = [] } = useQuery<{ currency: string }[]>({
    queryKey: ["currency-wallets-list", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await (supabase as any).from("currency_wallets").select("currency").eq("user_id", user!.id);
      return data || [];
    },
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);

  const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "Account holder";
  const initials = (
    (profile?.first_name?.[0] || user?.email?.[0] || "") +
    (profile?.last_name?.[0] || "")
  ).toUpperCase() || "U";

  const verifStatus = verification?.status || "not_started";
  const verified = verifStatus === "approved"; // badge only for approved ID / KYC verification
  const verifColor =
    verifStatus === "approved"
      ? "bg-emerald-500/20 text-emerald-100 border-emerald-300/50"
      : verifStatus === "pending" || verifStatus === "submitted"
      ? "bg-amber-500/25 text-amber-100 border-amber-300/50"
      : verifStatus === "rejected"
      ? "bg-red-500/25 text-red-100 border-red-300/50"
      : "bg-white/10 text-white/80 border-white/30";

  const tier = Math.min(3, Math.max(1, Number(tierData ?? (profile as any)?.tier) || 1));
  const avatarUrl = (profile as any)?.avatar_url || null;
  const username = (profile as any)?.username ? `@${(profile as any).username}` : null;

  // Step 1: validate the picked file, then open the cropper
  const handlePhotoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!file || !user) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return toast({ title: "Invalid file type", description: "Please upload a JPG, PNG, or WebP image.", variant: "destructive" });
    }
    if (file.size > 10 * 1024 * 1024) {
      return toast({ title: "File too large", description: "Max file size is 10MB.", variant: "destructive" });
    }
    setCropFile(file);
  };

  // Step 2: upload the cropped 512x512 JPEG
  const uploadCropped = async (blob: Blob) => {
    if (!user) return;
    setUploading(true);
    try {
      const path = `avatars/${user.id}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from("app-assets")
        .upload(path, blob, { upsert: true, contentType: "image/jpeg", cacheControl: "3600" });
      if (uploadError) throw uploadError;
      const { data: urlData } = supabase.storage.from("app-assets").getPublicUrl(path);
      if (!urlData?.publicUrl) throw new Error("Could not get public URL");
      const publicUrl = `${urlData.publicUrl}?v=${Date.now()}`; // bust the cache: same path every time
      const { error: updateError } = await supabase.from("profiles").update({ avatar_url: publicUrl }).eq("id", user.id);
      if (updateError) throw updateError;
      qc.invalidateQueries({ queryKey: ["profile"] });
      toast({ title: "Photo updated" });
      setCropFile(null);
    } catch (err: any) {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const chooseIdMe = () => {
    setVerifyOpen(false);
    navigate("/dashboard/verify");
  };
  const chooseKyc = () => {
    setVerifyOpen(false);
    navigate("/dashboard/kyc");
  };

  if (!profile) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">My Profile</h1>
          <p className="mt-1 text-sm text-muted-foreground">All your personal and account information.</p>
        </div>
        <Button asChild variant="outline" className="gap-2">
          <Link to="/dashboard/settings">
            <SettingsIcon className="h-4 w-4" /> Edit profile
          </Link>
        </Button>
      </div>

      <ProfileHeader
        name={fullName}
        handle={username || profile?.email || user?.email || ""}
        avatarUrl={avatarUrl}
        initials={initials}
        verified={verified}
        tier={tier}
        badges={
          <>
            <Badge key={verifStatus} variant="outline" className={verifColor + " capitalize font-semibold"}>
              <Fingerprint className="mr-1 h-3 w-3" />
              {verifStatus.replace(/_/g, " ")}
            </Badge>
            {isAdmin && (
              <Badge variant="outline" className="border-white/40 bg-white/10 text-white">
                <ShieldCheck className="mr-1 h-3 w-3" /> Admin
              </Badge>
            )}
            {profile?.account_type && (
              <Badge variant="outline" className="border-white/40 bg-white/10 text-white capitalize">
                {profile.account_type}
              </Badge>
            )}
          </>
        }
        avatarAction={
          <>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="tap flex h-8 w-8 items-center justify-center rounded-full bg-white text-primary shadow-md transition hover:scale-105 disabled:opacity-60"
              title="Upload photo"
              aria-label="Upload photo"
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handlePhotoPick}
            />
          </>
        }
      />

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="rounded-3xl border-border/60 p-6 shadow-card">
          <h3 className="font-display text-lg font-bold">Personal information</h3>
          <div className="mt-4">
            <Row label="First name" value={profile?.first_name} />
            <Row label="Last name" value={profile?.last_name} />
            <Row
              label="Email"
              value={profile?.email || user?.email}
              icon={Mail}
              copy={profile?.email || user?.email}
              trailing={(user as any)?.email_confirmed_at || (user as any)?.confirmed_at ? <VerifiedTick label="Email verified" /> : null}
            />
            <Row label="Phone" value={profile?.phone} icon={Phone} />
            <Row label="Country" value={profile?.country} icon={Globe2} />
            <Row label="City" value={(profile as any)?.city} icon={MapPin} />
            <Row label="Address" value={(profile as any)?.address} />
            <Row label="Date of birth" value={(profile as any)?.date_of_birth} icon={CalendarClock} />
            <Row label="User ID" value={username} copy={username} />
            <Row label="Account type" value={profile?.account_type} />
            <Row
              label="Date created"
              icon={CalendarClock}
              value={(() => {
                const raw = (profile as any)?.created_at || (user as any)?.created_at;
                const d = raw ? new Date(raw) : null;
                if (!d || isNaN(d.getTime())) return undefined;
                return (
                  <span className="block">
                    {d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
                    <span className="block text-xs font-normal text-muted-foreground">{memberFor(d)}</span>
                  </span>
                );
              })()}
            />
          </div>
        </Card>

        <div className="space-y-6">
          <Card className="rounded-3xl border-border/60 p-6 shadow-card">
            <h3 className="font-display text-lg font-bold">Account</h3>
            <div className="mt-4">
              <Row
                label="Tier"
                value={
                  <span className="inline-flex items-center gap-2">
                    <span className="text-muted-foreground">Tier {tier}</span>
                    <TierBadge level={tier} />
                  </span>
                }
              />
              <Row label="Currency" value={(account as any)?.currency} />
              <Row
                label="Currencies held"
                value={(() => {
                  const list = Array.from(
                    new Set([(account as any)?.currency, ...walletRows.map((w) => w.currency)].filter(Boolean).map((c: string) => c.toUpperCase()))
                  );
                  return list.length ? (
                    <span className="flex flex-wrap justify-end gap-1.5">
                      {list.map((c) => (
                        <span key={c} className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/50 px-2 py-0.5 text-xs">
                          <Flag currency={c} size={40} className="h-3.5 w-3.5 rounded-full" /> {c}
                        </span>
                      ))}
                    </span>
                  ) : undefined;
                })()}
              />
              <Row label="Last sign-in" icon={Clock} value={fmtDateTime((user as any)?.last_sign_in_at)} />
              <Row
                label="Balance"
                value={account ? formatMoney(totalBalance, (account as any).currency) : undefined}
              />
              <Row
                label="Status"
                value={(account as any)?.frozen ? "Frozen" : (account as any)?.status || "Active"}
              />
              {dailyLimit && dailyLimit.limit > 0 && (
                <div className="py-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Daily sending limit</span>
                    <span className="font-medium">
                      <span translate="no" className="notranslate">{formatMoney(dailyLimit.used, dailyLimit.currency)}</span> / <span translate="no" className="notranslate">{formatMoney(dailyLimit.limit, dailyLimit.currency)}</span>
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${
                        dailyLimit.used / dailyLimit.limit >= 0.9 ? "bg-rose-500" : dailyLimit.used / dailyLimit.limit >= 0.6 ? "bg-amber-500" : "bg-emerald-500"
                      }`}
                      style={{ width: `${Math.min(100, Math.round((dailyLimit.used / dailyLimit.limit) * 100))}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <span translate="no" className="notranslate">{formatMoney(Math.max(0, dailyLimit.remaining), dailyLimit.currency)}</span> left in the last 24 hours
                  </p>
                </div>
              )}
            </div>
          </Card>

          <Card className="rounded-3xl border-border/60 p-6 shadow-card">
            <h3 className="font-display text-lg font-bold">Verification</h3>
            <div className="mt-4 space-y-3">
              <Row label="Status" value={verifStatus.replace(/_/g, " ")} icon={BadgeCheck} />
              {verifStatus === "approved" || verifStatus === "pending" || verifStatus === "submitted" ? (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => setVerifyOpen(true)}
                >
                  View verification
                </Button>
              ) : verifStatus === "rejected" ? (
                <Button className="w-full bg-gradient-primary" onClick={() => setVerifyOpen(true)}>
                  Resubmit verification
                </Button>
              ) : (
                <Button className="w-full bg-gradient-primary" onClick={() => setVerifyOpen(true)}>
                  Complete verification
                </Button>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Quick links */}
      <Card className="rounded-3xl border-border/60 p-4 shadow-card">
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Statements", icon: FileText, to: "/dashboard/transactions" },
            { label: "Security", icon: Lock, to: "/dashboard/settings" },
            { label: "Support", icon: Headphones, to: "/dashboard/support" },
          ].map((l) => (
            <button
              key={l.label}
              type="button"
              onClick={() => navigate(l.to)}
              className="flex flex-col items-center gap-2 rounded-2xl bg-muted/50 px-2 py-4 text-xs font-semibold transition hover:bg-muted active:scale-95"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <l.icon className="h-5 w-5" />
              </span>
              {l.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setStyleOpen(true)}
          className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-muted/50 px-4 py-3 text-left text-sm font-semibold transition hover:bg-muted active:scale-[0.99]"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <LayoutDashboard className="h-4 w-4" />
          </span>
          <span className="mr-auto">Home screen style</span>
          <span className="text-xs font-medium text-muted-foreground">{homeStyle === "focus" ? "Classic" : "Standard"}</span>
          <ArrowRight className="h-4 w-4 text-muted-foreground" />
        </button>
      </Card>

      <HomeStylePicker
        open={styleOpen}
        current={homeStyle}
        onClose={() => setStyleOpen(false)}
        onSave={(st) => { writeHomeStyle(st); setHomeStyle(st); setStyleOpen(false); }}
      />

      <AvatarCropper file={cropFile} busy={uploading} onCancel={() => setCropFile(null)} onDone={(b) => void uploadCropped(b)} />

      <Dialog open={verifyOpen} onOpenChange={setVerifyOpen}>
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">Choose how to verify</DialogTitle>
            <DialogDescription>
              Pick the option that suits you. Either one confirms your identity.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 space-y-3">
            <button
              type="button"
              onClick={chooseIdMe}
              className="flex w-full items-center gap-4 rounded-2xl border border-border/60 p-4 text-left transition-colors hover:bg-muted"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Verify with ID.me</span>
                <span className="block text-xs text-muted-foreground">See how it works, then continue to ID.me</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
            <button
              type="button"
              onClick={chooseKyc}
              className="flex w-full items-center gap-4 rounded-2xl border border-border/60 p-4 text-left transition-colors hover:bg-muted"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <FileCheck2 className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">AML / KYC verification</span>
                <span className="block text-xs text-muted-foreground">Upload your ID and a selfie here</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Profile;
