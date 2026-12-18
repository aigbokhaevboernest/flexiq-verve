import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

const SEEN_KEY = "menu:notif-seen";

const readSeen = () => {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    if (raw) return Number(raw);
    localStorage.setItem(SEEN_KEY, String(Date.now())); // first run: start counting from now
  } catch {
    /* ignore */
  }
  return Date.now();
};

/** Unread = notifications newer than the last time the Notifications page was opened. Shared by the mobile menu and the desktop sidebar. */
export const useUnreadNotifications = () => {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [seenAt, setSeenAt] = useState<number>(readSeen);

  useEffect(() => {
    if (pathname.startsWith("/dashboard/notifications")) {
      const now = Date.now();
      try {
        localStorage.setItem(SEEN_KEY, String(now));
      } catch {
        /* ignore */
      }
      setSeenAt(now);
    }
  }, [pathname]);

  const { data: noteTimes = [] } = useQuery<number[]>({
    queryKey: ["menu-notif-times", user?.id],
    enabled: !!user,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("notifications")
        .select("created_at")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(50);
      return (data || []).map((n: any) => new Date(n.created_at).getTime());
    },
  });

  return noteTimes.filter((t) => t > seenAt).length;
};
