import { useEffect, useRef, useState } from "react";
import { WifiOff, Wifi } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

/** Slim bar at the top: "You're offline" while disconnected, a short "Back online" when it returns. */
const OfflineBanner = () => {
  const online = useOnlineStatus();
  const qc = useQueryClient();
  const wasOffline = useRef(false);
  const [showBack, setShowBack] = useState(false);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setShowBack(false);
      return;
    }
    if (wasOffline.current) {
      wasOffline.current = false;
      setShowBack(true);
      void qc.invalidateQueries(); // refresh anything that failed while offline
      const t = setTimeout(() => setShowBack(false), 2500);
      return () => clearTimeout(t);
    }
  }, [online, qc]);

  if (online && !showBack) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-2 px-4 py-2 text-center text-xs font-medium text-white ${
        online ? "bg-emerald-600" : "bg-slate-800"
      }`}
    >
      {online ? <Wifi className="h-3.5 w-3.5" aria-hidden /> : <WifiOff className="h-3.5 w-3.5" aria-hidden />}
      {online ? "Back online" : "You're offline. Changes can't be saved until you reconnect."}
    </div>
  );
};

export default OfflineBanner;
