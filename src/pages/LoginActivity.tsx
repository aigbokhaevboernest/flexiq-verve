import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Clock, Monitor, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { clearLoginActivity, readLoginActivity, recordLoginActivity, type LoginEntry } from "@/lib/loginActivity";

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const now = new Date();
  const y = new Date();
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric", year: "numeric" });
};
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const isPhone = (s: string) => /iPhone|iPad|Android/.test(s);

const LoginActivity = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [items, setItems] = useState<LoginEntry[]>([]);

  useEffect(() => {
    if (!user) return;
    recordLoginActivity(user.id);
    setItems(readLoginActivity(user.id));
  }, [user]);

  const groups = useMemo(() => {
    const map = new Map<string, LoginEntry[]>();
    items.forEach((it) => map.set(dayLabel(it.at), [...(map.get(dayLabel(it.at)) || []), it]));
    return Array.from(map.entries());
  }, [items]);

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-40 pt-2 md:pb-10">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/dashboard/settings")}
          aria-label="Back to settings"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-foreground transition active:scale-95"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="font-display text-2xl font-bold">Login activity</h1>
          <p className="text-sm text-muted-foreground">Sign-ins recorded on this device.</p>
        </div>
      </div>

      <div className="flex items-center gap-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <ShieldCheck className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-bold tabular-nums">{items.length} sign-in{items.length === 1 ? "" : "s"}</p>
          <p className="text-sm text-muted-foreground">Don't recognise one? Change your password right away.</p>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
          <Clock className="mx-auto mb-2 h-6 w-6" /> No sign-ins recorded yet.
        </div>
      ) : (
        groups.map(([label, list]) => (
          <section key={label} className="space-y-2">
            <h2 className="px-1 text-xs font-semibold text-muted-foreground">{label}</h2>
            <div className="divide-y divide-border/60 overflow-hidden rounded-3xl border border-border/60 bg-card shadow-card">
              {list.map((it, i) => {
                const Icon = isPhone(it.device) ? Smartphone : Monitor;
                const current = items[0] === it;
                return (
                  <div key={`${it.at}-${i}`} className="flex items-center gap-4 px-4 py-3.5">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{it.device}</p>
                      <p className="text-sm text-muted-foreground">{timeLabel(it.at)}</p>
                    </div>
                    {current && (
                      <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600">
                        Latest
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}

      {items.length > 0 && (
        <Button
          variant="outline"
          className="w-full"
          onClick={() => {
            if (user) clearLoginActivity(user.id);
            setItems([]);
          }}
        >
          <Trash2 className="h-4 w-4" /> Clear history on this device
        </Button>
      )}
    </div>
  );
};

export default LoginActivity;
