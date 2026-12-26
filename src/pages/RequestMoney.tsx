import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageSkeleton } from "@/components/PageSkeleton";
import { useAccount, formatMoney } from "@/hooks/useAccount";
import { useToast } from "@/hooks/use-toast";
import { payLink } from "@/lib/payRequest";

const RequestMoney = () => {
  const { data, isLoading } = useAccount();
  const account = data as any;
  const { toast } = useToast();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  if (isLoading) return <PageSkeleton />;

  const number = String(account?.account_number || "");
  const currency = String(account?.currency || "USD");
  const value = Number(amount);
  const valid = /^\d{1,9}(\.\d{1,2})?$/.test(amount) && value > 0;
  const link = valid ? payLink({ to: number, amount, currency, note: note.trim() }) : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: "Link copied" });
    } catch {
      toast({ title: "Couldn't copy the link", variant: "destructive" });
    }
  };

  const share = async () => {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ title: "Flexiq Verve payment request", text: `Please pay me ${formatMoney(value, currency)}`, url: link });
    } catch {
      /* the person closed the share sheet */
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Request money</h1>
        <p className="mt-1 text-sm text-muted-foreground">Share a link or QR code with another Flexiq Verve customer.</p>
      </div>

      {!/^\d{10}$/.test(number) ? (
        <Card className="rounded-3xl p-6 text-center text-sm text-muted-foreground">
          Your account number isn't ready yet, so you can't request money.
        </Card>
      ) : (
        <>
          <Card className="space-y-4 rounded-3xl p-5">
            <div className="space-y-1.5">
              <Label htmlFor="req-amount">Amount ({currency})</Label>
              <Input id="req-amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="req-note">Note (optional)</Label>
              <Input id="req-note" maxLength={80} placeholder="What is it for?" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </Card>

          {valid ? (
            <Card className="flex flex-col items-center gap-4 rounded-3xl p-5">
              <div className="rounded-2xl bg-white p-3">
                <QRCodeSVG value={link} size={180} />
              </div>
              <p translate="no" className="notranslate font-display text-2xl font-bold">{formatMoney(value, currency)}</p>
              <div className="grid w-full grid-cols-2 gap-3">
                <Button className="gap-2 rounded-xl bg-gradient-primary" onClick={share}>
                  <Share2 className="h-4 w-4" /> Share
                </Button>
                <Button variant="outline" className="gap-2 rounded-xl" onClick={copy}>
                  <Copy className="h-4 w-4" /> Copy link
                </Button>
              </div>
            </Card>
          ) : (
            <p className="text-center text-sm text-muted-foreground">Enter an amount to get your link.</p>
          )}
        </>
      )}
    </div>
  );
};

export default RequestMoney;
