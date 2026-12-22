import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Copy, Check, Receipt, TriangleAlert } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtCrypto, fmtUsd, useCryptoHoldings } from "@/hooks/useCrypto";
import { CoinBadge } from "@/pages/Crypto";
import { CryptoActions } from "@/components/crypto/CryptoActions";
import { CryptoTxDetails } from "@/components/crypto/CryptoTxDetails";

const CryptoDetail = () => {
  const { symbol: param } = useParams<{ symbol: string }>();
  const symbol = (param || "").toUpperCase();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data, isLoading } = useCryptoHoldings();
  const [copied, setCopied] = useState(false);
  const [selTx, setSelTx] = useState<any | null>(null);

  const row = data?.rows.find((r) => r.asset.symbol === symbol);
  const address = row?.wallet?.deposit_address || row?.asset.default_address || "";

  const { data: txs = [], isLoading: txLoading } = useQuery<any[]>({
    queryKey: ["crypto-tx", user?.id, symbol],
    enabled: !!user && !!symbol,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("crypto_transactions").select("*")
        .eq("user_id", user!.id).eq("symbol", symbol)
        .order("created_at", { ascending: false });
      return data || [];
    },
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy the address");
    }
  };

  return (
    <div className="mx-auto w-full max-w-md space-y-5 pb-28 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <button type="button" onClick={() => navigate("/dashboard/crypto")} className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

      {isLoading ? (
        <Skeleton className="h-44 w-full rounded-3xl" />
      ) : !row ? (
        <div className="rounded-3xl bg-card p-8 text-center text-sm text-muted-foreground shadow-elev">This asset isn't available.</div>
      ) : (
        <>
          <div className="rounded-3xl bg-card p-6 text-center shadow-elev">
            <CoinBadge symbol={symbol} className="mx-auto h-16 w-16" />
            <p className="mt-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">{row.asset.name} · {row.asset.network}</p>
            <p translate="no" className="mt-2 text-4xl font-bold tabular-nums">{fmtCrypto(row.balance, symbol)}</p>
            <p className="mt-1 text-sm text-muted-foreground">≈ <span translate="no" className="notranslate">{fmtUsd(row.usd)}</span></p>
          </div>

          <CryptoActions rows={data!.rows} locked={symbol} />

          <div className="rounded-3xl bg-card p-5 shadow-elev">
            <h2 className="text-base font-semibold">Receive <span translate="no" className="notranslate">{symbol}</span></h2>
            {address ? (
              <div className="mt-3 flex flex-col items-center gap-3">
                <div className="rounded-2xl bg-white p-3"><QRCodeSVG value={address} size={160} /></div>
                <p className="break-all text-center text-xs font-mono text-muted-foreground">{address}</p>
                <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-xl border border-border px-4 py-2 text-sm font-semibold hover:bg-muted">
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} <span>{copied ? "Copied" : "Copy address"}</span>
                </button>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Your <span translate="no" className="notranslate">{symbol}</span> deposit address isn't ready yet. Please contact support to get one.</p>
            )}
            <div className="mt-4 flex gap-2 rounded-xl bg-warning/10 p-3 text-xs text-warning">
              <TriangleAlert className="h-4 w-4 shrink-0" />
              <p>Only send <span translate="no" className="notranslate">{symbol}</span> on the {row.asset.network} network to this address. Funds sent on another network can be lost.</p>
            </div>
          </div>

          <div className="rounded-3xl bg-card p-4 shadow-elev">
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-base font-semibold">Activity</h2>
              <span className="text-xs text-muted-foreground">{txs.length} total</span>
            </div>
            {txLoading ? (
              <Skeleton className="h-14 w-full rounded-2xl" />
            ) : txs.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-8 text-muted-foreground"><Receipt className="h-7 w-7" /><p className="text-sm">No <span translate="no" className="notranslate">{symbol}</span> activity yet</p></div>
            ) : (
              <ul className="divide-y divide-border/60">
                {txs.map((t) => {
                  const credit = t.type === "credit";
                  return (
                    <li key={t.id}>
                    <div className="flex w-full items-center gap-3 py-3">
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${credit ? "bg-success/15 text-success" : "bg-destructive/10 text-destructive"}`}>
                        {credit ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{t.description || (credit ? "Credit" : "Debit")}</span>
                        <span className="block text-xs text-muted-foreground">{new Date(t.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                      </span>
                      <span className={`shrink-0 text-sm font-semibold tabular-nums ${credit ? "text-success" : ""}`}>{credit ? "+" : "-"}<span translate="no" className="notranslate">{fmtCrypto(Number(t.amount), symbol)}</span></span>
                    <button type="button" onClick={() => setSelTx(t)} className="shrink-0 rounded-full border border-border px-3 py-1 text-xs font-semibold text-primary transition-colors hover:bg-muted active:scale-95">View</button>
                    </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
      <CryptoTxDetails tx={selTx} onClose={() => setSelTx(null)} />
    </div>
  );
};

export default CryptoDetail;
