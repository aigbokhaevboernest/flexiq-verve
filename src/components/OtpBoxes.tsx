import { forwardRef, useState } from "react";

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
 */
export const OtpBoxes = forwardRef<HTMLInputElement, Props>(function OtpBoxes(
  { value, onChange, length = 6, error = false, disabled = false, label = "Confirmation code" },
  ref,
) {
  const [focused, setFocused] = useState(true);
  const activeIndex = Math.min(value.length, length - 1);

  return (
    <div className="relative">
      <div className="grid gap-2 sm:gap-3" style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}>
        {Array.from({ length }).map((_, i) => {
          const char = value[i];
          const isActive = focused && i === activeIndex && !disabled;
          return (
            <div
              key={i}
              className={`relative flex h-14 items-center justify-center rounded-xl border font-mono text-2xl font-semibold text-white transition-colors duration-150 sm:h-16 sm:text-3xl ${
                error
                  ? "border-red-400/70 bg-red-500/10"
                  : isActive
                    ? "border-[hsl(212_72%_58%)] bg-white/10 ring-4 ring-[rgba(74,144,226,0.25)]"
                    : char
                      ? "border-white/25 bg-white/10"
                      : "border-white/10 bg-white/[0.04]"
              }`}
            >
              {char}
              {isActive && !char && <span className="absolute h-6 w-px animate-pulse bg-[hsl(205_80%_72%)]" />}
            </div>
          );
        })}
      </div>

      <input
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // Pasting "123 456", "123-456" or a code with spaces/line breaks: keep only the digits.
        // (A maxLength on the input would cut the text BEFORE we could clean it, so there is none.)
        onPaste={(e) => {
          e.preventDefault();
          const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
          if (digits) onChange(digits);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        disabled={disabled}
        aria-label={label}
        aria-invalid={error}
        className="absolute inset-0 h-full w-full cursor-text opacity-0"
      />
    </div>
  );
});

export default OtpBoxes;
