// Check 8: databases that anyone can open, read from the files in a project: Supabase migrations and Firebase rules. No network and no sign-in, so it says what the files say, not what the live database does.
import { parseLoose } from "./startup.js";
import { isSample, sourceText, type Repo } from "./repos.js";
import type { Finding, Match } from "./types.js";
import { isObject, today } from "./util.js";

// ---- SQL

/** Statements with the line each starts on. Comments are blanked, and what a function or DO block holds stays in one piece. */
export function statements(sql: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  let text = "", line = 1, from = 0;
  const token = /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\$(\w*)\$[\s\S]*?(?:\$\1\$|$)|'(?:[^']|'')*(?:'|$)|"[^"]*(?:"|$)|;|\n|[^-/$'";\n]+|[\s\S]/g;
  const done = () => { if (text.trim()) out.push({ text: text.trim(), line: from }); text = ""; from = 0; };
  for (const [t] of sql.matchAll(token)) {
    if (t === ";") done();
    else if (t.startsWith("--") || t.startsWith("/*")) text += " ";
    else { if (!from && t.trim()) from = line + (t.slice(0, t.search(/\S/)).match(/\n/g)?.length ?? 0); text += t; }
    line += t.match(/\n/g)?.length ?? 0;
  }
  done();
  return out;
}

const PART = String.raw`(?:"[^"]+"|[\w$]+)`, NAME = `${PART}(?:\\s*\\.\\s*${PART})?`;
/** The name of a table in the public schema, which is the one the API serves. Undefined for any other schema. */
function table(ref: string): string | undefined {
  const parts = [...ref.matchAll(/"([^"]+)"|([\w$]+)/g)].map((m) => m[1] ?? m[2].toLowerCase());
  return parts.length === 1 ? parts[0] : parts[0] === "public" ? parts[1] : undefined;
}
/** Everything between the parenthesis at `at` and the one that closes it. */
function inside(s: string, at: number): string {
  let depth = 0;
  for (let i = at; i < s.length; i++) { if (s[i] === "'") { i = s.indexOf("'", i + 1); if (i < 0) break; } else if (s[i] === "(") depth++; else if (s[i] === ")" && !--depth) return s.slice(at + 1, i); }
  return s.slice(at + 1);
}
const always = (x: string | undefined) => x !== undefined && /^(?:true|1\s*=\s*1|'1'\s*=\s*'1')$/i.test(x.replace(/::\w+/g, "").replace(/^[\s(]+|[\s)]+$/g, ""));

interface Place { file: string; line: number }
interface Table extends Place { rls: boolean; columns: Set<string>; policies: Map<string, Policy>; reach: Set<string>; byDate: boolean }
/** Who the API lets near a new table, unless the migrations take it away. */
const BOTH = ["anon", "authenticated"];
interface Policy extends Place { command: string; roles: string[]; open: boolean; restrictive: boolean }
/** A column that is about a person or opens something. `token_count` and `email_sent` aren't. */
const PRIVATE = /^(?:(?:\w+_)?e?mail(?:_address)?|(?:\w+_)?phone(?:_number)?|mobile|(?:home|street|shipping|billing|postal|delivery)_address|address(?:_line)?_?\d?|(?:\w+_)?password(?:_hash)?|(?:\w+_)?(?:access|refresh|auth|api|session|reset|invite)_token|(?:\w+_)?(?:api|secret|private)_key|(?:client_)?secret|ssn|passport\w*|tax_id|iban|birth_?da(?:te|y)|date_of_birth|dob|stripe_customer_id|ip_address)$/i;
/** From this day, a new table on Supabase can't be reached until the migration grants access. */
const CLOSED_FROM = "20261030";

export interface Hole extends Place { table: string; what: "off" | "new" | "write" | "read"; who: "anyone" | "anyone who signs up"; detail?: string }

