import { useEffect, useRef } from "react";

type Props = {
  length: number;
  disabled?: boolean;
  onDigits: (digits: string) => void;
  label?: string;
};

/**
 * Sits on top of PIN / code boxes (the parent must be `relative`) so a code can be pasted:
 * - a real, focusable input (inputMode="none": no keyboard pops up) so iPhone Safari shows
 *   Paste on a long-press — it is NOT opacity-0, which hides that menu
 * - pasting anywhere on the page also fills the boxes (desktop Ctrl/Cmd+V)
 * - keeps only the digits, so "Your code is 123 456" works
 */
export const PasteOverlay = ({ length, disabled = false, onDigits, label = "Paste code" }: Props) => {
  const ref = useRef<HTMLInputElement>(null);
  const cb = useRef(onDigits);
  cb.current = onDigits;

  const clean = (t: string) => t.replace(/\D/g, "").slice(0, length);

  useEffect(() => {
    if (disabled) return;
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return; // the input already handled it
      const digits = clean(e.clipboardData?.getData("text") ?? "");
      if (!digits) return;
      e.preventDefault();
      cb.current(digits);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, length]);

  return (
    <input
      ref={ref}
      type="text"
      inputMode="none"
      autoComplete="off"
      autoCorrect="off"
      value=""
      disabled={disabled}
      aria-label={label}
      onPaste={(e) => {
        e.preventDefault();
        const digits = clean(e.clipboardData.getData("text"));
        if (digits) cb.current(digits);
      }}
      onChange={(e) => {
        // iOS "Paste" can arrive as a normal change event. Typed keys are handled elsewhere.
        const type = (e.nativeEvent as InputEvent).inputType;
        if (type === "insertText" || type === "deleteContentBackward") return;
        const digits = clean(e.target.value);
        if (digits) cb.current(digits);
      }}
      className="absolute inset-0 z-10 h-full w-full border-0 bg-transparent p-0 text-[16px] text-transparent caret-transparent outline-none selection:bg-transparent"
      style={{ WebkitTextFillColor: "transparent" }}
    />
  );
};

export default PasteOverlay;
