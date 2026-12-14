// Device-only login history (stored in localStorage). One entry per browser session.
export type LoginEntry = { at: string; device: string };

const key = (id: string) => `loginActivity:${id}`;

export const deviceLabel = () => {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
    : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome|CriOS/.test(ua) ? "Chrome"
    : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "Browser";
  return `${os} · ${browser}`;
};

export const readLoginActivity = (id: string): LoginEntry[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(key(id)) || "[]");
    return (Array.isArray(raw) ? raw : [])
      .map((r: any) => ({ at: String(r.at), device: String(r.device || r.note || "This device") }))
      .filter((r) => !Number.isNaN(Date.parse(r.at)))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  } catch {
    return [];
  }
};

export const recordLoginActivity = (id: string) => {
  try {
    if (sessionStorage.getItem(`loginRecorded:${id}`)) return;
    sessionStorage.setItem(`loginRecorded:${id}`, "1");
    const next = [{ at: new Date().toISOString(), device: deviceLabel() }, ...readLoginActivity(id)].slice(0, 100);
    localStorage.setItem(key(id), JSON.stringify(next));
  } catch {
    /* ignore */
  }
};

export const clearLoginActivity = (id: string) => {
  try {
    localStorage.removeItem(key(id));
  } catch {
    /* ignore */
  }
};
