// One place that decides how every transaction status looks (colour, icon, wording),
// so the list, the badges and the details modal always agree.
//   completed  -> green  + check
//   pending    -> amber  + clock
//   processing -> blue   + hourglass
//   failed     -> red    + X
//   cancelled  -> grey   + ban sign   (never red)

export type TxStatusKey = "completed" | "pending" | "processing" | "failed" | "cancelled";

export function txStatusKey(t: { status?: string | null }): TxStatusKey {
  const s = String(t.status || "").toLowerCase();
  if (s === "completed" || s === "success" || s === "successful") return "completed";
  if (s === "processing" || s === "awaiting_code") return "processing";
  if (s === "failed" || s === "rejected" || s === "declined" || s === "error") return "failed";
  if (s === "cancelled" || s === "canceled") return "cancelled";
  return "pending";
}

export const TX_STATUS: Record<
  TxStatusKey,
  { label: string; message: string; badge: string; soft: string; ring: string; text: string }
> = {
  completed: {
    label: "Completed",
    message: "This transaction was completed.",
    badge: "border-success/30 bg-success/10 text-success",
    soft: "bg-success/15",
    ring: "ring-success/25",
    text: "text-success",
  },
  pending: {
    label: "Pending",
    message: "Waiting for system verification.",
    badge: "border-warning/30 bg-warning/10 text-warning",
    soft: "bg-warning/15",
    ring: "ring-warning/25",
    text: "text-warning",
  },
  processing: {
    label: "Processing",
    message: "This transaction is being processed.",
    badge: "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400",
    soft: "bg-blue-500/15",
    ring: "ring-blue-500/25",
    text: "text-blue-600 dark:text-blue-400",
  },
  failed: {
    label: "Failed",
    message: "This transaction did not go through.",
    badge: "border-destructive/30 bg-destructive/10 text-destructive",
    soft: "bg-destructive/15",
    ring: "ring-destructive/25",
    text: "text-destructive",
  },
  cancelled: {
    label: "Cancelled",
    message: "This transaction was cancelled.",
    badge: "border-border bg-muted text-muted-foreground",
    soft: "bg-muted",
    ring: "ring-border",
    text: "text-muted-foreground",
  },
};
