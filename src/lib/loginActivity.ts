import { supabase } from "@/integrations/supabase/client";
import { sendEmail } from "@/lib/sendEmail";

// Login history. Written to public.login_events (real, cross-device) and mirrored in localStorage
// so Settings can show the latest sign-in instantly and the page still works offline.
const sb = supabase as any;

export type LoginEntry = {
  id?: string;
  at: string;
  device: string;
  ip?: string | null;
  location?: string | null;
  deviceId?: string | null;
};

const localKey = (id: string) => `loginActivity:${id}`;

export const getDeviceId = () => {
  try {
    let id = localStorage.getItem("deviceId");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("deviceId", id);
    }
    return id;
  } catch {
    return "unknown";
  }
};

export const deviceLabel = () => {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
    : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome|CriOS/.test(ua) ? "Chrome"
    : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "Browser";
  return `${os} · ${browser}`;
};

// Best-effort IP + city. If it fails (blocked, offline) the event is still saved without it.
// For a stricter setup, log from a Supabase Edge Function and read the IP from its request headers.
const lookupGeo = async () => {
  try {
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 3500);
    const r = await fetch("https://ipapi.co/json/", { signal: ctrl.signal });
    window.clearTimeout(t);
    if (!r.ok) return null;
    const j = await r.json();
    return { ip: j.ip || null, city: j.city || null, region: j.region || null, country: j.country_name || null };
  } catch {
    return null;
  }
};

// ── local mirror (sync, used for the "latest sign-in" hint in Settings) ──
export const readLoginActivity = (id: string): LoginEntry[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(localKey(id)) || "[]");
    return (Array.isArray(raw) ? raw : [])
      .map((r: any) => ({ at: String(r.at), device: String(r.device || r.note || "This device"), ip: r.ip ?? null, location: r.location ?? null }))
      .filter((r) => !Number.isNaN(Date.parse(r.at)))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  } catch {
    return [];
  }
};

const writeLocal = (id: string, e: LoginEntry) => {
  try {
    localStorage.setItem(localKey(id), JSON.stringify([e, ...readLoginActivity(id)].slice(0, 50)));
  } catch {
    /* ignore */
  }
};

// Once per browser session. Also emails the user the first time a NEW device signs in.
export const recordLoginActivity = (userId: string, email = "") => {
  try {
    if (sessionStorage.getItem(`loginRecorded:${userId}`)) return;
    sessionStorage.setItem(`loginRecorded:${userId}`, "1");
  } catch {
    /* ignore */
  }
  const device = deviceLabel();
  const deviceId = getDeviceId();
  const at = new Date().toISOString();
  writeLocal(userId, { at, device, deviceId });

  void (async () => {
    try {
      const geo = await lookupGeo();
      const location = geo ? [geo.city, geo.country].filter(Boolean).join(", ") : null;

      const { count: total } = await sb.from("login_events").select("id", { count: "exact", head: true }).eq("user_id", userId);
      const { count: onThisDevice } = await sb.from("login_events").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("device_id", deviceId);

      const { error } = await sb.from("login_events").insert({
        user_id: userId,
        device_id: deviceId,
        device,
        user_agent: navigator.userAgent.slice(0, 300),
        ip: geo?.ip ?? null,
        city: geo?.city ?? null,
        region: geo?.region ?? null,
        country: geo?.country ?? null,
      });
      if (error) throw error;

      if ((total || 0) > 0 && (onThisDevice || 0) === 0 && email) {
        await sendEmail({
          email,
          first_name: "",
          subject: "New device sign-in — Flexiq Verve",
          message: `Your account was just opened on a new device.\n\nDevice: ${device}\nLocation: ${location || "Unknown"}\nIP: ${geo?.ip || "Unknown"}\nTime: ${new Date(at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}\n\nIf this was you, no action is needed. If not, change your password and use "Sign out everywhere" in Settings, then contact support@flexiqverve.com.\n\nKind Regards,\nFlexiq Verve Support Team`,
        });
      }
    } catch (e) {
      console.warn("Could not save login event:", e);
    }
  })();
};

// ── full history from the database (falls back to this device's mirror) ──
export const fetchLoginEvents = async (userId: string): Promise<{ items: LoginEntry[]; fromServer: boolean }> => {
  try {
    const { data, error } = await sb.from("login_events").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    if (data && data.length) {
      return {
        fromServer: true,
        items: data.map((r: any) => ({
          id: r.id,
          at: r.created_at,
          device: r.device || "Unknown device",
          ip: r.ip,
          location: [r.city, r.country].filter(Boolean).join(", ") || null,
          deviceId: r.device_id,
        })),
      };
    }
  } catch {
    /* fall through */
  }
  return { items: readLoginActivity(userId), fromServer: false };
};
