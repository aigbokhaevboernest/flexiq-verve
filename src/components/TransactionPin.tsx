import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ForgotPinModal, Modal, OtpField } from "@/components/PinModals";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

const sb = supabase as any;
const GRACE_MS = 2 * 60 * 1000; // after a correct PIN, the next gate within 2 minutes is skipped
const MAX_TRIES = 5;
const LOCK_MS = 30_000;

export type PinRequest = {
  title?: string;                              // e.g. "Send money"
  details?: { label: string; value: string }[]; // what the person is approving (recipient, amount, fee...)
  force?: boolean;                              // ignore the 2-minute grace window (use for large amounts)
};

type Ctx = { requirePin: (r?: PinRequest) => Promise<boolean> };
const PinGateContext = createContext<Ctx>({
  requirePin: async () => {
    console.error("TransactionPinProvider is missing. Wrap the dashboard in it.");
    return false; // fail closed
  },
});
export const useTransactionPin = () => useContext(PinGateContext);

// Wrap your dashboard layout once: <TransactionPinProvider>…</TransactionPinProvider>
export const TransactionPinProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const [open, setOpen] = useState(false);
  const [req, setReq] = useState<PinRequest>({});
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const tries = useRef(0);
  const [forgot, setForgot] = useState<{ email: string; name: string } | null>(null);

  const graceKey = user ? `txPinAt:${user.id}` : "";

  const finish = useCallback((ok: boolean) => {
    setOpen(false);
    setValue("");
    setErr("");
    resolver.current?.(ok);
    resolver.current = null;
  }, []);

  const requirePin = useCallback(
    (r: PinRequest = {}) =>
      new Promise<boolean>((resolve) => {
        if (!user) return resolve(false);
        try {
          const last = Number(sessionStorage.getItem(graceKey)) || 0;
          if (!r.force && Date.now() - last < GRACE_MS) return resolve(true);
        } catch { /* ignore */ }
        resolver.current?.(false); // a previous unanswered gate is cancelled
        resolver.current = resolve;
        tries.current = 0;
        setReq(r); setValue(""); setErr(""); setOpen(true);
      }),
    [user, graceKey]
  );

  useEffect(() => {
    if (lockedUntil <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [lockedUntil]);
  const lockLeft = Math.max(0, Math.ceil((lockedUntil - now) / 1000));

  const verify = useCallback(async (pin: string) => {
    if (!user) return;
    setBusy(true);
    const { data, error } = await sb.from("profiles").select("pin").eq("id", user.id).maybeSingle();
    setBusy(false);
    if (error) { setErr("Couldn't check your PIN. Try again."); window.setTimeout(() => setValue(""), 400); return; }
    if (!data?.pin) { toast({ title: "Set a PIN first", description: "Create one in Settings → Account security." }); return finish(false); }
    if (String(data.pin) !== pin) {
      tries.current += 1;
      if (tries.current >= MAX_TRIES) {
        tries.current = 0;
        setNow(Date.now()); setLockedUntil(Date.now() + LOCK_MS);
        setErr("Too many attempts. Try again shortly.");
      } else {
        setErr(`Wrong PIN. ${MAX_TRIES - tries.current} ${MAX_TRIES - tries.current === 1 ? "try" : "tries"} left.`);
      }
      window.setTimeout(() => setValue(""), 400);
      return;
    }
    try { sessionStorage.setItem(graceKey, String(Date.now())); } catch { /* ignore */ }
    finish(true);
  }, [user, graceKey, finish]);

  useEffect(() => {
    if (open && value.length === 4 && !busy && lockLeft === 0) void verify(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const openForgot = async () => {
    if (!user) return;
    const { data } = await sb.from("profiles").select("first_name,email").eq("id", user.id).maybeSingle();
    finish(false);
    setForgot({ email: data?.email || user.email || "", name: data?.first_name || "" });
  };

  return (
    <PinGateContext.Provider value={{ requirePin }}>
      {children}

      <Modal open={open} onClose={() => !busy && finish(false)}>
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ShieldCheck className="h-5 w-5" /></span>
          <div>
            <h2 className="font-display text-xl font-bold">{req.title || "Confirm with your PIN"}</h2>
            <p className="text-sm text-muted-foreground">Check the details, then enter your PIN.</p>
          </div>
        </div>

        {req.details && req.details.length > 0 && (
          <dl className="mt-5 divide-y divide-border/60 overflow-hidden rounded-2xl bg-muted">
            {req.details.map((d) => (
              <div key={d.label} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
                <dt className="text-muted-foreground">{d.label}</dt>
                <dd className="min-w-0 truncate text-right font-semibold">{d.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-6">
          <OtpField key={String(open)} label="PIN" length={4} secure error={!!err} disabled={busy || lockLeft > 0} value={value} onChange={(v) => { setErr(""); setValue(v); }} />
        </div>
        <p role="alert" className="mt-3 min-h-[18px] text-center text-xs font-medium text-red-500">
          {lockLeft > 0 ? `Locked. Try again in ${lockLeft}s.` : err}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={busy} onClick={() => finish(false)}>Cancel</Button>
          <Button variant="ghost" disabled={busy} onClick={() => void openForgot()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Forgot PIN?"}
          </Button>
        </div>
      </Modal>

      {user && forgot && (
        <ForgotPinModal open onClose={() => setForgot(null)} userId={user.id} email={forgot.email} firstName={forgot.name} />
      )}
    </PinGateContext.Provider>
  );
};
