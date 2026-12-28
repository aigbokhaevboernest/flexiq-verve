import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Megaphone, AlertTriangle, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

const KEY = "flexiq:dismissed-announcements";

const readDismissed = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

type Item = { id: string; message: string; tone: string; link_url: string | null; link_label: string | null };

/** The newest live announcement for this user, plus the newest one for everyone. */
export const AnnouncementBanner = ({ className = "" }: { className?: string }) => {
  const { user } = useAuth();
  const [dismissed, setDismissed] = useState(readDismissed);
  const { data } = useQuery({
    queryKey: ["announcement", user?.id ?? null],
    refetchInterval: 60_000,
    queryFn: async () => {
      // Filtered here too: an admin's session can also read other rows
      const newest = async (userId: string | null): Promise<Item | null> => {
        const query = (supabase as any)
          .from("announcements")
          .select("id, message, tone, link_url, link_label")
          .eq("active", true)
          .or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`);
        const { data } = await (userId ? query.eq("user_id", userId) : query.is("user_id", null))
          .order("created_at", { ascending: false })
          .limit(1);
        return data?.[0] ?? null;
      };
      const found = await Promise.all([user ? newest(user.id) : null, newest(null)]);
      return found.filter(Boolean) as Item[];
    },
  });

  const shown = (data ?? []).filter((a) => !dismissed.includes(a.id));
  if (!shown.length) return null;

  const close = (id: string) => {
    const next = [...dismissed, id].slice(-50);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage blocked */
    }
    setDismissed(next);
  };

  return (
    <div className={`space-y-px overflow-hidden ${className}`}>
      {shown.map((a) => {
        const warning = a.tone === "warning";
        const Icon = warning ? AlertTriangle : Megaphone;
        const label = a.link_label || "Learn more";
        const linkClass = "ml-2 inline-block font-bold underline underline-offset-2";
        return (
          <div
            key={a.id}
            role={warning ? "alert" : "status"}
            className={`flex items-start gap-3 px-4 py-2.5 text-sm font-medium ${warning ? "bg-amber-400 text-amber-950" : "bg-blue-600 text-white"}`}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 whitespace-pre-line break-words">
              {a.message}
              {a.link_url &&
                (a.link_url.startsWith("/") ? (
                  <Link to={a.link_url} className={linkClass}>
                    {label}
                  </Link>
                ) : (
                  <a href={a.link_url} target="_blank" rel="noopener noreferrer" className={linkClass}>
                    {label}
                  </a>
                ))}
            </p>
            <button type="button" onClick={() => close(a.id)} aria-label="Close announcement" className="tap shrink-0">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
