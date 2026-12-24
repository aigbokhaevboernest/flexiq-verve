import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";

// Who may send what:
//   server code (secret key) and admins: any message to anyone
//   signed-in users: their own verified address, or support
//   everyone else: support, or one of the fixed messages written below
// The text of a message to any other address is always written here, never by the caller.

// Current API keys first; the older ones only if no current key exists.
const apiKeys = (name: string): string[] => {
  try {
    const all = JSON.parse(Deno.env.get(name) ?? "{}");
    return [all.default, ...Object.values(all)].filter((k): k is string => typeof k === "string" && !!k);
  } catch {
    return [];
  }
};

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const SUPPORT = "support@flexiqverve.com";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors } });

// verify_jwt is off (the current API keys are not JWTs), so every caller is checked here.
const URL_ = Deno.env.get("SUPABASE_URL")!;
const SECRET_KEYS = apiKeys("SUPABASE_SECRET_KEYS");
const PUBLIC_KEYS = [...apiKeys("SUPABASE_PUBLISHABLE_KEYS"), Deno.env.get("SUPABASE_ANON_KEY") ?? ""].filter(Boolean);
// The legacy service_role key leaked: it is only honoured while no secret key exists.
const SERVICE_KEYS = SECRET_KEYS.length ? SECRET_KEYS : [Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""].filter(Boolean);

const db = () => createClient(URL_, SERVICE_KEYS[0], { auth: { persistSession: false } });

type Caller =
  | { role: "service" | "admin" | "anon" | "none" }
  | { role: "user"; id: string; email: string; verified: boolean };

