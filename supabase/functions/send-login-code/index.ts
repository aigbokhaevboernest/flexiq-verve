// supabase/functions/send-login-code/index.ts
// Creates a 6-digit sign-in code for two-step login, stores only its hash in
// public.login_codes, and emails the code to the signed-in user.
// verify-login-code checks it (same hash: sha256(`${user.id}:${code}`)).
//
// Secrets needed:  RESEND_API_KEY   (and optionally EMAIL_FROM)

import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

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
const ANON_KEY = apiKeys("SUPABASE_PUBLISHABLE_KEYS")[0] ?? Deno.env.get("SUPABASE_ANON_KEY")!;

const COOLDOWN_SECONDS = 60;
const EXPIRES_MINUTES = 10;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const sha256 = async (text: string) => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = SERVICE_KEY;
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!resendKey) return json({ ok: false, error: "Email isn't set up yet." }, 500);

    // Who is asking? (the signed-in user's own token)
    const authHeader = req.headers.get("Authorization") ?? "";
    const asUser = createClient(url, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
    const { data: userData } = await asUser.auth.getUser();
    const user = userData?.user;
    if (!user?.email) return json({ ok: false, error: "Please sign in again." }, 401);

    const admin = createClient(url, serviceKey);

    // Resend cooldown
    const { data: last } = await admin
      .from("login_codes")
      .select("created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last) {
      const wait = COOLDOWN_SECONDS - Math.floor((Date.now() - new Date(last.created_at).getTime()) / 1000);
      if (wait > 0) return json({ ok: false, retryAfter: wait });
    }

    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");

    // Older codes stop working the moment a new one is issued
    await admin.from("login_codes").update({ used_at: new Date().toISOString() }).eq("user_id", user.id).is("used_at", null);
    const { data: row, error: insErr } = await admin
      .from("login_codes")
      .insert({
        user_id: user.id,
        code_hash: await sha256(`${user.id}:${code}`),
        expires_at: new Date(Date.now() + EXPIRES_MINUTES * 60_000).toISOString(),
      })
      .select("id")
      .single();
    if (insErr || !row) return json({ ok: false, error: "We couldn't send the code. Please try again." }, 500);

    // ── the email ──
    const first = escapeHtml(((user.user_metadata?.first_name as string | undefined) || "there").trim() || "there");

    const text =
`Hello ${(user.user_metadata?.first_name as string | undefined) || "there"},

Your Flexiq Verve sign-in code is: ${code}

It expires in ${EXPIRES_MINUTES} minutes. If this wasn't you, change your password right away and never share this code with anyone.

Flexiq Verve Support Team`;

    const html =
`<!DOCTYPE html>
<html>
  <body style="margin:0; padding:0; font-family: Arial, sans-serif; background-color:#f9f9f9;">

    <!-- Header -->
    <div style="background-color:#1B2A4A; padding:24px; text-align:center;">
      <img
        src="https://nzideivdechbxhepmlvz.supabase.co/storage/v1/object/public/app-assets/logo.png"
        style="height:50px; width:auto;"
        alt="Flexiq Verve"
      />
    </div>

    <!-- Body -->
    <div style="background-color:#ffffff; padding:32px; max-width:600px; margin:0 auto;">
      <h2 style="margin:0 0 12px; font-size:20px; color:#111827;">Confirm it's you</h2>
      <p style="font-size:16px; color:#111827;">Hello ${first},</p>
      <div style="font-size:15px; color:#374151; line-height:1.6;">
        Use this code to finish signing in to your Flexiq Verve account:
      </div>
      <p style="font-size:32px; letter-spacing:8px; font-weight:700; margin:20px 0; color:#1B2A4A;">${code}</p>
      <div style="font-size:14px; color:#6B7280; line-height:1.6;">
        It expires in ${EXPIRES_MINUTES} minutes. If this wasn't you, change your password right away. Never share this code with anyone.
      </div>
    </div>

    <!-- Footer -->
    <div style="background-color:#1B2A4A; padding:20px; text-align:center; font-size:13px; color:#D1D5DB;">
      Need more help? We're here to help you out —
      <a href="mailto:support@flexiqverve.com" style="color:#4DA9F2; text-decoration:none;">
        support@flexiqverve.com
      </a>
    </div>

  </body>
</html>`;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: Deno.env.get("EMAIL_FROM") ?? "Flexiq Verve <support@flexiqverve.com>",
        to: [user.email],
        subject: "Your Flexiq Verve sign-in code",
        text,
        html,
      }),
    });

    if (!res.ok) {
      // Don't make the person wait out the cooldown for an email that never went out
      await admin.from("login_codes").delete().eq("id", row.id);
      return json({ ok: false, error: "We couldn't send the code. Please try again." }, 502);
    }

    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: (err as Error).message }, 500);
  }
});
