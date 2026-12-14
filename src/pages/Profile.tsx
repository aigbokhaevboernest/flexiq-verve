import { useRef, useState } from "react";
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
import {
  Settings as SettingsIcon,
  ShieldCheck,
  Mail,
  Phone,
  Globe2,
  MapPin,
  CreditCard,
  BadgeCheck,
  CalendarClock,
  Camera,
  Loader2,
  FileCheck2,
  ArrowRight,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

const Row = ({ label, value, icon: Icon }: { label: string; value?: string | null; icon?: any }) => (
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
  const { toast } = useToast();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);

  const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "Account holder";
  const initials = (
    (profile?.first_name?.[0] || user?.email?.[0] || "") +
    (profile?.last_name?.[0] || "")
  ).toUpperCase() || "U";

  const verifStatus = verification?.status || "not_started";
  const verifColor =
    verifStatus === "approved"
      ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
      : verifStatus === "pending" || verifStatus === "submitted"
      ? "bg-amber-500/20 text-amber-400 border-amber-500/40"
      : verifStatus === "rejected"
      ? "bg-red-500/20 text-red-400 border-red-500/40"
      : "bg-white/10 text-white/70 border-white/20";

  const avatarUrl = (profile as any)?.avatar_url || null;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return toast({ title: "Invalid file type", description: "Please upload a JPG, PNG, or WebP image.", variant: "destructive" });
    }
    if (file.size > 5 * 1024 * 1024) {
      return toast({ title: "File too large", description: "Max file size is 5MB.", variant: "destructive" });
    }
    setUploading(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `avatars/${user.id}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("app-assets")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (uploadError) throw uploadError;
      const { data: urlData } = supabase.storage.from("app-assets").getPublicUrl(path);
      const publicUrl = urlData?.publicUrl;
      if (!publicUrl) throw new Error("Could not get public URL");
      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: publicUrl })
        .eq("id", user.id);
      if (updateError) throw updateError;
      qc.invalidateQueries({ queryKey: ["profile"] });
      toast({ title: "Photo updated" });
    } catch (err: any) {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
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

      <Card className="overflow-hidden rounded-3xl border-border/60 shadow-card">
        <div
          className="relative overflow-hidden p-6 sm:p-7 text-primary-foreground"
          style={{
            backgroundImage:
              "var(--gradient-primary, linear-gradient(135deg, hsl(var(--primary)), hsl(var(--primary-glow, var(--primary))))",
          }}
        >
          <span className="pointer-events-none absolute -right-8 -top-10 h-44 w-44 rounded-full bg-white/15 blur-2xl" />
          <span className="pointer-events-none absolute -bottom-16 left-6 h-40 w-40 rounded-full bg-black/15 blur-2xl" />
          <span className="pointer-events-none absolute right-16 bottom-0 h-20 w-20 rounded-full bg-white/10 blur-xl" />
          <div className="relative flex items-center gap-4">
            <div className="relative shrink-0">
              <div className="flex h-[5.25rem] w-[5.25rem] items-center justify-center overflow-hidden rounded-full bg-white/20 text-2xl font-bold ring-2 ring-white/50 shadow-lg backdrop-blur">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={fullName} className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-white text-primary shadow-md transition hover:scale-105 disabled:opacity-60"
                title="Upload photo"
              >
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handlePhotoUpload}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate font-display text-xl font-bold">{fullName}</h2>
                <BadgeCheck className="h-4 w-4 shrink-0 text-white/90" />
              </div>
              <p className="truncate text-sm text-white/85">
                {(profile as any)?.username ? `@${(profile as any).username}` : user?.email}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge key={verifStatus} variant="outline" className={verifColor + " capitalize font-semibold"}>
                  <BadgeCheck className="mr-1 h-3 w-3" />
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
              </div>
            </div>
          </div>
        </div>
      </Card>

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
            <Row label="Username" value={(profile as any)?.username ? `@${(profile as any).username}` : null} />
            <Row label="Account type" value={profile?.account_type} />
          </div>
        </Card>

        <div className="space-y-6">
          <Card className="rounded-3xl border-border/60 p-6 shadow-card">
            <h3 className="font-display text-lg font-bold">Account</h3>
            <div className="mt-4">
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
