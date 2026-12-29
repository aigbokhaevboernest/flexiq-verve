import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { SplashScreen } from "@/components/SplashScreen";

/** Shared cache key, so the verify page can flip it to `true` the moment the code is accepted. */
export const emailVerifiedKey = (userId?: string) => ["email-verified", userId] as const;

export const accountStatusKey = (userId?: string) => ["account-status", userId] as const;

/** Approval status and email confirmation of the signed-in user (works before a profile exists). */
export async function fetchAccountState(): Promise<{ status: "approved" | "pending" | "rejected"; email_verified: boolean; has_pin: boolean }> {
  const { data, error } = await (supabase as any).rpc("my_account_state");
  if (error) throw error;
  return data;
}

/** Two-step verification switch from Settings. */
export const twoStepKey = (userId?: string) => ["two-step", userId] as const;

/** Set after the emailed sign-in code is accepted; cleared on logout and on every fresh sign-in. */
export const twoStepOkKey = (userId?: string) => `flexiq:2fa:${userId}`;

const readFlag = (k: string): boolean | undefined => {
  try {
    const v = localStorage.getItem(k);
    return v === null ? undefined : v === "1";
  } catch {
    return undefined;
  }
};
const writeFlag = (k: string, v: boolean) => {
  try { localStorage.setItem(k, v ? "1" : "0"); } catch { /* ignore */ }
};

/**
 * Layout route for /pin and the dashboard.
 * A signed-in user whose email isn't confirmed yet is sent to /verify-email.
 * An application that isn't approved yet creates its PIN, then waits on /pending.
 * With two-step verification on, a sign-in also needs the code we email (/login-code).
 * (Signed-out users just pass through: /pin and ProtectedRoute already handle them.)
 * If the check itself fails (network), the user is let through rather than locked out.
 */
export default function EmailVerifiedGate() {
  const auth = useAuth() as any;
  const user = auth.user;
  const loading: boolean = auth.loading ?? auth.isLoading ?? false;
  const { pathname } = useLocation();

  const { data: verified, isLoading: checking } = useQuery({
    queryKey: emailVerifiedKey(user?.id),
    enabled: !!user,
    staleTime: 5 * 60_000,
    retry: 1,
    // last known answer, so a returning user never waits on the network behind a splash
    placeholderData: () => (user && readFlag(`flexiq:ev:${user.id}`) === true ? true : undefined),
    queryFn: async () => {
      const ok = (await fetchAccountState()).email_verified === true;
      writeFlag(`flexiq:ev:${user!.id}`, ok);
      return ok;
    },
  });

  const { data: twoStep, isLoading: checkingTwoStep } = useQuery({
    queryKey: twoStepKey(user?.id),
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
    retry: 1,
    placeholderData: () => (user ? readFlag(`flexiq:2fa-on:${user.id}`) : undefined),
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("two_step_enabled")
        .eq("id", user!.id)
        .maybeSingle();
      // Column missing or network trouble: don't lock anyone out
      if (error) return false;
      const on = data?.two_step_enabled === true;
      writeFlag(`flexiq:2fa-on:${user!.id}`, on);
      return on;
    },
  });

  const { data: status, isLoading: checkingStatus } = useQuery({
    queryKey: accountStatusKey(user?.id),
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
    retry: 1,
    // only a remembered "approved" skips the wait; anything else is asked again
    placeholderData: () =>
      user && readFlag(`flexiq:approved:${user.id}`) === true ? { status: "approved" as const, has_pin: true } : undefined,
    queryFn: async () => {
      const { status, has_pin } = await fetchAccountState();
      writeFlag(`flexiq:approved:${user!.id}`, status === "approved");
      return { status, has_pin };
    },
  });

  if (loading || (user && (checking || checkingTwoStep || checkingStatus))) return <SplashScreen hold />;
  if (user && verified === false) return <Navigate to="/verify-email" replace />;
  // Rejected applications and pending ones never reach the dashboard. A pending applicant
  // may only visit /pin to create their PIN.
  const mayCreatePin = status?.status === "pending" && !status.has_pin && pathname === "/pin";
  if (user && status && status.status !== "approved" && !mayCreatePin) return <Navigate to="/pending" replace />;

  if (user && twoStep === true) {
    let confirmed = false;
    try {
      confirmed = localStorage.getItem(twoStepOkKey(user.id)) === "1";
    } catch {
      /* ignore */
    }
    if (!confirmed) return <Navigate to="/login-code" replace />;
  }
  return <Outlet />;
}

/**
 * Layout route for /verify-email: signed-in users only, and NOT checked by the gate above
 * (otherwise the page would redirect to itself forever).
 */
export function RequireUser() {
  const auth = useAuth() as any;
  const user = auth.user;
  const loading: boolean = auth.loading ?? auth.isLoading ?? false;

  if (loading) return <SplashScreen hold />;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}
