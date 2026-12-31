import { useEffect, useState } from "react";
import { Loader2, Send, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useAccount, formatMoney } from "@/hooks/useAccount";
import { toast } from "@/hooks/use-toast";
import { sendEmail } from "@/lib/sendEmail";
import { blockIfOffline } from "@/lib/offline";

const sb = supabase as any;

// Ask another Flexiq Verve customer for money. They get a notification and decide whether to pay.
export const NewRequestForm = ({ onSent }: { onSent: () => void }) => {
  const { data } = useAccount();
  const account = data as any;
  const currency = String(account?.currency || "USD");
  const [acc, setAcc] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [who, setWho] = useState<{ name: string; currency?: string | null } | "none" | "checking" | null>(null);
  const [busy, setBusy] = useState(false);

  // Show who owns the account as soon as the 10 digits are in
  useEffect(() => {
    if (!/^\d{10}$/.test(acc)) { setWho(null); return; }
    let live = true;
    setWho("checking");
    (async () => {
      const { data: r } = await sb.rpc("resolve_flexiq_user", { p_account_number: acc, p_email: null });
      if (!live) return;
      const row = Array.isArray(r) ? r[0] : r;
      setWho(row ? { name: `${row.first_name || ""} ${row.last_name || ""}`.trim() || "Flexiq Verve customer", currency: row.currency } : "none");
    })();
    return () => { live = false; };
  }, [acc]);

  const value = Number(amount);
  const amountOk = /^\d{1,9}(\.\d{1,2})?$/.test(amount) && value > 0;
  const whoOk = !!who && who !== "none" && who !== "checking";
  const theirCurrency = whoOk ? String((who as any).currency || currency) : currency;
  const converts = whoOk && theirCurrency !== currency;
  const canSend = amountOk && whoOk && !busy;

  const send = async () => {
    if (!canSend || blockIfOffline()) return;
    setBusy(true);
    const { data: res, error } = await sb.rpc("create_payment_request", {
      p_account_number: acc,
      p_amount: value,
      p_note: note.trim() || null,
    });
    setBusy(false);
    if (error) {
      return toast({ title: "Couldn't send the request", description: error.message, variant: "destructive" });
    }
    const r: any = Array.isArray(res) ? res[0] : res;
    toast({ title: "Request sent", description: `${r?.payer_name || "They"} will see it in Request money.` });
    // Email in the background; the request is already saved
    if (r?.payer_email) {
      void sendEmail({
        email: r.payer_email,
        first_name: String(r.payer_name || "").split(" ")[0] || "",
        subject: "Payment request — Flexiq Verve",
        message: `${r.requester_name} is requesting ${formatMoney(value, currency)} from you${note.trim() ? ` for "${note.trim()}"` : ""}.

Sign in to Flexiq Verve and open Request money to pay or decline. The request stays open for 7 days. You are only charged if you accept and enter your PIN.

Kind Regards,
Flexiq Verve Support Team`,
      }).catch(() => {});
    }
    setAcc(""); setAmount(""); setNote(""); setWho(null);
    onSent();
  };

  return (
    <Card className="space-y-4 rounded-3xl p-5">
      <p className="text-sm text-muted-foreground">
        Ask another Flexiq Verve customer for money. They see your request and choose whether to pay.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="rq-acc">Their account number</Label>
        <Input id="rq-acc" inputMode="numeric" maxLength={10} placeholder="10 digits" value={acc}
          onChange={(e) => setAcc(e.target.value.replace(/\D/g, "").slice(0, 10))} />
        {who === "checking" && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking…</p>}
        {who === "none" && <p className="text-xs text-destructive">We couldn't find that account.</p>}
        {whoOk && (
          <p translate="no" className="notranslate flex items-center gap-1.5 text-xs font-medium text-green-600">
            <UserCheck className="h-3.5 w-3.5" /> {(who as any).name}
          </p>
        )}
        {converts && (
          <p className="text-xs text-muted-foreground">
            Their account is in {theirCurrency}. You request in {currency}; they pay the {theirCurrency} equivalent, converted when they accept.
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="rq-amount">Amount ({currency})</Label>
        <Input id="rq-amount" inputMode="decimal" placeholder="0.00" value={amount}
          onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="rq-note">Note (optional)</Label>
        <Input id="rq-note" maxLength={80} placeholder="What is it for?" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <Button className="w-full gap-2 rounded-xl bg-gradient-primary" disabled={!canSend} onClick={send}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        Send request{amountOk ? ` of ${formatMoney(value, currency)}` : ""}
      </Button>
    </Card>
  );
};
