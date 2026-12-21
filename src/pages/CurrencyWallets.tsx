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

type WalletRow = { id: string; currency: string; balance: number };
type ProfileRow = Record<string, any>;

const CurrencyWallets = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: account } = useAccount();
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<"quick" | "others">("quick");
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [createError, setCreateError] = useState("");
  useEffect(() => setCreateError(""), [pending]);

  const queryKey = ["currency-wallets", user?.id];

  const { data: wallets = [], isLoading } = useQuery<WalletRow[]>({
    queryKey,
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("currency_wallets")
        .select("id,currency,balance")
        .eq("user_id", user!.id)
        .order("created_at");
      if (error) throw error;
      return (data || []) as WalletRow[];
    },
  });

  const { data: profile, isLoading: profileLoading } = useQuery<ProfileRow | null>({
    queryKey: ["profile-primary", user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("*")
        .eq("id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return (data || null) as ProfileRow | null;
    },
  });

  const primary = profile?.currency ? profile.currency.toUpperCase() : null;
  const isPrimary = (c: string) => !!primary && c === primary;
  const frozen = !!(account as any)?.frozen;

  const openWallet = (currency: string) => {
    if (frozen) {
      showFrozenToast();
      return;
    }
    navigate(`/dashboard/wallets/${currency}`);
  };

  const addWallet = useMutation({
    mutationFn: async (rawCurrency: string) => {
      const currency = rawCurrency.toUpperCase();
      const { data: created, error } = await (supabase as any)
        .from("currency_wallets")
        .insert({ user_id: user!.id, currency, balance: 0 })
        .select("id,currency,balance")
        .single();
      if (error) {
        if (error.code === "23505") throw new Error(`You already have a ${currency} wallet.`);
        throw error;
      }
      qc.setQueryData<WalletRow[]>(["currency-wallets", user!.id], (old) => {
        const list = old || [];
        return list.some((w) => w.id === created.id) ? list : [...list, created as WalletRow];
      });
      try {
        const em = profile?.email || user!.email || "";
        if (em) {
          const primaryAdd = isPrimary(currency);
          await sendEmail({
            email: em,
            first_name: profile?.first_name || "",
            subject: primaryAdd
              ? "You have added your primary currency to wallet — Flexiq Verve"
              : "Currency wallet created — Flexiq Verve",
            message: primaryAdd
              ? `You have added your primary currency to wallet.\n\nKind Regards,\nFlexiq Verve Support Team`
              : `Your ${currency} wallet has been created. You can fund it from Wallets → Fund.\n\nKind Regards,\nFlexiq Verve Support Team`,
          });
        }
      } catch {}
      return currency;
    },
    onSuccess: (_d, currency) => {
      setPending(null);
      setAdding(false);
      toast.success(isPrimary(currency) ? "Primary currency added to wallet" : `${currency} wallet created`);
      navigate(`/dashboard/wallets/${currency}`);
    },
    onError: (err: any) => {
      setCreateError(err?.message || "Could not create wallet");
    },
  });

  const owned = useMemo(() => wallets.map((w) => w.currency), [wallets]);
  const othersList = useMemo(
    () =>
      ISO_CURRENCIES.filter((c) => !QUICK_CURRENCIES.includes(c) && !owned.includes(c))
        .map((c) => ({ code: c, name: currencyName(c) }))
        .filter((c) => !query || c.code.toLowerCase().includes(query.toLowerCase()) || c.name.toLowerCase().includes(query.toLowerCase())),
    [owned, query],
  );

  const displayBalance = (w: WalletRow) =>
    isPrimary(w.currency) && profile ? Number(getBalanceBreakdown(profile as any).total ?? 0) : Number(w.balance);

  if (isLoading || profileLoading) {
    return (
      <div className="mx-auto max-w-lg space-y-3 p-4">
        <Skeleton className="h-24 w-full rounded-3xl" />
        <Skeleton className="h-24 w-full rounded-3xl" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-4 p-4 pb-28">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Wallets</h1>
          <p className="mt-1 text-sm text-muted-foreground">Add a currency wallet to hold and receive funds.</p>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
        >
          <Plus className="h-4 w-4" /> Add
        </button>
      </div>

      <div className="space-y-3">
        {wallets.length === 0 ? (
          <div className="rounded-3xl border border-border/60 bg-card p-6 text-center">
            <Wallet className="mx-auto h-10 w-10 text-muted-foreground" />
            <p className="mt-2 font-semibold">No wallets yet</p>
            <p className="text-sm text-muted-foreground">Add your primary currency or another currency to get started.</p>
          </div>
        ) : (
          wallets.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => openWallet(w.currency)}
              className="flex w-full items-center gap-3 rounded-3xl border border-border/60 bg-card p-4 text-left shadow-card"
            >
              <Flag currency={w.currency} size={80} className="h-10 w-10" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold notranslate" translate="no">{w.currency}</span>
                  {isPrimary(w.currency) && <PrimaryBadge />}
                </div>
                <p className="mt-1 truncate text-2xl font-bold">
                  <Money variant="wallet" amount={displayBalance(w)} currency={w.currency} />
                </p>
              </div>
              <ChevronRight className="h-5 w-5 text-muted-foreground" />
            </button>
          ))
        )}
      </div>

      {adding && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-3xl bg-card p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">Add currency</h2>
              <button type="button" onClick={() => { setAdding(false); setPending(null); }} aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            {!pending ? (
              <>
                <div className="mb-3 flex gap-2">
                  <button type="button" onClick={() => setView("quick")} className={`rounded-full px-3 py-1 text-sm ${view === "quick" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>Quick</button>
                  <button type="button" onClick={() => setView("others")} className={`rounded-full px-3 py-1 text-sm ${view === "others" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>Others</button>
                </div>
                {view === "others" && (
                  <div className="relative mb-3">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search currency" className="h-11 w-full rounded-xl border border-input bg-background pl-9 pr-3 text-sm" />
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2">
                  {(view === "quick" ? QUICK_CURRENCIES.filter((c) => !owned.includes(c)) : othersList.map((o) => o.code)).map((code) => (
                    <button key={code} type="button" onClick={() => setPending(code)} className="flex flex-col items-center gap-1 rounded-2xl border border-border p-3 text-sm font-semibold notranslate" translate="no">
                      <Flag currency={code} className="h-6 w-6" />
                      {code}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <Flag currency={pending} className="h-10 w-10" />
                  <div>
                    <p className="font-bold notranslate" translate="no">{pending}</p>
                    <p className="text-sm text-muted-foreground">{currencyName(pending)}</p>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">
                  {isPrimary(pending)
                    ? "This is your primary currency. Add to wallet?"
                    : `You'll be able to hold and fund ${pending} from this wallet.`}
                </p>
                {createError && (
                  <div className="flex gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {createError}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setPending(null)} className="rounded-2xl border border-border py-3 text-sm font-semibold">Cancel</button>
                  <button
                    type="button"
                    disabled={addWallet.isPending}
                    onClick={() => addWallet.mutate(pending)}
                    className="rounded-2xl bg-primary py-3 text-sm font-semibold text-primary-foreground"
                  >
                    {addWallet.isPending ? "Saving…" : isPrimary(pending) ? "Add" : "Create"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CurrencyWallets;
