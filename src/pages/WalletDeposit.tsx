import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { PageSkeleton } from "@/components/PageSkeleton";
import DepositFlow, { DepositSubmit } from "@/components/DepositFlow";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { sendEmail } from "@/lib/sendEmail";

const SUPPORT_EMAIL = "support@flexiqverve.com";
const ADMIN_NOTIFY_EMAIL = SUPPORT_EMAIL;
// Any 3-letter ISO code is valid; ownership is checked against currency_wallets below.
const ISO_CODE = /^[A-Z]{3}$/;

const WalletDeposit = () => {
  const { currency: currencyParam } = useParams<{ currency: string }>();
  const walletCurrency = (currencyParam || "").toUpperCase();
  const { user } = useAuth();
  const navigate = useNavigate();
  // Whether the user actually owns this currency wallet. null = checking.
  const [hasWallet, setHasWallet] = useState<boolean | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    setHasWallet(null);
    (async () => {
      const wal = await (supabase as any)
        .from("currency_wallets")
        .select("id")
        .eq("user_id", user.id)
        .eq("currency", walletCurrency)
        .maybeSingle();
      if (cancelled) return;
      setHasWallet(!wal.error && !!wal.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, walletCurrency]);

  if (hasWallet === null) return <PageSkeleton />;
  if (!ISO_CODE.test(walletCurrency) || !hasWallet) {
    return (
      <Dialog open onOpenChange={() => navigate("/dashboard/wallets")}>
        <DialogContent className="font-sans sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Wallet not found</DialogTitle>
            <DialogDescription>You don't have a {walletCurrency || "this"} wallet yet. Add it first.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => navigate("/dashboard/wallets")}>Back to wallets</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }


  const handleSubmit = async ({ crypto, methodName: cryptoName, amount, proofUrl }: DepositSubmit) => {
    if (!user) return "Please sign in again.";
    const { error } = await (supabase as any).from("wallet_deposit_requests").insert({
      user_id: user.id,
      wallet_currency: walletCurrency,
      crypto,
      amount,
      proof_url: proofUrl,
      status: "pending",
    });
    if (error) return error.message as string;

    try {
      const { data: prof } = await (supabase as any)
        .from("profiles")
        .select("first_name,last_name,email")
        .eq("id", user.id)
        .maybeSingle();
      const fn = prof?.first_name || "";
      const ln = prof?.last_name || "";
      const em = prof?.email || user.email || "";
      if (em) {
        await sendEmail({
          email: em,
          first_name: fn,
          subject: `${walletCurrency} Wallet Deposit Submitted — Flexiq Verve`,
          message: `This is to inform you that your ${walletCurrency} wallet deposit request of ${walletCurrency} ${amount} via ${cryptoName} has been successfully submitted and is pending review.

You will receive a notification once your deposit has been confirmed.

For more information or complaints, please contact ${SUPPORT_EMAIL} or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`,
        });
      }
      // Admin notification (best-effort, never blocks the user flow)
      try {
        await sendEmail({
          email: ADMIN_NOTIFY_EMAIL,
          first_name: "Admin",
          subject: `New ${walletCurrency} Wallet Deposit Request — Flexiq Verve`,
          message: `${fn} ${ln} has submitted a ${walletCurrency} wallet deposit request of ${walletCurrency} ${amount} via ${cryptoName} and it is pending review.

Please verify if the deposit was actually received and log in to the admin dashboard to either approve or decline.`,
        });
      } catch {}
    } catch {}

    navigate("/dashboard/success", {
      state: {
        title: "Deposit submitted",
        message: "Upon confirmation of your payment, we will promptly process your service request.",
        details: [
          { label: "Wallet", value: walletCurrency },
          { label: "Crypto", value: cryptoName },
          { label: "Amount", value: `${walletCurrency} ${amount}` },
          { label: "Status", value: "Pending review" },
        ],
      },
    });
    return null;
  };

  return (
    <DepositFlow
      title={`Add funds · ${walletCurrency}`}
      currency={walletCurrency}
      fundTarget={`${walletCurrency} wallet`}
      onExit={() => navigate(`/dashboard/wallets/${walletCurrency}`)}
      onSubmit={handleSubmit}
    />
  );
};

export default WalletDeposit;
