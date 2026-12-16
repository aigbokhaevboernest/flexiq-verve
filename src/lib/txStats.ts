// ONE rule for "is this money in or money out", shared by the dashboard home and the
// Transactions page so their Credit / Debit / Net figures can never disagree.
// The transaction TYPE decides first (some outgoing rows are stored with a positive amount);
// only for other types do we fall back to the sign of the amount.

const IN_TYPES = new Set(["transfer_in", "deposit", "refund", "loan_disbursement"]);
const OUT_TYPES = new Set(["transfer_out", "bill_payment", "fx"]);

export type TxLike = { amount: number | string | null; type?: string | null };

export function txDirection(t: TxLike): "in" | "out" {
  const type = String(t.type || "");
  if (IN_TYPES.has(type)) return "in";
  if (OUT_TYPES.has(type)) return "out";
  return Number(t.amount) >= 0 ? "in" : "out";
}

export function sumTransactions(list: TxLike[] = []) {
  let inSum = 0;
  let outSum = 0;
  for (const t of list) {
    const v = Math.abs(Number(t.amount) || 0);
    if (txDirection(t) === "in") inSum += v;
    else outSum += v;
  }
  return { inSum, outSum, net: inSum - outSum };
}
