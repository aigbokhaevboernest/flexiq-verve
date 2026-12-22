import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { WalletActivity } from "@/components/WalletActivity";

/** Full activity list for one wallet, on its own page so it never competes with the balance card. */
const WalletActivityPage = () => {
  const { currency: param } = useParams<{ currency: string }>();
  const currency = (param || "").toUpperCase();
  const navigate = useNavigate();
  return (
    <div className="mx-auto w-full max-w-md space-y-4 pb-28 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <button
        type="button"
        onClick={() => navigate(`/dashboard/wallets/${currency}`)}
        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
      <h1 className="px-1 text-xl font-bold"><span translate="no" className="notranslate">{currency}</span> activity</h1>
      <WalletActivity currency={currency} showAll />
    </div>
  );
};

export default WalletActivityPage;
