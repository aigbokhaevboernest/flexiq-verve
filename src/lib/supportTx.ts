import { formatMoney } from "@/hooks/useAccount";

const typeLabel = (t: any) =>
  t.type === "transfer_in" ? "Credit" : t.type === "transfer_out" ? "Debit" : String(t.type || "transaction").replace(/_/g, " ");

/** One-line description of a transaction, used when attaching it to a support ticket. */
export const txLabel = (t: any) => {
  const ref = t.reference || String(t.id).slice(0, 12).toUpperCase();
  const amt = formatMoney(Math.abs(Number(t.amount) || 0), t.currency || "USD");
  const date = t.created_at ? new Date(t.created_at).toLocaleDateString() : "";
  return `${ref} · ${typeLabel(t)} ${amt}${date ? ` · ${date}` : ""}`;
};
