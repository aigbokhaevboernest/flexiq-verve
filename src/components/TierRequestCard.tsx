import { useState } from "react";
import { CircleX, Clock, Loader2, Send } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/PinModals";
import { TIERS, TierBadge } from "@/components/SettingsWidgets";
import { supabase } from "@/integrations/supabase/client";
import { sendEmail } from "@/lib/sendEmail";
import { toast } from "@/hooks/use-toast";

const sb = supabase as any;

// User side: ask for the next tier. An admin approves or rejects it (see AdminTierRequests).
export const TierRequestCard = ({
  userId, tier, email, name, adminEmail,
}: { userId: string; tier: number; email: string; name: string; adminEmail: string }) => {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: latest } = useQuery({
    queryKey: ["tier-requests", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await sb.from("tier_upgrade_requests").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(1);
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });

  if (tier >= 3) return null;
  const next = TIERS[tier];
  const pending = latest?.status === "pending" && latest.to_tier === tier + 1;
  const rejected = latest?.status === "rejected" && latest.to_tier === tier + 1;

  const submit = async () => {
    setBusy(true);
    const { error } = await sb.from("tier_upgrade_requests").insert({ user_id: userId, from_tier: tier, to_tier: tier + 1, note: note.trim() || null });
    setBusy(false);
    if (error) {
      return toast({
        title: error.code === "23505" ? "You already have a request in review" : "Couldn't send request",
        description: error.code === "23505" ? undefined : error.message,
        variant: "destructive",
      });
    }
    try {
      await sendEmail({
        email: adminEmail, first_name: "Admin", subject: "Tier Upgrade Request - Flexiq Verve",
        message: `${name} (${email}) asked to move from Tier ${tier} to Tier ${tier + 1} (${next.name}).\n\nNote: ${note.trim() || "None"}\nUser ID: ${userId}`,
      });
    } catch { /* best effort */ }
    qc.invalidateQueries({ queryKey: ["tier-requests"] });
    toast({ title: "Request sent", description: "We'll email you when it's reviewed." });
    setNote(""); setOpen(false);
  };

  return (
    <>
      <div className="rounded-3xl border border-border/60 bg-card p-5 shadow-card">
        {pending ? (
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-500"><Clock className="h-5 w-5" /></span>
            <div className="min-w-0">
              <p className="font-semibold">Upgrade to {next.name} is under review</p>
              <p className="mt-0.5 text-sm text-muted-foreground">Sent {new Date(latest.created_at).toLocaleDateString([], { month: "short", day: "numeric" })}. We'll email you the result.</p>
            </div>
          </div>
        ) : (
          <>
            {rejected && (
              <div className="mb-4 flex items-start gap-3 rounded-2xl bg-red-500/10 p-3 text-sm">
                <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                <p className="text-red-500"><span className="font-semibold">Not approved this time.</span>{latest.admin_note ? ` ${latest.admin_note}` : ""}</p>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">Ready for the next level?</p>
                <p className="mt-0.5 text-sm text-muted-foreground">Ask us to move you up to <TierBadge level={tier + 1} className="ml-1 align-middle" />.</p>
              </div>
            </div>
            <Button className="mt-4 w-full bg-gradient-primary" onClick={() => setOpen(true)}>
              <Send className="h-4 w-4" /> <span>{rejected ? "Request again" : `Request ${next.name}`}</span>
            </Button>
          </>
        )}
      </div>

      <Modal open={open} onClose={() => !busy && setOpen(false)}>
        <h2 className="font-display text-xl font-bold">Request {next.name}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Tell us why you need higher limits. This is optional but speeds up the review.</p>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, 500))}
          rows={4}
          placeholder="e.g. I receive payments from international clients"
          className="mt-4 w-full resize-none rounded-2xl border border-input bg-background p-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
        />
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
          <Button className="bg-gradient-primary" disabled={busy} onClick={() => void submit()}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send request
          </Button>
        </div>
      </Modal>
    </>
  );
};
