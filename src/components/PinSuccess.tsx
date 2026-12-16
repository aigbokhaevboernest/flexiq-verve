import { Lock, Unlock } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

// Simple sign-in success screen, shown after the digit sheet slides away:
// one ring draws around a padlock, the padlock opens, then a title and a short line fade in.
// It sits on the PIN page surface (white, remapped for dark mode by the PIN page), with no tick marks.
export const PIN_SUCCESS_MS = 1400;

const EASE = [0.22, 1, 0.36, 1] as const;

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

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-white px-8 text-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: d(0.3), delay: d(0.2), ease: "easeOut" } }}
          exit={{ opacity: 0, transition: { duration: d(0.2) } }}
        >
          <div className="relative flex h-24 w-24 items-center justify-center">
            <svg viewBox="0 0 96 96" className="absolute inset-0 h-full w-full" aria-hidden>
              <circle cx="48" cy="48" r="44" fill="none" stroke="rgba(148,163,184,0.25)" strokeWidth="3" />
              <g transform="rotate(-90 48 48)">
                <motion.circle
                  cx="48" cy="48" r="44" fill="none" stroke="#10b981" strokeWidth="3.5" strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: d(0.3), duration: d(0.6), ease: EASE }}
                />
              </g>
            </svg>

            {/* closed padlock, then open padlock */}
            <motion.span
              className="absolute text-slate-400"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: [0, 1, 1, 0], scale: [0.9, 1, 1, 0.8] }}
              transition={{ delay: d(0.3), duration: d(0.75), times: [0, 0.25, 0.75, 1] }}
            >
              <Lock className="h-9 w-9" strokeWidth={1.75} />
            </motion.span>
            <motion.span
              className="absolute text-emerald-500"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: d(0.95), type: "spring", stiffness: 300, damping: 20 }}
            >
              <Unlock className="h-9 w-9" strokeWidth={1.75} />
            </motion.span>
          </div>

          <motion.h2
            className="mt-7 font-display text-2xl font-bold tracking-tight text-slate-900"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: d(0.85), duration: d(0.4), ease: EASE }}
          >
            {title}
          </motion.h2>
          {subtitle && (
            <motion.p
              className="mt-1.5 text-sm text-slate-500"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: d(0.95), duration: d(0.4), ease: EASE }}
            >
              {subtitle}
            </motion.p>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
