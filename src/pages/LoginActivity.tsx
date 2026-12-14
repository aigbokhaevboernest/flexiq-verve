import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, Clock, Monitor, Smartphone } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

type Item = { at: string; note: string; device?: string };

const LoginActivity = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    try {
      const key = `loginActivity:${user?.id || "anon"}`;
      const raw = localStorage.getItem(key);
      if (raw) setItems(JSON.parse(raw));
      else {
        const seed: Item[] = [
          { at: new Date().toISOString(), note: "This device · current session", device: "mobile" },
        ];
        setItems(seed);
        localStorage.setItem(key, JSON.stringify(seed));
      }
    } catch {}
  }, [user?.id]);

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-36 pt-2 md:pb-10">
      <div>
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-muted"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <h1 className="mt-5 font-display text-2xl font-bold sm:text-3xl">Login activity</h1>
        <p className="mt-1 text-sm text-muted-foreground">Recent unlocks and sessions on your account.</p>
      </div>

      <div className="divide-y divide-border/50 overflow-hidden rounded-3xl border border-border/60 bg-card shadow-card">
        {items.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">No activity recorded yet.</div>
        ) : (
          items.map((item, i) => {
            const Icon = (item.device || "").includes("desktop") ? Monitor : Smartphone;
            return (
              <div key={i} className="flex items-center gap-4 px-4 py-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold">{item.note}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {new Date(item.at).toLocaleString()}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default LoginActivity;
