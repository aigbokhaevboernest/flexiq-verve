import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Send, Wallet, Home, ArrowLeftRight, WalletCards, Banknote } from "lucide-react";
import { useAccount } from "@/hooks/useAccount";
import { SendChooserModal } from "@/components/dashboard/SendChooserModal";
import { showFrozenToast } from "@/lib/frozenToast";

const FORCE_DARK_STYLE = false;
const USE_BRAND_COLOR = false;
const BRAND_COLOR = "hsl(var(--primary))";

const items: Array<{
  to: string | null;
  matches: string[];
  exact?: boolean;
  label: string;
  icon: typeof Send;
}> = [
  { to: null, matches: ["/dashboard/send", "/dashboard/local"], label: "Send", icon: Send },
  { to: "/dashboard/receive", matches: ["/dashboard/receive"], label: "Add money", icon: Wallet },
  { to: "/dashboard", matches: ["/dashboard"], exact: true, label: "Home", icon: Home },
  { to: "/dashboard/loans", matches: ["/dashboard/loans"], label: "Loan", icon: Banknote },
  { to: "/dashboard/wallets", matches: ["/dashboard/wallets"], label: "Wallets", icon: WalletCards },
];

const COUNT = items.length;
const SPRING = "cubic-bezier(0.34, 1.4, 0.64, 1)";
const TRACK_H = 56;

// Real glass: a translucent, blurred bar that shows the page through it.
// Light mode  -> frosted white glass, slate icons, brand-tinted active pill.
// Dark mode   -> smoked glass, white icons, brand-tinted active pill.
// The active pill is translucent too, so the icon + label underneath always stay visible.
type NavTheme = {
  fg: string;
  active: string;
  pillColor: (a: number) => string;
  pillA: number;
  rim: string;
  rimBase: number;
  bar: string;
  barShadow: string;
  rimGradient: string;
  sheen: string;
  base: number;
};

const LIGHT: NavTheme = {
  fg: "30,41,59",
  // Follows the app theme colour live; only 12% darker so pale themes stay readable on light glass
  active: "color-mix(in srgb, hsl(var(--primary)) 88%, #0b1220)",
  pillColor: (a) => `hsl(var(--primary) / ${a})`,
  pillA: 0.2,
  rim: "255,255,255",
  rimBase: 0.7,
  bar: "rgba(255,255,255,0.6)",
  barShadow:
    "0 14px 34px -8px rgba(15,23,42,0.30), 0 2px 8px rgba(15,23,42,0.10), inset 0 1px 0 rgba(255,255,255,0.85), 0 0 0 1px rgba(15,23,42,0.07)",
  rimGradient:
    "linear-gradient(180deg, rgba(255,255,255,0.95), rgba(255,255,255,0.12) 45%, rgba(255,255,255,0.08) 60%, rgba(255,255,255,0.55))",
  sheen: "linear-gradient(180deg, rgba(255,255,255,0.5), rgba(255,255,255,0) 55%)",
  base: 0.74,
};

const DARK: NavTheme = {
  fg: "255,255,255",
  // Follows the app theme colour live
  active: "hsl(var(--primary))",
  pillColor: (a) => `hsl(var(--primary) / ${a})`,
  pillA: 0.22,
  rim: "255,255,255",
  rimBase: 0.35,
  bar: "rgba(22,27,44,0.58)",
  barShadow:
    "0 14px 34px -8px rgba(0,0,0,0.6), 0 2px 8px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.18), 0 0 0 1px rgba(255,255,255,0.10)",
  rimGradient:
    "linear-gradient(180deg, rgba(255,255,255,0.45), rgba(255,255,255,0.05) 45%, rgba(255,255,255,0.03) 60%, rgba(255,255,255,0.22))",
  sheen: "linear-gradient(180deg, rgba(255,255,255,0.14), rgba(255,255,255,0) 55%)",
  base: 0.8,
};

const THEMES = {
  dark: DARK,
  light: LIGHT,
};

type Props = { hidden?: boolean };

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
};

