import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Globe, X, Loader2 } from "lucide-react";
import {
  PAGE_LANGUAGE,
  COOKIE_NAME,
  AUTO_DETECT_FLAG,
  USER_CHOICE_KEY,
  getCookie,
  setLangCookie,
  clearLangCookie,
  isPageTranslated,
  reloadOnce,
  applyGoogleLang,
  setAppLanguage,
  markNoTranslate,
} from "@/lib/appLanguage";

declare global {
  interface Window {
    googleTranslateElementInit?: () => void;
    google?: {
      translate: {
        TranslateElement: new (
          options: {
            pageLanguage: string;
            includedLanguages?: string;
            autoDisplay: boolean;
          },
          elementId: string
        ) => void;
      };
    };
  }
}

const LANGUAGES = [
  { code: "en", label: "English", flag: "🇺🇸" },
  { code: "es", label: "Español", flag: "🇪🇸" },
  { code: "fr", label: "Français", flag: "🇫🇷" },
  { code: "de", label: "Deutsch", flag: "🇩🇪" },
  { code: "it", label: "Italiano", flag: "🇮🇹" },
  { code: "pt", label: "Português", flag: "🇵🇹" },
  { code: "nl", label: "Nederlands", flag: "🇳🇱" },
  { code: "pl", label: "Polski", flag: "🇵🇱" },
  { code: "hu", label: "Magyar", flag: "🇭🇺" },
  { code: "ro", label: "Română", flag: "🇷🇴" },
  { code: "sv", label: "Svenska", flag: "🇸🇪" },
  { code: "el", label: "Ελληνικά", flag: "🇬🇷" },
  { code: "cs", label: "Čeština", flag: "🇨🇿" },
  { code: "uk", label: "Українська", flag: "🇺🇦" },
  { code: "ru", label: "Русский", flag: "🇷🇺" },
  { code: "tr", label: "Türkçe", flag: "🇹🇷" },
  { code: "ar", label: "العربية", flag: "🇸🇦" },
  { code: "he", label: "עברית", flag: "🇮🇱" },
  { code: "hi", label: "हिन्दी", flag: "🇮🇳" },
  { code: "bn", label: "বাংলা", flag: "🇧🇩" },
  { code: "zh-CN", label: "中文 (简体)", flag: "🇨🇳" },
  { code: "ja", label: "日本語", flag: "🇯🇵" },
  { code: "ko", label: "한국어", flag: "🇰🇷" },
  { code: "vi", label: "Tiếng Việt", flag: "🇻🇳" },
  { code: "th", label: "ไทย", flag: "🇹🇭" },
  { code: "id", label: "Bahasa Indonesia", flag: "🇮🇩" },
  { code: "sw", label: "Kiswahili", flag: "🇰🇪" },
];

const HIDE_ON_PREFIXES = ["/dashboard"];

function loadGoogleTranslateScript() {
  if (document.getElementById("google-translate-script")) return;

  window.googleTranslateElementInit = () => {
    if (!window.google?.translate) return;
    new window.google.translate.TranslateElement(
      {
        pageLanguage: PAGE_LANGUAGE,
        includedLanguages: LANGUAGES.map((l) => l.code).join(","),
        autoDisplay: false,
      },
      "google_translate_element"
    );
  };

  const script = document.createElement("script");
  script.id = "google-translate-script";
  script.src =
    "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
  script.async = true;
  document.body.appendChild(script);
}

function applyAndVerify(code: string) {
  let tries = 0;
  const poll = setInterval(() => {
    tries += 1;
    if (applyGoogleLang(code) || tries >= 25) clearInterval(poll);
  }, 200);
  if (applyGoogleLang(code)) clearInterval(poll);

  setTimeout(() => {
    const ok = code === PAGE_LANGUAGE ? !isPageTranslated() : isPageTranslated();
    if (!ok) {
      if (code === PAGE_LANGUAGE) clearLangCookie();
      reloadOnce();
    }
  }, 5000);
}

type EngineState = "loading" | "ready" | "failed";

