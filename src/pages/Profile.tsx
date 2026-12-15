import { useRef, useState, type ReactNode } from "react";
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
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

const Row = ({ label, value, icon: Icon }: { label: string; value?: ReactNode; icon?: any }) => (
  <div className="flex items-start justify-between gap-4 border-b border-border/50 py-3 last:border-0">
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      {Icon && <Icon className="h-4 w-4" />} {label}
    </div>
    <div className="text-right text-sm font-medium break-all">
      {value || <span className="text-muted-foreground">—</span>}
    </div>
  </div>
);

const Profile = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data: profile } = useProfile();
  const { data: account } = useAccount();
  const { total: totalBalance } = useTotalBalance();
  const { data: verification } = useVerification();
  const { data: isAdmin } = useIsAdmin();
  const { data: tierData } = useTier();
  const { toast } = useToast();
  const qc = useQueryClient();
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
        handle={username || user?.email || ""}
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
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-primary shadow-md transition hover:scale-105 disabled:opacity-60"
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
            <Row label="Email" value={user?.email} icon={Mail} />
            <Row label="Phone" value={profile?.phone} icon={Phone} />
            <Row label="Country" value={profile?.country} icon={Globe2} />
            <Row label="City" value={(profile as any)?.city} icon={MapPin} />
            <Row label="Address" value={(profile as any)?.address} />
            <Row label="Date of birth" value={(profile as any)?.date_of_birth} icon={CalendarClock} />
            <Row label="User ID" value={username} />
            <Row label="Account type" value={profile?.account_type} />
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
                label="Balance"
                value={account ? formatMoney(totalBalance, (account as any).currency) : undefined}
              />
              <Row
                label="Status"
                value={(account as any)?.frozen ? "Frozen" : (account as any)?.status || "Active"}
              />
            </div>
          </Card>

          <Card className="rounded-3xl border-border/60 p-6 shadow-card">
            <h3 className="font-display text-lg font-bold">Verification</h3>
            <div className="mt-4 space-y-3">
              <Row label="Status" value={verifStatus.replace(/_/g, " ")} icon={BadgeCheck} />
              {verifStatus !== "approved" && (
                <Button className="w-full bg-gradient-primary" onClick={() => setVerifyOpen(true)}>
                  Complete verification
                </Button>
              )}
            </div>
          </Card>
        </div>
      </div>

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
