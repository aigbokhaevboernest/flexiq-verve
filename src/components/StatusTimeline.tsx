import { Check, X } from "lucide-react";
import type { TxStatusKey } from "@/lib/txStatus";

type State = "done" | "current" | "todo" | "stopped";

/** Submitted -> Processing -> Completed, so people can see where their money is. */
export const StatusTimeline = ({ status, submittedAt }: { status: TxStatusKey; submittedAt: string }) => {
  const ended = status === "failed" || status === "cancelled";
  const steps: { label: string; note: string; state: State }[] = [
    {
      label: "Submitted",
      note: new Date(submittedAt).toLocaleString(),
      state: "done",
    },
    ...(ended
      ? [
          {
            label: status === "failed" ? "Failed" : "Cancelled",
            note: "This will not be processed. Contact support if you need help.",
            state: "stopped" as State,
          },
        ]
      : [
          {
            label: "Processing",
            note:
              status === "pending"
                ? "Waiting for our team to review it."
                : status === "processing"
                  ? "We are working on it now."
                  : "Reviewed.",
            state: (status === "completed" ? "done" : status === "processing" ? "current" : "todo") as State,
          },
          {
            label: "Completed",
            note: status === "completed" ? "All done." : "Not yet.",
            state: (status === "completed" ? "done" : "todo") as State,
          },
        ]),
  ];

  const dot: Record<State, string> = {
    done: "border-success bg-success text-white",
    current: "border-primary bg-background",
    todo: "border-border bg-background",
    stopped: status === "failed" ? "border-destructive bg-destructive text-white" : "border-muted-foreground bg-muted-foreground text-background",
  };

  return (
    <ol aria-label="Transaction progress" className="mt-6 rounded-2xl border border-border/60 bg-muted/30 px-4 py-4">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === "current" ? "step" : undefined} className="relative flex gap-3 pb-4 last:pb-0">
          {i < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={`absolute bottom-0 left-[9px] top-5 w-0.5 ${steps[i + 1].state === "todo" ? "bg-border" : "bg-success"}`}
            />
          )}
          <span aria-hidden="true" className={`relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${dot[s.state]}`}>
            {s.state === "done" && <Check className="h-3 w-3" strokeWidth={3} />}
            {s.state === "stopped" && <X className="h-3 w-3" strokeWidth={3} />}
            {s.state === "current" && <span className="h-2 w-2 animate-pulse rounded-full bg-primary" />}
          </span>
          <span className="min-w-0">
            <span className={`block text-sm font-medium ${s.state === "todo" ? "text-muted-foreground" : ""}`}>{s.label}</span>
            <span className="block text-xs text-muted-foreground">{s.note}</span>
          </span>
        </li>
      ))}
    </ol>
  );
};
