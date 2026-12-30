import { supabase } from "@/integrations/supabase/client";

// Sends unexpected errors to the admin panel's "App errors" page.
// Never throws, never blocks the app, and sends no passwords, codes or page parameters:
// only the message, a short stack and the page path.

const MAX_PER_PAGE_LOAD = 15;
const seen = new Set<string>();
let sent = 0;

// Things that are not bugs in our code
const IGNORE = [
  /ResizeObserver loop/i,
  /^script error\.?$/i,
  /AbortError/i,
  /Failed to fetch/i,
  /Load failed/i,
  /NetworkError/i,
  /Network request failed/i,
  /The operation was aborted/i,
  /cancelled|canceled/i,
  /Non-Error promise rejection/i,
  /google.?translate|translate\.goog/i,
];

const toText = (e: unknown): { message: string; stack?: string } => {
  if (e instanceof Error) return { message: e.message || e.name, stack: e.stack };
  if (typeof e === "string") return { message: e };
  try {
    return { message: JSON.stringify(e)?.slice(0, 500) ?? String(e) };
  } catch {
    return { message: String(e) };
  }
};

export function reportError(error: unknown, kind: "error" | "promise" | "render" = "error") {
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const { message, stack } = toText(error);
    if (!message || IGNORE.some((r) => r.test(message))) return;
    const key = `${kind}:${message}:${(stack ?? "").split("\n")[1] ?? ""}`;
    if (seen.has(key) || sent >= MAX_PER_PAGE_LOAD) return;
    seen.add(key);
    sent += 1;
    void Promise.resolve(
      (supabase as any).rpc("report_client_error", {
        p_message: message.slice(0, 500),
        p_stack: stack ? stack.slice(0, 4000) : null,
        p_url: typeof location !== "undefined" ? location.pathname : null, // path only: no query or hash
        p_kind: kind,
      }),
    ).catch(() => {});
  } catch {
    /* reporting must never cause an error of its own */
  }
}

let started = false;
export function initErrorReporting() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("error", (ev) => {
    // Failed <img>/<script> loads arrive here without an error object
    if (!ev.error && !ev.message) return;
    reportError(ev.error ?? ev.message, "error");
  });
  window.addEventListener("unhandledrejection", (ev) => reportError(ev.reason, "promise"));
}
