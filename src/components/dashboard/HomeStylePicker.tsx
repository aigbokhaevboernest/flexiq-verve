import { useEffect, useState } from "react";
import { ArrowLeftRight, Check } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export type HomeStyle = "classic" | "focus";

export const HOME_STYLE_KEY = "flexiq:home-style";
export const readHomeStyle = (): HomeStyle => {
  try { return localStorage.getItem(HOME_STYLE_KEY) === "focus" ? "focus" : "classic"; } catch { return "classic"; }
};
export const writeHomeStyle = (s: HomeStyle) => {
  try { localStorage.setItem(HOME_STYLE_KEY, s); } catch { /* ignore */ }
};

/** Small round switch button. Shows its label for a few seconds, then collapses to just the icon. */
export const HomeStyleButton = ({ label, onClick, tone }: { label: string; onClick: () => void; tone: "light" | "dark" }) => {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => setOpen(false), 3000);
    return () => window.clearTimeout(t);
  }, [open]);
  return (
    <button
      type="button"
      aria-label={`Switch to ${label} home`}
      onClick={() => { setOpen(true); onClick(); }}
      onMouseEnter={() => setOpen(true)}
      className={`flex h-9 items-center overflow-hidden rounded-full border text-xs font-semibold transition-all duration-300 active:scale-95 ${
        tone === "dark" ? "border-white/30 text-white hover:bg-white/15" : "border-border text-foreground/80 hover:bg-muted"
      } ${open ? "gap-1.5 px-3" : "w-9 justify-center px-0 opacity-70"}`}
    >
      <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
      {open && <span className="whitespace-nowrap">{label}</span>}
    </button>
  );
};

type Props = {
  open: boolean;
  /** The style in use right now */
  current: HomeStyle;
  onClose: () => void;
  onSave: (style: HomeStyle) => void;
};

/* Miniature copies of the two real home screens (same layout, scaled down) */
const GRAD = "linear-gradient(180deg, hsl(var(--card-surface-dark)) 0%, hsl(var(--card-surface)) 100%)";

const MiniActions = ({ onCard }: { onCard: boolean }) => (
  <div className="grid grid-cols-4 gap-0.5 text-center text-[5px] font-semibold">
    {["Send", "Add money", "Request", "Convert"].map((l, i) => (
      <div key={l}>
        <div
          className={`mx-auto mb-0.5 h-[18px] w-[18px] rounded-full ${
            onCard ? (i === 0 ? "bg-primary" : "bg-primary/15") : i === 0 ? "bg-white" : "bg-white/25"
          }`}
        />
        <span className={onCard ? "text-foreground" : "text-white"}>{l}</span>
      </div>
    ))}
  </div>
);

const StandardPreview = () => (
  <div aria-hidden className="h-full w-full space-y-1.5 bg-background px-2 pt-2 text-foreground">
    <div className="flex items-center justify-between">
      <div className="h-1 w-3 rounded bg-foreground/60" />
      <div className="h-3 w-3 rounded-full bg-primary/20" />
    </div>
    <div>
      <p className="text-[5px] text-muted-foreground">Welcome back, Julian</p>
      <p className="text-[8px] font-bold leading-tight">Your financial overview</p>
    </div>
    <div className="rounded-lg p-1.5 text-white" style={{ background: GRAD }}>
      <p className="text-[6px] font-semibold">Checking</p>
      <p className="text-[5px] text-white/70">Available balance</p>
      <p className="mb-1.5 text-[11px] font-bold leading-tight">$8,152.32</p>
      <div className="rounded-md bg-white/15 p-1">
        <MiniActions onCard={false} />
      </div>
    </div>
    <div className="mx-auto h-1 w-6 rounded bg-primary/50" />
    <div className="rounded-lg border border-border bg-card p-1.5">
      <p className="text-[5px] text-muted-foreground">Virtual debit</p>
      <div className="mt-1 h-5 rounded bg-muted" />
    </div>
  </div>
);

