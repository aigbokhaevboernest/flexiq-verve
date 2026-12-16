import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect } from "react";

// Sign-in success screen, shown after the digit sheet slides away.
// Timeline (seconds):
//   0.10-0.35  white overlay fades in (covers the sliding sheet before anything draws)
//   0.30-0.80  ring draws in the theme accent (same colour as the avatar ring)
//   0.75-0.95  ring turns green, soft green fill blooms, the badge pops
//   0.80-1.10  check strokes in
//   0.85-1.60  one halo pulse expands and fades
//   0.95-1.40  title, then subtitle, fade up
//   1.40-1.70  finished state holds, then the PIN page navigates
// PIN_SUCCESS_MS is the single source of truth for how long the page waits (Pin.tsx uses it at every call site).
// It is shorter when the person prefers reduced motion.
const reducedAtLoad =
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
export const PIN_SUCCESS_MS = reducedAtLoad ? 450 : 1700;

const EASE = [0.22, 1, 0.36, 1] as const;
const DRAW = [0.65, 0, 0.35, 1] as const;
const GREEN = "#10b981";

export const PinSuccess = ({
  open,
  title,
  subtitle,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
}) => {
  const reduce = useReducedMotion();
  const d = (s: number) => (reduce ? 0 : s);

  // Tiny haptic tick on phones that support it, in time with the check
  useEffect(() => {
    if (!open || reduce) return;
    const t = window.setTimeout(() => {
      try {
        navigator.vibrate?.([14, 40, 20]);
      } catch {
        /* ignore */
      }
    }, 800);
    return () => window.clearTimeout(t);
  }, [open, reduce]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-white px-8 text-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: d(0.25), delay: d(0.1), ease: "easeOut" } }}
          exit={{ opacity: 0, transition: { duration: d(0.2) } }}
        >
          <div className="relative flex h-28 w-28 items-center justify-center">
            {/* halo: one soft pulse */}
            {!reduce && (
              <motion.span
                aria-hidden
                className="absolute inset-0 rounded-full"
                style={{ background: GREEN }}
                initial={{ opacity: 0, scale: 0.75 }}
                animate={{ opacity: [0, 0.3, 0], scale: [0.75, 1.05, 1.75] }}
                transition={{ delay: 0.85, duration: 0.75, ease: "easeOut", times: [0, 0.25, 1] }}
              />
            )}

            <motion.svg
              viewBox="0 0 100 100"
              className="relative h-full w-full"
              fill="none"
              aria-hidden
              animate={{ scale: reduce ? 1 : [1, 0.95, 1.06, 1] }}
              transition={{ delay: 0.8, duration: 0.5, times: [0, 0.2, 0.65, 1], ease: "easeOut" }}
            >
              {/* faint track */}
              <circle cx="50" cy="50" r="45" stroke="rgba(148,163,184,0.22)" strokeWidth="3" />

              {/* soft green bloom inside the ring */}
              <motion.circle
                cx="50" cy="50" r="38" fill={GREEN}
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 0.12, scale: 1 }}
                transition={{ delay: d(0.75), duration: d(0.4), ease: EASE }}
                style={{ transformOrigin: "50px 50px" }}
              />

              <g transform="rotate(-90 50 50)">
                {/* accent ring draws first */}
                <motion.circle
                  cx="50" cy="50" r="45" strokeWidth="4" strokeLinecap="round"
                  style={{ stroke: "var(--pa, #4aabf0)" }}
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: d(0.3), duration: d(0.5), ease: DRAW }}
                />
                {/* then turns green */}
                <motion.circle
                  cx="50" cy="50" r="45" stroke={GREEN} strokeWidth="4" strokeLinecap="round"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: d(0.75), duration: d(0.2), ease: "easeOut" }}
                />
              </g>

              <motion.path
                d="M32 52 L45 65 L69 38"
                stroke={GREEN} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"
                initial={{ pathLength: 0, opacity: reduce ? 1 : 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{
                  pathLength: { delay: d(0.8), duration: d(0.3), ease: DRAW },
                  opacity: { delay: d(0.8), duration: 0.01 },
                }}
              />
            </motion.svg>
          </div>

          <motion.h2
            className="mt-7 font-display text-2xl font-bold tracking-tight text-slate-900"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: d(0.95), duration: d(0.35), ease: EASE }}
          >
            {title}
          </motion.h2>
          {subtitle && (
            <motion.p
              className="mt-1.5 text-sm text-slate-500"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: d(1.05), duration: d(0.35), ease: EASE }}
            >
              {subtitle}
            </motion.p>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
