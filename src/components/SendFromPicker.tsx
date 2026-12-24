import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { formatMoney } from "@/hooks/useAccount";
import type { SendSource } from "@/hooks/useSendFrom";

// "Primary transfer" shows as "Primary"
const shortLabel = (label: string) => label.replace(/\s+transfer$/i, "");

/** Compact custom "Send from" dropdown. */
export const SendFromPicker = ({
  sources,
  value,
  onChange,
  currency,
}: {
  sources: SendSource[];
  value: string;
  onChange: (k: string) => void;
  currency: string;
}) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  // Close on a tap outside
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  // Only one balance to pay from: nothing to choose, so show nothing
  if (sources.length < 2) return null;

  const current = sources.find((s) => s.key === value) ?? sources[0];
  const badge = (s: SendSource, active: boolean) => (
    <span
      aria-hidden="true"
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
        active ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground ring-1 ring-border"
      }`}
    >
      {shortLabel(s.label).charAt(0).toUpperCase()}
    </span>
  );
  const money = (s: SendSource) => formatMoney(s.balance, s.currency || currency);

  return (
    <div className="flex items-center gap-3">
      <span className="shrink-0 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Send from</span>
      <div
        ref={root}
        className="relative min-w-0 flex-1"
        onKeyDown={(e) => {
          // Up and down arrows move through the options
          if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            const items = Array.from(root.current?.querySelectorAll<HTMLButtonElement>("li button") ?? []);
            const at = items.indexOf(document.activeElement as HTMLButtonElement);
            const step = e.key === "ArrowDown" ? 1 : -1;
            const next = at < 0 ? 0 : (at + step + items.length) % items.length;
            items[next]?.focus();
          }
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
            trigger.current?.focus();
          }
        }}
      >
        <button
          ref={trigger}
          type="button"
          aria-expanded={open}
          aria-label={`Send from ${shortLabel(current.label)}, ${money(current)}`}
          onClick={() => setOpen((o) => !o)}
          className="flex h-11 w-full items-center gap-2 rounded-xl bg-muted px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {badge(current, true)}
          <span className="min-w-0 truncate">{shortLabel(current.label)}</span>
          <span className="ml-auto shrink-0 font-semibold tabular-nums">{money(current)}</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
        </button>

        {open && (
          <ul className="absolute inset-x-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg animate-in fade-in-0 slide-in-from-top-1 motion-reduce:animate-none">
            {sources.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  aria-pressed={s.key === current.key}
                  onClick={() => {
                    onChange(s.key);
                    setOpen(false);
                    trigger.current?.focus();
                  }}
                  className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-sm hover:bg-muted ${s.key === current.key ? "bg-muted" : ""}`}
                >
                  {badge(s, s.key === current.key)}
                  <span className="min-w-0 truncate">{shortLabel(s.label)}</span>
                  <span className="ml-auto shrink-0 font-semibold tabular-nums">{money(s)}</span>
                  <Check className={`h-4 w-4 shrink-0 ${s.key === current.key ? "" : "invisible"}`} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default SendFromPicker;
