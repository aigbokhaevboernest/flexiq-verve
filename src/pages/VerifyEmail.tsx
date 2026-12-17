import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Loader2, MailCheck, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/BrandLogo";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { useQueryClient } from "@tanstack/react-query";
import { emailVerifiedKey } from "@/components/EmailVerifiedGate";

// Same look as the signup / login pages
const BG_IMAGE = "/login-bg.JPG";
const COOLDOWN = 60;
const CODE_LENGTH = 6;
const EXIT_MS = 280;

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
  const [focused, setFocused] = useState(true);
  const [leaving, setLeaving] = useState(false);
  // Signup already sent the first code, so start the resend timer right away
  const cameFromSignup = !!(location.state as any)?.sent;
  const [cooldown, setCooldown] = useState(cameFromSignup ? COOLDOWN : 0);
  const sentOnMount = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // The only animation on this screen: fade out when leaving the page
  const leaveTo = (path: string) => {
    setLeaving(true);
    window.setTimeout(() => navigate(path, { replace: true }), EXIT_MS);
  };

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
        leaveTo("/pin");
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

  const verify = async (value: string) => {
    if (verifying || leaving) return;
    if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(value)) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setVerifying(true);
    setError("");
    try {
      const { data, error: fnErr } = await supabase.functions.invoke("verify-email-code", {
        body: { code: value },
      });
      if (fnErr) throw fnErr;
      if (data?.success) {
        // Tell the gate right away, otherwise it would still see the old "not verified"
        queryClient.setQueryData(emailVerifiedKey(user?.id), true);
        toast({ title: "Email confirmed", description: "Now create your PIN to continue." });
        leaveTo("/pin");
        return;
      }
      setError(data?.error || "That code isn't right.");
      setCode("");
      inputRef.current?.focus();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setVerifying(false);
    }
  };

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    void verify(code);
  };

  const handleChange = (raw: string) => {
    const next = raw.replace(/\D/g, "").slice(0, CODE_LENGTH);
    setCode(next);
    setError("");
    // Auto-submit as soon as the last digit is in (typing, paste or autofill)
    if (next.length === CODE_LENGTH) void verify(next);
  };

  const useDifferentEmail = async () => {
    await signOut();
    leaveTo("/signup");
  };

  const activeIndex = Math.min(code.length, CODE_LENGTH - 1);

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-navy px-4 py-10">
      <div className="fixed inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${BG_IMAGE})` }} />
      <div
        className="fixed inset-0"
        style={{ background: "linear-gradient(180deg, rgba(8,14,32,0.72) 0%, rgba(8,14,32,0.62) 50%, rgba(8,14,32,0.84) 100%)" }}
      />

      <div
        className={`relative z-10 w-full max-w-md transition-all ease-in duration-[280ms] ${
          leaving ? "translate-y-2 scale-[0.98] opacity-0" : "translate-y-0 scale-100 opacity-100"
        }`}
      >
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
          className="relative overflow-hidden rounded-3xl border border-white/10 p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)] backdrop-blur-xl sm:p-10"
          style={{ backgroundColor: "rgba(23,35,63,0.92)" }}
        >
          {/* soft glow behind the icon */}
          <div
            aria-hidden
            className="pointer-events-none absolute -top-24 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full blur-3xl"
            style={{ background: "radial-gradient(circle, rgba(74,144,226,0.35) 0%, transparent 70%)" }}
          />

          <div className="relative mb-8 text-center">
            <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/15 bg-gradient-to-br from-white/15 to-white/5 text-white shadow-lg shadow-black/30">
              <MailCheck className="h-8 w-8" />
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">Confirm your email</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/60">
              We sent a 6-digit code to{" "}
              <span className="font-medium text-white/90">{maskEmail(user?.email)}</span>.
              <br className="hidden sm:block" /> It expires in 10 minutes.
            </p>
          </div>

          <form onSubmit={handleVerify} className="relative space-y-5" noValidate>
            {/* Segmented code input: one real input sits invisibly on top, so paste / autofill / backspace all just work */}
            <div className="relative" onClick={() => inputRef.current?.focus()}>
              <div className="grid grid-cols-6 gap-2 sm:gap-3">
                {Array.from({ length: CODE_LENGTH }).map((_, i) => {
                  const char = code[i];
                  const isActive = focused && i === activeIndex && !verifying;
                  return (
                    <div
                      key={i}
                      className={`relative flex h-14 items-center justify-center rounded-xl border font-mono text-2xl font-semibold text-white transition-colors duration-150 sm:h-16 sm:text-3xl ${
                        error
                          ? "border-red-400/70 bg-red-500/10"
                          : isActive
                            ? "border-[hsl(212_72%_58%)] bg-white/10 ring-4 ring-[rgba(74,144,226,0.25)]"
                            : char
                              ? "border-white/25 bg-white/10"
                              : "border-white/10 bg-white/[0.04]"
                      }`}
                    >
                      {char}
                      {isActive && !char && (
                        <span className="absolute h-6 w-px animate-pulse bg-[hsl(205_80%_72%)]" />
                      )}
                    </div>
                  );
                })}
              </div>

              <input
                ref={inputRef}
                value={code}
                onChange={(e) => handleChange(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={CODE_LENGTH}
                disabled={verifying || leaving}
                aria-label="6-digit confirmation code"
                aria-invalid={!!error}
                className="absolute inset-0 h-full w-full cursor-text opacity-0"
              />
            </div>

            {error && (
              <p role="alert" className="text-center text-xs text-red-300">
                {error}
              </p>
            )}

            <Button
              type="submit"
              size="lg"
              disabled={verifying || leaving || code.length !== CODE_LENGTH}
              className="h-12 w-full rounded-xl bg-gradient-to-b from-[hsl(212_72%_55%)] to-[hsl(212_72%_46%)] text-base font-semibold text-white shadow-lg shadow-[hsl(212_72%_30%)]/40 hover:from-[hsl(212_72%_52%)] hover:to-[hsl(212_72%_43%)] disabled:opacity-50"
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

          <div className="relative mt-6 space-y-2 border-t border-white/10 pt-5 text-center text-sm text-white/60">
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

        <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-white/40">
          <ShieldCheck className="h-3.5 w-3.5" /> Never share this code with anyone
        </p>
      </div>
    </div>
  );
};

export default VerifyEmail;
