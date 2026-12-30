// Checks a query before the admin SQL console may run it. This is a seat belt, not the only lock:
// the caller must also be a signed-in admin who unlocked the console with an emailed code,
// and the database function runs the query with a timeout.

export type Analysis =
  | { ok: true; sql: string; kind: "rows" | "command"; first: string }
  | { ok: false; reason: string };

const ALLOWED_FIRST = new Set(["select", "with", "values", "table", "insert", "update", "delete"]);
const BLOCKED_SCHEMAS = new Set([
  "auth", "storage", "vault", "extensions", "realtime", "supabase_functions", "supabase_migrations",
  "pgsodium", "pgsodium_masks", "net", "cron", "graphql", "graphql_public", "pgbouncer",
]);
const BLOCKED_ROLES = new Set(["service_role", "authenticator", "postgres", "supabase_admin", "supabase_auth_admin"]);
// The console's own records: never readable or writable from the console
const NO_ACCESS_TABLES = new Set(["admin_sql_log", "admin_sql_sessions"]);
// Can be read, never written from the console
const NO_WRITE_TABLES = new Set(["user_roles"]);

const fail = (reason: string): Analysis => ({ ok: false, reason });

export function analyzeSql(input: unknown): Analysis {
  if (typeof input !== "string") return fail("No query given");
  if (input.length > 20000) return fail("The query is too long (20,000 characters at most)");

  let out = "";
  const words: string[] = []; // bare words, lower case
  const idents: string[] = []; // "quoted identifiers", lower case
  let semi = false;
  let i = 0;
  const n = input.length;

  while (i < n) {
    const c = input[i];
    const d = input[i + 1];

    // comments are removed (so they can't hide anything or break the wrapper)
    if (c === "-" && d === "-") {
      while (i < n && input[i] !== "\n") i++;
      out += " ";
      continue;
    }
    if (c === "/" && d === "*") {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (input[i] === "/" && input[i + 1] === "*") { depth++; i += 2; }
        else if (input[i] === "*" && input[i + 1] === "/") { depth--; i += 2; }
        else i++;
      }
      if (depth > 0) return fail("A /* comment */ is not closed");
      out += " ";
      continue;
    }

    // only whitespace (or comments) may follow the final semicolon
    if (semi && !/\s/.test(c)) return fail("Only one statement at a time");

    if (c === "'") {
      if (/(^|[^A-Za-z0-9_$"])[eEuU]&?$/.test(out)) return fail("E'...' and U&'...' strings are not supported");
      let j = i + 1;
      let closed = false;
      while (j < n) {
        if (input[j] === "'") {
          if (input[j + 1] === "'") { j += 2; continue; }
          closed = true;
          break;
        }
        j++;
      }
      if (!closed) return fail("A 'string' is not closed");
      out += input.slice(i, j + 1);
      i = j + 1;
      continue;
    }

    if (c === '"') {
      let j = i + 1;
      let closed = false;
      let name = "";
      while (j < n) {
        if (input[j] === '"') {
          if (input[j + 1] === '"') { name += '"'; j += 2; continue; }
          closed = true;
          break;
        }
        name += input[j];
        j++;
      }
      if (!closed) return fail('A "quoted name" is not closed');
      idents.push(name.toLowerCase());
      out += input.slice(i, j + 1);
      i = j + 1;
      continue;
    }

    if (c === "$") {
      if (d && /[0-9]/.test(d)) { out += c; i++; continue; }
      return fail("Dollar-quoted text ($$ ... $$) is not supported");
    }

    if (c === ";") { semi = true; i++; continue; }

    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(input[j])) j++;
      words.push(input.slice(i, j).toLowerCase());
      out += input.slice(i, j);
      i = j;
      continue;
    }

    out += c;
    i++;
  }

  const sql = out.trim();
  if (!sql) return fail("Type a query first");
  if (!/^[A-Za-z]/.test(sql)) return fail("A query must start with SELECT, WITH, VALUES, TABLE, INSERT, UPDATE or DELETE");

  const first = words[0];
  if (!ALLOWED_FIRST.has(first)) {
    return fail(`"${first.toUpperCase()}" is not allowed. Use SELECT, WITH, VALUES, TABLE, INSERT, UPDATE or DELETE`);
  }

  const all = [...words, ...idents];
  for (const w of all) {
    if (BLOCKED_SCHEMAS.has(w)) return fail(`"${w}" is protected and can't be used here`);
    if (BLOCKED_ROLES.has(w)) return fail(`"${w}" can't be used here`);
    if (NO_ACCESS_TABLES.has(w)) return fail("The console's own log can't be used from the console");
  }
  for (const w of words) {
    if (
      w.startsWith("pg_") || w.startsWith("dblink") || w.startsWith("lo_") ||
      w.includes("_to_xml") || w === "set_config" || w === "ts_stat"
    ) {
      return fail(`The function "${w}" is not allowed`);
    }
  }
  if (words.includes("into") && !words.includes("insert")) return fail("SELECT ... INTO is not allowed");

  const hasDml = words.some((w) => w === "insert" || w === "update" || w === "delete" || w === "merge");
  const kind: "rows" | "command" =
    first === "select" || first === "values" || first === "table" ? "rows"
    : first === "with" ? (hasDml ? "command" : "rows")
    : "command";

  if (kind === "command") {
    for (const w of all) if (NO_WRITE_TABLES.has(w)) return fail(`"${w}" can be read but not changed from the console`);
    if (first !== "insert" && (words.includes("update") || words.includes("delete")) && !words.includes("where")) {
      return fail("UPDATE and DELETE need a WHERE clause. Use WHERE true if you really mean every row");
    }
  }

  return { ok: true, sql, kind, first };
}
