// supabase/functions/verify-email-code/index.ts
// Checks the 6-digit code against the hash stored in public.email_verifications.
// On success it marks the code used and sets email_verified on the registration and the profile.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Current API keys first; the older ones only if no current key exists.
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

const MAX_ATTEMPTS = 5;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = ANON_KEY;
  const service = SERVICE_KEY;

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: auth } = await userClient.auth.getUser();
  const user = auth?.user;
  if (!user) return json({ success: false, error: "Please sign in again." });

  const body = await req.json().catch(() => ({}));
  const code = String(body?.code ?? "").trim();
  if (!/^\d{6}$/.test(code)) return json({ success: false, error: "Enter the 6-digit code." });

  const admin = createClient(url, service);

  const { data: row } = await admin
    .from("email_verifications")
    .select("*")
    .eq("user_id", user.id)
    .is("consumed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!row) return json({ success: false, error: "No active code. Please request a new one." });
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return json({ success: false, error: "This code has expired. Please request a new one." });
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    return json({ success: false, error: "Too many wrong attempts. Please request a new code." });
  }

  // Count the attempt first so parallel guesses can't dodge the limit
  await admin.from("email_verifications").update({ attempts: row.attempts + 1 }).eq("id", row.id);

  const given = await sha256(`${user.id}:${code}`);
  if (given !== row.code_hash) {
    const left = MAX_ATTEMPTS - (row.attempts + 1);
    return json({
      success: false,
      error: left > 0 ? `That code isn't right. ${left} attempt${left === 1 ? "" : "s"} left.` : "Too many wrong attempts. Please request a new code.",
    });
  }

  await admin.from("email_verifications").update({ consumed_at: new Date().toISOString() }).eq("id", row.id);
  // An account waiting for approval may have no profile yet, so record it on the registration too
  const { error: regErr } = await admin.from("pending_registrations").update({ email_verified: true }).eq("user_id", user.id);
  const { error: upErr } = await admin.from("profiles").update({ email_verified: true }).eq("id", user.id);
  if (regErr || upErr) return json({ success: false, error: "Couldn't save the confirmation. Please try again." });

  return json({ success: true });
});