const ClassicPreview = () => (
  <div aria-hidden className="h-full w-full bg-background text-foreground">
    <div className="rounded-b-2xl px-2 pb-6 pt-2 text-center text-white" style={{ background: GRAD }}>
      <div className="flex items-center justify-between">
        <div className="h-1 w-3 rounded bg-white/70" />
        <div className="h-3 w-3 rounded-full bg-white/25" />
      </div>
      <p className="mt-1.5 text-left text-[5px] text-white/80">Welcome back, Julian</p>
      <p className="mt-1 text-[5px] text-white/75">Total available</p>
      <p className="text-[13px] font-bold leading-tight">$8,152.32</p>
      <p className="text-[5px] text-white/70">Checking · •••• 8312</p>
    </div>
    <div className="relative -mt-4 mx-2 rounded-lg border border-border/60 bg-card p-1 shadow-md">
      <MiniActions onCard />
    </div>
    <div className="mx-2 mt-1.5 grid grid-cols-3 gap-0.5">
      {[["Money in", "$81.9k"], ["Money out", "$10k"], ["Net", "$71.9k"]].map(([l, v]) => (
        <div key={l} className="rounded-md border border-border/60 bg-card p-1">
          <p className="text-[4px] text-muted-foreground">{l}</p>
          <p className="text-[6px] font-bold">{v}</p>
        </div>
      ))}
    </div>
    <p className="mx-2 mt-1.5 text-[6px] font-bold">Wallets</p>
    <div className="mx-2 mt-0.5 grid grid-cols-2 gap-1">
      {[["EUR", "€382.48"], ["CAD", "CA$432.54"]].map(([c, v]) => (
        <div key={c} className="rounded-md border border-border/60 bg-card p-1">
          <p className="text-[5px] font-semibold">{c}</p>
          <p className="mt-1 text-[6px] font-bold">{v}</p>
        </div>
      ))}
    </div>
    <p className="mx-2 mt-1.5 text-[6px] font-bold">Recent activity</p>
    <div className="mx-2 mt-0.5 rounded-md border border-border/60 bg-card px-1">
      {["Bought 0.0407 BTC", "Wire from Northwind"].map((t) => (
        <div key={t} className="flex items-center gap-1 border-b border-border/50 py-1 last:border-0">
          <span className="h-2.5 w-2.5 rounded-full bg-muted" />
          <span className="text-[5px] font-semibold">{t}</span>
        </div>
      ))}
    </div>
  </div>
);

const Option = ({
  label,
  selected,
  onSelect,
  children,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    onClick={onSelect}
    aria-pressed={selected}
    className="group flex flex-col items-center gap-2 text-center focus:outline-none"
  >
    <span
      className={`relative block h-72 w-full overflow-hidden rounded-2xl border-2 transition ${
        selected ? "border-primary shadow-md" : "border-border opacity-80 group-hover:opacity-100"
      }`}
    >
      {children}
      {selected && (
        <span className="absolute inset-0 flex items-center justify-center bg-primary/25">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg">
            <Check className="h-6 w-6" />
          </span>
        </span>
      )}
    </span>
    <span className={`text-sm font-bold ${selected ? "text-primary" : "text-foreground"}`}>{label}</span>
  </button>
);

const HomeStylePicker = ({ open, current, onClose, onSave }: Props) => {
  const [choice, setChoice] = useState<HomeStyle>(current);

  // Start from the style in use each time it opens
  useEffect(() => {
    if (open) setChoice(current);
  }, [open, current]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-3xl">
        <DialogTitle className="text-center font-display text-xl font-bold">
          Choose your dashboard screen
        </DialogTitle>
        <DialogDescription className="text-center text-sm">
          Pick how your home screen looks. You can change it any time.
        </DialogDescription>

        <div className="mt-2 grid grid-cols-2 gap-4">
          <Option label="Standard" selected={choice === "classic"} onSelect={() => setChoice("classic")}>
            <StandardPreview />
          </Option>
          <Option label="Classic" selected={choice === "focus"} onSelect={() => setChoice("focus")}>
            <ClassicPreview />
          </Option>
        </div>

        <button
          type="button"
          onClick={() => onSave(choice)}
          className="mt-3 h-12 w-full rounded-2xl bg-primary text-sm font-bold uppercase tracking-wide text-primary-foreground transition active:scale-[0.98]"
        >
          Save &amp; close
        </button>
      </DialogContent>
    </Dialog>
  );
};

export default HomeStylePicker;
