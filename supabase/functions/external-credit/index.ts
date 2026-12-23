import { createClient } from "npm:@supabase/supabase-js@2";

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

// Called only by the Tesla Equity app's server (never the browser). Every call
// must carry the shared secret in x-bridge-secret.
//   action "lookup": account number -> name, masked email, photo (for the "is this the right person?" popup)
//   action "credit": credits the account (idempotent on `reference`) and emails the receiver
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const maskEmail = (e?: string | null) => {
  if (!e || !e.includes("@")) return "";
  const [u, d] = e.split("@");
  return `${u.slice(0, 2)}${"*".repeat(Math.max(1, u.length - 2))}@${d}`;
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const secret = Deno.env.get("BRIDGE_SECRET");
  if (!secret || req.headers.get("x-bridge-secret") !== secret) return json({ ok: false, error: "Forbidden" }, 403);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const key = SERVICE_KEY;
    const admin = createClient(url, key);
    const body = await req.json();
    const account = String(body.account_number ?? "").trim();
    if (!/^\d{4,20}$/.test(account)) return json({ ok: false, code: "bad_account", error: "Enter a valid account number" });

    if (body.action === "lookup") {
      const { data } = await admin
        .from("profiles")
        .select("first_name, last_name, email, avatar_url, currency, frozen")
        .eq("account_number", account)
        .maybeSingle();
      if (!data) return json({ ok: false, code: "not_found", error: "No Flexiq Verve account found" });
      if (data.frozen) return json({ ok: false, code: "frozen", error: "This account cannot receive funds" });
      return json({
        ok: true,
        name: `${data.first_name ?? ""} ${data.last_name ?? ""}`.trim(),
        email: maskEmail(data.email),
        avatar_url: data.avatar_url ?? null,
        currency: data.currency,
      });
    }

    if (body.action === "credit") {
      const { data, error } = await admin.rpc("external_credit", {
        p_ref: String(body.reference ?? ""),
        p_account: account,
        p_amount: Number(body.amount),
        p_from_currency: String(body.currency ?? "USD"),
        p_sender: body.sender ? String(body.sender) : null,
      });
      if (error) return json({ ok: false, code: "error", error: error.message }, 500);
      if (data?.ok && !data.duplicate && data.email) {
        // A failed email never undoes the credit, but we wait for it so the
        // runtime does not stop the request as soon as we respond.
        try {
          const mail = await fetch(`${url}/functions/v1/send-email`, {
            method: "POST",
            headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" },
            body: JSON.stringify({
              to: data.email,
              first_name: data.first_name ?? "",
              subject: "Credit alert",
              message: `Your Flexiq Verve account has been credited with ${data.amount} ${data.currency} from Tesla Equity.\n\nIf you do not recognise this transaction, please contact Flexiq Verve Support.`,
            }),
          });
          if (!mail.ok) console.error("credit email failed", mail.status, await mail.text());
          else {
            const r = await mail.json().catch(() => ({}));
            if (r?.error || r?.statusCode >= 400) console.error("credit email rejected", JSON.stringify(r));
          }
        } catch (e) {
          console.error("credit email error", (e as Error).message);
        }
      }
      return json(data);
    }

    return json({ ok: false, error: "Unknown action" }, 400);
  } catch (e) {
    return json({ ok: false, code: "error", error: (e as Error).message }, 500);
  }
});
