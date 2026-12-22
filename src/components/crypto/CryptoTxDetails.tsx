import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CoinLogo } from "@/components/CoinLogo";
import { fmtCrypto } from "@/hooks/useCrypto";

/** Full details of one crypto transaction. */
export const CryptoTxDetails = ({ tx, onClose }: { tx: any | null; onClose: () => void }) => (
  <Dialog open={!!tx} onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="max-w-sm rounded-3xl">
      <DialogTitle>{tx?.description || (tx?.type === "credit" ? "Credit" : "Debit")}</DialogTitle>
      <DialogDescription className="sr-only">Crypto transaction details</DialogDescription>
      {tx && (
        <div className="space-y-3 text-sm">
          <div className="flex flex-col items-center gap-1 py-2">
            <CoinLogo symbol={tx.symbol} className="h-12 w-12" />
            <p className="text-2xl font-bold tabular-nums">{tx.type === "credit" ? "+" : "-"}<span translate="no" className="notranslate">{fmtCrypto(Number(tx.amount), tx.symbol)}</span></p>
          </div>
          {[
            ["Type", tx.type === "credit" ? "Money in" : "Money out"],
            ["Coin", tx.symbol],
            ["Status", String(tx.status || "completed").replace(/^./, (c: string) => c.toUpperCase())],
            ["Date", new Date(tx.created_at).toLocaleString()],
            ["Reference", tx.reference || "-"],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4"><span className="text-muted-foreground">{k}</span><span className="break-all text-right font-medium">{v}</span></div>
          ))}
        </div>
      )}
    </DialogContent>
  </Dialog>
);
