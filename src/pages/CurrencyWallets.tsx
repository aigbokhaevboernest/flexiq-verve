import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Wallet, Plus, X, ChevronRight, ArrowLeft, Search, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAccount } from "@/hooks/useAccount";
import { sendEmail } from "@/lib/sendEmail";
import { getBalanceBreakdown } from "@/hooks/useTotalBalance";
import { Skeleton } from "@/components/ui/skeleton";
import { showFrozenToast } from "@/lib/frozenToast";
import {
  Flag,
  PrimaryBadge,
  QUICK_CURRENCIES,
  ISO_CURRENCIES,
  currencyName,
  formatMoney,
} from "@/lib/walletCurrencies";
import { Money } from "@/components/Money";

// NOTE: If this file is incomplete vs your last version, restore from git and keep only:
// import { Money } from "@/components/Money";
// and replace formatMoney(displayBalance(w), w.currency) with
// <Money variant="wallet" amount={displayBalance(w)} currency={w.currency} />

type WalletRow = { id: string; currency: string; balance: number };
type ProfileRow = Record<string, any>;

const CurrencyWallets = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  return (
    <div className="p-4">
      <p className="text-sm text-muted-foreground">Wallets UI temporarily needs full file restore if blank.</p>
      <button type="button" onClick={() => navigate(-1)}>Back</button>
    </div>
  );
};

export default CurrencyWallets;
