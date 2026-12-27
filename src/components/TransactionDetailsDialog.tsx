import { CheckCircle2, Clock, Ban, Download, Hourglass, XCircle } from "lucide-react";
import jsPDF from "jspdf";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { StatusTimeline } from "@/components/StatusTimeline";
import { formatMoney } from "@/hooks/useAccount";
import { txDirection } from "@/lib/txStats";
import { txLabel } from "@/lib/supportTx";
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
  const navigate = useNavigate();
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
      {/* Sized to fit a phone screen without scrolling; it can still scroll on very short screens */}
      <DialogContent className="max-h-[96dvh] max-w-md overflow-y-auto rounded-3xl p-0 sm:rounded-3xl">
        <div className="px-4 pb-4 pt-5 sm:px-6">
          <div className="flex flex-col items-center text-center">
            <div className={`flex h-12 w-12 items-center justify-center rounded-full ring-4 ${cfg.soft} ${cfg.ring}`}>
              <Icon className={`h-6 w-6 ${cfg.text}`} strokeWidth={2} />
            </div>

            <DialogTitle className="mt-2 font-display text-base font-bold">Transaction {cfg.label}</DialogTitle>
            <DialogDescription className="sr-only">{cfg.message}</DialogDescription>

            <p
              className={`break-words font-display text-2xl font-bold tracking-tight ${
                key === "cancelled" ? "text-muted-foreground line-through decoration-1" : positive ? "text-success" : ""
              }`}
            >
              {positive ? "+" : "−"}
              <span translate="no" className="notranslate">{formatMoney(amt, cur)}</span>
            </p>
          </div>

          <StatusTimeline
            status={key}
            times={{ submitted: tx.created_at, processing: tx.processing_at, completed: tx.completed_at, ended: tx.ended_at }}
          />

          <div className="mt-3 divide-y divide-border/60 rounded-2xl border border-border/60 bg-muted/30 px-3">
            {rows.filter((r) => r.label !== "Date").map((r) => (
              <div key={r.label} className="flex items-start justify-between gap-4 py-1.5 text-[13px] leading-5">
                <span className="shrink-0 text-muted-foreground">{r.label}</span>
                <span className="min-w-0 break-words text-right font-medium">{r.value}</span>
              </div>
            ))}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <Button className="h-10 rounded-xl bg-gradient-primary" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button variant="outline" className="h-10 gap-2 rounded-xl" onClick={downloadPdf}>
              <Download className="h-4 w-4" /> Download
            </Button>
          </div>
          <button
            type="button"
            className="mt-1 h-10 w-full text-center text-sm font-medium text-primary hover:underline"
            onClick={() => {
              onOpenChange(false);
              navigate("/dashboard/support", { state: { tx: { id: tx.id, label: txLabel(tx) } } });
            }}
          >
            Report a problem with this transaction
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default TransactionDetailsDialog;