async function identify(req: Request): Promise<Caller> {
  const apikey = req.headers.get("apikey") ?? "";
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (SERVICE_KEYS.includes(apikey) || SERVICE_KEYS.includes(bearer)) return { role: "service" };
  if (bearer.split(".").length === 3 && !PUBLIC_KEYS.includes(bearer) && PUBLIC_KEYS.length) {
    const client = createClient(URL_, PUBLIC_KEYS[0], {
      auth: { persistSession: false },
      global: { headers: { Authorization: `Bearer ${bearer}` } },
    });
    const { data } = await client.auth.getUser(bearer);
    if (data?.user) {
      const { data: isAdmin } = await client.rpc("is_admin_user");
      if (isAdmin === true) return { role: "admin" };
      const { data: prof } = await client.from("profiles").select("email_verified").eq("id", data.user.id).maybeSingle();
      return {
        role: "user",
        id: data.user.id,
        email: (data.user.email ?? "").toLowerCase(),
        verified: prof?.email_verified === true,
      };
    }
  }
  return { role: PUBLIC_KEYS.includes(apikey) || PUBLIC_KEYS.includes(bearer) ? "anon" : "none" };
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
// Names shown to other people: letters only, so they cannot carry a link or a message.
const safeName = (v: unknown) => String(v ?? "").replace(/[^\p{L}\p{M} '-]/gu, "").trim().slice(0, 30);
const clean = (v: unknown) => esc(String(v ?? "").slice(0, 40));
// ilike without wildcards, for a case-insensitive exact match
const exact = (v: string) => v.replace(/[\\%_]/g, "\\$&");

const FOOTER = `For more information or complaints, please contact ${SUPPORT} or make use of the Live Chat on your dashboard for assistance.

Kind Regards,
Flexiq Verve Support Team`;

type Mail = { firstName: string; subject: string; body: string };

/** Acknowledgement of the contact form, which may go to any address. */
function contactReceipt(firstName: unknown, subject: string): Mail {
  const ref = subject.match(/\((FV-[0-9A-F]{6,8})\)/)?.[1];
  return {
    firstName: safeName(firstName) || "there",
    subject: `We received your request${ref ? ` (${ref})` : ""} — Flexiq Verve`,
    body: `Thank you for contacting Flexiq Verve Support. We have received your request and our team will get back to you shortly.
${ref ? `\nTicket reference: ${ref}\n\nPlease keep this reference number if you need to follow up.` : ""}

${FOOTER}`,
  };
}

/** Welcome mail: only for an account created in the last 15 minutes, built from that account. */
async function welcome(to: string, caller: Caller): Promise<Mail | null> {
  const admin = db();
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: rows } = await admin
    .from("profiles")
    .select("id, first_name, username, account_type, currency")
    .ilike("email", exact(to))
    .gte("created_at", since)
    .limit(1);
  const p = rows?.[0];
  if (!p || (caller.role === "user" && caller.id !== p.id)) return null;
  const { data } = await admin.auth.admin.getUserById(p.id);
  if (data?.user?.email?.toLowerCase() !== to) return null;
  return {
    firstName: safeName(p.first_name),
    subject: "Welcome to Flexiq Verve — Account Created Successfully",
    body: `Welcome to Flexiq Verve! Your account has been successfully created.

Here are your account details:
User ID: ${clean(p.username)}
Account Type: ${clean(p.account_type)}
Currency: ${clean(p.currency)}

Please keep your login details safe and do not share them with anyone.

${FOOTER}`,
  };
}

/** "You received money": only if the caller really sent this person money just now. */
async function moneyReceived(to: string, senderId: string): Promise<Mail | null> {
  const admin = db();
  const { data: people } = await admin.from("profiles").select("id, first_name").ilike("email", exact(to)).limit(1);
  const receiver = people?.[0];
  if (!receiver) return null;
  // This row is written by credit_internal_transfer; the sender cannot create it for someone else.
  const { data: rows } = await admin
    .from("transactions")
    .select("amount, currency")
    .eq("user_id", receiver.id)
    .eq("type", "transfer_in")
    .eq("metadata->>sender_id", senderId)
    .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  const tx = rows?.[0];
  if (!tx) return null;
  const { data: s } = await admin.from("profiles").select("first_name, last_name").eq("id", senderId).maybeSingle();
  const sender = `${safeName(s?.first_name)} ${safeName(s?.last_name)}`.trim() || "a Flexiq Verve user";
  return {
    firstName: safeName(receiver.first_name),
    subject: "You received money — Flexiq Verve",
    body: `You have received ${tx.amount} ${clean(tx.currency)} from ${sender}. The funds are now available in your account.

${FOOTER}`,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const { to, first_name = "", subject, message } = await req.json();

    const recipients: string[] = (Array.isArray(to) ? to : [to]).filter((x) => typeof x === "string");
    if (!recipients.length || recipients.length > 5 || typeof subject !== "string" || !subject || subject.length > 200) {
      return reply(400, { error: "Invalid request" });
    }
    // No "<", ">", "," or ";": each entry must be one bare address.
    if (recipients.some((r) => r.length > 254 || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(r))) {
      return reply(400, { error: "Invalid recipient" });
    }
    const body = typeof message === "string" ? message : "";
    if (body.length > 20000) return reply(400, { error: "Message too long" });

    const caller = await identify(req);
    if (caller.role === "none") return reply(401, { error: "Not allowed" });

    const lower = recipients.map((r) => r.toLowerCase());
    let mail: Mail | null = null;

    if (caller.role === "service" || caller.role === "admin") {
      mail = { firstName: esc(String(first_name)), subject, body };
    } else {
      const own = caller.role === "user" && caller.verified ? caller.email : null;
      if (lower.every((r) => r === SUPPORT || r === own)) {
        // HTML is kept only when the sole reader is the sender (e.g. the sign-in alert).
        const onlySelf = lower.every((r) => r === own);
        mail = { firstName: esc(String(first_name).slice(0, 80)), subject, body: onlySelf ? body : esc(body) };
      } else if (lower.length === 1) {
        if (/^Welcome to Flexiq Verve/i.test(subject)) mail = await welcome(lower[0], caller);
        else if (/^We received your request/i.test(subject)) mail = contactReceipt(first_name, subject);
        else if (caller.role === "user" && caller.verified && /^You received money/i.test(subject)) {
          mail = await moneyReceived(lower[0], caller.id);
        }
      }
    }
    if (!mail) return reply(403, { error: "You can't send this email" });

    const html = `
      <!DOCTYPE html>
      <html>
        <body style="margin:0; padding:0; font-family: Arial, sans-serif; background-color:#f9f9f9;">
          <div style="background-color:#1B2A4A; padding:24px; text-align:center;">
            <img src="https://nzideivdechbxhepmlvz.supabase.co/storage/v1/object/public/app-assets/logo.png" style="height:50px; width:auto;" alt="Flexiq Verve" />
          </div>
          <div style="background-color:#ffffff; padding:32px; max-width:600px; margin:0 auto;">
            <p style="font-size:16px; color:#111827;">Hello ${mail.firstName},</p>
            <div style="font-size:15px; color:#374151; line-height:1.6;">${mail.body.replace(/\n/g, "<br/>")}</div>
          </div>
          <div style="background-color:#1B2A4A; padding:20px; text-align:center; font-size:13px; color:#D1D5DB;">
            Need more help? We're here to help you out —
            <a href="mailto:support@flexiqverve.com" style="color:#4DA9F2; text-decoration:none;">support@flexiqverve.com</a>
          </div>
        </body>
      </html>
    `;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND_API_KEY}` },
      body: JSON.stringify({ from: "Flexiq Verve <support@flexiqverve.com>", to: recipients, subject: mail.subject, html }),
    });
    const data = await res.json();
    return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json", ...cors } });
  } catch (error) {
    return reply(500, { error: (error as Error).message });
  }
});
