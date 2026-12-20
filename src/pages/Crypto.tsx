import { useNavigate } from "react-router-dom";
import { ChevronRight, Coins, History } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtCrypto, fmtUsd, useCryptoHoldings } from "@/hooks/useCrypto";
import { useAccount } from "@/hooks/useAccount";

import { CoinLogo } from "@/components/CoinLogo";
import { CryptoActions } from "@/components/crypto/CryptoActions";

export const CoinBadge = ({ symbol, className = "h-11 w-11" }: { symbol: string; className?: string }) => (
  <CoinLogo symbol={symbol} className={className} />
);

const Crypto = () => {
  const navigate = useNavigate();
  const { data, isLoading } = useCryptoHoldings();
  const { data: account } = useAccount();
  const cur: string = account?.currency || "USD";
  const fiat = (() => {
    try { return (Number(account?.balance) || 0).toLocaleString(undefined, { style: "currency", currency: cur }); }
    catch { return `${(Number(account?.balance) || 0).toFixed(2)} ${cur}`; }
  })();

  return (
    <div className="mx-auto w-full max-w-md space-y-5 pb-28 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <div className="rounded-3xl bg-card p-6 text-center shadow-elev">
        <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Crypto balance</p>
        {isLoading ? <Skeleton className="mx-auto mt-3 h-10 w-48" /> : <p className="mt-2 text-4xl font-bold">{fmtUsd(data?.totalUsd ?? 0)}</p>}
        <p className="mt-1 text-sm text-muted-foreground">Estimated value in USD</p>
        <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl bg-muted/60 px-4 py-3 text-left">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Fiat balance</p>
            <p className="truncate text-lg font-bold tabular-nums">{fiat}</p>
          </div>
          <p className="max-w-[140px] text-right text-[11px] leading-snug text-muted-foreground">Sales land here. Use it to buy crypto.</p>
        </div>
      </div>

      {!isLoading && data && data.rows.length > 0 && <CryptoActions rows={data.rows} />}

      <button
        type="button"
        onClick={() => navigate("/dashboard/crypto/activity")}
        className="flex w-full items-center gap-3 rounded-2xl bg-card p-4 text-left shadow-elev transition-transform active:scale-[0.99] hover:bg-muted/50"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><History className="h-5 w-5" /></span>
        <span className="flex-1">
          <span className="block text-sm font-semibold">Activity</span>
          <span className="block text-xs text-muted-foreground">All sends, receives, swaps, buys and sells</span>
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </button>

      <div className="rounded-3xl bg-card p-2 shadow-elev">
        {isLoading ? (
          <div className="space-y-2 p-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-2xl" />)}</div>
        ) : !data || data.rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
            <Coins className="h-7 w-7" />
            <p className="text-sm">No crypto assets available yet</p>
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {data.rows.map(({ asset, balance, usd }) => (
              <li key={asset.symbol}>
                <button
                  type="button"
                  onClick={() => navigate(`/dashboard/crypto/${asset.symbol}`)}
                  className="flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors hover:bg-muted/50 active:scale-[0.99]"
                >
                  <CoinBadge symbol={asset.symbol} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{asset.name}</span>
                    <span className="block text-xs text-muted-foreground">{asset.symbol} · {asset.network}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-semibold tabular-nums">{fmtCrypto(balance, asset.symbol)}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">{fmtUsd(usd)}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default Crypto;
