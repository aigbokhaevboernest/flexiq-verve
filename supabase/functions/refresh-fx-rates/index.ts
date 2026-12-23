// Keeps public.fx_rates (USD -> currency) current, so the daily sending limit converts
// foreign-currency sends with live rates. Same source the app screens already use.
// Any signed-in customer's app may call it; it only writes when the stored rates are older
// than an hour, and it only ever pulls from the public rate service.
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

const MAX_AGE_MS = 60 * 60 * 1000; // refresh at most once an hour

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      SERVICE_KEY,
    );

    // Skip when the stored rates are already fresh
    const { data: newest } = await admin
      .from("fx_rates")
      .select("updated_at")
      .eq("base_currency", "USD")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (newest?.updated_at && Date.now() - new Date(newest.updated_at).getTime() < MAX_AGE_MS) {
      return json(200, { refreshed: false, reason: "fresh" });
    }

    const res = await fetch("https://open.er-api.com/v6/latest/USD");
    if (!res.ok) return json(502, { refreshed: false, reason: "rate service unavailable" });
    const body = await res.json();
    const rates = (body?.rates ?? {}) as Record<string, number>;

    const now = new Date().toISOString();
    const rows = Object.entries(rates)
      .filter(([code, rate]) => /^[A-Z]{3}$/.test(code) && code !== "USD" && Number.isFinite(rate) && rate > 0 && rate < 1e9)
      .map(([code, rate]) => ({ base_currency: "USD", quote_currency: code, rate, updated_at: now }));
    if (!rows.length) return json(502, { refreshed: false, reason: "no rates returned" });

    const { error } = await admin.from("fx_rates").upsert(rows, { onConflict: "base_currency,quote_currency" });
    if (error) return json(500, { refreshed: false, reason: error.message });

    return json(200, { refreshed: true, count: rows.length });
  } catch (e) {
    return json(500, { refreshed: false, reason: e instanceof Error ? e.message : "error" });
  }
});