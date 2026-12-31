import { Component, useEffect, useRef, useState } from "react";
import { reportError } from "@/lib/reportError";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import UpdateNotice from "@/components/UpdateNotice";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import Index from "./pages/Index.tsx";
import NotFound from "./pages/NotFound.tsx";
import Login from "./pages/Login.tsx";
import Signup from "./pages/Signup.tsx";
import VerifyEmail from "./pages/VerifyEmail.tsx";
import LoginCode from "./pages/LoginCode.tsx";
import ForgotPassword from "./pages/ForgotPassword.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import { DashboardLayout } from "./components/DashboardLayout.tsx";
import DashboardHome from "./pages/DashboardHome.tsx";
import Transactions from "./pages/Transactions.tsx";
import SendMoney from "./pages/SendMoney.tsx";
import Cards from "./pages/Cards.tsx";
import FxTransfer from "./pages/FxTransfer.tsx";
import LocalTransfer from "./pages/LocalTransfer.tsx";
import RequestMoney from "./pages/RequestMoney.tsx";
import Pay from "./pages/Pay.tsx";
import Loans from "./pages/Loans.tsx";
import ReceiveMoney from "./pages/ReceiveMoney.tsx";
import Bills from "./pages/Bills.tsx";
import FinancialServices from "./pages/FinancialServices.tsx";
import Settings from "./pages/Settings.tsx";
import Profile from "./pages/Profile.tsx";
import LoginActivity from "./pages/LoginActivity.tsx";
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
import Convert from "./pages/Convert.tsx";
import WalletDeposit from "./pages/WalletDeposit.tsx";
import WalletActivityPage from "./pages/WalletActivityPage.tsx";
import Crypto from "./pages/Crypto.tsx";
import CryptoDetail from "./pages/CryptoDetail.tsx";
import LockedSavings from "./components/dashboard/LockedSavings.tsx";
import { SplashScreen } from "./components/SplashScreen";
import { useSessionTimeout } from "./hooks/useSessionTimeout";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import LiveChat from "@/components/LiveChat";
import InstallPrompt from "@/components/InstallPrompt";
import GuestOnly from "@/components/GuestOnly";
import EmailVerifiedGate, { RequireUser } from "@/components/EmailVerifiedGate";
import ScrollToTop from "@/components/ScrollToTop";
import { PublicBrandTheme } from "@/components/PublicBrandTheme";
import OfflineBanner from "@/components/OfflineBanner";
import ScreenshotNotice from "@/components/ScreenshotNotice";

// Retry failed reads twice with a growing delay (not while offline); refetch when the connection returns
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count) => count < 2 && (typeof navigator === "undefined" || navigator.onLine !== false),
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      refetchOnReconnect: "always",
    },
  },
});

const SessionGuard = ({ children }: { children: React.ReactNode }) => {
  useSessionTimeout();
  return <>{children}</>;
};

class SilentBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("SilentBoundary caught an error:", error);
    reportError(error, "render");
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const AppSplash = () => {
  const { pathname } = useLocation();
  const openedOnPin = useRef(pathname === "/pin");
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
  return <SplashScreen hold={!timedOut && (loading || !minDone)} exitDelay={0} />;
};

const isAuthPath = (p: string) => p === "/login" || p === "/signup";
const isPinPath = (p: string) => p === "/pin";

const AuthEntrySplash = () => {
  const { pathname } = useLocation();
  const lastPath = useRef(pathname);
  const plays = useRef(0);
  if (lastPath.current !== pathname) {
    const touchesPin = isPinPath(lastPath.current) || isPinPath(pathname);
    if (!touchesPin && (isAuthPath(lastPath.current) || isAuthPath(pathname))) plays.current += 1;
    lastPath.current = pathname;
  }
  if (plays.current === 0) return null;
  return <SplashScreen key={plays.current} />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Sonner />
      <UpdateNotice />
      <OfflineBanner />
      <ScreenshotNotice />
      <BrowserRouter>
        <ScrollToTop />
        <PublicBrandTheme />
        <AuthProvider>
          <AppSplash />
          <AuthEntrySplash />
          <SessionGuard>
            <Routes>
              <Route element={<GuestOnly />}>
                <Route path="/" element={<Index />} />
                <Route path="/login" element={<Login />} />
              <Route path="/pay" element={<Pay />} />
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

              {/* Email confirmation: signed-in only, and NOT behind the verified gate */}
              <Route element={<RequireUser />}>
                <Route path="/verify-email" element={<VerifyEmail />} />
                <Route path="/login-code" element={<LoginCode />} />
              </Route>

              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/pending" element={<Pending />} />
              <Route path="/verify" element={<Navigate to="/dashboard/verify" replace />} />

              {/* Everything below needs a confirmed email */}
              <Route element={<EmailVerifiedGate />}>
                <Route path="/pin" element={<Pin />} />
                <Route element={<ProtectedRoute />}>
                  <Route path="/dashboard" element={<DashboardLayout />}>
                    <Route index element={<DashboardHome />} />
                    <Route path="transactions" element={<Transactions />} />
                    <Route path="send" element={<SendMoney />} />
                    <Route path="send/international" element={<FxTransfer />} />
                    <Route path="send/wire" element={<WireTransfer />} />
                    <Route path="send/fx" element={<FxTransfer />} />
                    <Route path="receive" element={<ReceiveMoney />} />
                    <Route path="request" element={<RequestMoney />} />
                    <Route path="wallets" element={<CurrencyWallets />} />
                    <Route path="convert" element={<Convert />} />
                    <Route path="wallets/:currency" element={<CurrencyWalletDetail />} />
                    <Route path="wallets/:currency/deposit" element={<WalletDeposit />} />
                    <Route path="wallets/:currency/activity" element={<WalletActivityPage />} />
                    <Route path="crypto" element={<Crypto />} />
                    <Route path="crypto/:symbol" element={<CryptoDetail />} />
                    <Route path="locks" element={<LockedSavings />} />
                    <Route path="loans" element={<Loans />} />
                    <Route path="cards" element={<Cards />} />
                    <Route path="fx" element={<FxTransfer />} />
                    <Route path="local" element={<LocalTransfer />} />
                    <Route path="bills" element={<Bills />} />
                    <Route path="financial-services" element={<FinancialServices />} />
                    <Route path="profile" element={<Profile />} />
                    <Route path="settings" element={<Settings />} />
                    <Route path="login-activity" element={<LoginActivity />} />
                    <Route path="support" element={<Support />} />
                    <Route path="notifications" element={<Inbox />} />
                    <Route path="success" element={<Success />} />
                    <Route path="verify" element={<Verify />} />
                    <Route path="kyc" element={<Kyc />} />
                  </Route>
                </Route>
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </SessionGuard>
        </AuthProvider>
        <LanguageSwitcher />
        <SilentBoundary>
          <LiveChat />
        </SilentBoundary>
        <SilentBoundary>
          <InstallPrompt />
        </SilentBoundary>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
