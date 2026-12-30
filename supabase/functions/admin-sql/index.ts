// Guarded SQL console for admins.
//   request_code : emails a 6-digit code to the signed-in admin's own address
//   verify_code  : unlocks the console for 10 minutes (returns an unlock token kept only in memory)
//   lock         : ends the unlocked session now
//   run          : read | preview | execute one statement. Changes must be previewed first (rolled back),
//                  then executed with confirm "RUN". Every request is written to admin_sql_log.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { analyzeSql } from "./sqlGuard.ts";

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
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const hash = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(`${SERVICE_KEY}:${s}`)));
const randomHex = (bytes: number) => hex(crypto.getRandomValues(new Uint8Array(bytes)).buffer);
const safeEq = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, "$1***$2");

const CODE_MINUTES = 10;
const UNLOCK_MINUTES = 10;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON" });
  }

  // ── Who is calling: a signed-in admin, checked on the server ──────────────
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json(401, { error: "Missing bearer token" });
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userRes, error: userErr } = await userClient.auth.getUser(authHeader.replace(/^Bearer\s+/i, ""));
  if (userErr || !userRes?.user) return json(401, { error: "Invalid session" });
  const actor = userRes.user;
  if (!actor.email) return json(403, { error: "Your admin account has no email address" });

  const { data: roleRow } = await admin
    .from("user_roles").select("role").eq("user_id", actor.id).eq("role", "admin").maybeSingle();
  if (!roleRow) return json(403, { error: "Admin role required" });

  const ip = req.headers.get("x-forwarded-for") ?? req.headers.get("cf-connecting-ip") ?? null;
  const log = (mode: string, query: string, status: string, rows?: number | null, error?: string | null) =>
    admin.from("admin_sql_log").insert({
      admin_id: actor.id,
      admin_email: actor.email,
      mode,
      query: String(query ?? "").slice(0, 20000),
      status,
      rows_affected: rows ?? null,
      error: error ? String(error).slice(0, 500) : null,
      ip,
    });

  try {
    switch (body?.action) {
      // 1) email a one-time code to the admin's own address
      case "request_code": {
        const since = new Date(Date.now() - 10 * 60_000).toISOString();
        const { count } = await admin
          .from("admin_sql_sessions").select("id", { count: "exact", head: true })
          .eq("admin_id", actor.id).gte("created_at", since);
        if ((count ?? 0) >= 3) return json(429, { error: "Too many codes requested. Wait a few minutes and try again." });

        const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
        const id = crypto.randomUUID();
        const { error: insErr } = await admin.from("admin_sql_sessions").insert({
          id,
          admin_id: actor.id,
          code_hash: await hash(`code:${id}:${code}`),
          code_expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(),
        });
        if (insErr) return json(500, { error: "Couldn't start the unlock" });

        const mail = await fetch(`${SUPABASE_URL}/functions/v1/send-email`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
          body: JSON.stringify({
            to: actor.email,
            first_name: "Admin",
            subject: "Your SQL console code",
            message:
`Your SQL console code is ${code}

It expires in ${CODE_MINUTES} minutes. Enter it on the SQL Console page to unlock it.

If you did not ask for this code, someone with your admin login is trying to open the SQL console. Change your password straight away and tell the team.`,
          }),
        });
        const mailBody = await mail.json().catch(() => ({}));
        if (!mail.ok || (mailBody as any)?.statusCode || (mailBody as any)?.error) {
          await log("unlock", "request_code", "error", null, "Email could not be sent");
          return json(502, { error: "The code email could not be sent. Try again." });
        }
        await log("unlock", "request_code", "ok");
        return json(200, { ok: true, session_id: id, email: maskEmail(actor.email), expires_in: CODE_MINUTES * 60 });
      }

      // 2) check the code and unlock for a short time
      case "verify_code": {
        const sessionId = String(body.session_id ?? "");
        const code = String(body.code ?? "").trim();
        if (!/^[0-9a-f-]{36}$/.test(sessionId) || !/^\d{6}$/.test(code)) return json(400, { error: "Enter the 6-digit code" });
        const { data: s } = await admin
          .from("admin_sql_sessions").select("*").eq("id", sessionId).eq("admin_id", actor.id).maybeSingle();
        if (!s || s.unlock_hash || new Date(s.code_expires_at) <= new Date()) {
          return json(400, { error: "This code has expired. Request a new one." });
        }
        if (s.attempts >= 5) return json(429, { error: "Too many wrong codes. Request a new one." });
        const ok = safeEq(s.code_hash, await hash(`code:${sessionId}:${code}`));
        if (!ok) {
          await admin.from("admin_sql_sessions").update({ attempts: s.attempts + 1 }).eq("id", sessionId);
          await log("unlock", "verify_code", "error", null, "Wrong code");
          return json(400, { error: `Wrong code. ${Math.max(0, 4 - s.attempts)} tries left.` });
        }
        const token = randomHex(32);
        const expires = new Date(Date.now() + UNLOCK_MINUTES * 60_000).toISOString();
        await admin.from("admin_sql_sessions").update({
          unlock_hash: await hash(`unlock:${token}`),
          unlock_expires_at: expires,
          code_expires_at: new Date().toISOString(), // a code works once
        }).eq("id", sessionId);
        await log("unlock", "verify_code", "ok");
        return json(200, { ok: true, unlock_token: token, expires_at: expires });
      }

      case "lock": {
        await admin.from("admin_sql_sessions")
          .update({ unlock_expires_at: new Date().toISOString(), preview_hash: null })
          .eq("id", String(body.session_id ?? "")).eq("admin_id", actor.id);
        await log("unlock", "lock", "ok");
        return json(200, { ok: true });
      }

      // 3) run one statement
      case "run": {
        const sessionId = String(body.session_id ?? "");
        const token = String(body.unlock_token ?? "");
        const mode = String(body.mode ?? "");
        if (!["read", "preview", "execute"].includes(mode)) return json(400, { error: "Unknown mode" });

        const { data: s } = await admin
          .from("admin_sql_sessions").select("*").eq("id", sessionId).eq("admin_id", actor.id).maybeSingle();
        if (
          !s || !s.unlock_hash || !s.unlock_expires_at || new Date(s.unlock_expires_at) <= new Date() ||
          !safeEq(s.unlock_hash, await hash(`unlock:${token}`))
        ) {
          return json(401, { error: "The console is locked. Unlock it with a new code.", locked: true });
        }

        const a = analyzeSql(body.sql);
        if (!a.ok) {
          await log(mode, String(body.sql ?? ""), "blocked", null, a.reason);
          return json(400, { error: a.reason });
        }

        if (mode === "read") {
          if (a.kind !== "rows") return json(400, { error: "This changes data. Turn on Write mode and preview it first." });
          const { data, error } = await admin.rpc("admin_run_sql", { p_sql: a.sql, p_mode: "read", p_kind: "rows" });
          if (error) {
            await log("read", a.sql, "error", null, error.message);
            return json(400, { error: error.message });
          }
          const rows = (data as any)?.rows ?? [];
          await log("read", a.sql, "ok", rows.length);
          return json(200, { ok: true, rows, truncated: !!(data as any)?.truncated });
        }

        if (a.kind !== "command") return json(400, { error: "This is a read query. Use Run query." });
        const h = await hash(`sql:${a.sql}`);

        if (mode === "preview") {
          const { error } = await admin.rpc("admin_run_sql", { p_sql: a.sql, p_mode: "dry_run", p_kind: "command" });
          const m = /^DRYRUN:(\d+)/.exec(error?.message ?? "");
          if (!m) {
            await log("preview", a.sql, "error", null, error?.message ?? "Preview did not finish");
            return json(400, { error: error?.message ?? "Preview did not finish" });
          }
          const n = Number(m[1]);
          await admin.from("admin_sql_sessions").update({ preview_hash: h, preview_rows: n }).eq("id", sessionId);
          await log("preview", a.sql, "ok", n);
          return json(200, { ok: true, rows_affected: n });
        }

        // execute: only the exact statement that was just previewed, and only with the typed confirmation
        if (String(body.confirm ?? "") !== "RUN") return json(400, { error: 'Type RUN to confirm' });
        if (!s.preview_hash || !safeEq(s.preview_hash, h)) {
          return json(400, { error: "Preview this exact query first. It changed since the last preview." });
        }
        await log("execute", a.sql, "started", s.preview_rows);
        const { data, error } = await admin.rpc("admin_run_sql", { p_sql: a.sql, p_mode: "execute", p_kind: "command" });
        await admin.from("admin_sql_sessions").update({ preview_hash: null, preview_rows: null }).eq("id", sessionId);
        if (error) {
          await log("execute", a.sql, "error", null, error.message);
          return json(400, { error: error.message });
        }
        const n = Number((data as any)?.rows_affected ?? 0);
        await log("execute", a.sql, "ok", n);
        return json(200, { ok: true, rows_affected: n });
      }

      default:
        return json(400, { error: "Unknown action" });
    }
  } catch (e) {
    return json(500, { error: (e as Error).message });
  }
});
