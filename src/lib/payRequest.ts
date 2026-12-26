/**
 * "Request money": a link that opens Local Transfer already filled in.
 * It moves no money by itself; the payer still confirms the account, enters the PIN and any codes.
 */
export type PayRequest = { to: string; amount: string; currency: string; note: string };

const KEY = "flexiq_pay_request";
const KEEP_MS = 30 * 60_000; // long enough to sign in

/** Only well-formed values get through: the link can be edited by anyone. */
export function parsePayRequest(search: string): PayRequest | null {
  const q = new URLSearchParams(search);
  const to = (q.get("to") || "").trim();
  const amount = (q.get("amount") || "").trim();
  const currency = (q.get("cur") || "").trim().toUpperCase();
  if (!/^\d{10}$/.test(to) || !/^\d{1,9}(\.\d{1,2})?$/.test(amount) || !(Number(amount) > 0)) return null;
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  return { to, amount, currency, note: (q.get("note") || "").slice(0, 80) };
}

export const payLink = (r: PayRequest) =>
  `${window.location.origin}/pay?${new URLSearchParams({ to: r.to, amount: r.amount, cur: r.currency, ...(r.note ? { note: r.note } : {}) })}`;

export function savePayRequest(r: PayRequest) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...r, at: Date.now() }));
  } catch {
    /* storage blocked */
  }
}

export function readPayRequest(): PayRequest | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(KEY) || "null");
    return r && Date.now() - r.at < KEEP_MS ? r : null;
  } catch {
    return null;
  }
}

export function clearPayRequest() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
}
