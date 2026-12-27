import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ArrowLeftRight,
  Banknote,
  Building2,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Lock,
  Mail,
  MessageCircle,
  Receipt,
  Search,
  Send,
  ShieldCheck,
  Wallet,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { sendEmail } from "@/lib/sendEmail";
import { SendChooserModal } from "@/components/dashboard/SendChooserModal";
import MyTickets from "@/components/support/MyTickets";
import { txLabel } from "@/lib/supportTx";

const SUPPORT_EMAIL = "support@flexiqverve.com";

// "Report a problem" reasons. An unauthorised transaction is marked urgent for the support team.
const PROBLEM_REASONS = [
  { value: "unauthorized", label: "I didn't make this transaction", urgent: true, category: "security" },
  { value: "wrong_amount", label: "The amount is wrong", urgent: false, category: "transfer" },
  { value: "duplicate", label: "I was charged twice", urgent: false, category: "transfer" },
  { value: "not_received", label: "The money hasn't arrived", urgent: false, category: "transfer" },
  { value: "delayed", label: "It's taking too long", urgent: false, category: "transfer" },
  { value: "other", label: "Something else", urgent: false, category: "transfer" },
];

const CATEGORIES = [
  { value: "general", label: "General" },
  { value: "account", label: "Account" },
  { value: "transfer", label: "Transfers" },
  { value: "card", label: "Cards" },
  { value: "loan", label: "Loans" },
  { value: "security", label: "Security" },
  { value: "others", label: "Others" },
];

type Feature = { title: string; body: string; to: string; icon: LucideIcon; tone: string; action?: "send" };

// Matches the sidebar / menu, so every tile opens the page it describes.
const FEATURES: Feature[] = [
  { title: "Add money", body: "See your deposit details and top up your balance. Funds show once the deposit is confirmed.", to: "/dashboard/receive", icon: Wallet, tone: "from-sky-500 to-blue-600" },
  { title: "Send money", body: "Bank transfer, Digital Payments, Wire Transfer or FX Transfer. Review the details, then confirm with your PIN.", to: "/dashboard/send", icon: Send, tone: "from-emerald-500 to-green-600", action: "send" },
  { title: "Convert", body: "Swap between your currency balances at the rate shown before you confirm.", to: "/dashboard/convert", icon: ArrowLeftRight, tone: "from-sky-500 to-blue-600" },
  { title: "Wallets", body: "Hold balances in different currencies. Open a wallet to see its activity or deposit into it.", to: "/dashboard/wallets", icon: WalletCards, tone: "from-sky-500 to-blue-600" },
  { title: "Lock funds", body: "Set money aside for a period you choose. It can't be spent until the lock ends.", to: "/dashboard/locks", icon: Lock, tone: "from-sky-500 to-blue-600" },
  { title: "Cards", body: "View your cards, check their status and manage them.", to: "/dashboard/cards", icon: CreditCard, tone: "from-violet-500 to-purple-600" },
  { title: "Quick loans", body: "Pick an amount and follow the steps to apply. We notify you once it's reviewed.", to: "/dashboard/loans", icon: Banknote, tone: "from-violet-500 to-purple-600" },
  { title: "Transactions", body: "Your full history. Open any item to see its details.", to: "/dashboard/transactions", icon: Receipt, tone: "from-slate-500 to-slate-700" },
  { title: "Security", body: "Change your PIN, turn on 2-step sign-in codes and biometric login in Settings.", to: "/dashboard/settings", icon: ShieldCheck, tone: "from-slate-500 to-slate-700" },
];

const STEPS = [
  { title: "Verify your identity", body: "Unlock every feature.", to: "/dashboard/verify" },
  { title: "Add money", body: "Fund your account.", to: "/dashboard/receive" },
  { title: "Send, convert or save", body: "Start using your money.", to: "/dashboard" },
];

type Article = { topic: string; title: string; body: string; link?: { to: string; label: string } };

