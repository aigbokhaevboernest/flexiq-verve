import { useEffect } from "react";
import { toast } from "sonner";

/**
 * Tells people with the app already open when a newer version has been deployed.
 *
 * The app is a single page, so an open tab keeps running the code it first loaded, even after we
 * release a fix. Every few minutes (and whenever the tab comes back into view) this reads the
 * live index.html, compares the name of its main script with the one this tab loaded, and shows a
 * "Reload" prompt when they differ. Does nothing in development (no hashed script there).
 */
const mainScript = (html: string): string | null => {
  const m = html.match(/<script[^>]+type="module"[^>]+src="([^"]*\/assets\/[^"]+\.js)"/);
  return m ? m[1] : null;
};

const UpdateNotice = () => {
  useEffect(() => {
    const loaded = Array.from(document.scripts)
      .map((s) => s.getAttribute("src") || "")
      .find((src) => /\/assets\/.+\.js$/.test(src));
    if (!loaded) return; // dev server or unusual host: nothing to compare

    let shown = false;
    let stopped = false;

    const check = async () => {
      if (shown || stopped || document.visibilityState !== "visible") return;
      try {
        const res = await fetch(`/index.html?v=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const live = mainScript(await res.text());
        if (live && live !== loaded) {
          shown = true;
          toast("A new version is available", {
            description: "Reload to get the latest fixes. Your work in other pages is not affected.",
            duration: Infinity,
            action: { label: "Reload", onClick: () => window.location.reload() },
          });
        }
      } catch {
        /* offline or blocked: try again later */
      }
    };

    const timer = window.setInterval(check, 5 * 60 * 1000);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    const first = window.setTimeout(check, 30 * 1000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(first);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return null;
};

export default UpdateNotice;
