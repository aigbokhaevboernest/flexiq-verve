import { Component, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import Index from "./pages/Index.tsx";
import NotFound from "./pages/NotFound.tsx";
import Login from "./pages/Login.tsx";
import Signup from "./pages/Signup.tsx";
import ForgotPassword from "./pages/ForgotPassword.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import { DashboardLayout } from "./components/DashboardLayout.tsx";
import DashboardHome from "./pages/DashboardHome.tsx";
import Transactions from "./pages/Transactions.tsx";
import SendMoney from "./pages/SendMoney.tsx";
import Cards from "./pages/Cards.tsx";
import FxTransfer from "./pages/FxTransfer.tsx";
import LocalTransfer from "./pages/LocalTransfer.tsx";
import Loans from "./pages/Loans.tsx";
import ReceiveMoney from "./pages/ReceiveMoney.tsx";
import Bills from "./pages/Bills.tsx";
import FinancialServices from "./pages/FinancialServices.tsx";
import Settings from "./pages/Settings.tsx";
import Profile from "./pages/Profile.tsx";
import Support from "./pages/Support.tsx";
import Inbox from "./pages/Inbox.tsx";
import Verify from "./pages/Verify.tsx";
import Kyc from "./pages/Kyc.tsx";
import FAQ from "./pages/FAQ.tsx";
import Terms from "./pages/Terms.tsx";
import Policies from "./pages/Policies.tsx";
import Services from "./pages/Services.tsx";
import Accounts from "./pages/Accounts.tsx";
import Transfers from "./pages/Transfers.tsx";
import CardsInfo from "./pages/CardsInfo.tsx";
import LoansInfo from "./pages/LoansInfo.tsx";
import About from "./pages/About.tsx";
import Press from "./pages/Press.tsx";
import Contact from "./pages/Contact.tsx";
import Security from "./pages/Security.tsx";
import Compliance from "./pages/Compliance.tsx";
import Pin from "./pages/Pin.tsx";
import Pending from "./pages/Pending.tsx";
import Success from "./pages/Success.tsx";
import WireTransfer from "./pages/WireTransfer.tsx";
import CurrencyWallets from "./pages/CurrencyWallets.tsx";
import CurrencyWalletDetail from "./pages/CurrencyWalletDetail.tsx";
import WalletDeposit from "./pages/WalletDeposit.tsx";
import LockedSavings from "./components/dashboard/LockedSavings.tsx";
import { SplashScreen } from "./components/SplashScreen";
import { useSessionTimeout } from "./hooks/useSessionTimeout";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import LiveChat from "@/components/LiveChat";
import InstallPrompt from "@/components/InstallPrompt";
import GuestOnly from "@/components/GuestOnly";
import ScrollToTop from "@/components/ScrollToTop";

const queryClient = new QueryClient();

const SessionGuard = ({ children }: { children: React.ReactNode }) => {
  useSessionTimeout();
  return <>{children}</>;
};

/**
 * Renders nothing if its children throw, so a failing third-party widget
 * (e.g. live chat) can never blank the whole app.
 */
class SilentBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn("SilentBoundary caught an error:", error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The one app-start splash. It stays up until BOTH are true:
 *   1. the minimum splash time (650ms, same as before) has passed, and
 *   2. the session check has finished (auth is no longer loading).
 * So /login and /signup never paint under a spinner or a second splash.
 * A 6s safety limit makes sure a stuck session check can never trap the user.
 */
const AppSplash = () => {
  const { pathname } = useLocation();
  const openedOnPin = useRef(pathname === "/pin"); // decided once, at app start
  const auth = useAuth() as any;
  const loading: boolean = auth.loading ?? auth.isLoading ?? false;
  const [minDone, setMinDone] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const a = setTimeout(() => setMinDone(true), 650);
    const b = setTimeout(() => setTimedOut(true), 6000);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, []);

  if (openedOnPin.current) return null;

  // exitDelay 0: once released, fade out right away
  return <SplashScreen hold={!timedOut && (loading || !minDone)} exitDelay={0} />;
};

/**
 * Plays the splash every time someone goes INTO or OUT OF /login or /signup
 * from inside the app (e.g. tapping "Login" on the home page, going back to
 * the home page, or login -> signup). Never when the PIN page is involved.
 * The app-start splash only runs once on a cold load, so without this the
 * animation never shows on auth pages. A cold load straight onto /login is
 * already covered by AppSplash, so that first page view is skipped here to
 * avoid two splashes back to back.
 */
const isAuthPath = (p: string) => p === "/login" || p === "/signup";
// The PIN page never shows the splash: moving to or from it is a plain page transition
const isPinPath = (p: string) => p === "/pin";

const AuthEntrySplash = () => {
  const { pathname } = useLocation();
  const lastPath = useRef(pathname);
  const plays = useRef(0);

  if (lastPath.current !== pathname) {
    // entering OR leaving an auth page counts, except when the PIN page is involved
    const touchesPin = isPinPath(lastPath.current) || isPinPath(pathname);
    if (!touchesPin && (isAuthPath(lastPath.current) || isAuthPath(pathname))) plays.current += 1;
    lastPath.current = pathname;
  }

  if (plays.current === 0) return null;
  // new key = remount, so the animation restarts every time
  return <SplashScreen key={plays.current} />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Sonner />
      <BrowserRouter>
        <ScrollToTop />
        <AuthProvider>
          {/* Inside AuthProvider so the splash can wait for the session check */}
          <AppSplash />
          <AuthEntrySplash />
          <SessionGuard>
            <Routes>
              {/* PUBLIC pages: a logged-in user is redirected (to /pin until unlocked, then /dashboard) */}
              <Route element={<GuestOnly />}>
                <Route path="/" element={<Index />} />
                <Route path="/login" element={<Login />} />
                <Route path="/signup" element={<Signup />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/faq" element={<FAQ />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="/policies" element={<Policies />} />
                <Route path="/services" element={<Services />} />
                <Route path="/accounts" element={<Accounts />} />
                <Route path="/transfers" element={<Transfers />} />
                <Route path="/cards-info" element={<CardsInfo />} />
                <Route path="/loans-info" element={<LoansInfo />} />
                <Route path="/about" element={<About />} />
                <Route path="/press" element={<Press />} />
                <Route path="/contact" element={<Contact />} />
                <Route path="/security" element={<Security />} />
                <Route path="/compliance" element={<Compliance />} />
              </Route>

              {/* NOT guest-only: a password-recovery link signs the user in, and
                  /pin, /pending are part of the logged-in flow. */}
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/pin" element={<Pin />} />
              <Route path="/pending" element={<Pending />} />

              {/* ID.me is no longer a public page: old links go into the dashboard */}
              <Route path="/verify" element={<Navigate to="/dashboard/verify" replace />} />

              <Route element={<ProtectedRoute />}>
                <Route path="/dashboard" element={<DashboardLayout />}>
                  <Route index element={<DashboardHome />} />
                  <Route path="transactions" element={<Transactions />} />
                  <Route path="send" element={<SendMoney />} />
                  <Route path="send/international" element={<FxTransfer />} />
                  <Route path="send/wire" element={<WireTransfer />} />
                  <Route path="send/fx" element={<FxTransfer />} />
                  <Route path="receive" element={<ReceiveMoney />} />
                  <Route path="wallets" element={<CurrencyWallets />} />
                  <Route path="wallets/:currency" element={<CurrencyWalletDetail />} />
                  <Route path="wallets/:currency/deposit" element={<WalletDeposit />} />
                  <Route path="locks" element={<LockedSavings />} />
                  <Route path="loans" element={<Loans />} />
                  <Route path="cards" element={<Cards />} />
                  <Route path="fx" element={<FxTransfer />} />
                  <Route path="local" element={<LocalTransfer />} />
                  <Route path="bills" element={<Bills />} />
                  <Route path="financial-services" element={<FinancialServices />} />
                  <Route path="profile" element={<Profile />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="support" element={<Support />} />
                  <Route path="notifications" element={<Inbox />} />
                  <Route path="success" element={<Success />} />
                  <Route path="verify" element={<Verify />} />
                  <Route path="kyc" element={<Kyc />} />
                </Route>
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </SessionGuard>
        </AuthProvider>

        {/* Inside BrowserRouter (it needs useLocation), mounted once so the
            translation engine persists across every route. The button itself
            only shows on public pages (see HIDE_ON_PREFIXES in the component). */}
        <LanguageSwitcher />

        {/* Chatwoot visibility controller: public pages + /dashboard/support only.
            Wrapped in a boundary so a chat failure can never blank the app. */}
        <SilentBoundary>
          <LiveChat />
        </SilentBoundary>

        {/* "Install the app" bottom sheet. Mounted once, inside BrowserRouter (it needs
            useLocation). It only shows on the pages listed in ALLOWED_PATHS inside the
            component. Same boundary idea: if it ever throws, the app keeps working. */}
        <SilentBoundary>
          <InstallPrompt />
        </SilentBoundary>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
