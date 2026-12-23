// Server-side password reset. Codes are generated, stored, checked and consumed here
// with the service role, so the browser never reads or writes password_reset_codes
// or other users' profiles.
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
const SERVICE_KEY = apiKeys("SUPABASE_SECRET_KEYS")[0] ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_HOUR = 5;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const newCode = () => {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return String(n[0] % 1_000_000).padStart(6, "0");
};

const esc = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Same look as the send-email function: navy header with the logo, white body, navy footer
const branded = (firstName: string, body: string) => `
  <!DOCTYPE html>
  <html>
    <body style="margin:0; padding:0; font-family: Arial, sans-serif; background-color:#f9f9f9;">
      <div style="background-color:#1B2A4A; padding:24px; text-align:center;">
        <img src="https://nzideivdechbxhepmlvz.supabase.co/storage/v1/object/public/app-assets/logo.png" style="height:50px; width:auto;" alt="Flexiq Verve" />
      </div>
      <div style="background-color:#ffffff; padding:32px; max-width:600px; margin:0 auto;">
        <p style="font-size:16px; color:#111827;">Hello ${esc(firstName)},</p>
        <div style="font-size:15px; color:#374151; line-height:1.6;">${body}</div>
      </div>
      <div style="background-color:#1B2A4A; padding:20px; text-align:center; font-size:13px; color:#D1D5DB;">
        Need more help? We're here to help you out —
        <a href="mailto:support@flexiqverve.com" style="color:#4DA9F2; text-decoration:none;">support@flexiqverve.com</a>
      </div>
    </body>
  </html>
`;

async function mail(to: string, subject: string, html: string) {
  if (!RESEND_API_KEY) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "Flexiq Verve <support@flexiqverve.com>", to: [to], subject, html }),
  });
  return res.ok;
}

// Returns the valid, unused, unexpired code row, counting wrong guesses.
async function checkCode(email: string, code: string) {
  const { data: row } = await admin
    .from("password_reset_codes")
    .select("id, code, expires_at, attempts")
    .eq("email", email)
    .eq("used", false)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row) return { ok: false as const, reason: "invalid" };
  if (new Date(row.expires_at) < new Date()) return { ok: false as const, reason: "expired" };
  if ((row.attempts ?? 0) >= MAX_ATTEMPTS) return { ok: false as const, reason: "locked" };
  if (row.code !== code) {
    await admin.from("password_reset_codes").update({ attempts: (row.attempts ?? 0) + 1 }).eq("id", row.id);
    return { ok: false as const, reason: "invalid" };
  }
  return { ok: true as const, id: row.id as string };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  let body: { action?: string; email?: string; code?: string; new_password?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON" });
  }
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!email || email.length > 254) return json(400, { error: "Email required" });

  if (body.action === "request") {
    const { data: profile } = await admin.from("profiles").select("id, full_name, status").eq("email", email).maybeSingle();
    if (!profile) return json(404, { error: "No account found with that email address." });

    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await admin
      .from("password_reset_codes")
      .select("id", { count: "exact", head: true })
      .eq("email", email)
      .gte("created_at", since);
    if ((count ?? 0) >= MAX_CODES_PER_HOUR) return json(429, { error: "Too many requests. Try again later." });

    await admin.from("password_reset_codes").delete().eq("email", email).eq("used", false);
    const code = newCode();
    const { error } = await admin.from("password_reset_codes").insert({ email, code });
    if (error) return json(500, { error: "Could not create a code." });

    const firstName = (profile.full_name ?? "").split(" ")[0] || "there";
    const sent = await mail(
      email,
      "Your Password Reset Code — Flexiq Verve",
      branded(
        firstName,
        `<p><strong>Your Password Reset Code:</strong></p><p style="text-align:center"><span style="display:inline-block; padding:14px 22px; background-color:#F1F5F9; border-radius:12px; font-size:30px; font-weight:700; letter-spacing:8px; color:#1B2A4A;">${code}</span></p><p>Enter this code on the Flexiq Verve password reset page. It expires in <strong>15 minutes</strong>. Do not share it with anyone.</p>`,
      ),
    );
    if (!sent) return json(500, { error: "Could not send the email." });
    return json(200, { ok: true, first_name: firstName });
  }

  if (body.action === "verify") {
    const code = String(body.code ?? "");
    if (!/^\d{6}$/.test(code)) return json(400, { error: "Invalid code" });
    const r = await checkCode(email, code);
    if (!r.ok) return json(400, { error: r.reason });
    return json(200, { ok: true });
  }

  if (body.action === "reset") {
    const code = String(body.code ?? "");
    const pwd = String(body.new_password ?? "");
    if (!/^\d{6}$/.test(code)) return json(400, { error: "Invalid code" });
    if (pwd.length < 8 || pwd.length > 128) return json(400, { error: "Password must be at least 8 characters." });
    const r = await checkCode(email, code);
    if (!r.ok) return json(400, { error: r.reason });

    const { data: profile } = await admin.from("profiles").select("id, full_name").eq("email", email).maybeSingle();
    if (!profile) return json(404, { error: "No account found" });

    const { error: authErr } = await admin.auth.admin.updateUserById(profile.id, { password: pwd });
    if (authErr) return json(500, { error: "Failed to update password." });

    await admin.from("password_reset_codes").update({ used: true }).eq("email", email).eq("used", false);
    await mail(
      email,
      "Your Password Has Been Changed — Flexiq Verve",
      branded(
        (profile.full_name ?? "").split(" ")[0] || "there",
        `<p>Your Flexiq Verve password was <strong>successfully changed</strong>.</p><p>If you did not make this change, contact our support team immediately.</p>`,
      ),
    );
    return json(200, { ok: true });
  }

  return json(400, { error: "Unknown action" });
});
