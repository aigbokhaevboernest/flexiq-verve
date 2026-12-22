import { formatMoney } from "@/hooks/useAccount";
import type { SendSource } from "@/hooks/useSendFrom";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Compact "Send from" dropdown: the same cards as the dashboard carousel. */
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
  // Only one balance to pay from: nothing to choose, so show nothing
  if (sources.length < 2) return null;
  return (
  <div className="flex items-center gap-3">
    <span className="shrink-0 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Send from</span>
    <Select value={value} onValueChange={(v) => onChange(v)}>
      <SelectTrigger className="h-11 flex-1 rounded-xl">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {sources.map((s) => (
          <SelectItem key={s.key} value={s.key}>
            <span className="flex w-full items-center justify-between gap-6">
              <span>{s.label}</span>
              <span translate="no" className="font-semibold tabular-nums">{formatMoney(s.balance, s.currency || currency)}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  </div>
  );
};

export default SendFromPicker;
