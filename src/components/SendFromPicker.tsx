import { Check } from "lucide-react";
import { formatMoney } from "@/hooks/useAccount";
import type { SendSource, SendSourceKey } from "@/hooks/useSendFrom";

/** "Send from" carousel: swipe through the accounts and tap the one to pay from. */
export const SendFromPicker = ({
  sources,
  value,
  onChange,
  currency,
}: {
  sources: SendSource[];
  value: SendSourceKey;
  onChange: (k: SendSourceKey) => void;
  currency: string;
}) => (
  <div className="space-y-2">
    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Send from</p>
    <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {sources.map((s) => {
        const active = s.key === value;
        return (
          <button
            key={s.key}
            type="button"
            onClick={() => onChange(s.key)}
            aria-pressed={active}
            className={`relative min-w-[11rem] shrink-0 snap-start rounded-2xl border p-4 text-left transition-all active:scale-[0.98] ${
              active
                ? "border-primary bg-primary/10 ring-2 ring-primary/30"
                : "border-border bg-card hover:bg-muted/60"
            }`}
          >
            {active && (
              <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Check className="h-3 w-3" />
              </span>
            )}
            <p className="text-sm font-semibold">{s.label}</p>
            <p className="text-[11px] text-muted-foreground">{s.hint}</p>
            <p className="mt-2 text-lg font-bold tabular-nums">{formatMoney(s.balance, currency)}</p>
          </button>
        );
      })}
    </div>
  </div>
);

export default SendFromPicker;
