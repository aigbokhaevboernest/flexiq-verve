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

// Live prices from CoinGecko's public API, stored in crypto_assets.price_usd so every screen
// and every buy/sell/swap uses the same number. Coins with live_price = false keep the admin's price.
const IDS: Record<string, string> = {
  BTC: "bitcoin",
  ETH: "ethereum",
  USDT: "tether",
  USDC: "usd-coin",
};
const MAX_AGE_MS = 60_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: u } = await asUser.auth.getUser();
    if (!u?.user) return json({ success: false, error: "Please sign in again." }, 401);

    const admin = createClient(url, SERVICE_KEY);
    const { data: assets } = await admin.from("crypto_assets").select("symbol, live_price, price_updated_at").eq("enabled", true);
    const due = (assets ?? []).filter(
      (a: any) =>
        a.live_price !== false &&
        IDS[a.symbol] &&
        (!a.price_updated_at || Date.now() - new Date(a.price_updated_at).getTime() > MAX_AGE_MS),
    );
    if (due.length === 0) return json({ success: true, updated: 0 });

    const ids = [...new Set(due.map((a: any) => IDS[a.symbol]))].join(",");
    const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`);
    if (!res.ok) return json({ success: false, error: `Price feed returned ${res.status}` });
    const prices = await res.json();

    let updated = 0;
    for (const a of due as any[]) {
      const p = Number(prices?.[IDS[a.symbol]]?.usd);
      if (!(p > 0)) continue;
      await admin.from("crypto_assets").update({ price_usd: p, price_updated_at: new Date().toISOString() }).eq("symbol", a.symbol);
      updated++;
    }
    return json({ success: true, updated });
  } catch (e) {
    return json({ success: false, error: String((e as Error)?.message ?? e) });
  }
});