export const BottomGlassNav = ({ hidden = false }: Props) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { data: profile } = useAccount();
  const frozen = !!(profile as any)?.frozen;
  const [sendOpen, setSendOpen] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const magRef = useRef<HTMLDivElement>(null);
  const cloneRef = useRef<HTMLUListElement>(null);
  const rimRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cloneBtnRefs = useRef<(HTMLDivElement | null)[]>([]);
  const trackW = useRef(0);
  // Guards against one tap firing both pointer-up and click
  const lastGo = useRef(0);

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
  const theme = dark ? THEMES.dark : THEMES.light;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const activeColor = USE_BRAND_COLOR ? BRAND_COLOR : theme.active;
  const activeColorRef = useRef(activeColor);
  activeColorRef.current = activeColor;

  const clean = pathname.replace(/\/$/, "");
  const activeIdx = items.findIndex((i) =>
    i.exact
      ? i.matches.includes(clean)
      : i.matches.some((m) => clean === m || clean.startsWith(m + "/"))
  );
  const activeRef = useRef(activeIdx);
  activeRef.current = activeIdx;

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
  });

  const reduceMotion = useRef(false);
  useEffect(() => {
    reduceMotion.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const read = () => {
      trackW.current = el.clientWidth - 8;
      apply();
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = useCallback(() => {
    const s = sim.current;
    const th = themeRef.current;
    const lens = lensRef.current;
    const mag = magRef.current;
    const clone = cloneRef.current;
    const rim = rimRef.current;
    if (!lens || !mag || !clone || !rim) return;

    const W = trackW.current || (wrapRef.current ? wrapRef.current.clientWidth - 8 : 0);
    if (!W) return;
    const slot = W / COUNT;

    const L = Math.max(0, Math.min(1, s.p));
    const speed = Math.abs(s.v);
    const stretch = Math.min(0.12, speed * 0.03);
    const sx = 1 + 0.22 * s.p + stretch;
    const sy = Math.max(0.98, 1 + 0.14 * s.p - stretch * 0.15);

    const w = slot * sx;
    const h = TRACK_H * sy;
    let left = (s.x + 0.5) * slot - w / 2;
    left = Math.max(-3, Math.min(W - w + 3, left));
    const top = -(h - TRACK_H) / 2;
    lens.style.width = `${w}px`;
    lens.style.height = `${h}px`;
    lens.style.transform = `translate3d(${left}px,${top}px,0)`;
    lens.style.opacity =
      activeRef.current >= 0 || s.dragging || s.p > 0.02 ? "1" : "0";

    lens.style.background = th.pillColor(th.pillA * (1 - Math.min(1, L * 1.25)));

    clone.style.width = `${W}px`;
    clone.style.transform = `translate3d(${-left}px,${-top}px,0)`;
    mag.style.transform = `scale(${1 + 0.2 * L})`;
    mag.style.opacity = String(Math.min(1, L * 1.5));

    const f = Math.min(1, L * 0.75 + speed * 0.25);
    clone.style.filter =
      f > 0.05
        ? `drop-shadow(${(1.6 * f).toFixed(2)}px 0 0 rgba(255,40,90,${(0.5 * f).toFixed(2)})) drop-shadow(${(-1.6 * f).toFixed(2)}px 0 0 rgba(0,190,255,${(0.5 * f).toFixed(2)}))`
        : "none";
    rim.style.boxShadow = [
      `inset 0 0 0 1px rgba(${th.rim},${th.rimBase * (1 - L) + (0.55 + 0.3 * f) * L})`,
      `inset 0 2px 1.5px rgba(${th.rim},${0.7 * L})`,
      `inset 0 -2px 2px rgba(${th.rim},${0.45 * L})`,
      `inset 4px 0 5px -1px rgba(0,200,255,${0.5 * f})`,
      `inset -4px 0 5px -1px rgba(255,60,200,${0.5 * f})`,
      `inset 0 -4px 5px -2px rgba(255,220,80,${0.35 * f})`,
    ].join(",");
    lens.style.boxShadow = `0 ${2 + 6 * L}px ${8 + 12 * L}px rgba(0,0,0,${0.1 * L})`;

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

  const kick = useCallback(() => {
    const s = sim.current;
    if (s.raf) return;
    s.last = performance.now();

    const step = (t: number) => {
      const dt = Math.min(0.032, (t - s.last) / 1000 || 0.016);
      s.last = t;

      const travel = Math.abs(s.target - s.x);
      s.pT = s.dragging || travel > 0.05 || Math.abs(s.v) > 0.25 ? 1 : 0;

      const k = s.dragging ? 520 : 240;
      const c = reduceMotion.current
        ? 2 * Math.sqrt(k)
        : s.dragging
        ? 38
        : 21;

      s.v += (k * (s.target - s.x) - c * s.v) * dt;
      s.x += s.v * dt;

      const pk = s.pT ? 420 : 200;
      const pc = s.pT ? 24 : 20;
      s.pv += (pk * (s.pT - s.p) - pc * s.pv) * dt;
      s.p += s.pv * dt;

      const settled =
        Math.abs(s.target - s.x) < 0.0005 &&
        Math.abs(s.v) < 0.002 &&
        Math.abs(s.pT - s.p) < 0.001 &&
        Math.abs(s.pv) < 0.002;

      if (settled) {
        s.x = s.target;
        s.v = 0;
        s.p = s.pT;
        s.pv = 0;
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

  useEffect(() => () => cancelAnimationFrame(sim.current.raf), []);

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
    if (now - lastGo.current < 400) return;
    lastGo.current = now;

    const item = items[i];
    if (item.to === null) {
      if (frozen) {
        // One shared toast (Snowflake icon, shows once)
        showFrozenToast();
        return;
      }
      setSendOpen(true);
      return;
    }
    if (clean !== item.to) navigate(item.to);
  };

  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = sim.current;
    s.dragging = true;
    s.target = posFromEvent(e);
    kick();
  };

  const onMove = (e: React.PointerEvent) => {
    const s = sim.current;
    if (!s.dragging) return;
    s.target = posFromEvent(e);
    kick();
  };

  const onUp = (e: React.PointerEvent) => {
    const s = sim.current;
    if (!s.dragging) return;
    const i = Math.round(posFromEvent(e));
    s.dragging = false;
    s.target = items[i].to === null ? Math.max(activeRef.current, 0) : i;
    kick();
    go(i);
  };

  const onCancel = () => {
    const s = sim.current;
    s.dragging = false;
    s.target = Math.max(activeRef.current, 0);
    kick();
  };

  const tabClass = (active: boolean) =>
    `flex flex-1 flex-col items-center justify-center gap-0.5 whitespace-nowrap text-[11px] ${
      active ? "font-semibold" : "font-medium"
    }`;

  return (
    <>
      <nav
        aria-label="Quick actions"
        aria-hidden={!shown}
        className="fixed inset-x-4 z-50 md:hidden"
        style={{
          bottom: "calc(env(safe-area-inset-bottom, 0px) + 18px)",
          transformOrigin: "50% 100%",
          transform: shown
            ? "translateY(0) scale(1)"
            : "translateY(190%) scale(0.82)",
          opacity: shown ? 1 : 0,
          filter: shown ? "none" : "blur(10px)",
          pointerEvents: shown ? "auto" : "none",
          transition: shown
            ? `transform 650ms ${SPRING}, opacity 300ms ease-out, filter 400ms ease-out`
            : "transform 380ms cubic-bezier(0.4, 0, 1, 1), opacity 260ms ease-in, filter 300ms ease-in",
        }}
      >
        <div
          ref={wrapRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          className="relative mx-auto h-16 max-w-md select-none"
          style={{ touchAction: "none" }}
        >
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background: theme.bar,
              boxShadow: theme.barShadow,
              backdropFilter: "blur(24px) saturate(180%)",
              WebkitBackdropFilter: "blur(24px) saturate(180%)",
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
              style={{ zIndex: 3, width: `${100 / COUNT}%`, height: TRACK_H }}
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
                    height: TRACK_H,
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
                          <Icon
                            className="h-[21px] w-[21px]"
                            strokeWidth={2.25}
                            fill={active ? "currentColor" : "none"}
                            fillOpacity={active ? 0.9 : 0}
                          />
                          {label}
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
                      <Icon
                        className="h-[21px] w-[21px]"
                        strokeWidth={2.25}
                        fill={active ? "currentColor" : "none"}
                        fillOpacity={active ? 0.9 : 0}
                      />
                      {label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </nav>

      <SendChooserModal open={sendOpen} onOpenChange={setSendOpen} />
    </>
  );
};
