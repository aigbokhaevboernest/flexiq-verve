import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Receipt } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney } from "@/hooks/useAccount";
import { Skeleton } from "@/components/ui/skeleton";
import { txDirection } from "@/lib/txStats";
import { TX_STATUS, txStatusKey } from "@/lib/txStatus";
import { TransactionDetailsDialog } from "@/components/TransactionDetailsDialog";

/** Every transaction made in one wallet's currency: deposits, sends, withdrawals, conversions, fees. */
export const WalletActivity = ({ currency, showAll: alwaysAll = false }: { currency: string; showAll?: boolean }) => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<any | null>(null);
  const [expanded, setExpanded] = useState(false);
  const showAll = alwaysAll || expanded;

  const { data: rows = [], isLoading } = useQuery<any[]>({
    queryKey: ["wallet-activity", user?.id, currency],
    enabled: !!user && !!currency,
    queryFn: async () => {
      const { data } = await supabase
        .from("transactions")
        .select("*")
        .eq("user_id", user!.id)
        .eq("currency", currency)
        .order("created_at", { ascending: false });
      return data || [];
    },
  });

  // New activity appears without a refresh
  useEffect(() => {
    if (!user) return;
    const ch = supabase
      .channel(`wallet-activity-${currency}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transactions", filter: `user_id=eq.${user.id}` },
        () => qc.invalidateQueries({ queryKey: ["wallet-activity", user.id, currency] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [user, currency, qc]);

  const shown = showAll ? rows : rows.slice(0, 8);

  return (
    <section className="rounded-3xl bg-card p-4 shadow-elev">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-base font-semibold">{alwaysAll ? "All transactions" : "Activity"}</h2>
        <span className="text-xs text-muted-foreground">{rows.length} total</span>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-2xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-muted-foreground">
          <Receipt className="h-7 w-7" />
          <p className="text-sm">No <span translate="no" className="notranslate">{currency}</span> activity yet</p>
        </div>
      ) : (
        <ul className="divide-y divide-border/60">
          {shown.map((t) => {
            const inflow = txDirection(t) === "in";
            const st = TX_STATUS[txStatusKey(t)];
            const title = t.description || t.recipient_name || t.reference || (inflow ? "Money in" : "Money out");
            return (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setSelected(t)}
                  className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-muted/50"
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                      inflow ? "bg-success/15 text-success" : "bg-destructive/10 text-destructive"
                    }`}
                  >
                    {inflow ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {new Date(t.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                      {" · "}
                      <span className={st.text}>{st.label}</span>
                    </span>
                  </span>
                  <span className={`shrink-0 text-sm font-semibold ${inflow ? "text-success" : ""}`}>
                    {inflow ? "+" : "-"}
                    <span translate="no" className="notranslate">{formatMoney(Math.abs(Number(t.amount) || 0), currency)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!alwaysAll && rows.length > 8 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 w-full rounded-xl py-2 text-sm font-semibold text-primary hover:bg-muted"
        >
          {showAll ? "Show less" : `View all ${rows.length}`}
        </button>
      )}

      <TransactionDetailsDialog
        tx={selected}
        open={!!selected}
        onOpenChange={(o) => !o && setSelected(null)}
        fallbackCurrency={currency}
      />
    </section>
  );
};

export default WalletActivity;
