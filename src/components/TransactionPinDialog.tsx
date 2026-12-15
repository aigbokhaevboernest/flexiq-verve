import { useEffect, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ForgotPinModal, Modal, OtpField } from "@/components/PinModals";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { clearTxFails, readTxFails, registerTxFail, verifyTransactionPin } from "@/lib/transactionPin";

// Controlled dialog, same pattern as ConfirmTransferDialog / CodeGate:
//   <TransactionPinDialog open={pinOpen} onOpenChange={setPinOpen} onVerified={startTransfer} details={[...]} />
// Shows what is being approved, asks for the transaction PIN (login PIN unless a separate one is set),
// calls onVerified() once when it's correct.
export const TransactionPinDialog = ({
  open,
  onOpenChange,
  onVerified,
  title = "Confirm with your transaction PIN",
  details = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVerified: () => void;
  title?: string;
  details?: { label: string; value: string }[];
}) => {
  const { user } = useAuth();
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [lockUntil, setLockUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [forgot, setForgot] = useState<{ email: string; name: string } | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    setValue(""); setErr(""); setBusy(false);
    setNow(Date.now());
    setLockUntil(readTxFails(user.id).lockUntil);
  }, [open, user]);

  useEffect(() => {
    if (lockUntil <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [lockUntil]);
  const lockLeft = Math.max(0, Math.ceil((lockUntil - now) / 1000));

  const check = async (pin: string) => {
    if (!user) return;
    setBusy(true);
    const r = await verifyTransactionPin(user.id, pin);
    setBusy(false);

    if (r === "ok") {
      clearTxFails(user.id);
      onOpenChange(false);
      onVerified();
      return;
    }
    if (r === "none") {
      toast({ title: "Set a PIN first", description: "Create one in Settings → Account security." });
      onOpenChange(false);
      return;
    }
    if (r === "error") {
      setErr("Couldn't check your PIN. Try again.");
    } else {
      const f = registerTxFail(user.id);
      setNow(Date.now());
      setLockUntil(f.lockUntil);
      setErr(f.lockUntil > Date.now() ? "Too many attempts." : `Wrong PIN. ${f.remaining} ${f.remaining === 1 ? "try" : "tries"} left.`);
    }
    window.setTimeout(() => setValue(""), 450);
  };

  useEffect(() => {
    if (open && value.length === 4 && !busy && lockLeft === 0) void check(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const openForgot = async () => {
    if (!user) return;
    const { data } = await (supabase as any).from("profiles").select("first_name,email").eq("id", user.id).maybeSingle();
    onOpenChange(false);
    setForgot({ email: data?.email || user.email || "", name: data?.first_name || "" });
  };

  return (
    <>
      <Modal open={open} onClose={() => !busy && onOpenChange(false)}>
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ShieldCheck className="h-5 w-5" /></span>
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold leading-tight">{title}</h2>
            <p className="text-sm text-muted-foreground">Check the details, then enter your PIN.</p>
          </div>
        </div>

        {details.length > 0 && (
          <dl className="mt-5 divide-y divide-border/60 overflow-hidden rounded-2xl bg-muted">
            {details.map((d) => (
              <div key={d.label} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
                <dt className="text-muted-foreground">{d.label}</dt>
                <dd className="min-w-0 truncate text-right font-semibold">{d.value || "—"}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-6">
          <OtpField
            key={String(open)}
            label="Transaction PIN"
            length={4}
            secure
            error={!!err}
            disabled={busy || lockLeft > 0}
            value={value}
            onChange={(v) => { setErr(""); setValue(v); }}
          />
        </div>
        <p role="alert" className="mt-3 min-h-[18px] text-center text-xs font-medium text-red-500">
          {lockLeft > 0 ? `Locked. Try again in ${lockLeft}s.` : err}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="ghost" disabled={busy} onClick={() => void openForgot()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Forgot PIN?"}
          </Button>
        </div>
      </Modal>

      {user && forgot && (
        <ForgotPinModal
          open
          kind="transaction"
          onClose={() => setForgot(null)}
          userId={user.id}
          email={forgot.email}
          firstName={forgot.name}
          onDone={() => toast({ title: "Transaction PIN reset", description: "Start your transfer again." })}
        />
      )}
    </>
  );
};
