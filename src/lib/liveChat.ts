const w = window as any;
const BASE = import.meta.env.VITE_CHATWOOT_BASE_URL as string | undefined;
const TOKEN = import.meta.env.VITE_CHATWOOT_WEBSITE_TOKEN as string | undefined;

// Only used if the Chatwoot script isn't already on the page
const loadSdk = () => {
  if (!BASE || !TOKEN || w.chatwootSDK || document.getElementById("chatwoot-sdk")) return;
  const s = document.createElement("script");
  s.id = "chatwoot-sdk";
  s.src = `${BASE}/packs/js/sdk.js`;
  s.async = true;
  s.onload = () => w.chatwootSDK?.run({ websiteToken: TOKEN, baseUrl: BASE });
  document.head.appendChild(s);
};

const waitForChatwoot = (ms: number) =>
  new Promise<any>((resolve) => {
    if (w.$chatwoot) return resolve(w.$chatwoot);
    const start = Date.now();
    const id = window.setInterval(() => {
      if (w.$chatwoot) {
        window.clearInterval(id);
        resolve(w.$chatwoot);
      } else if (Date.now() - start > ms) {
        window.clearInterval(id);
        resolve(null);
      }
    }, 150);
  });

// Opens the Chatwoot window. Resolves false if it can't be reached.
export const openLiveChat = async (): Promise<boolean> => {
  try {
    if (!w.$chatwoot) loadSdk();
    const cw = await waitForChatwoot(6000);
    if (!cw) return false;

    if (!cw.hasLoaded) {
      await new Promise<void>((resolve) => {
        const t = window.setTimeout(resolve, 4000);
        window.addEventListener(
          "chatwoot:ready",
          () => {
            window.clearTimeout(t);
            resolve();
          },
          { once: true }
        );
      });
    }

    cw.toggleBubbleVisibility?.("show");
    cw.toggle?.("open");
    return true;
  } catch {
    return false;
  }
};
