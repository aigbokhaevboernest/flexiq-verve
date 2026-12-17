import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandLogo } from "@/components/BrandLogo";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { useQueryClient } from "@tanstack/react-query";
import { emailVerifiedKey } from "@/components/EmailVerifiedGate";

// Same look as the signup / login pages
const BG_IMAGE = "/login-bg.JPG";
const COOLDOWN = 60;

const maskEmail = (email?: string | null) => {
  if (!email) return "your email";
  const [name, domain] = email.split("@");
  if (!domain) return email;
  return `${name.slice(0, 2)}${"*".repeat(Math.max(1, name.length - 2))}@${domain}`;
};

const VerifyEmail = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, signOut } = useAuth();
  const queryClient = useQueryClient();

  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [sending, setSending] = useState(false);
  // Signup already sent the first code, so start the resend timer right away
  const cameFromSignup = !!(location.state as any)?.sent;
  const [cooldown, setCooldown] = useState(cameFromSignup ? COOLDOWN : 0);
  const sentOnMount = useRef(false);

  // Resend countdown
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async (silent = false) => {
    if (sending) return;
    setSending(true);
    setError("");
    try {
      const { data, error: fnErr } = await supabase.functions.invoke("send-email-code");
      if (fnErr) throw fnErr;
      if (data?.alreadyVerified) {
        queryClient.setQueryData(emailVerifiedKey(user?.id), true);
        navigate("/pin", { replace: true });
        return;
      }
      if (data?.ok) {
        setCooldown(COOLDOWN);
        if (!silent) toast({ title: "Code sent", description: `We emailed a new code to ${maskEmail(user?.email)}.` });
      } else if (data?.retryAfter) {
        setCooldown(data.retryAfter);
      } else {
        setError(data?.error || "We couldn't send the code. Please try again.");
      }
    } catch {
      setError("We couldn't send the code. Please try again.");
    } finally {
      setSending(false);
    }
  };

  // Opened directly (not straight from signup, e.g. after a reload)? Send a code once.
  useEffect(() => {
    if (!user || cameFromSignup || sentOnMount.current) return;
    sentOnMount.current = true;
    void sendCode(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying) return;
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setVerifying(true);
    setError("");
    try {
      const { data, error: fnErr } = await supabase.functions.invoke("verify-email-code", {
        body: { code },
      });
      if (fnErr) throw fnErr;
      if (data?.success) {
        // Tell the gate right away, otherwise it would still see the old "not verified"
        queryClient.setQueryData(emailVerifiedKey(user?.id), true);
        toast({ title: "Email confirmed", description: "Now create your PIN to continue." });
        navigate("/pin", { replace: true });
        return;
      }
      setError(data?.error || "That code isn't right.");
      setCode("");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setVerifying(false);
    }
  };

  const useDifferentEmail = async () => {
    await signOut();
    navigate("/signup", { replace: true });
  };

  return (
    <div className="page-enter relative min-h-screen bg-navy px-4 pb-16 pt-8">
      <div className="fixed inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${BG_IMAGE})` }} />
      <div
        className="fixed inset-0"
        style={{ background: "linear-gradient(180deg, rgba(8,14,32,0.72) 0%, rgba(8,14,32,0.62) 50%, rgba(8,14,32,0.82) 100%)" }}
      />

      <div className="relative z-10 mx-auto w-full max-w-md animate-fade-in">
        <Link to="/" className="mb-6 flex items-center justify-center">
          <BrandLogo
            className="h-16 w-auto object-contain sm:h-20"
            style={{
              filter:
                "drop-shadow(1.5px 0 0 #fff) drop-shadow(-1.5px 0 0 #fff) drop-shadow(0 1.5px 0 #fff) drop-shadow(0 -1.5px 0 #fff)",
            }}
          />
        </Link>

        <div
          className="rounded-2xl border border-white/10 p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)] sm:p-10"
          style={{ backgroundColor: "#17233F" }}
        >
          <div className="mb-6 text-center">
            <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-white">
              <MailCheck className="h-7 w-7" />
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">Confirm your email</h1>
            <p className="mt-1.5 text-sm text-white/60">
              We sent a 6-digit code to <span className="font-medium text-white/90">{maskEmail(user?.email)}</span>. It expires in 10 minutes.
            </p>
          </div>

          <form onSubmit={handleVerify} className="space-y-4" noValidate>
            <Input
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                setError("");
              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={6}
              placeholder="••••••"
              aria-label="6-digit confirmation code"
              aria-invalid={!!error}
              className={`h-14 rounded-xl bg-white/5 text-center font-mono text-2xl tracking-[0.5em] text-white placeholder:text-white/30 focus-visible:ring-2 focus-visible:ring-offset-0 ${
                error
                  ? "border-red-400 focus-visible:border-red-400 focus-visible:ring-red-400/40"
                  : "border-white/15 focus-visible:border-[hsl(212_72%_58%)] focus-visible:ring-[rgba(74,144,226,0.35)]"
              }`}
            />
            {error && (
              <p role="alert" className="text-center text-xs text-red-300">
                {error}
              </p>
            )}

            <Button
              type="submit"
              size="lg"
              disabled={verifying || code.length !== 6}
              className="h-12 w-full rounded-xl bg-[hsl(212_72%_50%)] text-base font-semibold text-white shadow-lg shadow-black/30 hover:bg-[hsl(212_72%_45%)] disabled:opacity-50"
            >
              {verifying ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Confirming…
                </span>
              ) : (
                "Confirm email"
              )}
            </Button>
          </form>

          <div className="mt-5 space-y-2 text-center text-sm text-white/60">
            <p>
              Didn't get it?{" "}
              <button
                type="button"
                onClick={() => void sendCode()}
                disabled={cooldown > 0 || sending}
                className="font-medium text-[hsl(205_80%_72%)] hover:underline disabled:cursor-not-allowed disabled:text-white/40 disabled:no-underline"
              >
                {sending ? "Sending…" : cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
              </button>
            </p>
            <p>
              Wrong email?{" "}
              <button
                type="button"
                onClick={() => void useDifferentEmail()}
                className="font-medium text-[hsl(205_80%_72%)] hover:underline"
              >
                Start over
              </button>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VerifyEmail;
