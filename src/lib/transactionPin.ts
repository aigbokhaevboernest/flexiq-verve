import { supabase } from "@/integrations/supabase/client";

const sb = supabase as any;
const MAX_TRIES = 5;
const LOCK_MS = 30_000;
const failKey = (id: string) => `txPinFails:${id}`;

// The PIN that applies to transfers: the separate transaction PIN if set, otherwise the login PIN.
export const getEffectivePin = async (userId: string) => {
  const { data, error } = await sb.from("profiles").select("pin,transaction_pin").eq("id", userId).maybeSingle();
  if (error) throw error;
  return { pin: (data?.transaction_pin || data?.pin || null) as string | null, custom: !!data?.transaction_pin };
};

export type VerifyResult = "ok" | "wrong" | "none" | "error";
export const verifyTransactionPin = async (userId: string, entered: string): Promise<VerifyResult> => {
  try {
    const { pin } = await getEffectivePin(userId);
    if (!pin) return "none";
    return String(pin) === entered ? "ok" : "wrong";
  } catch {
    return "error";
  }
};

// Wrong-attempt counter + short lockout, kept on this device
type Fails = { count: number; lockUntil: number };
export const readTxFails = (id: string): Fails => {
  try {
    const r = JSON.parse(localStorage.getItem(failKey(id)) || "");
    return { count: +r.count || 0, lockUntil: +r.lockUntil || 0 };
  } catch {
    return { count: 0, lockUntil: 0 };
  }
};
export const registerTxFail = (id: string) => {
  const f = readTxFails(id);
  let { count, lockUntil } = f;
  count += 1;
  if (count >= MAX_TRIES) { count = 0; lockUntil = Date.now() + LOCK_MS; }
  try { localStorage.setItem(failKey(id), JSON.stringify({ count, lockUntil })); } catch { /* ignore */ }
  return { remaining: MAX_TRIES - count, lockUntil };
};
export const clearTxFails = (id: string) => {
  try { localStorage.removeItem(failKey(id)); } catch { /* ignore */ }
};
