import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { GLASS_REFRACT_MAP } from "./glassRefractMap";
import { Menu as MenuIcon, Wallet, Home, WalletCards, Banknote } from "lucide-react";

const FORCE_DARK_STYLE = false;
const USE_BRAND_COLOR = false;
const BRAND_COLOR = "hsl(var(--primary))";

const items: Array<{
  to: string | null;
  matches: string[];
  exact?: boolean;
  label: string;
  icon: typeof Home;
}> = [
  // "to: null" = not a page: opens the full-screen menu
  { to: null, matches: [], label: "Menu", icon: MenuIcon },
  { to: "/dashboard/receive", matches: ["/dashboard/receive"], label: "Add money", icon: Wallet },
  { to: "/dashboard", matches: ["/dashboard"], exact: true, label: "Home", icon: Home },
  { to: "/dashboard/loans", matches: ["/dashboard/loans"], label: "Loan", icon: Banknote },
  { to: "/dashboard/wallets", matches: ["/dashboard/wallets"], label: "Wallets", icon: WalletCards },
];

const COUNT = items.length;
const SPRING = "cubic-bezier(0.22, 1, 0.36, 1)"; // smooth ease-out, no bounce
const TRACK_H = 56; // full-size track height (bar 64px minus 8px inset)
const COMPACT_BAR_H = 46;
const FULL_BAR_H = 64;
const COMPACT_W_SHRINK = 0.32; // compact bar is 32% narrower

// Frosted glass: no outer shadow. A solid tint plus heavy blur, so anything behind the bar is only a
// soft ghost and never mixes with the icons/labels. A thin rim keeps the edge visible on light pages. Active item is pure white (dark mode) or pure black (light mode).
const THEMES = {
  dark: {
    fg: "255,255,255",
    active: "#FFFFFF",
    pill: "255,255,255",
    pillA: 0.18,
    rimBase: 0.3,
    bar: "linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.05) 55%, rgba(255,255,255,0.10) 100%), rgba(40,40,46,0.34)",
    barShadow:
      "0 0 0 1px rgba(255,255,255,0.28), inset 0 1px 0 rgba(255,255,255,0.55), inset 0 -1px 0 rgba(255,255,255,0.18), inset 0 0 18px rgba(255,255,255,0.12)",
    rimGradient:
      "linear-gradient(135deg, rgba(255,255,255,0.6) 0%, rgba(255,255,255,0.1) 28%, rgba(255,255,255,0.04) 55%, rgba(255,255,255,0.12) 78%, rgba(255,255,255,0.45) 100%)",
    sheen:
      "linear-gradient(115deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0) 32%, rgba(255,255,255,0) 70%, rgba(255,255,255,0.04) 100%)",
    base: 0.75,
  },
  light: {
    fg: "10,10,14",
    active: "#000000",
    pill: "60,60,67",
    pillA: 0.12,
    rimBase: 0.12,
    bar: "linear-gradient(180deg, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0.25) 55%, rgba(255,255,255,0.45) 100%), rgba(236,239,245,0.5)",
    barShadow:
      "0 0 0 1px rgba(15,23,42,0.10), inset 0 1px 0 rgba(255,255,255,1), inset 0 -1px 0 rgba(255,255,255,0.7), inset 0 0 18px rgba(255,255,255,0.5)",
    rimGradient:
      "linear-gradient(135deg, rgba(255,255,255,1) 0%, rgba(255,255,255,0.3) 28%, rgba(255,255,255,0.1) 55%, rgba(255,255,255,0.35) 78%, rgba(255,255,255,0.95) 100%)",
    sheen:
      "linear-gradient(115deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0) 32%, rgba(255,255,255,0) 70%, rgba(255,255,255,0.2) 100%)",
    base: 0.82,
  },
};

type Props = {
  hidden?: boolean;
  onOpenMenu?: () => void;
  /** Pass the menu's open state so the highlight stays on "Menu" while it is open. */
  menuOpen?: boolean;
};

