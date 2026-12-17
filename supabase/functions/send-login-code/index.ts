import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const COOLDOWN_SECONDS = 60;
const EXPIRES_MINUTES = 10;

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
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!resendKey) return json({ ok: false, error: "Email isn't set up yet." }, 500);

    // Who is asking? (the signed-in user's own token)
    const authHeader = req.headers.get("Authorization") ?? "";
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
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
    const { error: insErr } = await admin.from("login_codes").insert({
      user_id: user.id,
      code_hash: await sha256(`${user.id}:${code}`),
      expires_at: new Date(Date.now() + EXPIRES_MINUTES * 60_000).toISOString(),
    });
    if (insErr) return json({ ok: false, error: "We couldn't send the code. Please try again." }, 500);

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "onboarding@resend.dev",
        to: [user.email],
        subject: `Your Flexiq Verve sign-in code: ${code}`,
        html: `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto">
          <h2 style="margin:0 0 8px">Confirm it's you</h2>
          <p style="color:#475569">Use this code to finish signing in. It expires in ${EXPIRES_MINUTES} minutes.</p>
          <p style="font-size:34px;letter-spacing:10px;font-weight:700;margin:20px 0">${code}</p>
          <p style="color:#64748b;font-size:13px">If this wasn't you, change your password right away and never share this code with anyone.</p>
        </div>`,
      }),
    });
    if (!res.ok) return json({ ok: false, error: "We couldn't send the code. Please try again." }, 502);

    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: (err as Error).message }, 500);
  }
});
