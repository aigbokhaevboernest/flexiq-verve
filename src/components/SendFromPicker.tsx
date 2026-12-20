import { formatMoney } from "@/hooks/useAccount";
import type { SendSource, SendSourceKey } from "@/hooks/useSendFrom";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Compact "Send from" dropdown: the same cards as the dashboard carousel. */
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
  <div className="flex items-center gap-3">
    <span className="shrink-0 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Send from</span>
    <Select value={value} onValueChange={(v) => onChange(v as SendSourceKey)}>
      <SelectTrigger className="h-11 flex-1 rounded-xl">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {sources.map((s) => (
          <SelectItem key={s.key} value={s.key} disabled={s.disabled}>
            <span className="flex w-full items-center justify-between gap-6">
              <span>{s.label}</span>
              <span className="font-semibold tabular-nums">{s.disabled ? "Not opened" : formatMoney(s.balance, currency)}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  </div>
);

export default SendFromPicker;
