import type { HTMLAttributes } from "react";
import { formatMoney as formatAccountMoney } from "@/hooks/useAccount";
import { formatMoney as formatWalletMoney } from "@/lib/walletCurrencies";
import { cn } from "@/lib/utils";

type MoneyProps = {
  amount: number;
  currency?: string;
  /** Use wallet formatter (Intl per currency) vs account formatter (narrow symbols). */
  variant?: "account" | "wallet";
  as?: "span" | "p" | "div";
} & Omit<HTMLAttributes<HTMLElement>, "children">;

/**
 * Always render amounts inside notranslate so Google Website Translator
 * cannot rewrite digits, separators, or currency symbols.
 */
export function Money({
  amount,
  currency = "USD",
  variant = "account",
  as: Tag = "span",
  className,
  ...rest
}: MoneyProps) {
  const text =
    variant === "wallet"
      ? formatWalletMoney(amount, currency)
      : formatAccountMoney(amount, currency);

  return (
    <Tag
      {...rest}
      className={cn("notranslate tabular-nums", className)}
      translate="no"
      data-money
      data-currency={currency}
      data-amount={String(amount)}
    >
      {text}
    </Tag>
  );
}

export default Money;
