import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loader2, ShieldCheck, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/BrandLogo";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth"import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loader2, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/BrandLogo";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { OtpBoxes } from "@/components/OtpBoxes";

// Same look as the signup / login pages
const BG_IMAGE = "/login-bg.JPG";
const CODE_LENGTH = 6;
const EXIT_MS = 280;

const maskEmail = (email?: string | null) => {
  if (!email) return "your email";
  const [name, domain] = email.split("@");
  if (!domain) return email;
  return `${name.slice(0, 2)}${"*".repeat(Math.max(1, name.length - 2))}@${domain}`;
};

const LoginCode = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const sentOnMount = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // The only page-level animation: fade out when leaving the page
  const leaveTo = (path: string) => {
    setLeaving(true);
    window.setTimeout(() => navigate(path, { replace: true }), EXIT_MS);
  };

  // Arriving here means the account has two-step verification on: send the sign-in code once.
  useEffect(() => {
    if (!user || sentOnMount.current) return;
    sentOnMount.current = true;
    (async () => {
      try {
        const { data, error: fnErr } = await supabase.functions.invoke("send-login-code");
        if (fnErr) throw fnErr;
        if (!data?.ok && !data?.retryAfter) {
          setError(data?.error || "We couldn't send the code. Please try again.");
        }
      } catch {
        setError("We couldn't send the code. Please try again.");
      }
    })();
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
      const { data, error: fnErr } = await supabase.functions.invoke("verify-login-code", {
        body: { code: value },
      });
      if (fnErr) throw fnErr;
      if (data?.success) {
        // This sign-in is confirmed: the gate lets the person through until they log out
        try {
          if (user) localStorage.setItem(`flexiq:2fa:${user.id}`, "1");
        } catch {
          /* ignore */
        }
        toast({ title: "Sign-in confirmed", description: "Now enter your PIN to continue." });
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

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-navy px-4 py-10">
      <div className="fixed inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${BG_IMAGE})` }} />
      <div
        className="fixed inset-0"
        style={{ background: "linear-gradient(180deg, rgba(8,14,32,0.72) 0%, rgba(8,14,32,0.62) 50%, rgba(8,14,32,0.84) 100%)" }}
      />

      <div
        className={`relative z-10 w-full max-w-[22rem] transition-all ease-in duration-[280ms] ${
          leaving ? "translate-y-2 scale-[0.98] opacity-0" : "translate-y-0 scale-100 opacity-100"
        }`}
      >
        <Link to="/" className="mb-5 flex items-center justify-center">
          <BrandLogo
            className="h-14 w-auto object-contain sm:h-16"
            style={{
              filter:
                "drop-shadow(1.5px 0 0 #fff) drop-shadow(-1.5px 0 0 #fff) drop-shadow(0 1.5px 0 #fff) drop-shadow(0 -1.5px 0 #fff)",
            }}
          />
        </Link>

        <div
          className="relative overflow-hidden rounded-3xl border border-white/10 p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)] backdrop-blur-xl"
          style={{ backgroundColor: "rgba(23,35,63,0.92)" }}
        >
          {/* soft glow behind the icon */}
          <div
            aria-hidden
            className="pointer-events-none absolute -top-24 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full blur-3xl"
            style={{ background: "radial-gradient(circle, rgba(74,144,226,0.35) 0%, transparent 70%)" }}
          />

          <div className="relative mb-6 text-center">
            <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-gradient-to-br from-white/15 to-white/5 text-white shadow-lg shadow-black/30">
              <KeyRound className="h-7 w-7" />
            </span>
            <h1 className="font-display text-xl font-bold tracking-tight text-white">Confirm it's you</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/60">
              We sent a 6-digit sign-in code to{" "}
              <span className="font-medium text-white/90">{maskEmail(user?.email)}</span>. It expires in 10 minutes.
              Enter it to continue.
            </p>
          </div>

          <form onSubmit={handleVerify} className="relative space-y-4" noValidate>
            <OtpBoxes
              ref={inputRef}
              value={code}
              onChange={handleChange}
              error={!!error}
              disabled={verifying || leaving}
              label="6-digit sign-in code"
            />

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
                "Confirm"
              )}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default LoginCode;
import { OtpBoxes } from "@/components/OtpBoxes";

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

const LoginCode = () => {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();

  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [sending, setSending] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [cooldown, setCooldown] = useState(0);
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
      const { data, error: fnErr } = await supabase.functions.invoke("send-login-code");
      if (fnErr) throw fnErr;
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

  // Arriving here means the account has two-step verification on: send the sign-in code once.
  useEffect(() => {
    if (!user || sentOnMount.current) return;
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
      const { data, error: fnErr } = await supabase.functions.invoke("verify-login-code", {
        body: { code: value },
      });
      if (fnErr) throw fnErr;
      if (data?.success) {
        // This sign-in is confirmed: the gate lets the person through until they log out
        try {
          if (user) localStorage.setItem(`flexiq:2fa:${user.id}`, "1");
        } catch {
          /* ignore */
        }
        toast({ title: "Sign-in confirmed", description: "Now enter your PIN to continue." });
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
    leaveTo("/login");
  };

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
              <KeyRound className="h-8 w-8" />
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">Confirm it's you</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/60">
              Two-step verification is on. We sent a 6-digit sign-in code to{" "}
              <span className="font-medium text-white/90">{maskEmail(user?.email)}</span>.
              <br className="hidden sm:block" /> It expires in 10 minutes.
            </p>
          </div>

          <form onSubmit={handleVerify} className="relative space-y-5" noValidate>
            <OtpBoxes
              ref={inputRef}
              value={code}
              onChange={handleChange}
              error={!!error}
              disabled={verifying || leaving}
              label="6-digit sign-in code"
            />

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
                "Confirm and continue"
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
              Not you?{" "}
              <button
                type="button"
                onClick={() => void useDifferentEmail()}
                className="font-medium text-[hsl(205_80%_72%)] hover:underline"
              >
                Use another account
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

export default LoginCode;