const TOPICS = ["All", "Getting started", "Money", "Security", "Account"];

const HELP_ARTICLES: Article[] = [
  {
    topic: "Getting started",
    title: "How do I verify my identity?",
    body: "Open Verify from your dashboard and follow the steps. Your status shows as Not started, Pending, Approved or Rejected on your profile. If it's rejected, the reason is shown and you can submit again.",
    link: { to: "/dashboard/verify", label: "Go to Verify" },
  },
  {
    topic: "Getting started",
    title: "What are account tiers?",
    body: "Your tier appears next to your name in the menu and on your profile. Your tier can affect your limits. Completing verification is the first step to moving up.",
    link: { to: "/dashboard/profile", label: "View your profile" },
  },
  {
    topic: "Money",
    title: "How long do transfers take?",
    body: "Digital and bank transfers are usually quick. Wire and FX transfers can take longer depending on the destination and the receiving bank. You'll get a notification when the status changes.",
    link: { to: "/dashboard/transactions", label: "Check a transfer" },
  },
  {
    topic: "Money",
    title: "How do I add money?",
    body: "Open Add money to see your deposit details and options. Your balance updates once the deposit is confirmed.",
    link: { to: "/dashboard/receive", label: "Add money" },
  },
  {
    topic: "Money",
    title: "How do I convert between currencies?",
    body: "Open Convert, choose the two currencies and the amount, and review the rate before you confirm. Each currency has its own wallet.",
    link: { to: "/dashboard/convert", label: "Convert" },
  },
  {
    topic: "Money",
    title: "How does Lock funds work?",
    body: "Choose an amount and a lock period. Locked money is set aside and can't be spent until the period ends.",
    link: { to: "/dashboard/locks", label: "Lock funds" },
  },
  {
    topic: "Security",
    title: "How does 2-step sign-in work?",
    body: "Turn it on in Settings. After you sign in, we email a 6-digit code to the address on your account, and you enter it on the Confirm it's you screen before your PIN. Codes expire after 10 minutes and you can request a new one after a minute.",
    link: { to: "/dashboard/settings", label: "Open Settings" },
  },
  {
    topic: "Security",
    title: "What is the PIN and why am I asked for it?",
    body: "Your PIN unlocks the app and confirms payments. If you're inactive for a while we sign you out and ask you to enter your PIN again. You can change it in Settings.",
    link: { to: "/dashboard/settings", label: "Change PIN" },
  },
  {
    topic: "Security",
    title: "How do I use biometric login?",
    body: "Turn on Biometric login in Settings or the menu. If a passkey already exists on this browser the switch shows on. If not, you're asked to create one. It only works on the device and browser where you created it.",
    link: { to: "/dashboard/settings", label: "Open Settings" },
  },
  {
    topic: "Security",
    title: "How do I see where I've signed in?",
    body: "Login activity lists your recent sign-ins. If you see one you don't recognise, change your password and contact support straight away.",
    link: { to: "/dashboard/login-activity", label: "Login activity" },
  },
  {
    topic: "Account",
    title: "I forgot my password",
    body: "On the login page choose Forgot password and enter your email. We'll send you a link to set a new one.",
  },
  {
    topic: "Account",
    title: "My account is frozen. What now?",
    body: "A frozen account limits most transactions and features. Create a ticket or use live chat and our team will help you.",
  },
  {
    topic: "Account",
    title: "How do I update my profile or photo?",
    body: "Open your profile from your photo in the menu. You can update your details and photo there.",
    link: { to: "/dashboard/profile", label: "Open profile" },
  },
  {
    topic: "Account",
    title: "How do I contact support?",
    body: `Use live chat, create a ticket on this page, or email ${SUPPORT_EMAIL}. Replies to tickets appear under My tickets on this page.`,
  },
];

