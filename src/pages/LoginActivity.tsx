import { useEffect, useMemo, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Clock, Globe, MapPin, Monitor, ShieldCheck, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { fetchLoginEvents, getDeviceId, recordLoginActivity, type LoginEntry } from "@/lib/loginActivity";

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
  const [fromServer, setFromServer] = useState(true);
  const [loading, setLoading] = useState(true);
  const deviceId = useMemo(getDeviceId, []);

  useEffect(() => {
    if (!user) return;
    recordLoginActivity(user.id, user.email || "");
    let cancelled = false;
    // small delay so a sign-in recorded a moment ago is included
    const t = window.setTimeout(async () => {
      const r = await fetchLoginEvents(user.id);
      if (cancelled) return;
      setItems(r.items);
      setFromServer(r.fromServer);
      setLoading(false);
    }, 900);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [user]);

  const groups = useMemo(() => {
    const map = new Map<string, LoginEntry[]>();
    items.forEach((it) => map.set(dayLabel(it.at), [...(map.get(dayLabel(it.at)) || []), it]));
    return Array.from(map.entries());
  }, [items]);
  const deviceCount = useMemo(() => new Set(items.map((i) => i.deviceId || i.device)).size, [items]);

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-40 pt-2 md:pb-10">
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => navigate("/dashboard/settings")} aria-label="Back to settings"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-foreground transition active:scale-95">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="font-display text-2xl font-bold">Login activity</h1>
          <p className="text-sm text-muted-foreground">Every time your account was opened.</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-3xl border border-border/60 bg-card p-4 shadow-card">
          <p className="text-xs text-muted-foreground">Sign-ins</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">{items.length}</p>
        </div>
        <div className="rounded-3xl border border-border/60 bg-card p-4 shadow-card">
          <p className="text-xs text-muted-foreground">Devices</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">{deviceCount}</p>
        </div>
      </div>

      {!fromServer && !loading && (
        <p className="rounded-2xl bg-amber-500/10 px-4 py-3 text-xs text-amber-600">
          Showing this device only. Full history isn't available right now.
        </p>
      )}

      {loading ? (
        <div className="space-y-3" role="status" aria-label="Loading">
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      ) : groups.length === 0 ? (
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
                const mine = !!it.deviceId && it.deviceId === deviceId;
                return (
                  <div key={it.id || `${it.at}-${i}`} className="flex items-center gap-4 px-4 py-3.5">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-medium">{it.device}</p>
                        {mine && <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600">This device</span>}
                      </div>
                      <p className="text-sm text-muted-foreground">{timeLabel(it.at)}</p>
                      {(it.location || it.ip) && (
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                          {it.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{it.location}</span>}
                          {it.ip && <span className="inline-flex items-center gap-1"><Globe className="h-3 w-3" />{it.ip}</span>}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}

      <div className="flex items-start gap-3 rounded-3xl border border-border/60 bg-card p-4 shadow-card">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">Don't recognise a sign-in?</p>
          <p className="mt-0.5 text-muted-foreground">Change your password and sign out of every device.</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate("/dashboard/settings")}>Open settings</Button>
        </div>
      </div>
    </div>
  );
};

export default LoginActivity;
