// src/lib/beneficiaries.ts
// Saves (or updates) a beneficiary for the logged-in user. Used by Local, Digital, FX and Wire.
// It never throws or blocks a transfer: failures come back as { error } (and are logged).
import { supabase } from "@/integrations/supabase/client";

export type BeneficiaryKind = "local" | "digital" | "fx" | "wire" | "flexiq";

export interface BeneficiaryInput {
  name: string;
  /** Account number, IBAN or wallet handle: whatever identifies the recipient */
  account_number: string;
  routing_number?: string;
  bank_name?: string;
  swift_bic?: string;
  iban?: string;
  account_name?: string;
  address?: string;
  zip_code?: string;
  bank_zip?: string;
  country?: string;
  account_type?: string;
  /** Digital payments only, e.g. "PayPal" */
  platform?: string;
}

export async function saveBeneficiary(
  userId: string,
  kind: BeneficiaryKind,
  input: BeneficiaryInput
): Promise<{ error?: any }> {
  const name = input.name?.trim();
  const account = input.account_number?.trim();
  if (!userId || !name || !account) return {};

  // Drop empty optional fields so they don't overwrite saved values with blanks
  const clean = Object.fromEntries(
    Object.entries({ ...input, name, account_number: account }).filter(
      ([, v]) => v !== undefined && v !== null && String(v).trim() !== ""
    )
  );

  try {
    const sb = supabase as any;
    // Look for an existing one first (no dependency on a unique index), then update or insert
    const { data: existing, error: findErr } = await sb
      .from("beneficiaries")
      .select("id")
      .eq("user_id", userId)
      .eq("kind", kind)
      .eq("account_number", account)
      .limit(1);
    if (findErr) throw findErr;

    const res = existing?.[0]?.id
      ? await sb.from("beneficiaries").update(clean).eq("id", existing[0].id)
      : await sb.from("beneficiaries").insert({ user_id: userId, kind, ...clean });
    if (res.error) throw res.error;
    return {};
  } catch (error) {
    // Never throws, so saving a beneficiary can't stop a transfer; callers can read `error`
    console.error("saveBeneficiary failed:", error);
    return { error };
  }
}
