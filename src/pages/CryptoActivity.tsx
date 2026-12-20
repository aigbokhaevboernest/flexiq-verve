import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Receipt } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CoinLogo } from "@/components/CoinLogo";
import { fmtCrypto } from "@/hooks/useCrypto";

const day = (d: string) => new Date(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** Every crypto movement across all coins: sends, receives, swaps, buys, sells and admin credits. */
const CryptoActivity = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [coin, setCoin] = useState("ALL");
  const [dir, setDir] = useState<"all" | "in" | "out">("all");
  const [sel, setSel] = useState<any | null>(null);

  const { data: txs = [], isLoading } = useQuery<any[]>({
    queryKey: ["crypto-tx", user?.id, "all"],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("crypto_transactions").select("*")
        .eq("user_id", user!.id).order("created_at", { ascending: false });
      return data || [];
    },
  });

  const coins = useMemo(() => ["ALL", ...Array.from(new Set(txs.map((t) => t.symbol as string)))], [txs]);
  const shown = txs.filter((t) => (coin === "ALL" || t.symbol === coin) && (dir === "all" || (dir === "in") === (t.type === "credit")));

  const groups = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const t of shown) {
      const k = day(t.created_at);
      m.set(k, [...(m.get(k) || []), t]);
    }
    return [...m.entries()];
  }, [shown]);

  const chip = (active: boolean) =>
    `shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/70"}`;

  return (
    <div className="mx-auto w-full max-w-md space-y-4 pb-28 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <button type="button" onClick={() => navigate("/dashboard/crypto")} className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
      <div className="flex items-end justify-between px-1">
        <h1 className="text-xl font-bold">Crypto activity</h1>
        <span className="text-xs text-muted-foreground">{shown.length} of {txs.length}</span>
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {coins.map((c) => <button key={c} type="button" onClick={() => setCoin(c)} className={chip(coin === c)}>{c === "ALL" ? "All coins" : c}</button>)}
      </div>
      <div className="flex gap-2">
        {([["all", "All"], ["in", "Money in"], ["out", "Money out"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setDir(k)} className={chip(dir === k)}>{l}</button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full rounded-2xl" />)}</div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl bg-card py-12 text-muted-foreground shadow-elev">
          <Receipt className="h-7 w-7" /><p className="text-sm">No crypto activity yet</p>
        </div>
      ) : (
        groups.map(([label, list]) => (
          <section key={label} className="rounded-3xl bg-card p-3 shadow-elev">
            <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
            <ul className="divide-y divide-border/60">
              {list.map((t) => {
                const credit = t.type === "credit";
                return (
                  <li key={t.id}>
                    <button type="button" onClick={() => setSel(t)} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left hover:bg-muted/50">
                      <span className="relative">
                        <CoinLogo symbol={t.symbol} className="h-10 w-10" />
                        <span className={`absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full ring-2 ring-card ${credit ? "bg-success text-white" : "bg-destructive text-white"}`}>
                          {credit ? <ArrowDownLeft className="h-2.5 w-2.5" /> : <ArrowUpRight className="h-2.5 w-2.5" />}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{t.description || (credit ? "Credit" : "Debit")}</span>
                        <span className="block text-xs text-muted-foreground">{new Date(t.created_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })} · {t.symbol}</span>
                      </span>
                      <span className={`shrink-0 text-sm font-semibold tabular-nums ${credit ? "text-success" : ""}`}>{credit ? "+" : "-"}{fmtCrypto(Number(t.amount), t.symbol)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      <Dialog open={!!sel} onOpenChange={(o) => !o && setSel(null)}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogTitle>{sel?.description || (sel?.type === "credit" ? "Credit" : "Debit")}</DialogTitle>
          <DialogDescription className="sr-only">Crypto transaction details</DialogDescription>
          {sel && (
            <div className="space-y-3 text-sm">
              <div className="flex flex-col items-center gap-1 py-2">
                <CoinLogo symbol={sel.symbol} className="h-12 w-12" />
                <p className="text-2xl font-bold tabular-nums">{sel.type === "credit" ? "+" : "-"}{fmtCrypto(Number(sel.amount), sel.symbol)}</p>
              </div>
              {[
                ["Type", sel.type === "credit" ? "Money in" : "Money out"],
                ["Status", String(sel.status || "completed").replace(/^./, (c: string) => c.toUpperCase())],
                ["Date", new Date(sel.created_at).toLocaleString()],
                ["Reference", sel.reference || "-"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4"><span className="text-muted-foreground">{k}</span><span className="break-all text-right font-medium">{v}</span></div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CryptoActivity;
