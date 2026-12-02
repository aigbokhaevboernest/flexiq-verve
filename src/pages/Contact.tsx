import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Mail, MessageCircle, LifeBuoy, Loader2, CheckCircle2 } from "lucide-react";
import { MarketingPage } from "@/components/MarketingPage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { sendEmail } from "@/lib/sendEmail";

const SUPPORT_EMAIL = "support@flexiqverve.com";

const CATEGORIES = [
  "Account & login",
  "PIN / security",
  "Deposits & withdrawals",
  "Transfers",
  "Cards",
  "Verification (ID)",
  "Other",
];

const FIELD_CLS =
  "mt-1 w-full rounded-xl border border-input bg-white px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

const TicketForm = ({ onDone }: { onDone: () => void }) => {
  const { user } = useAuth();
  const [form, setForm] = useState({
    name: "",
    email: "",
    category: "",
    subject: "",
    message: "",
    website: "", // honeypot: real users never fill this
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [ticketRef, setTicketRef] = useState("");

  // Pre-fill from the logged-in account
  useEffect(() => {
    if (!user) return;
    (async () => {
      let name = "";
      try {
        const { data } = await (supabase as any)
          .from("profiles")
          .select("first_name,last_name")
          .eq("id", user.id)
          .maybeSingle();
        name = [data?.first_name, data?.last_name].filter(Boolean).join(" ");
      } catch {
        /* ignore */
      }
      setForm((f) => ({
        ...f,
        name: f.name || name,
        email: f.email || user.email || "",
      }));
    })();
  }, [user]);

  const set = (k: keyof typeof form) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setFormError("");
    if (errors[k]) setErrors((e) => ({ ...e, [k]: "" }));
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.name.trim()) e.name = "Your name is required";
    if (!form.email.trim()) e.email = "Email is required";
    else if (!emailOk(form.email)) e.email = "Enter a valid email address";
    if (!form.category) e.category = "Please choose a category";
    if (form.subject.trim().length < 3) e.subject = "Please add a short subject";
    if (form.message.trim().length < 10) e.message = "Please describe the issue (at least 10 characters)";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (submitting) return;
    setFormError("");

    // Bots fill hidden fields: pretend success, send nothing
    if (form.website) {
      setTicketRef("FV-000000");
      return;
    }
    if (!validate()) return;

    setSubmitting(true);
    const id = crypto.randomUUID();
    const ref = `FV-${id.slice(0, 8).toUpperCase()}`;

    try {
      const { error } = await (supabase as any).from("support_tickets").insert({
        id,
        user_id: user?.id ?? null,
        name: form.name.trim(),
        email: form.email.trim(),
        category: form.category,
        subject: form.subject.trim(),
        message: form.message.trim(),
        status: "open",
      });

      if (error) throw error;

      // Emails are best-effort: the ticket is already saved, so a failed email
      // must never make the submission look like it failed.
      await Promise.allSettled([
        // 1) Notify the support inbox with the full ticket
        sendEmail({
          email: SUPPORT_EMAIL,
          first_name: "Support",
          subject: `New support ticket ${ref}: ${form.subject.trim()}`,
          message:
`A new support ticket has been submitted.

Ticket reference: ${ref}
Name: ${form.name.trim()}
Customer email: ${form.email.trim()}
Account user ID: ${user?.id ?? "Not logged in"}
Category: ${form.category}
Subject: ${form.subject.trim()}

Message:
${form.message.trim()}

Reply to the customer at ${form.email.trim()}.`,
        }),

        // 2) Confirmation to the customer
        sendEmail({
          email: form.email.trim(),
          first_name: form.name.trim().split(" ")[0],
          subject: `We received your request (${ref}) — Flexiq Verve`,
          message:
`Thank you for contacting Flexiq Verve Support. We have received your request and our team will get back to you shortly.

Ticket reference: ${ref}
Category: ${form.category}
Subject: ${form.subject.trim()}

Please keep this reference number if you need to follow up. You can also reach us at ${SUPPORT_EMAIL} or via Live Chat in your dashboard.

Kind Regards,
Flexiq Verve Support Team`,
        }),
      ]);

      setTicketRef(ref);
    } catch (err: any) {
      console.error("Support ticket failed:", err);
      setFormError(
        "We couldn't submit your ticket right now. Please try again, or email support@flexiqverve.com."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (ticketRef) {
    return (
      <div className="py-4 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
          <CheckCircle2 className="h-7 w-7 text-emerald-600" />
        </div>
        <h3 className="font-display text-xl font-bold text-foreground">Ticket submitted</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Your reference number is{" "}
          <span className="font-semibold text-foreground">{ticketRef}</span>. We've also sent a
          confirmation to your email. Our team will respond shortly.
        </p>
        <Button onClick={onDone} className="mt-6 h-11 w-full rounded-xl">
          Close
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="tk_name">Full name</Label>
          <Input
            id="tk_name"
            className="mt-1 h-11 rounded-xl"
            value={form.name}
            onChange={(e) => set("name")(e.target.value)}
            placeholder="Your name"
          />
          {errors.name && <p role="alert" className="mt-1 text-xs text-red-500">{errors.name}</p>}
        </div>
        <div>
          <Label htmlFor="tk_email">Email</Label>
          <Input
            id="tk_email"
            type="email"
            className="mt-1 h-11 rounded-xl"
            value={form.email}
            onChange={(e) => set("email")(e.target.value)}
            placeholder="you@example.com"
          />
          {errors.email && <p role="alert" className="mt-1 text-xs text-red-500">{errors.email}</p>}
        </div>
      </div>

      <div>
        <Label htmlFor="tk_category">Category</Label>
        <select
          id="tk_category"
          className={`${FIELD_CLS} h-11`}
          value={form.category}
          onChange={(e) => set("category")(e.target.value)}
        >
          <option value="">Select a category</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        {errors.category && <p role="alert" className="mt-1 text-xs text-red-500">{errors.category}</p>}
      </div>

      <div>
        <Label htmlFor="tk_subject">Subject</Label>
        <Input
          id="tk_subject"
          className="mt-1 h-11 rounded-xl"
          maxLength={120}
          value={form.subject}
          onChange={(e) => set("subject")(e.target.value)}
          placeholder="Short summary of the issue"
        />
        {errors.subject && <p role="alert" className="mt-1 text-xs text-red-500">{errors.subject}</p>}
      </div>

      <div>
        <Label htmlFor="tk_message">How can we help?</Label>
        <textarea
          id="tk_message"
          rows={5}
          maxLength={2000}
          className={`${FIELD_CLS} py-2.5`}
          value={form.message}
          onChange={(e) => set("message")(e.target.value)}
          placeholder="Describe the issue. Never include your password or PIN."
        />
        {errors.message && <p role="alert" className="mt-1 text-xs text-red-500">{errors.message}</p>}
      </div>

      {/* Honeypot (hidden from people) */}
      <input
        type="text"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        value={form.website}
        onChange={(e) => set("website")(e.target.value)}
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
      />

      {formError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-600">
          {formError}
        </div>
      )}

      <Button
        type="submit"
        disabled={submitting}
        className="h-11 w-full rounded-xl bg-primary text-base font-semibold text-primary-foreground hover:bg-primary/90"
      >
        {submitting ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Submitting…
          </span>
        ) : (
          "Submit ticket"
        )}
      </Button>
    </form>
  );
};

const Contact = () => {
  const { hash, pathname } = useLocation();
  const navigate = useNavigate();

  // The modal is open whenever the URL ends in #ticket. The "Open a support ticket"
  // button links to /contact#ticket, so clicking it opens the modal.
  const open = hash === "#ticket";

  const closeModal = () => navigate({ pathname, hash: "" }, { replace: true });

  return (
    <>
      <MarketingPage
        eyebrow="Contact"
        title="We're here when you need us"
        intro="Reach out via email or in-app chat. Our team responds 24/7."
        cta={{ label: "Open a support ticket", to: "/contact#ticket" }}
        sections={[
          { icon: Mail, title: "Email", desc: "support@flexiqverve.com — replies within 2 hours." },
          { icon: MessageCircle, title: "Live Chat", desc: "Tap the chat bubble in the app for instant help." },
          { icon: LifeBuoy, title: "Help Center", desc: "Browse our FAQ and self-serve guides." },
        ]}
      />

      <Dialog open={open} onOpenChange={(o) => !o && closeModal()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl bg-white sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold">Open a support ticket</DialogTitle>
            <DialogDescription>
              Tell us what's going on and we'll get back to you by email.
            </DialogDescription>
          </DialogHeader>
          {/* key remounts the form each time the modal opens, so it always starts fresh */}
          {open && <TicketForm key="ticket-form" onDone={closeModal} />}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default Contact;
