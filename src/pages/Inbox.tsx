import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Bell, Inbox as InboxIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { STATUS_COLOR, useInboxItems } from "@/hooks/useInboxItems";

type Filter = "all" | "messages" | "activity";

const Inbox = () => {
  const [filter, setFilter] = useState<Filter>("all");
  const { items: allItems, loading } = useInboxItems();
  const items = allItems.filter(
    (i) => filter === "all" || (filter === "messages" ? i.kind === "message" : i.kind === "activity"),
  );

  const emptyCopy =
    filter === "messages"
      ? "Messages from our team will appear here."
      : "Transfers, deposits and status updates appear here as they happen.";

  const chip = (value: Filter, label: string) => (
    <button
      type="button"
      onClick={() => setFilter(value)}
      className={`rounded-full px-4 py-1.5 text-sm font-medium transition-smooth ${
        filter === value ? "bg-gradient-primary text-primary-foreground shadow-md" : "bg-muted text-muted-foreground hover:bg-muted/70"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Inbox</h1>
        <p className="mt-1 text-sm text-muted-foreground">Messages and account activity in one place.</p>
      </div>

      <div className="flex gap-2">
        {chip("all", "All")}
        {chip("messages", "Messages")}
        {chip("activity", "Activity")}
      </div>

      <Card className="rounded-3xl border-border/60 p-2 shadow-card sm:p-4">
        {loading ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-14 w-full rounded-2xl" />
            <Skeleton className="h-14 w-full rounded-2xl" />
            <Skeleton className="h-14 w-full rounded-2xl" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center py-14 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <InboxIcon className="h-5 w-5" />
            </span>
            <p className="mt-3 font-medium">Nothing here yet</p>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground">{emptyCopy}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {items.map((i) => (
              <li key={i.id} className="flex items-start gap-3 p-3 sm:p-4">
                <span
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    i.kind === "message"
                      ? "bg-primary/10 text-primary"
                      : i.direction === "in"
                      ? "bg-success/15 text-success"
                      : "bg-muted text-foreground/70"
                  }`}
                >
                  {i.kind === "message" ? (
                    <Bell className="h-4 w-4" />
                  ) : i.direction === "in" ? (
                    <ArrowDownLeft className="h-4 w-4" />
                  ) : (
                    <ArrowUpRight className="h-4 w-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-semibold">{i.title}</p>
                    {i.status && (
                      <span
                        className="shrink-0 text-xs font-medium capitalize"
                        style={{ color: STATUS_COLOR[i.status] || "#94a3b8" }}
                      >
                        {i.status.replace(/_/g, " ")}
                      </span>
                    )}
                  </div>
                  {i.body && <p className="mt-0.5 whitespace-pre-line break-words text-sm text-muted-foreground">{i.body}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">{new Date(i.at).toLocaleString()}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
};

export default Inbox;