const Support = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const { hash, pathname, state: navState } = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [category, setCategory] = useState("general");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [topic, setTopic] = useState("All");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const articles = HELP_ARTICLES.filter(
    (a) => (topic === "All" || a.topic === topic) && (!q || `${a.title} ${a.body}`.toLowerCase().includes(q)),
  );

  const [ticketOpen, setTicketOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const goToTicket = () => setTicketOpen(true);

  // Optional: attach one of your transactions to the ticket
  const [txId, setTxId] = useState("none");
  const [reason, setReason] = useState("");
  const [fromState, setFromState] = useState<{ id: string; label: string } | null>(null);
  const { data: recentTx = [] } = useQuery<any[]>({
    queryKey: ["support-recent-tx", user?.id],
    enabled: !!user && ticketOpen,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("transactions")
        .select("id,reference,type,amount,currency,created_at")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(15);
      return data || [];
    },
  });
  const txOptions = [
    ...(fromState && !recentTx.some((t) => t.id === fromState.id) ? [fromState] : []),
    ...recentTx.map((t) => ({ id: t.id as string, label: txLabel(t) })),
  ];

  // Arriving from "Get help with this transaction": open the form with it attached
  useEffect(() => {
    const tx = (navState as any)?.tx;
    if (!tx?.id) return;
    setFromState({ id: tx.id, label: tx.label });
    setTxId(tx.id);
    setReason("");
    setCategory("transfer");
    setTicketOpen(true);
    navigate(pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navState]);
  const [profile, setProfile] = useState<{ first_name?: string; last_name?: string; email?: string } | null>(null);

  const isOthers = category === "others";
  
  useEffect(() => {
    if (!user) return;
    (supabase as any)
      .from("profiles")
      .select("first_name,last_name,email")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }: any) => setProfile(data || null));
  }, [user]);

  // Deep links such as /dashboard/support#how-it-works
  useEffect(() => {
    if (!hash) return;
    const id = hash.replace("#", "");
    const t = setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 350); // wait for the page slide-in
    return () => clearTimeout(t);
  }, [hash]);

  // Chatwoot: show the bubble and open the chat window
  const openLiveChat = () => {
    const cw = (window as any).$chatwoot;
    if (cw) {
      cw.toggleBubbleVisibility?.("show");
      cw.toggle?.("open");
    } else {
      toast({
        title: "Live chat is loading",
        description: "Please try again in a moment, or create a ticket below.",
      });
    }
  };

  const resetForm = () => {
    setSubject("");
    setMessage("");
    setCategory("general");
    setTxId("none");
    setReason("");
    setFromState(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || sending) return;

    const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "Flexiq Verve user";
    const userEmail = profile?.email || user.email || "";
    const categoryLabel = CATEGORIES.find((c) => c.value === category)?.label || category;

    const attached = txId !== "none" ? txOptions.find((o) => o.id === txId) : null;
    const problem = attached ? PROBLEM_REASONS.find((r) => r.value === reason) : null;
    const attachedRef = attached ? attached.label.split(" · ")[0] : "";
    const finalSubject =
      subject.trim() ||
      (problem ? `Problem with ${attachedRef}: ${problem.label}` : isOthers ? "Other enquiry" : "Support request");
    const relLine = attached ? `Related transaction: ${attached.label} (id ${attached.id})` : "";
    const fullBody = [problem ? `Problem reported: ${problem.label}` : "", message, relLine].filter(Boolean).join("\n\n");

    setSending(true);

    // Save the ticket so the customer can follow it under "My tickets"
    let saved = false;
    try {
      const { data: t, error } = await (supabase as any)
        .from("support_tickets")
        .insert({ user_id: user.id, subject: finalSubject, category, priority: problem?.urgent ? "urgent" : "normal" })
        .select("id")
        .single();
      if (error) throw error;
      const { error: mErr } = await (supabase as any)
        .from("support_ticket_messages")
        .insert({ ticket_id: t.id, author_id: user.id, body: fullBody, internal: false });
      if (mErr) throw mErr;
      saved = true;
      qc.invalidateQueries({ queryKey: ["support-tickets"] });
    } catch (err) {
      console.warn("Couldn't save ticket:", err);
    }

    // Tickets are answered from the admin panel; support is emailed once, when a ticket is created
    let delivered = true;
    try {
      const result: any = await sendEmail({
        email: SUPPORT_EMAIL,
        first_name: "Support",
        subject: `[${categoryLabel}] ${finalSubject}`,
        message:
`New support ticket

Name: ${name}
Email: ${userEmail}
Category: ${categoryLabel}

Subject: ${finalSubject}

${fullBody}`,
      });
      // Only a thrown error counts as a failure. A non-success flag is logged but
      // never shown to the user as an error, because the email can still be delivered.
      if (result && result.success === false) {
        console.warn("Support email returned a non-success flag:", result.error);
      }
    } catch (err) {
      console.error("Support email failed:", err);
      delivered = false;
    }
    setSending(false);

    if (!delivered && !saved) {
      toast({
        title: "Couldn't create your ticket",
        description: `Please try again, or email ${SUPPORT_EMAIL} directly.`,
        variant: "destructive",
      });
      return;
    }

    resetForm();
    setTicketOpen(false);
    setSuccessOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Support</h1>
          <p className="mt-1 text-sm text-muted-foreground">We're here to help, 24/7.</p>
        </div>
        <Button onClick={goToTicket} className="gap-2 rounded-xl bg-gradient-primary">
          <Send className="h-4 w-4" /> Create ticket
        </Button>
      </div>

      {/* Contact options: both are tappable, the arrow shows it */}
      <div className="grid gap-4 sm:grid-cols-2">
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="group flex items-center gap-4 rounded-3xl border border-border/60 bg-card p-5 shadow-card transition-smooth hover:border-primary/40"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Mail className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-muted-foreground">Email</span>
            <span className="block break-all font-display font-bold">{SUPPORT_EMAIL}</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        </a>

        <button
          type="button"
          onClick={openLiveChat}
          className="group flex items-center gap-4 rounded-3xl border border-border/60 bg-card p-5 text-left shadow-card transition-smooth hover:border-primary/40"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <MessageCircle className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-muted-foreground">Live chat</span>
            <span className="block font-display font-bold">Available 24/7</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        </button>
      </div>

      <MyTickets onCreate={goToTicket} />

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-24">
        <Card className="rounded-3xl border-border/60 p-6 shadow-card sm:p-8">
          <h2 className="font-display text-lg font-bold">How it works</h2>
          <p className="mt-1 text-sm text-muted-foreground">Get set up in three steps, then explore everything you can do.</p>

          <ol className="mt-5 grid gap-3 sm:grid-cols-3">
            {STEPS.map((st, i) => (
              <li key={st.title}>
                <Link
                  to={st.to}
                  className="group flex h-full items-start gap-3 rounded-2xl bg-muted/50 p-4 transition-colors hover:bg-muted"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-primary text-sm font-bold text-primary-foreground">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{st.title}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{st.body}</span>
                  </span>
                  <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>
              </li>
            ))}
          </ol>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {FEATURES.map((f) => {
              const inner = (
                <>
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ${f.tone}`}
                  >
                    <f.icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{f.title}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{f.body}</span>
                  </span>
                  <ChevronRight className="mt-2.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </>
              );
              const cls =
                "group flex items-start gap-3 rounded-2xl border border-border/60 p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/40";
              return f.action === "send" ? (
                <button key={f.title} type="button" onClick={() => setSendOpen(true)} className={cls}>
                  {inner}
                </button>
              ) : (
                <Link key={f.title} to={f.to} className={cls}>
                  {inner}
                </Link>
              );
            })}
          </div>
        </Card>
      </section>

      {/* Help articles */}
      <section id="help-articles" className="scroll-mt-24">
        <Card className="rounded-3xl border-border/60 p-6 shadow-card sm:p-8">
          <h2 className="font-display text-lg font-bold">Help articles</h2>

          <div className="relative mt-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search help articles"
              aria-label="Search help articles"
              className="h-11 rounded-xl pl-9"
            />
          </div>

          <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
            {TOPICS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTopic(t)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                  topic === t ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {articles.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Nothing matches “{query}”.{" "}
              <button type="button" onClick={goToTicket} className="font-semibold text-primary">
                Create a ticket
              </button>{" "}
              and we'll help.
            </div>
          ) : (
            <Accordion type="single" collapsible className="mt-2">
              {articles.map((a) => (
                <AccordionItem key={a.title} value={a.title}>
                  <AccordionTrigger className="text-left">{a.title}</AccordionTrigger>
                  <AccordionContent className="text-sm text-muted-foreground">
                    <p>{a.body}</p>
                    {a.link && (
                      <Link to={a.link.to} className="mt-2 inline-flex items-center gap-1 font-semibold text-primary">
                        {a.link.label} <ChevronRight className="h-4 w-4" />
                      </Link>
                    )}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          )}
        </Card>
      </section>

      {/* Ticket form (modal) */}
      <Dialog open={ticketOpen} onOpenChange={setTicketOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto font-sans sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Create a ticket</DialogTitle>
            <DialogDescription>Tell us what you need. Replies appear under My tickets.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            

            <div className="space-y-2">
              <Label>Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>
                Subject
                {isOthers && <span className="text-muted-foreground"> (optional)</span>}
              </Label>
              <Input
                id="ticket-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required={!isOthers && !(txId !== "none" && !!reason)}
                maxLength={200}
                placeholder={isOthers ? "Anything else" : undefined}
              />
            </div>

            <div className="space-y-2">
              <Label>Related transaction <span className="text-muted-foreground">(optional)</span></Label>
              <Select value={txId} onValueChange={(v) => { setTxId(v); if (v === "none") setReason(""); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {txOptions.map((o) => (
                    <SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {txId !== "none" && (
              <div className="space-y-2">
                <Label>What went wrong?</Label>
                <Select
                  value={reason}
                  onValueChange={(v) => {
                    setReason(v);
                    const r = PROBLEM_REASONS.find((x) => x.value === v);
                    if (r) setCategory(r.category);
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="Choose a reason" /></SelectTrigger>
                  <SelectContent>
                    {PROBLEM_REASONS.map((r) => (
                      <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {reason === "unauthorized" && (
                  <p className="text-xs text-muted-foreground">
                    We treat this as urgent. If you think someone else has access to your account, change your PIN in Settings now.
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label>Message</Label>
              {/* 16px on mobile stops the browser zooming in when the field is focused */}
              <Textarea
                className="text-base md:text-sm"
                rows={6}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
                placeholder={isOthers ? "Tell us anything you need help with" : undefined}
              />
            </div>

            <Button type="submit" disabled={sending} className="w-full gap-2 bg-gradient-primary">
              <Send className="h-4 w-4" /> <span>{sending ? "Creating ticket…" : "Create ticket"}</span>
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <SendChooserModal open={sendOpen} onOpenChange={setSendOpen} />

      {/* Success modal */}
      <Dialog open={successOpen} onOpenChange={setSuccessOpen}>
        <DialogContent className="font-sans sm:max-w-md">
          <DialogHeader className="items-center text-center sm:text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-success/15 text-success">
              <CheckCircle2 className="h-7 w-7" />
            </span>
            <DialogTitle className="mt-2">Ticket created</DialogTitle>
            <DialogDescription className="text-center">
              Thanks for reaching out. Our support team will reply right here. Follow your ticket and read replies under My tickets.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button className="h-11 w-full rounded-2xl bg-gradient-primary" onClick={() => setSuccessOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Support;
