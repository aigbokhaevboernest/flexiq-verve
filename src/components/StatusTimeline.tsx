import { Check, X } from "lucide-react";
import type { TxStatusKey } from "@/lib/txStatus";

type State = "done" | "current" | "todo" | "stopped";

/** Submitted -> Processing -> Completed in one row, so people can see where their money is. */
export const StatusTimeline = ({ status }: { status: TxStatusKey }) => {
  const ended = status === "failed" || status === "cancelled";
  const steps: { label: string; state: State }[] = [
    { label: "Submitted", state: "done" },
    ...(ended
      ? [{ label: status === "failed" ? "Failed" : "Cancelled", state: "stopped" as State }]
      : [
          {
            label: "Processing",
            state: (status === "completed" ? "done" : status === "processing" ? "current" : "todo") as State,
          },
          { label: "Completed", state: (status === "completed" ? "done" : "todo") as State },
        ]),
  ];

  // Said only while there is something to wait for, or something went wrong
  const note =
    status === "pending"
      ? "Waiting for our team to review it."
      : status === "processing"
        ? "We are working on it now."
        : ended
          ? "This will not be processed. Contact support if you need help."
          : null;

  const dot: Record<State, string> = {
    done: "border-success bg-success text-white",
    current: "border-primary bg-background",
    todo: "border-border bg-background",
    stopped: status === "failed" ? "border-destructive bg-destructive text-white" : "border-muted-foreground bg-muted-foreground text-background",
  };

  return (
    <div className="mt-3 rounded-2xl border border-border/60 bg-muted/30 px-2 py-2.5">
      <ol aria-label="Transaction progress" className="flex">
        {steps.map((s, i) => (
          <li key={s.label} aria-current={s.state === "current" ? "step" : undefined} className="relative flex flex-1 flex-col items-center gap-1">
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute right-[calc(50%+10px)] top-[9px] h-0.5 w-[calc(100%-20px)] ${s.state === "todo" ? "bg-border" : "bg-success"}`}
              />
            )}
            <span aria-hidden="true" className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${dot[s.state]}`}>
              {s.state === "done" && <Check className="h-3 w-3" strokeWidth={3} />}
              {s.state === "stopped" && <X className="h-3 w-3" strokeWidth={3} />}
              {s.state === "current" && <span className="h-2 w-2 animate-pulse rounded-full bg-primary" />}
            </span>
            <span className={`text-xs font-medium ${s.state === "todo" ? "text-muted-foreground" : ""}`}>{s.label}</span>
          </li>
        ))}
      </ol>
      {note && <p className="mt-1.5 text-center text-xs text-muted-foreground">{note}</p>}
    </div>
  );
};
