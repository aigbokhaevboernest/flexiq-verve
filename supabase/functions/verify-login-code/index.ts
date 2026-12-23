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

const MAX_ATTEMPTS = 5;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const sha256 = async (text: string) => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    const asUser = createClient(url, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
    const { data: userData } = await asUser.auth.getUser();
    const user = userData?.user;
    if (!user) return json({ success: false, error: "Please sign in again." }, 401);

    const { code } = await req.json().catch(() => ({ code: "" }));
    if (!/^\d{6}$/.test(String(code))) return json({ success: false, error: "Enter the 6-digit code from your email." });

    const admin = createClient(url, SERVICE_KEY);
    const { data: row } = await admin
      .from("login_codes")
      .select("id, code_hash, expires_at, attempts")
      .eq("user_id", user.id)
      .is("used_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!row) return json({ success: false, error: "That code has expired. Request a new one." });
    if (new Date(row.expires_at).getTime() < Date.now()) {
      await admin.from("login_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id);
      return json({ success: false, error: "That code has expired. Request a new one." });
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      await admin.from("login_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id);
      return json({ success: false, error: "Too many tries. Request a new code." });
    }

    if ((await sha256(`${user.id}:${code}`)) !== row.code_hash) {
      await admin.from("login_codes").update({ attempts: row.attempts + 1 }).eq("id", row.id);
      return json({ success: false, error: "That code isn't right." });
    }

    await admin.from("login_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id);
    return json({ success: true });
  } catch (err) {
    return json({ success: false, error: (err as Error).message }, 500);
  }
});
