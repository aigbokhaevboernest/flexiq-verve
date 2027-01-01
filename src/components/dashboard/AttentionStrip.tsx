import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, CreditCard, HandCoins, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useVerification } from "@/hooks/useAccount";

type Item = { key: string; icon: any; text: string; cta: string; to: string };

/**
 * One short line per thing that needs the customer's action (at most two), shown only when
 * there is something to do: payment requests waiting for them, a card waiting for activation,
 * or ID verification not finished. Renders nothing otherwise.
 */
export const AttentionStrip = () => {
  const { user } = useAuth();
  const { data: verification } = useVerification();

  const { data: counts } = useQuery({
    queryKey: ["attention", user?.id],
    enabled: !!user,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const db = supabase as any;
      const [req, cards] = await Promise.all([
        db.from("payment_requests").select("id", { count: "exact", head: true })
          .eq("payer_id", user!.id).eq("status", "pending"),
        db.from("cards").select("id", { count: "exact", head: true })
          .eq("user_id", user!.id).eq("status", "pending"),
      ]);
      return { requests: req.count ?? 0, cardsWaiting: cards.count ?? 0 };
    },
  });

  const items: Item[] = [];
  if (counts && counts.requests > 0) {
    items.push({
      key: "requests",
      icon: HandCoins,
      text: counts.requests === 1 ? "1 payment request is waiting for you" : `${counts.requests} payment requests are waiting for you`,
      cta: "Review",
      to: "/dashboard/request",
    });
  }
  if (counts && counts.cardsWaiting > 0) {
    items.push({
      key: "card",
      icon: CreditCard,
      text: "Your card is waiting for activation",
      cta: "View",
      to: "/dashboard/cards",
    });
  }
  // Only once we know the answer (undefined = still loading); rows in review or approved need nothing
  const vStatus = verification === undefined ? "loading" : (verification?.status ?? "not_started");
  if (vStatus === "not_started" || vStatus === "rejected") {
    items.push({
      key: "id",
      icon: ShieldCheck,
      text: vStatus === "rejected" ? "Your ID check needs another try" : "Verify your ID to raise your limits",
      cta: "Go",
      to: "/dashboard/verify",
    });
  }
  if (items.length === 0) return null;

  return (
    <div className="space-y-2" aria-label="Needs your attention">
      {items.slice(0, 2).map(({ key, icon: Icon, text, cta, to }) => (
        <Link
          key={key}
          to={to}
          className="flex items-center gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm transition-colors hover:bg-amber-500/15"
        >
          <Icon className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="min-w-0 flex-1 truncate font-medium">{text}</span>
          <span className="flex shrink-0 items-center gap-0.5 font-semibold text-amber-700">
            {cta}
            <ChevronRight className="h-4 w-4" />
          </span>
        </Link>
      ))}
    </div>
  );
};

export default AttentionStrip;
