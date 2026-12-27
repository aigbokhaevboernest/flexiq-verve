import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, LifeBuoy, Send } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { sendEmail } from "@/lib/sendEmail";
import { blockIfOffline } from "@/lib/offline";

type Ticket = { id: string; subject: string; category: string | null; status: string | null; created_at: string };
type Msg = { id: string; author_id: string; body: string; created_at: string };

export const ticketStatus = (s?: string | null) => {
  const v = (s || "open").toLowerCase();
  if (["resolved", "closed", "done"].includes(v)) return { label: "Resolved", cls: "bg-success/15 text-success" };
  if (["pending", "in_progress", "in-progress", "answered", "waiting"].includes(v))
    return { label: "In progress", cls: "bg-amber-500/15 text-amber-600" };
  return { label: "Open", cls: "bg-primary/10 text-primary" };
};

const StatusPill = ({ status }: { status?: string | null }) => {
  const s = ticketStatus(status);
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>;
};

/** The user's own tickets with their status, and a thread to read replies and write back. */
const MyTickets = ({ supportEmail, onCreate }: { supportEmail: string; onCreate: () => void }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);

  const { data: tickets = [], isPending } = useQuery<Ticket[]>({
    queryKey: ["support-tickets", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("support_tickets")
        .select("id,subject,category,status,created_at")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data || [];
    },
  });

  const current = tickets.find((t) => t.id === openId) || null;

  const { data: messages = [], isPending: msgsPending } = useQuery<Msg[]>({
    queryKey: ["support-messages", openId],
    enabled: !!openId,
    refetchInterval: openId ? 20000 : false,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("support_ticket_messages")
        .select("id,author_id,body,created_at")
        .eq("ticket_id", openId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data || [];
    },
  });

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = reply.trim();
    if (!user || !current || !body || sending || blockIfOffline()) return;
    setSending(true);
    const { error } = await (supabase as any)
      .from("support_ticket_messages")
      .insert({ ticket_id: current.id, author_id: user.id, body, internal: false });
    setSending(false);
    if (error) {
      toast({ title: "Couldn't send your message", description: "Please try again.", variant: "destructive" });
      return;
    }
    setReply("");
    qc.invalidateQueries({ queryKey: ["support-messages", current.id] });
    // Email the support team that the customer wrote back (they answer from the admin panel)
    void sendEmail({
      email: supportEmail,
      first_name: "Support",
      subject: `Ticket reply: ${current.subject}`,
      message: `A customer replied to a support ticket. Answer it from the admin panel (Support).\n\nTicket: ${current.subject}\nTicket ID: ${current.id}\nFrom: ${user.email || user.id}\n\n${body}`,
    }).catch(() => {});
  };

  return (
    <section id="my-tickets" className="scroll-mt-24">
      <h2 className="mb-3 font-display text-lg font-bold">My tickets</h2>
      <Card className="divide-y divide-border/60 overflow-hidden rounded-3xl border-border/60 shadow-card">
        {isPending ? (
          <div className="space-y-3 p-5" role="status" aria-label="Loading tickets">
            {[0, 1].map((i) => (
              <div key={i} className="flex items-center justify-between gap-3">
                <div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
            ))}
          </div>
        ) : tickets.length === 0 ? (
          <div className="flex flex-col items-center gap-3 p-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <LifeBuoy className="h-6 w-6" />
            </span>
            <div>
              <p className="font-semibold">No tickets yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Create a ticket and you can follow its status and replies here.</p>
            </div>
            <Button variant="outline" className="rounded-xl" onClick={onCreate}>Create ticket</Button>
          </div>
        ) : (
          tickets.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => { setOpenId(t.id); setReply(""); }}
              className="flex w-full items-center gap-3 px-5 py-4 text-left transition hover:bg-muted/50"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{t.subject}</span>
                <span className="block text-xs text-muted-foreground">
                  {new Date(t.created_at).toLocaleDateString()}{t.category ? ` · ${t.category}` : ""}
                </span>
              </span>
              <StatusPill status={t.status} />
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          ))
        )}
      </Card>

      <Dialog open={!!openId} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto font-sans sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-start justify-between gap-3 pr-6">
              <DialogTitle className="min-w-0 break-words text-left">{current?.subject}</DialogTitle>
              {current && <StatusPill status={current.status} />}
            </div>
            <DialogDescription className="text-left">
              {current ? `Opened ${new Date(current.created_at).toLocaleString()}` : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {msgsPending ? (
              <><Skeleton className="h-16 w-4/5" /><Skeleton className="ml-auto h-16 w-3/5" /></>
            ) : (
              messages.map((m) => {
                const mine = m.author_id === user?.id;
                return (
                  <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${mine ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      <p className={`mt-1 text-[11px] ${mine ? "text-primary-foreground/80" : "text-muted-foreground"}`}>
                        {mine ? "You" : "Support"} · {new Date(m.created_at).toLocaleString()}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form onSubmit={send} className="space-y-2 pt-2">
            {current && ticketStatus(current.status).label === "Resolved" && (
              <p className="text-xs text-muted-foreground">This ticket is marked resolved. Send a message if you still need help.</p>
            )}
            <Textarea
              className="text-base md:text-sm"
              rows={3}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              maxLength={2000}
              placeholder="Write a reply"
              aria-label="Reply to support"
            />
            <Button type="submit" disabled={sending || !reply.trim()} className="w-full gap-2 bg-gradient-primary">
              <Send className="h-4 w-4" /> {sending ? "Sending…" : "Send reply"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default MyTickets;
