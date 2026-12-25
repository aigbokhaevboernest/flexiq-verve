import { CheckCircle2, Clock, Ban, Download, Hourglass, XCircle } from "lucide-react";
import jsPDF from "jspdf";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusTimeline } from "@/components/StatusTimeline";
import { formatMoney } from "@/hooks/useAccount";
import { txDirection } from "@/lib/txStats";
import { TX_STATUS, txStatusKey, type TxStatusKey } from "@/lib/txStatus";

const ICONS: Record<TxStatusKey, typeof Clock> = {
  completed: CheckCircle2,
  pending: Clock,
  processing: Hourglass,
  failed: XCircle,
  cancelled: Ban,
};

const typeLabel = (t: any) =>
  t.type === "transfer_in" ? "Credit" : t.type === "transfer_out" ? "Debit" : String(t.type || "").replace(/_/g, " ");

type Props = {
  tx: any | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fallbackCurrency?: string;
};

export const TransactionDetailsDialog = ({ tx, open, onOpenChange, fallbackCurrency = "USD" }: Props) => {
  if (!tx) return null;

  const key = txStatusKey(tx);
  const cfg = TX_STATUS[key];
  const Icon = ICONS[key];
  const cur = tx.currency || fallbackCurrency;
  const amt = Math.abs(Number(tx.amount) || 0);
  const positive = txDirection(tx) === "in";
  const ref = tx.reference || String(tx.id).slice(0, 12).toUpperCase();

  const rows: { label: string; value: string }[] = [
    { label: "Date", value: new Date(tx.created_at).toLocaleString() },
    { label: "Reference", value: ref },
    { label: "Type", value: typeLabel(tx) },
    tx.recipient_name ? { label: "Recipient", value: tx.recipient_name } : null,
    tx.recipient_bank ? { label: "Bank", value: tx.recipient_bank } : null,
    tx.recipient_account ? { label: "Account", value: tx.recipient_account } : null,
    tx.description ? { label: "Description", value: tx.description } : null,
    tx.converted_amount && tx.converted_currency
      ? { label: "Received", value: formatMoney(Number(tx.converted_amount), tx.converted_currency) }
      : null,
  ].filter(Boolean) as { label: string; value: string }[];

  const downloadPdf = () => {
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text("Flexiq Verve", 20, 20);
    doc.setFontSize(13);
    doc.text(`Transaction ${cfg.label}`, 20, 32);
    doc.setFontSize(10);
    doc.text(cfg.message, 20, 40);
    let y = 56;
    const all = [
      ...rows,
      { label: "Amount", value: `${positive ? "+" : "-"}${formatMoney(amt, cur)}` },
      { label: "Status", value: cfg.label },
    ];
    all.forEach((r) => {
      doc.setFont("helvetica", "bold");
      doc.text(`${r.label}:`, 20, y);
      doc.setFont("helvetica", "normal");
      const lines = doc.splitTextToSize(String(r.value), 120);
      doc.text(lines, 70, y);
      y += 8 * lines.length;
    });
    doc.save(`flexiq-receipt-${ref}.pdf`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto rounded-3xl p-0 sm:rounded-3xl">
        <div className="px-5 pb-5 pt-8 sm:px-6">
          <div className="flex flex-col items-center text-center">
            <div
              className={`relative flex h-20 w-20 items-center justify-center rounded-full ring-8 ${cfg.soft} ${cfg.ring}`}
            >
              {key === "processing" && (
                <span className={`absolute inset-0 animate-ping rounded-full opacity-30 ${cfg.soft}`} />
              )}
              <Icon className={`relative h-9 w-9 ${cfg.text}`} strokeWidth={2} />
            </div>

            <DialogTitle className="mt-5 font-display text-xl font-bold">Transaction {cfg.label}</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">{cfg.message}</DialogDescription>

            <p
              className={`mt-4 break-words font-display text-3xl font-bold tracking-tight ${
                key === "cancelled" ? "text-muted-foreground line-through decoration-1" : positive ? "text-success" : ""
              }`}
            >
              {positive ? "+" : "−"}
              <span translate="no" className="notranslate">{formatMoney(amt, cur)}</span>
            </p>
          </div>

          <StatusTimeline status={key} submittedAt={tx.created_at} />

          <div className="mt-6 divide-y divide-border/60 rounded-2xl border border-border/60 bg-muted/30 px-4">
            {rows.map((r) => (
              <div key={r.label} className="flex items-start justify-between gap-4 py-3 text-sm">
                <span className="shrink-0 text-muted-foreground">{r.label}</span>
                <span className="min-w-0 break-words text-right font-medium">{r.value}</span>
              </div>
            ))}
            <div className="flex items-center justify-between gap-4 py-3 text-sm">
              <span className="text-muted-foreground">Status</span>
              <Badge variant="outline" className={`font-medium ${cfg.badge}`}>
                {cfg.label}
              </Badge>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <Button className="rounded-xl bg-gradient-primary" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button variant="outline" className="gap-2 rounded-xl" onClick={downloadPdf}>
              <Download className="h-4 w-4" /> Download
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default TransactionDetailsDialog;
