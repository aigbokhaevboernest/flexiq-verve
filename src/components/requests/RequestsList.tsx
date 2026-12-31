import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { TransactionPinDialog } from "@/components/TransactionPinDialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney } from "@/hooks/useAccount";
import { toast } from "@/hooks/use-toast";
import { blockIfOffline } from "@/lib/offline";

const sb = supabase as any;

export type PayReq = {
  id: string;
  direction: "incoming" | "outgoing";
  counterpart_name: string;
  amount: number;
  currency: string;
  note: string | null;
  status: "pending" | "paid" | "declined" | "cancelled" | "expired";
  pay_amount: number;
  pay_currency: string;
  created_at: string;
  expires_at: string;
};

export const requestsKey = (uid?: string) => ["payment-requests", uid];

export const useRequests = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery<PayReq[]>({
    queryKey: requestsKey(user?.id),
    enabled: !!user,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await sb.rpc("list_payment_requests");
      if (error) throw error;
      return (data ?? []) as PayReq[];
    },
  });
  // New requests and answers show up without a refresh (the database only sends rows this user may see)
  useEffect(() => {
    if (!user) return;
    // Two parts of the page use this hook, so each needs its own channel name
    const ch = supabase
      .channel(`payreq-${user.id}-${Math.random().toString(36).slice(2, 10)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "payment_requests" }, () => {
        qc.invalidateQueries({ queryKey: requestsKey(user.id) });
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user?.id, qc]);
  return q;
};

const PILL: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-600",
  paid: "bg-green-500/15 text-green-600",
  declined: "bg-red-500/15 text-red-600",
  cancelled: "bg-muted text-muted-foreground",
  expired: "bg-muted text-muted-foreground",
};

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));

export const RequestsList = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading, isError } = useRequests();
  const [paying, setPaying] = useState<PayReq | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refreshAll = () => {
    for (const k of ["profile", "account", "currency-wallets", "total-balance", "transactions", "recent-tx", "stats", "notifications"]) {
      qc.invalidateQueries({ queryKey: [k] });
    }
    qc.invalidateQueries({ queryKey: requestsKey(user?.id) });
  };

  const pay = async (pin: string) => {
    if (!paying || blockIfOffline()) return;
    const req = paying;
    setBusyId(req.id);
    const { data: res, error } = await sb.rpc("pay_payment_request", { p_request_id: req.id, p_pin: pin });
    setBusyId(null);
    refreshAll();
    if (error) return toast({ title: "Payment failed", description: error.message, variant: "destructive" });
    if (res?.ok) {
      const paidAmt = Number(res.paid_amount ?? req.amount);
      const paidCcy = String(res.paid_currency ?? req.currency);
      return toast({
        title: "Payment sent",
        description: paidCcy === req.currency
          ? `${formatMoney(paidAmt, paidCcy)} sent to ${req.counterpart_name}.`
          : `${formatMoney(paidAmt, paidCcy)} charged. ${req.counterpart_name} received ${formatMoney(Number(req.amount), req.currency)}.`,
      });
    }
    if (res?.reason === "locked") {
      const mins = Math.max(1, Math.ceil(Number(res.seconds || 900) / 60));
      return toast({ title: "Too many wrong PINs", description: `Try again in about ${mins} minute${mins === 1 ? "" : "s"}.`, variant: "destructive" });
    }
    toast({ title: "Wrong PIN", description: `${res?.remaining ?? 0} ${res?.remaining === 1 ? "try" : "tries"} left. Nothing was charged.`, variant: "destructive" });
  };

  const respond = async (req: PayReq, action: "decline" | "cancel") => {
    if (blockIfOffline()) return;
    setBusyId(req.id);
    const { error } = await sb.rpc("respond_payment_request", { p_request_id: req.id, p_action: action });
    setBusyId(null);
    refreshAll();
    if (error) return toast({ title: "Couldn't update the request", description: error.message, variant: "destructive" });
    toast({ title: action === "decline" ? "Request declined" : "Request cancelled" });
  };

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-24 w-full rounded-3xl" /><Skeleton className="h-24 w-full rounded-3xl" /></div>;
  if (isError) return <Card className="rounded-3xl p-6 text-center text-sm text-muted-foreground">Couldn't load your requests. Pull down to try again.</Card>;

  const list = data ?? [];
  const incoming = list.filter((r) => r.direction === "incoming" && r.status === "pending");
  const sentOpen = list.filter((r) => r.direction === "outgoing" && r.status === "pending");
  const history = list.filter((r) => r.status !== "pending");

  if (list.length === 0) {
    return <Card className="rounded-3xl p-8 text-center text-sm text-muted-foreground">No requests yet. Requests you send or receive show up here.</Card>;
  }

  const Row = ({ r, children }: { r: PayReq; children?: ReactNode }) => (
    <Card className="space-y-3 rounded-3xl p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${r.direction === "incoming" ? "bg-amber-500/10" : "bg-primary/10"}`}>
            {r.direction === "incoming" ? <ArrowUpRight className="h-4 w-4 text-amber-600" /> : <ArrowDownLeft className="h-4 w-4 text-primary" />}
          </div>
          <div className="min-w-0">
            <p translate="no" className="notranslate truncate text-sm font-semibold">
              {r.direction === "incoming" ? `${r.counterpart_name} is requesting` : `You requested from ${r.counterpart_name}`}
            </p>
            <p className="text-xs text-muted-foreground">
              {when(r.created_at)}{r.note ? ` · ${r.note}` : ""}
              {r.status === "pending" ? ` · ${daysLeft(r.expires_at)}d left` : ""}
            </p>
            {r.direction === "incoming" && r.status === "pending" && r.pay_currency !== r.currency && (
              <p translate="no" className="notranslate mt-0.5 text-xs font-medium text-primary">
                You pay about {formatMoney(Number(r.pay_amount), r.pay_currency)}
              </p>
            )}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p translate="no" className="notranslate font-display text-base font-bold">{formatMoney(Number(r.amount), r.currency)}</p>
          <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${PILL[r.status]}`}>{r.status}</span>
        </div>
      </div>
      {children}
    </Card>
  );

  return (
    <div className="space-y-6">
      {incoming.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Waiting for you</h2>
          {incoming.map((r) => (
            <Row key={r.id} r={r}>
              <div className="grid grid-cols-2 gap-3">
                <Button className="gap-2 rounded-xl bg-gradient-primary" disabled={busyId === r.id}
                  onClick={() => { setPaying(r); setPinOpen(true); }}>
                  {busyId === r.id && <Loader2 className="h-4 w-4 animate-spin" />} Pay
                </Button>
                <Button variant="outline" className="rounded-xl" disabled={busyId === r.id} onClick={() => respond(r, "decline")}>Decline</Button>
              </div>
            </Row>
          ))}
        </section>
      )}

      {sentOpen.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Waiting for them</h2>
          {sentOpen.map((r) => (
            <Row key={r.id} r={r}>
              <Button variant="outline" size="sm" className="rounded-xl" disabled={busyId === r.id} onClick={() => respond(r, "cancel")}>Cancel request</Button>
            </Row>
          ))}
        </section>
      )}

      {history.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">History</h2>
          {history.map((r) => <Row key={r.id} r={r} />)}
        </section>
      )}

      <TransactionPinDialog
        open={pinOpen}
        onOpenChange={setPinOpen}
        onVerified={(pin) => void pay(pin)}
        title="Enter your PIN to pay"
        amount={paying ? formatMoney(Number(paying.pay_amount ?? paying.amount), paying.pay_currency || paying.currency) : undefined}
        recipient={paying?.counterpart_name}
      />
    </div>
  );
};
