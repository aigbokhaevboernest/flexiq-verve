// ONE rule for "is this money in or money out", shared by the dashboard home and the
// Transactions page so their Credit / Debit / Net figures can never disagree.
// The transaction TYPE decides first (some outgoing rows are stored with a positive amount);
// only for other types do we fall back to the sign of the amount.

const IN_TYPES = new Set(["transfer_in", "deposit", "refund", "loan_disbursement"]);
const OUT_TYPES = new Set(["transfer_out", "bill_payment", "fx", "withdrawal", "loan_repayment", "fee"]);

export type TxLike = {
  amount: number | string | null;
  type?: string | null;
  status?: string | null;
  currency?: string | null;
  description?: string | null;
  metadata?: any;
};

/** Only money that really moved counts: pending, failed, rejected and awaiting-code rows are left out. */
export function txCounts(t: TxLike): boolean {
  const s = String(t.status || "completed").toLowerCase();
  return s === "completed" || s === "success" || s === "successful" || s === "approved" || s === "paid";
}

export function txDirection(t: TxLike): "in" | "out" {
  const type = String(t.type || "");
  if (IN_TYPES.has(type)) return "in";
  if (OUT_TYPES.has(type)) return "out";
  return Number(t.amount) >= 0 ? "in" : "out";
}

/**
 * Money SENT OUT for the Debit figure: FX transfers, digital payments, wire, local transfers and
 * wallet withdrawals only. Currency conversions between your own wallets, locked funds, crypto
 * buys, bills and fees are not "sent out", so they never count here.
 */
export function isSentOut(t: TxLike): boolean {
  const type = String(t.type || "");
  const desc = String(t.description || "");
  if (type === "fx") return t.metadata?.conversion !== true && !/^converted\b/i.test(desc);
  if (type === "transfer_out") return !/^funds locked/i.test(desc);
  return false;
}

/** `currency`: when given, rows in other currencies are skipped (never add USD to EUR). */
export function sumTransactions(list: TxLike[] = [], currency?: string | null) {
  let inSum = 0;
  let outSum = 0;
  for (const t of list) {
    if (!txCounts(t)) continue;
    if (currency && t.currency && t.currency !== currency) continue;
    const v = Math.abs(Number(t.amount) || 0);
    if (txDirection(t) === "in") inSum += v;
    else if (isSentOut(t)) outSum += v;
  }
  return { inSum, outSum, net: inSum - outSum };
}
