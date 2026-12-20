import type { SecondaryAccountType } from "@/hooks/useAccount";

/**
 * Which two secondary account cards sit next to the primary card, from the
 * account type chosen at signup (never the signup type itself; "business" or
 * unknown gets checking + savings). Used by the dashboard carousel and by "Send from".
 */
export const getSecondaryAccountTypes = (accountType: string | null | undefined): SecondaryAccountType[] => {
  const normalized = (accountType || "").trim().toLowerCase();
  const pool: SecondaryAccountType[] = ["checking", "savings", "retirement"];
  if (pool.includes(normalized as SecondaryAccountType)) {
    return pool.filter((t) => t !== normalized) as SecondaryAccountType[];
  }
  return ["checking", "savings"];
};
