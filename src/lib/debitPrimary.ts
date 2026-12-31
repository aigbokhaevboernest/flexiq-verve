import { supabase } from "@/integrations/supabase/client";

/**
 * Takes money out of the signed-in customer's main account on the server
 * (main, then checking, savings, retirement - same order as before).
 * Browsers can no longer edit balances, so every spend goes through here.
 */
export async function debitPrimary(
  amount: number,
  source?: string,
): Promise<{ id: string | null; error: string | null }> {
  const { data, error } = await (supabase as any).rpc("debit_primary", {
    p_amount: amount,
    p_source: source || "combined",
  });
  if (error) return { id: null, error: error.message || "Your account could not be debited." };
  return { id: (data as string) ?? null, error: null };
}

/** Puts a debit back if the rest of a flow failed (own debit, once, within 10 minutes). */
export async function refundPrimaryDebit(id: string | null): Promise<void> {
  if (!id) return;
  try {
    await (supabase as any).rpc("refund_primary_debit", { p_id: id });
  } catch {
    /* best effort */
  }
}
