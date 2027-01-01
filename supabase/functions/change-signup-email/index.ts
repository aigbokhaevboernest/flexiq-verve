// supabase/functions/change-signup-email/index.ts
// Lets someone who mistyped their email at sign-up fix it on the "Confirm your email" page,
// without cancelling and starting over. Only works while the email is NOT yet confirmed.
// Updates the sign-in email, the pending registration and the profile, then the page asks
// send-email-code to mail a fresh code to the corrected address.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_CHANGES_PER_HOUR = 5;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, ANON_KEY, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: auth } = await userClient.auth.getUser();
  const user = auth?.user;
  if (!user) return json({ ok: false, error: "Please sign in again." });

  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const email = String(body?.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return json({ ok: false, error: "Enter a valid email address." });
  if (email === (user.email ?? "").toLowerCase()) return json({ ok: false, error: "That is already your email." });

  const admin = createClient(url, SERVICE_KEY);

  // Only before the email is confirmed
  const { data: profile } = await admin.from("profiles").select("id,email_verified").eq("id", user.id).maybeSingle();
  if (profile?.email_verified) return json({ ok: false, error: "Your email is already confirmed." });
  const { data: reg } = await admin
    .from("pending_registrations").select("id,status,email_verified").eq("user_id", user.id).maybeSingle();
  if (reg?.email_verified) return json({ ok: false, error: "Your email is already confirmed." });

  // Not too many changes / codes per hour
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await admin
    .from("email_verifications").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).gte("created_at", since);
  if ((count ?? 0) >= MAX_CHANGES_PER_HOUR) {
    return json({ ok: false, error: "Too many attempts. Please wait a while and try again." });
  }

  // Someone else already uses it?
  const [{ data: inProfiles }, { data: inPending }] = await Promise.all([
    admin.from("profiles").select("id").ilike("email", email).neq("id", user.id).limit(1),
    admin.from("pending_registrations").select("user_id").ilike("email", email).neq("user_id", user.id).limit(1),
  ]);
  if ((inProfiles?.length ?? 0) > 0 || (inPending?.length ?? 0) > 0) {
    return json({ ok: false, error: "An account with this email already exists. Try logging in." });
  }

  // Change the sign-in email (no extra confirmation mail: the 6-digit code is the confirmation)
  const { error: updErr } = await admin.auth.admin.updateUserById(user.id, { email, email_confirm: true });
  if (updErr) {
    const taken = /already|registered|exists/i.test(updErr.message);
    return json({
      ok: false,
      error: taken ? "An account with this email already exists. Try logging in." : "We couldn't change your email. Please try again.",
    });
  }

  await admin.from("pending_registrations").update({ email }).eq("user_id", user.id);
  if (profile) await admin.from("profiles").update({ email }).eq("id", user.id);

  // Retire codes sent to the old address and step them back past the resend cooldown so a fresh one
  // can go out straight away. They stay on record, so the per-hour limit above still counts them.
  await admin
    .from("email_verifications")
    .update({ consumed_at: new Date().toISOString(), created_at: new Date(Date.now() - 120_000).toISOString() })
    .eq("user_id", user.id)
    .is("consumed_at", null);

  return json({ ok: true, email });
});
