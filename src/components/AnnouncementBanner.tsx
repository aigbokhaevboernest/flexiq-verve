import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Megaphone, AlertTriangle, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const KEY = "flexiq:dismissed-announcement";

const readDismissed = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/** The newest live announcement from the admin panel. Closing it hides that one only. */
export const AnnouncementBanner = ({ className = "" }: { className?: string }) => {
  const [dismissed, setDismissed] = useState(readDismissed);
  const { data } = useQuery({
    queryKey: ["announcement"],
    refetchInterval: 60_000,
    queryFn: async () => {
      // Filtered here too: an admin's session can also read switched-off rows
      const { data } = await (supabase as any)
        .from("announcements")
        .select("id, message, tone")
        .eq("active", true)
        .or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`)
        .order("created_at", { ascending: false })
        .limit(1);
      return data?.[0] ?? null;
    },
  });

  if (!data || data.id === dismissed) return null;
  const warning = data.tone === "warning";
  const Icon = warning ? AlertTriangle : Megaphone;

  const close = () => {
    try {
      localStorage.setItem(KEY, data.id);
    } catch {
      /* storage blocked */
    }
    setDismissed(data.id);
  };

  return (
    <div
      role={warning ? "alert" : "status"}
      className={`flex items-start gap-3 px-4 py-2.5 text-sm font-medium ${warning ? "bg-amber-400 text-amber-950" : "bg-blue-600 text-white"} ${className}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 whitespace-pre-line break-words">{data.message}</p>
      <button type="button" onClick={close} aria-label="Close announcement" className="tap shrink-0">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
