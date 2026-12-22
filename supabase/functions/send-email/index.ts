import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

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

// verify_jwt is on, so the token signature is already checked; we only read the role claim.
function callerRole(req: Request): string {
  try {
    const t = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const payload = JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return String(payload.role ?? "");
  } catch {
    return "";
  }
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

    const role = callerRole(req);
    const signedIn = role === "authenticated" || role === "service_role";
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
