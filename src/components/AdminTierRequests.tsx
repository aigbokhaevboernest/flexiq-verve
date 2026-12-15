import { useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { TierBadge, TIERS } from "@/components/SettingsWidgets";
import { supabase } from "@/integrations/supabase/client";
import { sendEmail } from "@/lib/sendEmail";
import { toast } from "@/hooks/use-toast";

const sb = supabase as any;

// Admin side: list pending upgrade requests. Approving fires the DB trigger that sets profiles.tier.
// Mount on an admin-only page: <AdminTierRequests />
export const AdminTierRequests = () => {
  const qc = useQueryClient();
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["admin-tier-requests"],
    queryFn: async () => {
      const { data, error } = await sb.from("tier_upgrade_requests").select("*").eq("status", "pending").order("created_at", { ascending: true });
      if (error) throw error;
      const ids = Array.from(new Set((data || []).map((r: any) => r.user_id)));
      const { data: profs } = ids.length ? await sb.from("profiles").select("id,first_name,last_name,email").in("id", ids) : { data: [] };
      const byId = new Map((profs || []).map((p: any) => [p.id, p]));
      return (data || []).map((r: any) => ({ ...r, profile: byId.get(r.user_id) }));
    },
  });

  const decide = async (r: any, status: "approved" | "rejected", adminNote?: string) => {
    setWorkingId(r.id);
    const { error } = await sb.from("tier_upgrade_requests").update({ status, admin_note: adminNote || null }).eq("id", r.id);
    setWorkingId(null);
    if (error) return toast({ title: "Couldn't update request", description: error.message, variant: "destructive" });
    try {
      if (r.profile?.email) {
        await sendEmail({
          email: r.profile.email, first_name: r.profile.first_name || "",
          subject: status === "approved" ? "Your account was upgraded — Flexiq Verve" : "Your upgrade request — Flexiq Verve",
          message: status === "approved"
            ? `Good news. Your account is now Tier ${r.to_tier} · ${TIERS[r.to_tier - 1].name}. Your new limits are active.\n\nKind Regards,\nFlexiq Verve Support Team`
            : `We couldn't approve your upgrade to ${TIERS[r.to_tier - 1].name} this time.${adminNote ? `\n\nReason: ${adminNote}` : ""}\n\nYou can request again from Settings → Account tier.\n\nKind Regards,\nFlexiq Verve Support Team`,
        });
      }
    } catch { /* best effort */ }
    setRejectId(null); setReason("");
    qc.invalidateQueries({ queryKey: ["admin-tier-requests"] });
    qc.invalidateQueries({ queryKey: ["tier"] });
    toast({ title: status === "approved" ? "Upgrade approved" : "Request rejected" });
  };

  if (isLoading) return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  if (!rows.length) return <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No pending upgrade requests.</p>;

  return (
    <div className="space-y-3">
      {rows.map((r: any) => {
        const name = [r.profile?.first_name, r.profile?.last_name].filter(Boolean).join(" ") || "Unknown user";
        return (
          <div key={r.id} className="rounded-3xl border border-border/60 bg-card p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold">{name}</p>
                <p className="truncate text-xs text-muted-foreground">{r.profile?.email} · {new Date(r.created_at).toLocaleString()}</p>
              </div>
              <div className="flex items-center gap-1.5"><TierBadge level={r.from_tier} /><span className="text-muted-foreground">→</span><TierBadge level={r.to_tier} /></div>
            </div>
            {r.note && <p className="mt-3 rounded-2xl bg-muted p-3 text-sm">{r.note}</p>}
            {rejectId === r.id ? (
              <div className="mt-3 space-y-2">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (shown to the user)" className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground" />
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" onClick={() => { setRejectId(null); setReason(""); }}>Cancel</Button>
                  <Button variant="destructive" disabled={workingId === r.id} onClick={() => void decide(r, "rejected", reason.trim())}>Confirm reject</Button>
                </div>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant="outline" disabled={workingId === r.id} onClick={() => setRejectId(r.id)}><X className="h-4 w-4" /> Reject</Button>
                <Button className="bg-gradient-primary" disabled={workingId === r.id} onClick={() => void decide(r, "approved")}>
                  {workingId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Approve
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
