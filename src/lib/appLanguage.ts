/**
 * Single source of truth for Flexiq language + Google Translate.
 * Settings and LanguageSwitcher must both use these helpers so cookies
 * and localStorage stay consistent and amounts are not re-scrambled.
 */

export const PAGE_LANGUAGE = "en";
export const COOKIE_NAME = "googtrans";
export const AUTO_DETECT_FLAG = "lang_auto_detected";
/** Flag only — value is "1" when the user has chosen a language themselves. */
export const USER_CHOICE_KEY = "lang_user_choice";
export const PREF_LANG_KEY = "pref:lang";
export const RELOAD_GUARD_KEY = "lang_reload_at";

const isIpHost = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host);

export function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function setLangCookie(targetCode: string) {
  const value = `/${PAGE_LANGUAGE}/${targetCode}`;
  const oneYear = 60 * 60 * 24 * 365;
  document.cookie = `${COOKIE_NAME}=${value}; path=/; max-age=${oneYear}`;
  const host = window.location.hostname;
  if (host === "localhost" || isIpHost(host)) return;
  const parts = host.split(".");
  if (parts.length >= 2) {
    const parentDomain = "." + parts.slice(-2).join(".");
    document.cookie = `${COOKIE_NAME}=${value}; path=/; domain=${parentDomain}; max-age=${oneYear}`;
  }
}

export function clearLangCookie() {
  const expire = "Thu, 01 Jan 1970 00:00:00 GMT";
  const host = window.location.hostname;
  const domains: string[] = [""];
  if (host !== "localhost" && !isIpHost(host)) {
    domains.push(`; domain=${host}`, `; domain=.${host}`);
    const parts = host.split(".");
    if (parts.length >= 2) {
      const parent = parts.slice(-2).join(".");
      domains.push(`; domain=${parent}`, `; domain=.${parent}`);
    }
  }
  domains.forEach((d) => {
    document.cookie = `${COOKIE_NAME}=; path=/; expires=${expire}; max-age=0${d}`;
  });
}

export function isPageTranslated(): boolean {
  const cl = document.documentElement.classList;
  return cl.contains("translated-ltr") || cl.contains("translated-rtl");
}

export function reloadOnce() {
  const last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
  if (Date.now() - last < 10000) return;
  sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  window.location.reload();
}

/** Drive Google's hidden .goog-te-combo. Returns false if the widget is not ready. */
export function applyGoogleLang(code: string, force = false): boolean {
  const combo = document.querySelector<HTMLSelectElement>(".goog-te-combo");
  if (!combo || combo.options.length <= 1) return false;
  if (combo.value === code && !force) return true;
  combo.value = code;
  combo.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

/**
 * Apply language from Settings or the floating switcher.
 * Stores pref:lang, marks user choice as "1", sets googtrans, drives the widget.
 */
export function setAppLanguage(code: string): boolean {
  const normalized = (code || PAGE_LANGUAGE).trim() || PAGE_LANGUAGE;
  try {
    localStorage.setItem(PREF_LANG_KEY, JSON.stringify(normalized));
    localStorage.setItem(USER_CHOICE_KEY, "1");
  } catch {
    /* ignore */
  }
  document.documentElement.setAttribute("lang", normalized);

  if (normalized === PAGE_LANGUAGE) {
    clearLangCookie();
  } else {
    setLangCookie(normalized);
  }

  const applied = applyGoogleLang(normalized, true);
  if (!applied) {
    let tries = 0;
    const id = window.setInterval(() => {
      tries += 1;
      if (applyGoogleLang(normalized, true) || tries >= 25) {
        window.clearInterval(id);
        if (tries >= 25) {
          const ok =
            normalized === PAGE_LANGUAGE ? !isPageTranslated() : isPageTranslated();
          if (!ok) reloadOnce();
        }
      }
    }, 200);
  }
  return applied;
}

/** Mark money / currency / amount nodes so Google Translate leaves them alone. */
export function markNoTranslate(root: ParentNode | Document = document) {
  const sel =
    "[data-money], [data-currency], [data-amount], .notranslate, .fmt-money, " +
    "input[inputmode=\"decimal\"], input[inputmode=\"numeric\"], " +
    "input[type=\"number\"], input[type=\"tel\"]";
  root.querySelectorAll?.(sel).forEach((el) => {
    el.classList.add("notranslate");
    el.setAttribute("translate", "no");
  });
  root.querySelectorAll?.("select").forEach((el) => {
    const v = (el as HTMLSelectElement).value || "";
    if (/^[A-Z]{3}$/.test(v) || el.getAttribute("data-currency-select") != null) {
      el.classList.add("notranslate");
      el.setAttribute("translate", "no");
    }
  });
}