export default function LanguageSwitcher() {
  const { pathname } = useLocation();
  const [current, setCurrent] = useState("en");
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [engine, setEngine] = useState<EngineState>("loading");

  const rootRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef("en");

  const routeHidden = HIDE_ON_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + "/")
  );
  const hidden = routeHidden || dismissed;

  const setLang = (code: string) => {
    currentRef.current = code;
    setCurrent(code);
  };

  useEffect(() => {
    loadGoogleTranslateScript();
    let tries = 0;
    const id = setInterval(() => {
      tries += 1;
      const combo = document.querySelector<HTMLSelectElement>(".goog-te-combo");
      if (combo && combo.options.length > 1) {
        setEngine("ready");
        clearInterval(id);
      } else if (tries >= 66) {
        setEngine("failed");
        clearInterval(id);
      }
    }, 300);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const suppressBanner = () => {
      if (document.body.style.top && document.body.style.top !== "0px") {
        document.body.style.top = "0px";
      }
      document
        .querySelectorAll<HTMLElement>(
          'iframe.goog-te-banner-frame, iframe[id^="goog-gt-tt"], .goog-te-banner-frame, .goog-te-gadget, .goog-te-gadget-icon, .skiptranslate iframe, body > .skiptranslate'
        )
        .forEach((el) => {
          el.style.display = "none";
          el.style.visibility = "hidden";
          el.style.height = "0px";
        });
      markNoTranslate(document);
    };

    const bannerObserver = new MutationObserver(suppressBanner);
    bannerObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ["style", "class"],
      childList: true,
      subtree: true,
    });
    suppressBanner();

    // Protect money nodes only — do not force full-page retranslate on every DOM insert
    const moneyObserver = new MutationObserver(() => {
      markNoTranslate(document);
    });
    moneyObserver.observe(document.body, { childList: true, subtree: true });

    const cookieVal = getCookie(COOKIE_NAME);
    if (cookieVal) {
      const to = cookieVal.split("/")[2];
      if (to && to !== PAGE_LANGUAGE) {
        setLang(to);
        document.documentElement.setAttribute("lang", to);
        applyAndVerify(to);
      }
      return () => {
        bannerObserver.disconnect();
        moneyObserver.disconnect();
      };
    }

    if (
      !sessionStorage.getItem(AUTO_DETECT_FLAG) &&
      !localStorage.getItem(USER_CHOICE_KEY)
    ) {
      sessionStorage.setItem(AUTO_DETECT_FLAG, "1");
      const browserLang = (navigator.language || "en").toLowerCase();
      const short = browserLang.split("-")[0];
      const supported = LANGUAGES.find(
        (l) =>
          l.code.toLowerCase() === browserLang || l.code.toLowerCase() === short
      );
      if (supported && supported.code !== PAGE_LANGUAGE) {
        setLangCookie(supported.code);
        setLang(supported.code);
        document.documentElement.setAttribute("lang", supported.code);
        applyAndVerify(supported.code);
      }
    }

    return () => {
      bannerObserver.disconnect();
      moneyObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    if (hidden) setOpen(false);
  }, [hidden]);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  function selectLanguage(code: string) {
    setOpen(false);
    if (code === current) return;
    setLang(code);
    setAppLanguage(code);
  }

  function dismiss() {
    setOpen(false);
    setDismissed(true);
  }

  const currentLang = LANGUAGES.find((l) => l.code === current) ?? LANGUAGES[0];

  return (
    <div ref={rootRef} className="fixed bottom-4 left-4 z-[9999]">
      <div
        id="google_translate_element"
        className="absolute w-px h-px overflow-hidden opacity-0 pointer-events-none"
        aria-hidden
      />

      {!hidden && (
        <>
          {open && (
            <div
              role="listbox"
              aria-label="Select language"
              className="absolute bottom-full left-0 mb-2 w-64 max-h-80 overflow-y-auto rounded-xl border border-black/10 bg-white shadow-xl py-1 notranslate"
              translate="no"
            >
              {engine === "loading" && (
                <div className="flex items-center gap-2 px-4 py-2 text-xs text-black/60">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading translation…
                </div>
              )}
              {engine === "failed" && (
                <div className="flex items-center justify-between gap-2 px-4 py-2 text-xs text-black/70">
                  <span>Translation unavailable</span>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="rounded-md border border-black/15 px-2 py-1 font-medium hover:bg-black/5"
                  >
                    Retry
                  </button>
                </div>
              )}

              {LANGUAGES.map((lang) => {
                const disabled = engine !== "ready" && lang.code !== PAGE_LANGUAGE;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="option"
                    aria-selected={lang.code === current}
                    disabled={disabled}
                    onClick={() => selectLanguage(lang.code)}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left text-[15px] transition-colors ${
                      disabled ? "opacity-40 cursor-not-allowed" : "hover:bg-black/5"
                    } ${lang.code === current ? "bg-black/[0.04] font-medium" : ""}`}
                  >
                    <span className="text-lg leading-none shrink-0">{lang.flag}</span>
                    <span className="text-[#111] truncate">{lang.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-haspopup="listbox"
              className="flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 backdrop-blur px-3.5 py-2.5 text-white shadow-lg hover:bg-black/80 transition-colors"
            >
              <Globe className={`w-4 h-4 ${engine === "loading" ? "animate-pulse" : ""}`} />
              <span className="text-lg leading-none">{currentLang.flag}</span>
              <span className="text-[10px] text-white/70">▼</span>
            </button>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Hide language selector"
              className="absolute -top-2 -left-2 flex h-5 w-5 items-center justify-center rounded-full border border-white/20 bg-black/85 text-white shadow hover:bg-black"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
