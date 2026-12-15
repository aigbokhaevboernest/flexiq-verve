// One source of truth for account tiers (user app AND admin).
// Change names, metal colours or default limits here and everything follows.

export type Tier = {
  level: number;
  name: string;
  metal: string;
  tagline: string;
  daily: number; // default limit; admins override it in the tier_limits table
  wallet: number; // default limit; admins override it in the tier_limits table
  perks: string[];
  grad: string; // metal gradient, dark text sits on top of it
};

export const TIERS: Tier[] = [
  {
    level: 1,
    name: "Starter",
    metal: "Bronze",
    tagline: "Everything you need to get going",
    daily: 50_000,
    wallet: 200_000,
    perks: ["Send and receive money", "One wallet", "Email support"],
    grad: "linear-gradient(135deg,#b06a35 0%,#dfa06a 55%,#f4cc9c 100%)",
  },
  {
    level: 2,
    name: "Verified",
    metal: "Silver",
    tagline: "Higher limits for verified accounts",
    daily: 500_000,
    wallet: 2_000_000,
    perks: ["Multiple wallets", "Loan eligibility", "Priority support"],
    grad: "linear-gradient(135deg,#8d96a3 0%,#c9d0d8 55%,#f3f5f8 100%)",
  },
  {
    level: 3,
    name: "Premium",
    metal: "Gold",
    tagline: "Our highest limits and perks",
    daily: 5_000_000,
    wallet: 20_000_000,
    perks: ["Highest limits", "Best loan offers", "Dedicated support"],
    grad: "linear-gradient(135deg,#b8890f 0%,#e9b92e 55%,#ffe58a 100%)",
  },
];

export const tierMeta = (n: unknown): Tier =>
  TIERS[Math.min(TIERS.length, Math.max(1, Number(n) || 1)) - 1];

// Lookup by level: TIER_STYLE[3].name, TIER_STYLE[3].grad
export const TIER_STYLE: Record<number, { name: string; grad: string }> = Object.fromEntries(
  TIERS.map((t) => [t.level, { name: t.name, grad: t.grad }]),
);
