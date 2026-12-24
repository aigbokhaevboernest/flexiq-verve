import { forwardRef, useCallback, useEffect, useId, useState } from "react";
import { ClipboardPaste } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";

type Props = {
  value: string;
  onChange: (raw: string) => void;
  length?: number;
  error?: boolean;
  disabled?: boolean;
  label?: string;
};

/**
 * Segmented code input. One real <input> sits invisibly on top of the boxes,
 * so typing, paste, backspace and the phone's "code from SMS/email" autofill all just work.
 * - each digit pops in as it is typed
 * - the focus ring glides from box to box
 * - the row shakes when the code is wrong
 * - paste keeps only the digits (so "123 456" or "Your code is 123456" works)
 */
export const OtpBoxes = forwardRef<HTMLInputElement, Props>(function OtpBoxes(
  { value, onChange, length = 6, error = false, disabled = false, label = "Confirmation code" },
  ref,
) {
  const [focused, setFocused] = useState(true);
  const uid = useId();
  const reduce = useReducedMotion();
  const activeIndex = Math.min(value.length, length - 1);

  const [pasteFailed, setPasteFailed] = useState(false);

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
    e.preventDefault();
    e.stopPropagation();
    if (digits) onChange(digits);
  };

  // Paste anywhere on the page (even if the hidden input lost focus) fills the boxes.
  const onWindowPaste = useCallback(
    (e: ClipboardEvent) => {
      // The input's own paste handler already dealt with it (avoids filling twice)
      if (disabled || e.defaultPrevented) return;
      const digits = (e.clipboardData?.getData("text") ?? "").replace(/\D/g, "").slice(0, length);
      if (!digits) return;
      e.preventDefault();
      onChange(digits);
    },
    [disabled, length, onChange],
  );
  useEffect(() => {
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [onWindowPaste]);

  // Tap-to-paste button: phones often don't show a paste menu on the invisible input.
  const pasteFromClipboard = async () => {
    setPasteFailed(false);
    try {
      const text = await navigator.clipboard.readText();
      const digits = text.replace(/\D/g, "").slice(0, length);
      if (digits) onChange(digits);
      else setPasteFailed(true);
    } catch {
      setPasteFailed(true);
    }
  };

  return (
    <div className="relative">
      <motion.div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}
        animate={error && !reduce ? { x: [0, -8, 8, -5, 5, 0] } : { x: 0 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
      >
        {Array.from({ length }).map((_, i) => {
          const char = value[i];
          const isActive = focused && i === activeIndex && !disabled && !error;
          return (
            <div
              key={i}
              className={`relative flex h-14 items-center justify-center rounded-xl border font-mono text-2xl font-semibold text-white transition-colors duration-200 ${
                error
                  ? "border-red-400/70 bg-red-500/10"
                  : char
                    ? "border-white/25 bg-white/10"
                    : "border-white/10 bg-white/[0.04]"
              }`}
            >
              {isActive && (
                <motion.span
                  aria-hidden
                  layoutId={`${uid}-otp-active`}
                  transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 36 }}
                  className="pointer-events-none absolute -inset-px rounded-xl border-2 border-[hsl(212_72%_58%)] shadow-[0_0_0_4px_rgba(74,144,226,0.22)]"
                />
              )}
              {char && (
                <motion.span
                  key={`${i}-${char}`}
                  className="relative"
                  initial={reduce ? false : { scale: 0.4, opacity: 0, y: 8 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  transition={{ type: "spring", stiffness: 600, damping: 26 }}
                >
                  {char}
                </motion.span>
              )}
              {isActive && !char && <span className="absolute h-6 w-px animate-pulse bg-[hsl(205_80%_72%)]" />}
            </div>
          );
        })}
      </motion.div>

      <input
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onPaste={handlePaste}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        disabled={disabled}
        aria-label={label}
        aria-invalid={error}
        // Not opacity-0: iPhone Safari hides the Paste menu on fully transparent inputs.
        // The text and caret are transparent instead, so the input is still "visible" to iOS.
        className="absolute inset-0 h-full w-full cursor-text border-0 bg-transparent p-0 text-[16px] text-transparent caret-transparent outline-none selection:bg-transparent"
        style={{ WebkitTextFillColor: "transparent" }}
      />

      <button
        type="button"
        onClick={pasteFromClipboard}
        disabled={disabled}
        className="mx-auto mt-3 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
      >
        <ClipboardPaste className="h-3.5 w-3.5" />
        Paste code
      </button>
      {pasteFailed && (
        <p className="mt-1 text-center text-[11px] text-white/50">
          Couldn't read your clipboard. Press and hold in the boxes above and choose Paste.
        </p>
      )}
    </div>
  );
});

export default OtpBoxes;