type Sim = {
  x: number;
  v: number;
  target: number;
  p: number;
  pv: number;
  pT: number;
  dragging: boolean;
  raf: number;
  last: number;
  lastPtr: number; // last time a finger touched/moved on the bar (to catch a lost release)
  c: number; // 0 = full size, 1 = compact (icons only)
  cv: number;
  cT: number;
};

// Real "bending" glass needs an SVG filter inside backdrop-filter. Only Chromium (Chrome, Edge, Android)
// renders that; Safari/iOS ignores it, so there the bar stays blur + rim (same look, no bending).
const canBendGlass = () => {
  if (typeof window === "undefined" || typeof CSS === "undefined" || !CSS.supports) return false;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return false;
  if (/Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|Android/i.test(ua)) return false;
  return CSS.supports("backdrop-filter", "url(#flexiq-glass-refract) blur(4px)");
};

export const BottomGlassNav = ({ hidden = false, onOpenMenu, menuOpen }: Props) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const wrapRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const magRef = useRef<HTMLDivElement>(null);
  const cloneRef = useRef<HTMLUListElement>(null);
  const rimRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cloneBtnRefs = useRef<(HTMLDivElement | null)[]>([]);
  const trackW = useRef(0);
  const trackH = useRef(TRACK_H);
  const navRef = useRef<HTMLElement>(null);
  const navW = useRef(0);
  // Compact = icons only, smaller bar. Scrolling down shrinks it; scrolling back up, touching it or
  // reaching the top of the page brings it back to full size.
  const [compact, setCompact] = useState(false);
  // Guards against one tap firing both pointer-up and click
  const lastGo = useRef({ i: -1, t: 0 });
  const menuTimer = useRef<number | undefined>(undefined);

  const [dark, setDark] = useState(
    () =>
      FORCE_DARK_STYLE ||
      (typeof document !== "undefined" &&
        document.documentElement.classList.contains("dark"))
  );
  useEffect(() => {
    if (FORCE_DARK_STYLE) {
      setDark(true);
      return;
    }
    const el = document.documentElement;
    const read = () => setDark(el.classList.contains("dark"));
    read();
    const mo = new MutationObserver(read);
    mo.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  const [bend] = useState(canBendGlass);
  const theme = dark ? THEMES.dark : THEMES.light;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const activeColor = USE_BRAND_COLOR ? BRAND_COLOR : theme.active;
  const activeColorRef = useRef(activeColor);
  activeColorRef.current = activeColor;

  const clean = pathname.replace(/\/$/, "");
  const routeIdx = items.findIndex((i) =>
    i.exact
      ? i.matches.includes(clean)
      : i.matches.some((m) => clean === m || clean.startsWith(m + "/"))
  );
  // While the menu is open, "Menu" (index 0) is the active item.
  const activeIdx = menuOpen ? 0 : routeIdx;
  const activeRef = useRef(activeIdx);
  activeRef.current = activeIdx;
  const routeRef = useRef(routeIdx);
  routeRef.current = routeIdx;
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;

  const shown = !hidden;

  const sim = useRef<Sim>({
    x: Math.max(activeIdx, 0),
    v: 0,
    target: Math.max(activeIdx, 0),
    p: 0,
    pv: 0,
    pT: 0,
    dragging: false,
    raf: 0,
    last: 0,
    lastPtr: 0,
    c: 0,
    cv: 0,
    cT: 0,
  });

  const reduceMotion = useRef(false);
  useEffect(() => {
    reduceMotion.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
  }, []);

  const apply = useCallback(() => {
    const s = sim.current;
    const th = themeRef.current;
    const lens = lensRef.current;
    const mag = magRef.current;
    const clone = cloneRef.current;
    const rim = rimRef.current;
    if (!lens || !mag || !clone || !rim) return;

    // Bar size comes from the same animation value as the highlight and labels,
    // so they always move together (no CSS transition running out of step with it).
    const navWidth = navW.current;
    if (!navWidth) return;
    const c = Math.max(0, Math.min(1, s.c));
    const fullW = Math.min(navWidth, 448);
    const barW = fullW * (1 - COMPACT_W_SHRINK * c);
    const barH = FULL_BAR_H - (FULL_BAR_H - COMPACT_BAR_H) * c;
    const wrapEl = wrapRef.current;
    if (wrapEl) {
      wrapEl.style.width = `${barW.toFixed(2)}px`;
      wrapEl.style.height = `${barH.toFixed(2)}px`;
      wrapEl.style.maxWidth = "none";
      // Icon and label are taken out of the layout and moved with transforms only, so
      // nothing reflows and the icon never jitters while the bar changes size.
      const iconY = (-8 * (1 - c)).toFixed(2);
      const labelY = (6 * (1 - c) + 3).toFixed(2);
      wrapEl.querySelectorAll<HTMLElement>("[data-nav-icon]").forEach((el) => {
        el.style.transform = `translate3d(-50%,calc(-50% + ${iconY}px),0)`;
      });
      wrapEl.querySelectorAll<HTMLElement>("[data-nav-label]").forEach((l) => {
        l.style.opacity = Math.max(0, 1 - c * 2.4).toFixed(2);
        l.style.transform = `translate3d(0,${labelY}px,0)`;
      });
    }
    trackW.current = barW - 8;
    trackH.current = barH - 8;
    const W = trackW.current;
    const slot = W / COUNT;

    const L = Math.max(0, Math.min(1, s.p));
    const sx = 1 + 0.1 * L;
    const sy = 1 + 0.06 * L;

    const w = slot * sx;
    const TH = trackH.current;
    const h = TH * sy;
    let left = (s.x + 0.5) * slot - w / 2;
    left = Math.max(-2, Math.min(W - w + 2, left));
    const top = -(h - TH) / 2;
    lens.style.width = `${w}px`;
    lens.style.height = `${h}px`;
    lens.style.transform = `translate3d(${left}px,${top}px,0)`;
    lens.style.opacity =
      activeRef.current >= 0 || s.dragging || s.p > 0.02 ? "1" : "0";

    lens.style.background = `rgba(${th.pill},${th.pillA * (1 - Math.min(1, L * 1.25))})`;

    clone.style.width = `${W}px`;
    clone.style.height = `${TH}px`;
    clone.style.transform = `translate3d(${-left}px,${-top}px,0)`;
    mag.style.transform = `scale(${1 + 0.2 * L})`;
    mag.style.opacity = String(Math.min(1, L * 1.5));

    clone.style.filter = "none";
    rim.style.boxShadow = [
      `inset 0 0 0 1px rgba(255,255,255,${th.rimBase * (1 - L) + 0.6 * L})`,
      `inset 0 2px 1.5px rgba(255,255,255,${0.5 * L})`,
      `inset 0 -2px 2px rgba(255,255,255,${0.3 * L})`,
    ].join(",");
    lens.style.boxShadow = "none"; // no dark shadow: the bar is clear glass

    btnRefs.current.forEach((el, i) => {
      if (!el) return;
      const prox = Math.max(0, 1 - Math.abs(i - s.x));
      el.style.opacity = String(1 - prox * Math.min(1, L * 1.5));
      el.style.color =
        i === activeRef.current && !s.dragging
          ? activeColorRef.current
          : `rgba(${th.fg},${th.base + (1 - th.base) * prox})`;
    });
    cloneBtnRefs.current.forEach((el, i) => {
      if (!el) return;
      el.style.color =
        i === activeRef.current && !s.dragging
          ? activeColorRef.current
          : `rgb(${th.fg})`;
    });
  }, []);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const read = () => {
      navW.current = el.clientWidth;
      apply();
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [apply]);

  useEffect(() => {
    // Same idea as TikTok / Safari: a short push down shrinks the bar, a short push back up restores it,
    // and the very top of the page always shows the full bar. Reacts straight away, in both directions.
    let lastY = window.scrollY;
    let run = 0; // distance scrolled in the current direction
    let lastFlip = 0;
    const flip = (v: boolean) => {
      const now = performance.now();
      if (now - lastFlip < 120) return; // just enough to stop a double-fire
      lastFlip = now;
      setCompact((cur) => (cur === v ? cur : v));
    };
    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      const d = y - lastY;
      lastY = y;
      if (y <= 24) { run = 0; flip(false); return; }
      if (d === 0 || Math.abs(d) > 600) return; // a page jump (new content / route), not a scroll
      run = Math.sign(d) === Math.sign(run) ? run + d : d;
      if (run > 12) flip(true);
      else if (run < -10) flip(false);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const kick = useCallback(() => {
    const s = sim.current;
    if (s.raf) return;
    s.last = performance.now();

    const step = (t: number) => {
      s.raf = 0; // a frame that throws must never leave the loop blocked
      // A release that never arrived (system gesture, browser toolbar moving) must not leave the highlight stuck
      if (s.dragging && performance.now() - s.lastPtr > 2500) {
        s.dragging = false;
        s.target = Math.max(activeRef.current, 0);
      }
      const dt = Math.min(0.032, (t - s.last) / 1000 || 0.016);
      s.last = t;

      const travel = Math.abs(s.target - s.x);
      s.pT = s.dragging || travel > 0.05 || Math.abs(s.v) > 0.25 ? 1 : 0;

      const k = s.dragging ? 1600 : 1400;
      const c = 2 * Math.sqrt(k); // critical damping: no overshoot
      const pk = s.pT ? 1200 : 800;
      const pc = 2 * Math.sqrt(pk);
      const ck = 1200;
      const cc = 2 * Math.sqrt(ck);
      // small fixed steps keep a very stiff spring stable
      const n = Math.max(1, Math.ceil(dt / 0.004));
      const h = dt / n;
      for (let j = 0; j < n; j++) {
        s.v += (k * (s.target - s.x) - c * s.v) * h;
        s.x += s.v * h;
        s.cv += (ck * (s.cT - s.c) - cc * s.cv) * h;
        s.c += s.cv * h;
        s.pv += (pk * (s.pT - s.p) - pc * s.pv) * h;
        s.p += s.pv * h;
      }

      const settled =
        Math.abs(s.target - s.x) < 0.0005 &&
        Math.abs(s.v) < 0.002 &&
        Math.abs(s.pT - s.p) < 0.001 &&
        Math.abs(s.pv) < 0.002 &&
        Math.abs(s.cT - s.c) < 0.002 &&
        Math.abs(s.cv) < 0.01;

      if (settled) {
        s.x = s.target;
        s.v = 0;
        s.p = s.pT;
        s.pv = 0;
        s.c = s.cT;
        s.cv = 0;
        s.raf = 0;
        apply();
        return;
      }
      apply();
      s.raf = requestAnimationFrame(step);
    };
    s.raf = requestAnimationFrame(step);
  }, [apply]);

  useEffect(() => {
    apply();
  }, [apply, dark, activeIdx]);

  useEffect(() => {
    sim.current.cT = compact ? 1 : 0;
    kick();
  }, [compact, kick]);

  useEffect(
    () => () => {
      cancelAnimationFrame(sim.current.raf);
      sim.current.raf = 0;
      window.clearTimeout(menuTimer.current);
    },
    []
  );

  useEffect(() => {
    const s = sim.current;
    if (s.dragging) return;
    s.target = Math.max(activeIdx, 0);
    kick();
  }, [activeIdx, kick]);

  useEffect(() => {
    if (shown) return;
    const s = sim.current;
    s.dragging = false;
    s.target = Math.max(activeRef.current, 0);
    kick();
  }, [shown, kick]);

  const posFromEvent = (e: React.PointerEvent) => {
    const rect = wrapRef.current!.getBoundingClientRect();
    const slot = (rect.width - 8) / COUNT;
    const f = (e.clientX - rect.left - 4) / slot - 0.5;
    return Math.max(0, Math.min(COUNT - 1, f));
  };

  const go = (i: number) => {
    // One tap fires both pointer-up and click: ignore the second call
    const now = Date.now();
    if (lastGo.current.i === i && now - lastGo.current.t < 400) return;
    lastGo.current = { i, t: now };

    const item = items[i];
    if (item.to === null) {
      // Open the menu AFTER the current pointer/click sequence has finished.
      // Opening it synchronously lets the trailing "click" land on the freshly
      // mounted overlay and close it again, which looked like a bounce-back.
      window.clearTimeout(menuTimer.current);
      menuTimer.current = window.setTimeout(() => onOpenMenu?.(), 24);
      return;
    }
    if (clean !== item.to) navigate(item.to);
  };

  const onDown = (e: React.PointerEvent) => {
    setCompact(false); // touching the bar always brings it back to full size
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = sim.current;
    s.dragging = true;
    s.lastPtr = performance.now();
    s.target = posFromEvent(e);
    kick();
    const i = Math.round(s.target);
    if (items[i].to !== null) go(i);
  };

  const onMove = (e: React.PointerEvent) => {
    const s = sim.current;
    if (!s.dragging) return;
    s.lastPtr = performance.now();
    s.target = posFromEvent(e);
    kick();
  };

  const onUp = (e: React.PointerEvent) => {
    const s = sim.current;
    if (!s.dragging) return;
    const i = Math.round(posFromEvent(e));
    s.dragging = false;
    // Menu isn't a page: stay on it if the parent reports menuOpen,
    // otherwise settle back on the current route's tab.
    s.target =
      items[i].to === null && menuOpenRef.current === undefined
        ? Math.max(routeRef.current, 0)
        : i;
    kick();
    e.preventDefault();
    go(i);
  };

  // However a touch ends (finger lifted elsewhere, system gesture, page started scrolling,
  // app switched), the highlight is released and settles on the current tab instead of hanging.
  useEffect(() => {
    const release = () => {
      const s = sim.current;
      if (!s.dragging) return;
      s.dragging = false;
      s.target = Math.max(activeRef.current, 0);
      kick();
    };
    const onHide = () => { if (document.hidden) release(); };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("touchend", release, { passive: true });
    window.addEventListener("touchcancel", release, { passive: true });
    window.addEventListener("blur", release);
    window.addEventListener("scroll", release, { passive: true });
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("touchend", release);
      window.removeEventListener("touchcancel", release);
      window.removeEventListener("blur", release);
      window.removeEventListener("scroll", release);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [kick]);

  const onCancel = () => {
    const s = sim.current;
    s.dragging = false;
    s.target = Math.max(activeRef.current, 0);
    kick();
  };

  const tabClass = (active: boolean) =>
    `relative flex flex-1 items-center justify-center whitespace-nowrap text-[11px] ${
      active ? "font-semibold" : "font-medium"
    }`;

  // The label's fade/collapse is driven from apply() together with the bar size.
  const renderLabel = (text: string) => (
    <span
      data-nav-label
      className="pointer-events-none absolute inset-x-0 top-1/2 block text-center leading-none"
      style={{ transform: "translate3d(0,6px,0)" }}
    >
      {text}
    </span>
  );

  return (
    <>
      {bend && (
        <svg width="0" height="0" aria-hidden style={{ position: "absolute" }} focusable="false">
          <filter id="flexiq-glass-refract" x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
            <feImage href={GLASS_REFRACT_MAP} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale="46" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
      <nav
        ref={navRef}
        aria-label="Quick actions"
        aria-hidden={!shown}
        className="fixed inset-x-4 z-50 md:hidden"
        style={{
          bottom: "calc(env(safe-area-inset-bottom, 0px) + 18px)",
          transformOrigin: "50% 100%",
          transform: shown
            ? "translate3d(0,0,0)"
            : "translate3d(0,190%,0)",
          opacity: shown ? 1 : 0,
          willChange: "transform, opacity",
          pointerEvents: shown ? "auto" : "none",
          transition: shown
            ? `transform 360ms ${SPRING}, opacity 200ms ease-out`
            : "transform 320ms cubic-bezier(0.4, 0, 1, 1), opacity 220ms ease-in",
        }}
      >
        <div
          ref={wrapRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onLostPointerCapture={() => { if (sim.current.dragging) onCancel(); }}
          className="relative mx-auto select-none"
          style={{ touchAction: "none", width: "100%", maxWidth: 448, height: FULL_BAR_H }}
        >
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background: theme.bar,
              backdropFilter: bend
                ? "url(#flexiq-glass-refract) blur(5px) saturate(1.9)"
                : "blur(16px) saturate(1.9)",
              WebkitBackdropFilter: "blur(16px) saturate(1.9)",
              boxShadow: theme.barShadow,
              isolation: "isolate",
            }}
          >
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{ background: theme.sheen }}
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                padding: 1,
                background: theme.rimGradient,
                WebkitMask:
                  "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
                WebkitMaskComposite: "xor",
                mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
              }}
            />
          </div>

          <div className="absolute inset-1 rounded-full">
            <div
              ref={lensRef}
              aria-hidden
              className="pointer-events-none absolute left-0 top-0 overflow-hidden rounded-full"
              style={{ zIndex: 3, width: `${100 / COUNT}%`, height: TRACK_H, willChange: "transform, width, height" }}
            >
              <div
                ref={magRef}
                className="absolute inset-0"
                style={{ transformOrigin: "50% 50%", opacity: 0 }}
              >
                <ul
                  ref={cloneRef}
                  className="absolute left-0 top-0 grid"
                  style={{
                    gridTemplateColumns: `repeat(${COUNT}, 1fr)`,
                  }}
                >
                  {items.map(({ label, icon: Icon }, i) => {
                    const active = i === activeIdx;
                    return (
                      <li key={label} className="flex">
                        <div
                          ref={(el) => {
                            cloneBtnRefs.current[i] = el;
                          }}
                          className={tabClass(active)}
                        >
                          <span data-nav-icon className="absolute left-1/2 top-1/2 block h-[21px] w-[21px]" style={{ transform: "translate3d(-50%,-50%,0)" }}>
                            <Icon className="block h-[21px] w-[21px]" strokeWidth={2.25} fill={active ? "currentColor" : "none"} fillOpacity={active ? 0.9 : 0} />
                          </span>
                          {renderLabel(label)}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div ref={rimRef} className="absolute inset-0 rounded-full" />
            </div>

            <ul
              className="absolute inset-0 z-[2] grid"
              style={{ gridTemplateColumns: `repeat(${COUNT}, 1fr)` }}
            >
              {items.map(({ label, icon: Icon }, i) => {
                const active = i === activeIdx;
                return (
                  <li key={label} className="flex">
                    <button
                      type="button"
                      ref={(el) => {
                        btnRefs.current[i] = el;
                      }}
                      className={tabClass(active)}
                      onClick={() => go(i)}
                    >
                      <span data-nav-icon className="absolute left-1/2 top-1/2 block h-[21px] w-[21px]" style={{ transform: "translate3d(-50%,-50%,0)" }}>
                        <Icon className="block h-[21px] w-[21px]" strokeWidth={2.25} fill={active ? "currentColor" : "none"} fillOpacity={active ? 0.9 : 0} />
                      </span>
                      {renderLabel(label)}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </nav>
    </>
  );
};
