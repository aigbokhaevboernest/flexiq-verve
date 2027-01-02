import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Loader2, MailCheck, MessageCircleMore, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/BrandLogo";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { useQueryClient } from "@tanstack/react-query";
import { emailVerifiedKey } from "@/components/EmailVerifiedGate";
import { OtpBoxes } from "@/components/OtpBoxes";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { openLiveChat, useHiddenLiveChat } from "@/lib/liveChat";

// Same look as the signup / login pages
const BG_IMAGE = "/login-bg.JPG";
const COOLDOWN = 60;
const CODE_LENGTH = 6;
const EXIT_MS = 280;

const showEmail = (email?: string | null) => email || "your email";

const VerifyEmail = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, signOut } = useAuth();
  const queryClient = useQueryClient();
  // No floating chat bubble here: the small chat icon below opens the chat instead
  useHiddenLiveChat();

  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [sending, setSending] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Fix a mistyped email without starting over
  const [editing, setEditing] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [changing, setChanging] = useState(false);
  const [changeError, setChangeError] = useState("");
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
        if (!silent) toast({ title: "Code sent", description: `We emailed a new code to ${showEmail(user?.email)}.` });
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
        toast({ title: "Email confirmed", description: "Thank you." });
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

  const handleChat = async () => {
    if (await openLiveChat()) return;
    toast({
      title: "Live chat isn't available right now",
      description: "Please try again in a moment, or email support@flexiqverve.com.",
    });
  };

  // X: stop confirming, sign out and go back to the login page
  const cancelScreen = async () => {
    if (verifying || changing || leaving) return;
    await signOut();
    leaveTo("/login");
  };

  const startEdit = () => {
    setNewEmail("");
    setChangeError("");
    setEditing(true);
  };

  const saveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changing) return;
    const value = newEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setChangeError("Enter a valid email address.");
      return;
    }
    setChanging(true);
    setChangeError("");
    try {
      const { data, error: fnErr } = await supabase.functions.invoke("change-signup-email", { body: { email: value } });
      if (fnErr) throw fnErr;
      if (!data?.ok) {
        setChangeError(data?.error || "We couldn't change your email. Please try again.");
        return;
      }
      // Pick up the corrected email in this session, then send a fresh code to it
      await supabase.auth.refreshSession();
      setEditing(false);
      setCode("");
      setError("");
      setCooldown(0);
      toast({ title: "Email updated", description: `We are sending a new code to ${data.email}.` });
      await sendCode(true);
    } catch {
      setChangeError("We couldn't change your email. Please try again.");
    } finally {
      setChanging(false);
    }
  };

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-navy px-4 py-10">
      <div className="fixed inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${BG_IMAGE})` }} />
      <div
        className="fixed inset-0"
        style={{ background: "linear-gradient(180deg, rgba(8,14,32,0.72) 0%, rgba(8,14,32,0.62) 50%, rgba(8,14,32,0.84) 100%)" }}
      />

      {/* Live chat icon (same as signup and login) */}
      <button
        type="button"
        onClick={() => void handleChat()}
        aria-label="Open live chat"
        className="fixed right-4 top-[max(1rem,env(safe-area-inset-top))] z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition active:scale-95"
      >
        <MessageCircleMore className="h-5 w-5" />
      </button>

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

          <button
            type="button"
            onClick={() => void cancelScreen()}
            disabled={verifying || changing || leaving}
            aria-label="Cancel and go back to login"
            className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white active:scale-95 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="relative mb-6 text-center">
            <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-gradient-to-br from-white/15 to-white/5 text-white shadow-lg shadow-black/30">
              <MailCheck className="h-7 w-7" />
            </span>
            <h1 className="font-display text-xl font-bold tracking-tight text-white">Confirm your email</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/60">
              We sent a 6-digit code to{" "}
              <span className="break-all font-medium text-white/90">{showEmail(user?.email)}</span>. It expires in 10 minutes.
            </p>
          </div>

          <form onSubmit={handleVerify} className="relative space-y-4" noValidate>
            <OtpBoxes
              ref={inputRef}
              value={code}
              onChange={handleChange}
              error={!!error}
              disabled={verifying || leaving}
              label="6-digit confirmation code"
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

          <p className="relative mt-4 text-center text-xs text-white/50">
            <button
              type="button"
              onClick={() => void sendCode()}
              disabled={cooldown > 0 || sending}
              className="font-medium text-[hsl(205_80%_72%)] hover:underline disabled:cursor-not-allowed disabled:text-white/40 disabled:no-underline"
            >
              {sending ? "Sending…" : cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
            </button>
            <span className="mx-2 text-white/25">·</span>
            <button
              type="button"
              onClick={startEdit}
              disabled={verifying || leaving || changing}
              className="font-medium text-[hsl(205_80%_72%)] hover:underline"
            >
              Wrong email? Change it
            </button>
          </p>

          {/* Slides up from the bottom; slides back down when closed */}
          <Sheet open={editing} onOpenChange={(o) => !changing && setEditing(o)}>
            <SheetContent
              side="bottom"
              className="mx-auto w-full max-w-[26rem] rounded-t-3xl border-white/10 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 text-white data-[state=closed]:duration-300 data-[state=open]:duration-300"
              style={{ backgroundColor: "rgb(23,35,63)" }}
            >
              <SheetHeader className="text-left">
                <SheetTitle className="text-lg font-bold text-white">Change your email</SheetTitle>
                <SheetDescription className="text-sm text-white/60">
                  Enter the correct address and we'll send a new code to it.
                </SheetDescription>
              </SheetHeader>
              <form onSubmit={saveEmail} className="mt-4 space-y-3" noValidate>
                <label htmlFor="new-email" className="block text-xs font-medium text-white/70">
                  Correct email address
                </label>
                <input
                  id="new-email"
                  type="email"
                  autoFocus
                  autoComplete="email"
                  value={newEmail}
                  onChange={(e) => {
                    setNewEmail(e.target.value);
                    setChangeError("");
                  }}
                  disabled={changing}
                  placeholder="name@example.com"
                  className="h-12 w-full rounded-xl border border-white/15 bg-white/5 px-3 text-base text-white placeholder:text-white/30 focus:border-[hsl(205_80%_72%)] focus:outline-none"
                />
                {changeError && (
                  <p role="alert" className="text-xs text-red-300">
                    {changeError}
                  </p>
                )}
                <Button
                  type="submit"
                  disabled={changing || !newEmail.trim()}
                  className="h-12 w-full rounded-xl bg-gradient-to-b from-[hsl(212_72%_55%)] to-[hsl(212_72%_46%)] text-base font-semibold text-white disabled:opacity-50"
                >
                  {changing ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                    </span>
                  ) : (
                    "Save and send code"
                  )}
                </Button>
              </form>
            </SheetContent>
          </Sheet>
        </div>

      </div>
    </div>
  );
};

export default VerifyEmail;
