import { useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

// Full-screen success moment: a ring draws itself, fills green, the tick draws, a soft ripple
// fades out, then the title and subtitle rise in. About 1.1 seconds end to end.
// Colors default to the PIN page surface (it remaps them in dark mode); pass classes to reuse elsewhere.
export const PIN_SUCCESS_MS = 1150;

const EASE = [0.22, 1, 0.36, 1] as const;
const GREEN = "#10b981";

export const PinSuccess = ({
  open,
  title,
  subtitle,
  surfaceClass = "bg-white",
  titleClass = "text-slate-900",
  subtitleClass = "text-slate-500",
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  surfaceClass?: string;
  titleClass?: string;
  subtitleClass?: string;
}) => {
  const reduce = useReducedMotion();
  const d = (s: number) => (reduce ? 0 : s);

  useEffect(() => {
    if (!open) return;
    try { navigator.vibrate?.([10, 50, 16]); } catch { /* ignore */ }
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="status"
          aria-live="polite"
          className={`fixed inset-0 z-[60] flex flex-col items-center justify-center px-8 text-center ${surfaceClass}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: d(0.22), delay: d(0.06) } }}
          exit={{ opacity: 0, transition: { duration: d(0.25) } }}
        >
          <div className="relative flex h-44 w-44 items-center justify-center">
            {/* soft glow behind the badge */}
            <motion.span
              aria-hidden
              className="absolute inset-0 rounded-full"
              style={{ backgroundColor: "rgba(16,185,129,0.14)" }}
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: d(0.1), duration: d(0.6), ease: EASE }}
            />
            {/* ripple that leaves as the tick lands */}
            <motion.span
              aria-hidden
              className="absolute inset-6 rounded-full border-2"
              style={{ borderColor: "rgba(16,185,129,0.55)" }}
              initial={{ scale: 1, opacity: 0 }}
              animate={{ scale: 1.7, opacity: [0, 0.9, 0] }}
              transition={{ delay: d(0.5), duration: d(0.95), ease: "easeOut" }}
            />

            <svg viewBox="0 0 120 120" className="relative h-28 w-28 overflow-visible" aria-hidden>
              <g transform="rotate(-90 60 60)">
                <motion.circle
                  cx="60" cy="60" r="54" fill="none" stroke={GREEN} strokeWidth="4" strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: d(0.12), duration: d(0.5), ease: EASE }}
                />
              </g>
              <motion.circle
                cx="60" cy="60" r="45" fill={GREEN}
                style={{ originX: 0.5, originY: 0.5 }}
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: d(0.38), type: "spring", stiffness: 260, damping: 18 }}
              />
              <motion.path
                d="M41 61 L54 74 L80 46"
                fill="none" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ delay: d(0.55), duration: d(0.32), ease: "easeOut" }}
              />
            </svg>
          </div>

          <motion.h2
            className={`mt-6 font-display text-[26px] font-bold leading-tight tracking-tight ${titleClass}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: d(0.72), duration: d(0.4), ease: EASE }}
          >
            {title}
          </motion.h2>
          {subtitle && (
            <motion.p
              className={`mt-2 text-sm ${subtitleClass}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: d(0.82), duration: d(0.4), ease: EASE }}
            >
              {subtitle}
            </motion.p>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
