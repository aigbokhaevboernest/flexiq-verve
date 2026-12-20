import { useNavigate } from "react-router-dom";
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
}) => {
  const navigate = useNavigate();
  const pick = (k: string) => {
    const s = sources.find((x) => x.key === k);
    // A digital wallet pays out in its own currency, through that wallet's own withdraw flow
    if (s?.currency) {
      navigate(`/dashboard/wallets/${s.currency}?withdraw=1`);
      return;
    }
    onChange(k);
  };
  return (
  <div className="flex items-center gap-3">
    <span className="shrink-0 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Send from</span>
    <Select value={value} onValueChange={pick}>
      <SelectTrigger className="h-11 flex-1 rounded-xl">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {sources.map((s) => (
          <SelectItem key={s.key} value={s.key} disabled={s.disabled}>
            <span className="flex w-full items-center justify-between gap-6">
              <span>{s.label}</span>
              <span className="font-semibold tabular-nums">{s.disabled ? "Not opened" : formatMoney(s.balance, s.currency || currency)}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  </div>
  );
};

export default SendFromPicker;
