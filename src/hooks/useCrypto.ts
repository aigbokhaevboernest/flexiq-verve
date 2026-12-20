import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

export type CryptoAsset = { symbol: string; name: string; network: string; decimals: number; price_usd: number; enabled: boolean; sort: number; default_address?: string | null };
export type CryptoWallet = { id: string; symbol: string; balance: number; deposit_address: string | null };

/** Amounts keep up to 8 decimals, trimmed (0.00120000 -> 0.0012). */
export const fmtCrypto = (n: number, symbol: string, maxDecimals = 8) => {
  const v = Number(n) || 0;
  return `${v.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: maxDecimals })} ${symbol}`;
};
export const fmtUsd = (n: number) => (Number(n) || 0).toLocaleString(undefined, { style: "currency", currency: "USD" });

let lastPriceSync = 0;
/** Ask the server to refresh live prices (it skips coins updated in the last minute). Never blocks or fails the page. */
const syncPrices = async () => {
  if (Date.now() - lastPriceSync < 60_000) return;
  lastPriceSync = Date.now();
  try {
    await supabase.functions.invoke("crypto-prices");
  } catch {
    /* keep the last stored price */
  }
};

export function useCryptoHoldings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["crypto-holdings", user?.id],
    enabled: !!user,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      await syncPrices();
      const [a, w] = await Promise.all([
        (supabase as any).from("crypto_assets").select("*").eq("enabled", true).order("sort"),
        (supabase as any).from("crypto_wallets").select("id,symbol,balance,deposit_address").eq("user_id", user!.id),
      ]);
      const assets = ((a.data || []) as any[]).map((x) => ({ ...x, price_usd: Number(x.price_usd) || 0 })) as CryptoAsset[];
      const wallets = ((w.data || []) as any[]).map((x) => ({ ...x, balance: Number(x.balance) || 0 })) as CryptoWallet[];
      const rows = assets.map((asset) => {
        const wallet = wallets.find((x) => x.symbol === asset.symbol);
        const balance = wallet?.balance ?? 0;
        return { asset, wallet, balance, usd: balance * asset.price_usd };
      });
      return { rows, totalUsd: rows.reduce((s, r) => s + r.usd, 0) };
    },
  });
}
