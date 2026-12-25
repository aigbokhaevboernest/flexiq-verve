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

/* Tiny drawings of each home screen, so people see what they are choosing */
const StandardPreview = () => (
  <div className="h-full w-full space-y-1.5 bg-background p-2">
    <div className="h-1.5 w-10 rounded bg-muted-foreground/30" />
    <div className="h-2.5 w-20 rounded bg-foreground/70" />
    <div className="rounded-lg border border-border bg-card p-1.5">
      <div className="h-1.5 w-8 rounded bg-muted-foreground/30" />
      <div className="mt-1 h-3 w-16 rounded bg-primary/70" />
      <div className="mt-1.5 flex gap-1">
        <div className="h-3 flex-1 rounded bg-primary/20" />
        <div className="h-3 flex-1 rounded bg-primary/20" />
        <div className="h-3 flex-1 rounded bg-primary/20" />
      </div>
    </div>
    <div className="grid grid-cols-2 gap-1">
      <div className="h-6 rounded-md bg-muted" />
      <div className="h-6 rounded-md bg-muted" />
    </div>
    <div className="h-1.5 w-full rounded bg-muted" />
    <div className="h-1.5 w-4/5 rounded bg-muted" />
  </div>
);

const ClassicPreview = () => (
  <div className="h-full w-full bg-background">
    <div
      className="px-2 pb-6 pt-2"
      style={{
        background:
          "linear-gradient(180deg, hsl(var(--card-surface-dark)), hsl(var(--card-surface)) 60%, hsl(var(--card-surface) / 0))",
      }}
    >
      <div className="h-1.5 w-12 rounded bg-white/50" />
      <div className="mt-2 h-3.5 w-20 rounded bg-white" />
      <div className="mt-2 flex justify-between px-1">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-4 w-4 rounded-full ${i === 0 ? "bg-white" : "bg-white/35"}`} />
        ))}
      </div>
    </div>
    <div className="space-y-1.5 px-2">
      <div className="h-4 rounded-md border border-border bg-card" />
      <div className="flex gap-1">
        <div className="h-8 flex-1 rounded-md bg-muted" />
        <div className="h-8 flex-1 rounded-md bg-muted" />
      </div>
      <div className="h-1.5 w-full rounded bg-muted" />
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
      className={`relative block h-44 w-full overflow-hidden rounded-2xl border-2 transition ${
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
