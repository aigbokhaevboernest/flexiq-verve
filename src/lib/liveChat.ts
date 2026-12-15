import { useLayoutEffect } from "react";

const w = window as any;
const BASE = import.meta.env.VITE_CHATWOOT_BASE_URL as string | undefined;
const TOKEN = import.meta.env.VITE_CHATWOOT_WEBSITE_TOKEN as string | undefined;

const root = () => document.documentElement;

// html.chat-hidden hides the bubble AND the window.
// html.chat-no-bubble hides only the bubble (see index.html), so the window can
// open from the page's own chat icon without the bubble ever being drawn.
const reveal = () => {
  root().classList.add("chat-no-bubble");
  root().classList.remove("chat-hidden");
};

// Hides the bubble (and the window, unless closeWindow is false)
export const hideLiveChat = (closeWindow = true) => {
  try {
    const cw = w.$chatwoot;
    if (closeWindow) cw?.toggle?.("close");
    cw?.toggleBubbleVisibility?.("hide");
  } catch {
    /* SDK not ready */
  }
  root().classList.add("chat-hidden");
  root().classList.remove("chat-no-bubble");
};

// Keeps the Chatwoot bubble hidden on a page. The chat only appears when the
// visitor taps the page's own chat icon (openLiveChat).
export const useHiddenLiveChat = () => {
  useLayoutEffect(() => {
    hideLiveChat();
    // $chatwoot may not exist yet on first paint: hide again once it is ready
    const onReady = () => hideLiveChat(false);
    window.addEventListener("chatwoot:ready", onReady);
    return () => {
      window.removeEventListener("chatwoot:ready", onReady);
      hideLiveChat();
    };
  }, []);
};

// After the visitor closes the chat window, hide everything again. The bubble
// is already CSS-hidden (chat-no-bubble), so the poll delay can't show a flicker.
const hideWhenClosed = (cw: any) => {
  let wasOpen = false;
  const id = window.setInterval(() => {
    if (cw.isOpen) {
      wasOpen = true;
      return;
    }
    if (wasOpen) {
      window.clearInterval(id);
      hideLiveChat(false);
    }
  }, 150);
  window.setTimeout(() => window.clearInterval(id), 30 * 60 * 1000);
};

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
    // Nothing is revealed until the widget is ready to open
    if (!w.$chatwoot) loadSdk();
    const cw = await waitForChatwoot(6000);
    if (!cw) return false;

    // Instant when the widget has already loaded (the normal case)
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

    // Show the window only. Never call toggleBubbleVisibility("show") here:
    // that is what made the bubble flash before the window opened.
    reveal();
    cw.toggle?.("open");
    hideWhenClosed(cw);
    return true;
  } catch {
    return false;
  }
};
