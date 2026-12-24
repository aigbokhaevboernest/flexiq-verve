import { useEffect, useId, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney } from "@/hooks/useAccount";

export type InboxItem = {
  id: string;
  kind: "message" | "activity";
  title: string;
  body: string;
  at: string;
  direction?: "in" | "out";
  status?: string;
};

export const STATUS_COLOR: Record<string, string> = {
  pending: "#f59e0b",
  processing: "#f59e0b",
  completed: "#10b981",
  failed: "#ef4444",
};

// One normalizer for transactions AND wallet fund requests, so real
// status values (approved, success, awaiting_code, ...) map onto the
// four inbox statuses. Completed items are never forced to "pending".
const normalizeStatus = (s: string) => {
  const v = String(s || "").toLowerCase();
  if (["approved", "completed", "confirmed", "paid", "success", "successful", "paid_out"].includes(v)) return "completed";
  if (["declined", "rejected", "failed", "cancelled", "canceled"].includes(v)) return "failed";
  if (["processing", "in_review", "under_review"].includes(v)) return "processing";
  return "pending"; // pending, awaiting_code, unknown
};

const activityTitle = (type: string, t?: any) => {
  if (t?.metadata?.wallet_withdraw || type === "wallet_withdraw") return "Wallet withdrawal";
  if (type === "wallet_created") return "Currency wallet added";
  if (type === "wallet_deposit") return "Wallet fund request";
  if (type === "lock") return "Funds locked";
  if (type === "lock_payout") return "Locked funds matured";
  if (type === "lock_break") return "Lock broken early";
  if (type === "transfer_in") return "Money received";
  if (type === "transfer_out") return "Transfer sent";
  if (type === "wire_transfer") return "Wire transfer";
  if (type === "fx") return "FX transfer";
  if (type === "bill_payment") return "Bill payment";
  if (type === "refund") return "Refund received";
  if (type === "card_created") return "Virtual card created";
  if (type === "loan_disbursement") return "Loan disbursed";
  if (type === "deposit") return "Money added";
  if (type === "loan") return "Loan";
  if (type === "kyc" || type === "kyc_verification") return "Identity verification";
  if (type === "digital_payment") return "Digital payment";
  if (type === "wallet_deposit_request") return "Wallet fund request";
  return String(type || "Activity").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
};

// Messages, transactions and wallet fund requests, newest first. Shared by the
// Inbox page and the bell popup so both always show the same thing.
export const useInboxItems = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const channelId = useId();

  const { data: notes = [], isLoading: notesLoading } = useQuery({
    queryKey: ["inbox-notifications", user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("notifications")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(100);
      return data || [];
    },
  });

  const { data: txs = [], isLoading: txLoading } = useQuery({
    queryKey: ["inbox-transactions", user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("transactions")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(100);
      return data || [];
    },
  });

  // Wallet fund requests live in their own table, so load them here too
  const { data: deposits = [], isLoading: depLoading } = useQuery({
    queryKey: ["inbox-wallet-deposits", user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("wallet_deposit_requests")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(100);
      return data || [];
    },
  });

  // Live updates: new transfers, status changes and notifications appear without a refresh
  useEffect(() => {
    if (!user) return;
    const ch = supabase
      .channel(`inbox-live-${channelId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transactions", filter: `user_id=eq.${user.id}` },
        () => qc.invalidateQueries({ queryKey: ["inbox-transactions", user.id] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` },
        () => qc.invalidateQueries({ queryKey: ["inbox-notifications", user.id] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "wallet_deposit_requests", filter: `user_id=eq.${user.id}` },
        () => qc.invalidateQueries({ queryKey: ["inbox-wallet-deposits", user.id] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [user, qc, channelId]);

  const items = useMemo<InboxItem[]>(() => {
    const messages: InboxItem[] = notes.map((n: any) => ({
      id: `n-${n.id}`,
      kind: "message",
      title: n.title,
      body: n.body || "",
      at: n.created_at,
    }));
    const activity: InboxItem[] = txs.map((t: any) => {
      const amt = Number(t.amount);
      return {
        id: `t-${t.id}`,
        kind: "activity",
        title: activityTitle(t.type, t),
        body: `${formatMoney(Math.abs(amt), t.currency || "USD")}${t.description ? " · " + t.description : ""}`,
        at: t.created_at,
        direction: amt > 0 ? "in" : "out",
        status: normalizeStatus(t.status),
      };
    });
    const fundRequests: InboxItem[] = deposits.map((d: any) => ({
      id: `d-${d.id}`,
      kind: "activity",
      title: "Wallet fund request",
      body: `${formatMoney(Math.abs(Number(d.amount)), d.wallet_currency || "USD")}${d.crypto ? " · via " + d.crypto : ""}`,
      at: d.created_at,
      direction: "in",
      status: normalizeStatus(d.status),
    }));
    return [...messages, ...activity, ...fundRequests]
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [notes, txs, deposits]);

  const loading = notesLoading || txLoading || depLoading;

  return { items, loading };
};
