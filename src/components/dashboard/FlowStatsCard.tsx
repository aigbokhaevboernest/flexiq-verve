import { useLayoutEffect, useRef } from "react";
import { ArrowDownLeft, ArrowUpRight, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/hooks/useAccount";

const MAX_PX = 15; // normal size
const MIN_PX = 9; // never smaller than this (ellipsis only kicks in below it)

type Props = {
  currency: string;
  inSum: number;
  outSum: number;
  net: number;
  loading: boolean;
};

/**
 * Credit / Debit / Net card. Instead of cutting big amounts off with "…", all three
 * figures shrink together (same size, so the row stays tidy) until the longest one fits.
 */
export const FlowStatsCard = ({ currency, inSum, outSum, net, loading }: Props) => {
  const gridRef = useRef<HTMLDivElement>(null);

  const total = inSum + outSum;
  const inPct = total > 0 ? Math.round((inSum / total) * 100) : 50;

  const cols = [
    { label: "Credit", value: inSum, icon: ArrowDownLeft, tone: "text-success", chip: "bg-success/15 text-success", sign: "" },
    { label: "Debit", value: outSum, icon: ArrowUpRight, tone: "text-foreground", chip: "bg-rose-500/15 text-rose-500", sign: "" },
    {
      label: "Net",
      value: Math.abs(net),
      icon: TrendingUp,
      tone: net >= 0 ? "text-success" : "text-rose-500",
      chip: "bg-primary/10 text-primary",
      sign: net < 0 ? "−" : "",
    },
  ];
  const signature = cols.map((c) => `${c.sign}${formatMoney(c.value, currency)}`).join("|");

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || loading) return;

    const fit = () => {
      const els = Array.from(grid.querySelectorAll<HTMLElement>("[data-fit]"));
      if (!els.length) return;
      let size = MAX_PX;
      // Measure every figure at full size, then use the smallest size any of them needs
      els.forEach((el) => (el.style.fontSize = `${MAX_PX}px`));
      els.forEach((el) => {
        if (el.scrollWidth > el.clientWidth && el.scrollWidth > 0) {
          size = Math.min(size, (MAX_PX * el.clientWidth) / el.scrollWidth);
        }
      });
      size = Math.max(MIN_PX, Math.floor(size * 10) / 10 - 0.3);
      els.forEach((el) => (el.style.fontSize = `${size}px`));
    };

    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [signature, loading]);

  return (
    <Card className="overflow-hidden rounded-3xl border-border/60 px-2 pb-4 pt-4 shadow-card">
      <div ref={gridRef} className="grid grid-cols-3 divide-x divide-border/60">
        {cols.map((c) => {
          const Icon = c.icon;
          const text = `${c.sign}${formatMoney(c.value, currency)}`;
          return (
            <div key={c.label} className="min-w-0 px-3">
              <div className="flex items-center gap-1.5">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${c.chip}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
              </div>
              {loading ? (
                <Skeleton className="mt-2 h-5 w-full max-w-[90px]" />
              ) : (
                <p
                  data-fit
                  title={text}
                  style={{ fontSize: MAX_PX }}
                  className={`mt-2 block overflow-hidden text-ellipsis whitespace-nowrap font-display font-bold tabular-nums ${c.tone}`}
                >
                  {text}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {/* money in vs money out */}
      <div className="mx-3 mt-4 h-1.5 overflow-hidden rounded-full bg-rose-500/25">
        <div
          className="h-full rounded-full bg-success transition-all duration-700"
          style={{ width: loading ? "0%" : `${inPct}%` }}
        />
      </div>
    </Card>
  );
};

export default FlowStatsCard;