/** Plays the migrations in order and says which tables end up open. */
export function openTables(files: { file: string; body: string }[]): Hole[] {
  const tables = new Map<string, Table>();
  let everyTable = false, futureClosed = false;
  for (const { file, body } of files) {
    const newer = (file.match(/(?:^|\/)(\d{8})\d*_/)?.[1] ?? "") >= CLOSED_FROM;
    const run = (text: string, line: number) => {
      const at = { file, line }, s = text.replace(/\s+/g, " "), find = (re: string) => s.match(new RegExp(`^${re}`, "i"));
      let m = find(`create (?:unlogged )?table (?:if not exists )?(${NAME})`);
      if (m) {
        const name = table(m[1]);
        if (name === undefined || tables.has(name)) return;
        const open = s.indexOf("("), columns = new Set<string>();
        if (open > 0) for (const c of split(inside(s, open))) { const n = c.trim().match(/^(?:"([^"]+)"|(\w+))\s/); if (n && !/^(?:constraint|primary|foreign|unique|check|exclude|like)$/i.test(n[2] ?? "")) columns.add((n[1] ?? n[2]).toLowerCase()); }
        tables.set(name, { ...at, rls: false, columns, policies: new Map(), reach: new Set(newer || futureClosed ? [] : BOTH), byDate: newer && !futureClosed });
        return;
      }
      if ((m = find(`drop table (?:if exists )?(.+?)(?: cascade| restrict)?$`))) { for (const x of m[1].split(",")) { const n = table(x.trim()); if (n !== undefined) tables.delete(n); } return; }
      if ((m = find(`alter table (?:if exists )?(?:only )?(${NAME}) (.*)`))) {
        const name = table(m[1]), t = name === undefined ? undefined : tables.get(name), rest = m[2];
        if (!t) return;
        if (/\benable row level security\b/i.test(rest)) t.rls = true;
        if (/\bdisable row level security\b/i.test(rest)) { t.rls = false; Object.assign(t, at); }
        const to = rest.match(new RegExp(`^rename to (${PART})`, "i")), schema = rest.match(/^set schema "?(\w+)/i);
        if (to || schema) tables.delete(name!);
        if (to) tables.set(table(to[1])!, t);
        for (const c of rest.matchAll(/\badd (?:column )?(?:if not exists )?"?(\w+)"? /gi)) t.columns.add(c[1].toLowerCase());
        for (const c of rest.matchAll(/\bdrop column (?:if exists )?"?(\w+)/gi)) t.columns.delete(c[1].toLowerCase());
        return;
      }
      if ((m = find(`create policy (${PART}) on (${NAME})(.*)`))) {
        const t = tables.get(table(m[2]) ?? "\0"), rest = m[3];
        if (!t) return;
        const using = rest.search(/\busing ?\(/i), check = rest.search(/\bwith check ?\(/i), head = rest.slice(0, Math.min(...[using, check].map((i) => (i < 0 ? rest.length : i))));
        const [u, c] = [using, check].map((i) => (i < 0 ? undefined : inside(rest, rest.indexOf("(", i)))), command = head.match(/\bfor (all|select|insert|update|delete)\b/i)?.[1].toLowerCase() ?? "all";
        t.policies.set(m[1].replaceAll('"', ""), { ...at, command, restrictive: /\bas restrictive\b/i.test(head), roles: (head.match(/\bto (.+?)$/i)?.[1] ?? "public").split(",").map((r) => r.trim().replaceAll('"', "").toLowerCase()), open: command === "insert" ? always(c) : always(u) });
        return;
      }
      if ((m = find(`drop policy (?:if exists )?(${PART}) on (${NAME})`))) { tables.get(table(m[2]) ?? "\0")?.policies.delete(m[1].replaceAll('"', "")); return; }
      if ((m = find(`alter policy (${PART}) on (${NAME})(.*)`))) {
        const p = tables.get(table(m[2]) ?? "\0")?.policies.get(m[1].replaceAll('"', "")), i = m[3].search(/\busing ?\(/i), to = m[3].match(/^ rename to (.+)$/i);
        if (p && i >= 0) p.open = always(inside(m[3], m[3].indexOf("(", i)));
        if (p && to) { const all = tables.get(table(m[2])!)!.policies; all.delete(m[1].replaceAll('"', "")); all.set(to[1].replaceAll('"', ""), p); }
        return;
      }
      const role = /\b(?:to|from) .*\b(?:anon|authenticated|public)\b/i;
      if (/^alter default privileges\b.*\brevoke (?:all|select)\b.*\bon tables from\b.*\banon\b/i.test(s)) { futureClosed = true; return; }
      if ((m = find(`(grant|revoke) (.+?) on (?:table )?(.+?) (?:to|from) (.+)$`)) && role.test(s)) {
        const all = /^all tables in schema (?:"?\w+"?, ?)*"?public"?/i.test(m[3]), names = all ? [...tables.keys()] : m[3].split(",").map((x) => table(x.trim()));
        const opens = m[1].toLowerCase() === "grant";
        // A right to add rows only, as for a sign-up list, opens nothing. Taking away one right leaves the rest.
        if (!(opens ? /\b(?:all|select|update|delete)\b/i : /\ball\b/i).test(m[2])) return;
        // On Supabase both roles hold their rights by name, so taking them from "public" changes nothing.
        const who = BOTH.filter((r) => new RegExp(`\\b${r}\\b`, "i").test(m![4]) || (opens && /\bpublic\b/i.test(m![4])));
        for (const n of names) { const t = n === undefined ? undefined : tables.get(n); if (t && !opens) t.byDate = false; if (t) for (const w of who) if (opens) t.reach.add(w); else t.reach.delete(w); }
        return;
      }
      const block = s.match(/^(?:do|create (?:or replace )?(?:function|procedure))\b/i) ? text.match(/\$(\w*)\$([\s\S]*)\$\1\$/)?.[2] : undefined;
      if (block !== undefined) {
        // Built from pieces, or by a trigger for every new table: which tables can't be told, so none is called open.
        if (/enable\s+row\s+level\s+security/i.test(block) && /%[Is]|\|\||\bquote_ident\b/i.test(block)) everyTable = true;
        else if (/^do\b/i.test(s)) for (const x of statements(block)) run(x.text.replace(/^(?:begin|if\b[\s\S]*?\bthen|else)\s+/i, ""), line);
      }
    };
    for (const x of statements(body)) run(x.text, x.line);
  }
  const out: Hole[] = [];
  for (const [name, t] of tables) {
    // Closed only because of its date. A project set up differently, or a local copy with an older tool, may still serve it.
    if (!t.reach.size && t.byDate && !t.rls && !everyTable) out.push({ table: name, what: "new", who: "anyone", file: t.file, line: t.line });
    if (!t.reach.size) continue;
    if (!t.rls) { if (!everyTable) out.push({ table: name, what: "off", who: t.reach.has("anon") ? "anyone" : "anyone who signs up", file: t.file, line: t.line }); continue; }
    const all = [...t.policies.values()];
    for (const p of all) {
      const every = p.roles.includes("public"), who = t.reach.has("anon") && (every || p.roles.includes("anon")) ? "anyone" as const : t.reach.has("authenticated") && (every || p.roles.includes("authenticated")) ? "anyone who signs up" as const : undefined;
      // A second, stricter policy on the same table can still keep people out.
      if (!who || !p.open || p.restrictive || all.some((x) => x.restrictive)) continue;
      const base = { table: name, who, file: p.file, line: p.line };
      if (["all", "update", "delete"].includes(p.command)) out.push({ ...base, what: "write" });
      else if (p.command === "select") { const held = [...t.columns].filter((c) => PRIVATE.test(c)); if (held.length) out.push({ ...base, what: "read", detail: held.slice(0, 3).join(", ") }); }
    }
  }
  return out;
}
/** Splits at commas that aren't inside parentheses. */
function split(s: string): string[] {
  const out: string[] = [];
  let depth = 0, at = 0;
  for (let i = 0; i < s.length; i++) { if (s[i] === "'") { i = s.indexOf("'", i + 1); if (i < 0) break; } else if (s[i] === "(") depth++; else if (s[i] === ")") depth--; else if (s[i] === "," && !depth) { out.push(s.slice(at, i)); at = i + 1; } }
  return [...out, s.slice(at)];
}

// ---- Firebase

/** Names of collections that hold things about people. Anything else may be public on purpose. */
const PEOPLE = /^(?:users?|profiles?|accounts?|customers?|members?|orders?|payments?|invoices?|messages?|chats?|conversations?|bookings?|patients?|contacts?|subscribers?)$/i;
const blank = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, " "));

export interface Rule { path: string; what: "write" | "read"; who: "anyone" | "anyone who signs up"; until?: string; line: number }
/** Firestore and Storage rules that let everyone in. */
export function openRules(body: string, now = Date.now()): Rule[] {
  const code = blank(body), out: Rule[] = [], stack: (string | undefined)[] = [];
  for (const m of code.matchAll(/\bmatch\s+(\/\S+)\s*\{|\ballow\s+([\w\s,]+?)\s*(?::\s*if\s+(?:([^;{}]+?)(?=\s*\})|([^;]+);)|;|(?=\s*\}))|[{}]/g)) {
    if (m[1]) { stack.push(m[1]); continue; }
    if (m[0] === "{") { stack.push(undefined); continue; }
    if (m[0] === "}") { stack.pop(); continue; }
    const when = (m[3] ?? m[4] ?? "true").replace(/\s+/g, " ").replace(/^\((.*)\)$/, "$1").trim(), date = when.match(/^request\.time < timestamp\.date\( ?(\d{4}), ?(\d{1,2}), ?(\d{1,2}) ?\)$/);
    const until = date ? `${date[1]}-${date[2].padStart(2, "0")}-${date[3].padStart(2, "0")}` : undefined;
    const who = when === "true" || (until && Date.parse(until) > now) ? "anyone" as const : /^request\.auth(?:\.uid)? ?!= ?null$/.test(when) ? "anyone who signs up" as const : undefined;
    if (!who) continue;
    const path = stack.filter((p): p is string => Boolean(p)).join("").replace(/^\/databases\/\{\w+\}\/documents|^\/b\/\{\w+\}\/o/, "") || "/", methods = m[2].split(",").map((x) => x.trim()), whole = /\{\w+=\*\*\}/.test(path);
    const last = path.split("/").filter((p) => p && !p.startsWith("{")).pop() ?? "", line = code.slice(0, m.index).split("\n").length, base = { path, who, line, ...(until ? { until } : {}) };
    // Anyone may often add something, as in a contact form. Changing or deleting what others added is different.
    if (methods.some((x) => ["write", "update", "delete"].includes(x)) && (who === "anyone" || whole || PEOPLE.test(last))) out.push({ ...base, what: "write" });
    else if (methods.some((x) => ["read", "list"].includes(x)) && (PEOPLE.test(last) || (whole && path.split("/").length === 2))) out.push({ ...base, what: "read" });
  }
  return out;
}
/** The older Realtime Database: a JSON file, where true at the top opens everything below it. */
export function openJson(body: string): Rule[] {
  const j = parseLoose(body), out: Rule[] = [], yes = (x: unknown) => x === true || x === "true", signed = (x: unknown) => typeof x === "string" && /^auth(?:\.uid)?\s*!==?\s*null$/.test(x.trim());
  const line = (key: string, path: string) => { const name = path.split("/").pop(), from = name ? Math.max(0, body.indexOf(`"${name}"`)) : 0, at = body.indexOf(`"${key}"`, from); return at < 0 ? 1 : body.slice(0, at).split("\n").length; };
  const walk = (o: Record<string, unknown>, path: string) => {
    const w = o[".write"], r = o[".read"], top = path === "", name = path.split("/").pop()!;
    if (yes(w) || (signed(w) && (top || PEOPLE.test(name)))) out.push({ path: path || "/", what: "write", who: yes(w) ? "anyone" : "anyone who signs up", line: line(".write", path) });
    else if ((yes(r) || signed(r)) && (top || PEOPLE.test(name))) out.push({ path: path || "/", what: "read", who: yes(r) ? "anyone" : "anyone who signs up", line: line(".read", path) });
    for (const [k, v] of Object.entries(o)) if (isObject(v)) walk(v, `${path}/${k}`);
  };
  if (isObject(j) && isObject(j.rules)) walk(j.rules, "");
  return out;
}

// ---- Findings

const list = (xs: string[]) => { const u = [...new Set(xs)]; return u.length > 6 ? `${u.slice(0, 6).join(", ")} and ${u.length - 6} more` : u.join(", "); };
/** Stars disappear in the report, and "/{document=**}" says little to most people. */
const show = (path: string) => { const p = path.replace(/\/\{\w+=\*\*\}/g, "/…"); return p === "/" || p === "/…" ? "everything" : p; };
const LIVE = "These are the files in the project. The live database can differ if someone changed it in the dashboard, so look there too.";

export function checkDatabases(repos: Repo[]): Finding[] {
  const out: Finding[] = [];
  for (const repo of repos) {
    const files = repo.files.filter((f) => !isSample(f) && !/(^|\/)(?:examples?|demos?|tests?|e2e|__tests__)\//i.test(f)), sql = new Map<string, string[]>();
    for (const f of files) { const m = f.match(/^((?:.*\/)?supabase\/)migrations\/(?:[^/]+\.sql|[^/]+\/migration\.sql)$/); if (m) sql.set(m[1], [...(sql.get(m[1]) ?? []), f]); }
    const holes: Hole[] = [], unread: string[] = [];
    for (const group of sql.values()) holes.push(...openTables(group.sort().flatMap((file) => { const body = sourceText(repo, file); if (body === undefined) unread.push(file); return body ? [{ file, body }] : []; })));
    const missed = (file: string) => out.push({ id: `unknown:database:${repo.path}:${file}`, check: "code", item: `${repo.name}/${file}`, change: "Not checked: it could not be read, so what it opens is not known", outcome: "unknown", action: "review", checked_at: today() });
    unread.forEach(missed);
    const fresh = holes.filter((h) => h.what === "new"), add = (what: string, change: string, next: string, at: { file: string; line: number }[], entries: string[]) => out.push({ id: `database:${repo.path}:${what}`, check: "code", item: `database rules in ${repo.name}`, outcome: what === "new" ? "notice" : "security", action: "review", checked_at: today(), confidence: "low", change, next: `${next} ${LIVE}`, entries, matches: at.map((x): Match => ({ repo: repo.name, file: x.file, line: x.line, kind: "live" })) });
    const off = holes.filter((h) => h.what === "off"), write = holes.filter((h) => h.what === "write"), read = holes.filter((h) => h.what === "read");
    const say = (h: Hole) => `${h.table}: ${h.who}${h.detail ? ` can read ${h.detail}` : ""}`;
    if (off.length) add("off", `Row level security is not switched on for ${off.length} Supabase table${off.length > 1 ? "s" : ""}: ${list(off.map((h) => h.table))}. ${off.some((h) => h.who === "anyone") ? "Anyone with the app's public key" : "Anyone who signs up"} could read and change what is in ${off.length > 1 ? "them" : "it"}`, "Switch it on for each table in a new migration, and add a policy that says who may do what. Without a policy, the app itself can't read the table with the public key either.", off, off.map((h) => h.table));
    if (fresh.length) add("new", `Row level security is not switched on for ${list(fresh.map((h) => h.table))}. Since 30 October 2026 Supabase keeps a new table closed until you give access, so this may be fine today. If your project still opens new tables by itself, or once access is given, anyone could read and change what is in ${fresh.length > 1 ? "them" : "it"}`, "Switch it on in a new migration, before anything gets access.", fresh, fresh.map((h) => h.table));
    if (write.length) add("write", `A policy lets everyone change or delete rows in ${list(write.map((h) => h.table))}`, "Limit the policy to the person's own rows, for example with auth.uid() = user_id.", write, write.map(say));
    if (read.length) add("read", `A policy lets everyone read private details in ${list(read.map((h) => h.table))}`, "Limit the policy to the person's own row, or move the private columns to a table of their own.", read, read.map(say));
    const rules = files.filter((f) => /\.rules$/.test(f) || /(^|\/)database(?:\.rules|-rules)\.json$/.test(f)).flatMap((file) => { const body = sourceText(repo, file); if (!body || (file.endsWith(".rules") && !/service\s+(?:cloud\.firestore|firebase\.storage)/.test(body))) return []; try { return (file.endsWith(".rules") ? openRules(body) : openJson(body)).map((r) => ({ ...r, file })); } catch { missed(file); return []; } });
    // The sentence speaks of the worst kind only. The list names every rule.
    const worst = ["write", "read"].flatMap((what) => ["anyone", "anyone who signs up"].map((who) => rules.filter((r) => r.what === what && r.who === who))).find((x) => x.length);
    if (worst) add("firebase", `Firebase rules let ${worst[0].who} ${worst[0].what === "write" ? "change" : "read"} ${list(worst.map((r) => show(r.path)))}`, "Write a rule for each collection that checks who is asking, for example request.auth.uid == userId. Keep \"if true\" only for what is public on purpose, and only for reading.", rules, rules.map((r) => `${show(r.path)}: ${r.who} can ${r.what === "write" ? "change it" : "read it"}${r.until ? ` until ${r.until}` : ""}`));
  }
  return out;
}
