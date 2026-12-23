import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";

// New API keys (sb_secret_ / sb_publishable_) first; the legacy ones only if no new key exists.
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

// Logged-out visitors (signup, contact form) may only send these known messages.
const ANON_SUBJECTS = [/^Welcome to Flexiq Verve/i, /^We received your request/i, /^New support ticket/i];

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors } });

// verify_jwt is off (new API keys are not JWTs), so every caller is checked here.
const SECRET_KEYS = apiKeys("SUPABASE_SECRET_KEYS");
const PUBLIC_KEYS = [...apiKeys("SUPABASE_PUBLISHABLE_KEYS"), Deno.env.get("SUPABASE_ANON_KEY") ?? ""].filter(Boolean);
// The legacy service_role key leaked: it is only honoured while no secret key exists.
const SERVICE_KEYS = SECRET_KEYS.length ? SECRET_KEYS : [Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""].filter(Boolean);

async function callerRole(req: Request): Promise<"service" | "user" | "anon" | "none"> {
  const apikey = req.headers.get("apikey") ?? "";
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (SERVICE_KEYS.includes(apikey) || SERVICE_KEYS.includes(bearer)) return "service";
  if (bearer.split(".").length === 3 && !PUBLIC_KEYS.includes(bearer) && PUBLIC_KEYS.length) {
    const client = createClient(Deno.env.get("SUPABASE_URL")!, PUBLIC_KEYS[0], { auth: { persistSession: false } });
    const { data } = await client.auth.getUser(bearer);
    if (data?.user) return "user";
  }
  return PUBLIC_KEYS.includes(apikey) || PUBLIC_KEYS.includes(bearer) ? "anon" : "none";
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const { to, first_name = "", subject, message } = await req.json();

    const recipients: string[] = (Array.isArray(to) ? to : [to]).filter((x) => typeof x === "string");
    if (!recipients.length || recipients.length > 5 || typeof subject !== "string" || !subject || subject.length > 200) {
      return reply(400, { error: "Invalid request" });
    }
    if (recipients.some((r) => r.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r))) {
      return reply(400, { error: "Invalid recipient" });
    }
    const body = typeof message === "string" ? message : "";
    if (body.length > 20000) return reply(400, { error: "Message too long" });

    const role = await callerRole(req);
    if (role === "none") return reply(401, { error: "Not allowed" });
    const signedIn = role === "user" || role === "service";
    if (!signedIn) {
      const allowed =
        recipients.length === 1 && (recipients[0].toLowerCase() === SUPPORT || ANON_SUBJECTS.some((re) => re.test(subject)));
      if (!allowed) return reply(403, { error: "Sign in to send email" });
    }

    const html = `
      <!DOCTYPE html>
      <html>
        <body style="margin:0; padding:0; font-family: Arial, sans-serif; background-color:#f9f9f9;">
          <div style="background-color:#1B2A4A; padding:24px; text-align:center;">
            <img src="https://nzideivdechbxhepmlvz.supabase.co/storage/v1/object/public/app-assets/logo.png" style="height:50px; width:auto;" alt="Flexiq Verve" />
          </div>
          <div style="background-color:#ffffff; padding:32px; max-width:600px; margin:0 auto;">
            <p style="font-size:16px; color:#111827;">Hello ${esc(String(first_name))},</p>
            <div style="font-size:15px; color:#374151; line-height:1.6;">${body.replace(/\n/g, "<br/>")}</div>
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
      body: JSON.stringify({ from: "Flexiq Verve <support@flexiqverve.com>", to: recipients, subject, html }),
    });
    const data = await res.json();
    return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json", ...cors } });
  } catch (error) {
    return reply(500, { error: (error as Error).message });
  }
});
