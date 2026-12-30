// Check 4: two risks in your own code. Keys and passwords left in files, and logins that trust a cookie nobody checked. No network.
import { extname } from "node:path";
import { KINDS } from "./keykinds.js";
import { isSample, scanLines, sourceText, type Repo } from "./repos.js";
import type { Finding, Match } from "./types.js";
import { today } from "./util.js";

// ---- Keys and passwords. What was found is never put in a finding, so it can't reach a report, a saved file or Claude.

const JWT = /\beyJ[\w-]{10,}\.(eyJ[\w-]{10,})\.[\w-]{20,}/g;
const PRIVATE_KEY = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----(?:\\[rn]|["'`,+\s])*[A-Za-z0-9+/=]{40,}/;
/** A quoted value given to something named like a secret. */
const NAMED = /(?:secret|token|api_?key|passw(?:or)?d|private_?key|access_?key)\w*["']?\s*(?::\s*string\s*)?[:=]\s*(["'`])([^"'`\s]{16,})\1/gi;
/** The same in a .env file, where quotes are optional. */
const ENV = /^\s*(?:export\s+)?(\w*(?:SECRET|TOKEN|KEY|PASSW(?:OR)?D)\w*)\s*=\s*["']?([^"'\s#]{16,})/;
/** The same in a YAML file, without quotes. */
const YAML = /^\s*(?:-\s+)?["']?([\w.-]*(?:secret|token|api[_-]?key|passw(?:or)?d|private[_-]?key|access[_-]?key)\w*)["']?\s*:\s*([^"'\s#{}[\]$&*!|>][^"'\s#{}[\]$]{15,})\s*(?:#.*)?$/i;
/** A value to fall back on: process.env.JWT_SECRET || "...", or os.environ.get("JWT_SECRET", "..."). */
const FALLBACK = /\b(\w{0,60}(?:secret|token|api_?key|passw(?:or)?d|private_?key|access_?key)\w*)["'\])]*\s*(?:\|\||\?\?|,)\s*(["'`])([^"'`\s]{16,})\2/gi;
/** A password inside a web address. */
const IN_URL = /\bhttps?:\/\/[^:\s/@"'`]{1,100}:([^@\s"'`/]{8,300})@[\w.-]+/g;
const PUBLIC_NAME = /^(?:NEXT_PUBLIC|VITE|PUBLIC|REACT_APP|EXPO_PUBLIC|NUXT_PUBLIC)_|PUBLISHABLE|PUBLIC_KEY|SITE_KEY/i;
const PLACEHOLDER = /example|placeholder|changeme|change[-_]me|replace|redacted|dummy|sample|your[-_]|my[-_]|xxx|\*\*\*|\.\.\.|<|\$\{|\{\{|%\(|123456|abcdef|user:pass|:password@|:postgres@|localhost|127\.0\.0\.1/i;

function entropy(s: string): number {
  const n = new Map<string, number>();
  for (const c of s) n.set(c, (n.get(c) ?? 0) + 1);
  return -[...n.values()].reduce((sum, x) => sum + (x / s.length) * Math.log2(x / s.length), 0);
}
const fake = (s: string) => PLACEHOLDER.test(s) || new Set(s).size < 8;
/** Random-looking: letters and digits, well mixed, and not words, a path or an address. */
const random = (s: string) => /[a-z]/i.test(s) && /\d/.test(s) && entropy(s) >= 3.5 && !/^(?:https?:|\/|\.|#|@)|\.(?:[jt]sx?|json|css|html)$/.test(s) && !/^[a-z]+(?:[-_./:][a-z0-9]{1,12})+$/.test(s);

/** Supabase and others sign public and secret keys the same way; only the payload tells them apart. */
function serviceRole(payload: string): boolean {
  // The one issued by "supabase-demo" comes with every local copy of Supabase and opens nothing else.
  try { const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { role?: unknown; iss?: unknown }; return p.role === "service_role" && p.iss !== "supabase-demo"; } catch { return false; }
}

export interface Held { name: string; sure: boolean; test: boolean; open: boolean }
/** Secrets that can be told by their shape. */
function known(text: string): Map<string, Held> {
  const out = new Map<string, Held>(), add = (name: string, test = false, open = false) => out.set(name, { name, sure: true, test, open });
  for (const s of KINDS) for (const m of text.matchAll(s.find)) if (!fake(m[0])) { add(s.name, s.test, s.open); break; }
  for (const m of text.matchAll(JWT)) if (serviceRole(m[1])) { add("Supabase service role key"); break; }
  return out;
}

/** Every key in a text that has a shape of its own, with where it starts. Only for callers that never let the value out. */
export function keysAt(text: string): { name: string; test: boolean; open: boolean; at: number; value: string }[] {
  const out = KINDS.flatMap((s) => [...text.matchAll(s.find)].filter((m) => !fake(m[0])).map((m) => ({ name: s.name, test: s.test ?? false, open: s.open ?? false, at: m.index, value: m[0] })));
  for (const m of text.matchAll(JWT)) if (serviceRole(m[1])) out.push({ name: "Supabase service role key", test: false, open: false, at: m.index, value: m[0] });
  const p = privateKey(text);
  if (p) out.push({ name: "Private key", test: false, open: false, at: p.index!, value: p[0].slice(0, 120) });
  return out;
}

/** What kinds of secret a line holds. The guesses are only for lines: on a whole squeezed file they are slow and mostly wrong. */
export function secretsIn(line: string, file: "env" | "yaml" | "" = ""): Held[] {
  const out = known(line);
  if (!out.size) {
    const maybe = (name = "Possible key or password") => out.set(name, { name, sure: false, test: false, open: false });
    for (const m of line.matchAll(NAMED)) if (!fake(m[2]) && random(m[2])) maybe();
    for (const m of line.matchAll(FALLBACK)) if (!PUBLIC_NAME.test(m[1]) && !fake(m[3]) && random(m[3])) maybe();
    for (const m of line.matchAll(IN_URL)) if (!fake(m[0])) maybe("Possible password in a web address");
    const e = file === "env" ? line.match(ENV) : file === "yaml" ? line.match(YAML) : null;
    if (e && !PUBLIC_NAME.test(e[1]) && !fake(e[2]) && random(e[2])) maybe();
  }
  return [...out.values()];
}

/** Whether a text holds a key that can be told by its shape, leaving out test keys and those that may be public. */
export const knownIn = (text: string) => [...known(text).values()].some((s) => !s.test && !s.open);

/** A private key in a text, unless it is an example. */
const privateKey = (body: string) => { const m = body.match(PRIVATE_KEY); return m && !/example|xxxx|\.\.\./i.test(m[0]) ? m : null; };
/** Kinds of secret in a page or script of a live site. Only the ones with a shape of their own: in squeezed code, everything else looks random. */
export const liveSecrets = (body: string) => [...known(body).values(), ...(privateKey(body) ? [{ name: "Private key", sure: true, test: false, open: false }] : [])];

/** Google uses one kind of key for maps on a public page and for paid services. */
export const OPEN_KEY = "This kind of key may be public, as for a map or Firebase, but only if it is limited", OPEN_NEXT = "Look at the key in Google Cloud. Limit it to your own website or app, and to the services it needs. If it has no limits, or can use Gemini, make a new one and keep it on the server.";
const DOCS = new Set([".md", ".mdx", ".txt", ".html"]);

export function checkSecrets(repos: Repo[]): Finding[] {
  const out: Finding[] = [];
  for (const repo of repos) {
    const hits = new Map<string, { name: string; file: string; sure: boolean; test: boolean; open: boolean; matches: Match[] }>();
    const see = (name: string, sure: boolean, test: boolean, at: Omit<Match, "repo">, open = false) => {
      const k = `${at.file}\0${name}`, h = hits.get(k) ?? { name, file: at.file, sure, test, open, matches: [] };
      h.matches.push({ repo: repo.name, ...at });
      hits.set(k, h);
    };
    const envFile = (f: string) => /(^|\/)\.env[^/]*$/.test(f);
    scanLines(repo, { comments: true, extra: DOCS }, (line, at) => {
      // Outside git nothing says which files are shared, and a .env file is where keys belong.
      if (isSample(at.file) || (!repo.git && envFile(at.file))) return;
      const doc = DOCS.has(extname(at.file).toLowerCase());
      for (const s of secretsIn(line, envFile(at.file) ? "env" : /\.ya?ml$/i.test(at.file) ? "yaml" : "")) if (s.sure || (!doc && at.kind !== "test")) see(s.name, s.sure && at.kind !== "test", s.test || at.kind === "test", at, s.open);
    });
    for (const f of repo.files) {
      if (isSample(f) || !/\.(?:pem|key|p8|json|[cm]?[jt]sx?|py|rb|go|ya?ml|toml|sh|env)$|(^|\/)(?:\.env[^/]*|id_[a-z0-9]+)$/i.test(f) || (!repo.git && (envFile(f) || /\.(?:pem|key|p8)$/i.test(f)))) continue;
      const body = sourceText(repo, f), m = body && privateKey(body);
      if (body && m) see("Private key", true, false, { file: f, line: body.slice(0, m.index).split("\n").length, kind: "config" });
    }
    for (const h of hits.values()) out.push({
      id: `secret:${repo.path}:${h.file}:${h.name}`, check: "code", item: `${h.name} in ${repo.name}/${h.file}`, outcome: h.test || h.open ? "notice" : "security", action: "replace", checked_at: today(), confidence: h.sure ? "high" : "low", matches: h.matches,
      ...(h.open && h.sure ? { change: OPEN_KEY, next: OPEN_NEXT } : {
      change: h.sure ? "Written in the file, where anyone who can read the code can use it" : `This looks like a key or password written in ${h.matches[0].kind === "test" ? "a test, where most are made up" : "the file"}`,
      next: `${h.sure ? "" : "Open the file to see if it is real. Some keys are meant to be public. If it is a secret: "}Make a new one, switch the old one off, and keep the new one outside the code. Deleting the line isn't enough, because git keeps the old version.` }),
    });
  }
  return out;
}

// ---- Logins. A cookie comes from the visitor, who can type anything into it. A name or ID in it proves nothing until it is checked.

const IDENTITY = new Set(["admin", "session", "sess", "sid", "member", "user", "uid", "account", "customer", "role", "auth", "authenticated", "login", "loggedin"]);
const HARMLESS = /theme|locale|lang|consent|csrf|xsrf|state|nonce|verifier|redirect|return|analytics|sidebar|banner|dismiss|preview|flash|seen|prefer|setting/;
/** admin_session, userId and __Host-session name a person. theme and user_locale don't. */
export function isIdentity(name: string): boolean {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  return !HARMLESS.test(words) && words.split(/[^a-z0-9]+/).some((w) => IDENTITY.has(w));
}
/** Calls that check a value: verify..., unseal..., decrypt..., or anything ending in session, such as getSession(value). */
const CHECKS = String.raw`(?:\w*(?:verif|validat|unseal|unsign|decrypt|hmac|timingsafe|authenticat|compare_digest)\w*|\w*session)`;
const SERVER = /\.(?:[cm]?[jt]sx?|py|vue|svelte|astro)$/;
const READ = /(?:\w*cookies?\w*(?:\(\))?\s*\)?\s*\??\.\s*get\(\s*|\bcookies\s*\[\s*|\bCOOKIES\s*\[\s*)(?:["'`]([\w.-]+)["'`]|([A-Za-z_$][\w$]*(?:\.[\w$]+)?))\s*[,)\]]|\breq(?:uest)?\.cookies\??\.(?!get\b|set\b|has\b|delete\b|getAll\b)([A-Za-z_$][\w$]*)/g;
const escape = (s: string) => s.replace(/[$.*+?()[\]{}|^\\]/g, "\\$&");

/** Blanks comments and keeps every line where it was. */
const uncomment = (body: string) => body.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/^[ \t]*(?:\/\/|#).*$/gm, "");

export function unverifiedCookies(body: string, constants: Map<string, Set<string>> = new Map()): { cookie: string; line: number }[] {
  if (/^\s*["']use client["']/m.test(body) || /from\s+["']js-cookie["']/.test(body)) return [];
  const code = uncomment(body), out: { cookie: string; line: number }[] = [];
  for (const m of code.matchAll(READ)) {
    const ref = m[2]?.split(".").pop(), names = m[1] ? [m[1]] : m[3] ? [m[3]] : [...(constants.get(ref!) ?? [ref!])];
    const cookie = names.find(isIdentity);
    if (!cookie) continue;
    // Checked where it is read: verify(cookies.get("x")?.value)
    const start = Math.max(code.lastIndexOf(";", m.index), code.lastIndexOf("{", m.index), code.lastIndexOf("}", m.index), 0), before = code.slice(start, m.index);
    if (new RegExp(`\\b${CHECKS}\\s*\\([^)]*$`, "i").test(before)) continue;
    // Or later, under the name it was given. A name counts only until the end of the function it is likely in.
    const given = before.match(/(?:const|let|var)\s+(?:\{\s*value\s*:\s*)?([\w$]+)[^=]*=[^=]*$/)?.[1] ?? before.match(/^[;{}\s]*([\w$]+)\s*=[^=]*$/m)?.[1];
    if (given) {
      const rest = code.slice(m.index + m[0].length), end = rest.search(/^(?:export\s+)?(?:async\s+)?(?:function|def|class)\b|^export\s+(?:const|default)\b/m), scope = end < 0 ? rest : rest.slice(0, end), v = escape(given);
      if (new RegExp(`\\b${CHECKS}\\s*\\([^;]{0,200}?\\b${v}\\b`, "i").test(scope)) continue;
      // A random session token looked up in a table of sessions is checked by the lookup.
      if (new RegExp(`(?:from\\s+["'\`]?\\w*sessions?\\b|\\bsessions?\\s*\\.\\s*(?:find|get|select)\\w*|from\\(\\s*["'\`]?\\w*sessions?)[\\s\\S]{0,300}?\\b${v}\\b`, "i").test(scope)) continue;
    }
    out.push({ cookie, line: code.slice(0, m.index).split("\n").length });
  }
  return out;
}

export function checkLogins(repos: Repo[]): Finding[] {
  const out: Finding[] = [];
  for (const repo of repos) {
    const files = repo.files.filter((f) => SERVER.test(f) && !isSample(f)), bodies = new Map<string, string>(), constants = new Map<string, Set<string>>();
    for (const f of files) {
      const body = sourceText(repo, f);
      if (!body) continue;
      if (/cookie/i.test(body)) bodies.set(f, body);
      for (const m of body.matchAll(/(?:^|\s)(?:const\s+)?([A-Za-z_$][\w$]*)\s*(?::\s*string\s*)?[:=]\s*["'`]([\w.-]{2,60})["'`]/g)) if (/cookie|session/i.test(m[1])) constants.set(m[1], (constants.get(m[1]) ?? new Set()).add(m[2]));
    }
    const found = new Map<string, Match[]>();
    for (const [file, body] of bodies) {
      if (isTest(file)) continue;
      for (const x of unverifiedCookies(body, constants)) found.set(x.cookie, [...(found.get(x.cookie) ?? []), { repo: repo.name, file, line: x.line, kind: "live" }]);
    }
    for (const [cookie, matches] of found) out.push({
      id: `login:${repo.path}:${cookie}`, check: "code", item: `login cookie ${cookie} in ${repo.name}`, outcome: "security", action: "review", checked_at: today(), confidence: "low", matches,
      change: `Read in ${matches.length} place${matches.length > 1 ? "s" : ""} with no sign that its value is checked. If so, anyone who types a value into that cookie could pass as someone else`,
      next: "Read the code that uses it. It should be a signed value, or a random token looked up on the server. A name, an ID or the cookie merely being there is not enough.",
    });
  }
  return out;
}
const isTest = (f: string) => /(^|\/)(tests?|specs?|e2e|__tests__|__mocks__|fixtures?|mocks?|testdata)\/|[._-](test|spec|fixture|mock)s?\.|(^|\/)test_[^/]*$/i.test(f);
