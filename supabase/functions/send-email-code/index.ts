// supabase/functions/send-email-code/index.ts
// Creates a 6-digit code, stores only its hash in public.email_verifications,
// and emails the code to the signed-in user. The browser never sees the code.
//
// Secrets needed:  RESEND_API_KEY   (and optionally EMAIL_FROM)
// If you already send mail another way, replace the "send the email" block.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { ...cors, "Content-Type": "application/json" } });

const sha256 = async (s: string) => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
};

const CODE_TTL_MIN = 10;
const RESEND_COOLDOWN_SEC = 60;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = ANON_KEY;
  const service = SERVICE_KEY;

  // Who is asking? (the code always goes to the account's own email)
  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: auth } = await userClient.auth.getUser();
  const user = auth?.user;
  if (!user?.email) return json({ ok: false, error: "Please sign in again." });

  const admin = createClient(url, service);

  // Already verified? Nothing to do.
  const { data: profile } = await admin
    .from("profiles").select("email_verified").eq("id", user.id).maybeSingle();
  if (profile?.email_verified) return json({ ok: true, alreadyVerified: true });

  // Cooldown between sends
  const { data: last } = await admin
    .from("email_verifications")
    .select("created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last) {
    const wait = RESEND_COOLDOWN_SEC - Math.floor((Date.now() - new Date(last.created_at).getTime()) / 1000);
    if (wait > 0) return json({ ok: false, error: "A code was just sent.", retryAfter: wait });
  }

  // New code (cryptographically random, 6 digits)
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  const code = String(n).padStart(6, "0");

  // Retire older codes, then store the new one (hash only)
  await admin
    .from("email_verifications")
    .update({ consumed_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("consumed_at", null);

  const { data: row, error: insErr } = await admin
    .from("email_verifications")
    .insert({
      user_id: user.id,
      email: user.email,
      code_hash: await sha256(`${user.id}:${code}`),
      expires_at: new Date(Date.now() + CODE_TTL_MIN * 60_000).toISOString(),
    })
    .select("id")
    .single();
  if (insErr || !row) return json({ ok: false, error: "Couldn't create a code. Please try again." });

  // ── send the email ──
  const first = (user.user_metadata?.first_name as string | undefined) || "there";
  const text =
`Hi ${first},

Your Flexiq Verve confirmation code is: ${code}

It expires in ${CODE_TTL_MIN} minutes. If you didn't create an account, you can ignore this email.

Never share this code with anyone.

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
      <h2 style="margin:0 0 12px; font-size:20px; color:#111827;">Confirm your email</h2>
      <p style="font-size:16px; color:#111827;">Hello ${first},</p>
      <div style="font-size:15px; color:#374151; line-height:1.6;">
        Use this code to finish creating your Flexiq Verve account:
      </div>
      <p style="font-size:32px; letter-spacing:8px; font-weight:700; margin:20px 0; color:#1B2A4A;">${code}</p>
      <div style="font-size:14px; color:#6B7280; line-height:1.6;">
        It expires in ${CODE_TTL_MIN} minutes. If you didn't sign up, ignore this email. Never share this code with anyone.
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
    headers: {
      Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: Deno.env.get("EMAIL_FROM") ?? "Flexiq Verve <no-reply@flexiqverve.com>",
      to: [user.email],
      subject: "Your Flexiq Verve confirmation code",
      text,
      html,
    }),
  });

  if (!res.ok) {
    // Don't make the user wait out the cooldown for a send that never happened
    await admin.from("email_verifications").delete().eq("id", row.id);
    return json({ ok: false, error: "We couldn't send the email. Please try again." });
  }

  return json({ ok: true });
});