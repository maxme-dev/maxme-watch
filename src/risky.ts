// Check 9: four more risks in your own code. Secret keys in settings that a website sends to its visitors, .env files that git would share, pages other sites can read with a visitor's sign-in, text put into a page as code, and records anyone signed in can open. No network.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { extname } from "node:path";
import { knownIn } from "./code.js";
import { isSample, scanLines, sourceText, type Line, type Repo } from "./repos.js";
import { handlerBodies } from "./routes.js";
import type { Finding, Match } from "./types.js";
import { today } from "./util.js";

const isTest = (f: string) => /(^|\/)(tests?|specs?|e2e|__tests__|__mocks__|fixtures?|mocks?|testdata|examples?|stories)\/|[._-](test|spec|fixture|mock|stories)s?\.|(^|\/)test_[^/]*$/i.test(f);
const lineAt = (s: string, i: number) => s.slice(0, i).split("\n").length;
/** Blanks comments and keeps every line where it was. */
const uncomment = (body: string) => body.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/^[ \t]*(?:\/\/|#(?!\[)).*$/gm, "");
const envFile = (f: string) => /(^|\/)\.env[^/]*$/.test(f), envSample = (f: string) => /example|sample|template|\.dist$|defaults?$|\.test$|\.schema$|vault$/i.test(f);

// ---- Settings that reach the browser

const FRONT = "(?:NEXT_PUBLIC|VITE|REACT_APP|EXPO_PUBLIC|NUXT_PUBLIC|GATSBY|PUBLIC)";
/** A name that starts like a public setting and ends like a secret one. The names of paid AI services count too, because their keys are always secret. */
const LEAK = new RegExp(String.raw`(?<![\w$])${FRONT}_(?:\w*(?:SERVICE_ROLE|SECRET_KEY|SECRET_ACCESS_KEY|CLIENT_SECRET|API_SECRET|JWT_SECRET|AUTH_SECRET|WEBHOOK_SECRET|PRIVATE_KEY|ADMIN_KEY|DB_PASSWORD)\w*|\w*(?:OPENAI|ANTHROPIC|CLAUDE|OPENROUTER|GROQ|MISTRAL|DEEPSEEK|REPLICATE|ELEVENLABS|RESEND|SENDGRID)_(?:API_)?(?:KEY|TOKEN))(?![\w$])`, "g");
export const frontSecrets = (line: string) => !/(?:PUBLIC|VITE|REACT_APP|GATSBY)_/.test(line) ? [] : [...new Set([...line.matchAll(LEAK)].map((m) => m[0]))];

function checkFront(repo: Repo): Finding[] {
  const found = new Map<string, Match[]>();
  scanLines(repo, {}, (line, at) => { if (at.kind !== "test" && at.kind !== "doc") for (const n of frontSecrets(line)) found.set(n, [...(found.get(n) ?? []), { repo: repo.name, ...at }]); });
  return [...found].map(([name, matches]): Finding => ({
    id: `front:${repo.path}:${name}`, check: "code", item: `${name} in ${repo.name}`, outcome: "security", action: "replace", checked_at: today(), confidence: "low", matches,
    change: `The name starts with ${name.match(new RegExp(`^${FRONT}_`))![0]}, which tells the build to put the value into the pages, where every visitor can read it. The rest of the name says it is a secret`,
    next: "If it holds a real key: make a new one and switch the old one off, give it a name without that beginning, and use it only on the server.",
  }));
}

// ---- .env files that git shares

/** Only words, such as super-secret-password: a stand-in, not a made key. */
const WORDS = /^(?:[a-z]+(?:[-_][a-z]+)+|(?:test|changeme)\w*)$/i;
/** The keys that the Supabase command line gives to every local copy, as SHA-256, so that no key stands in this file. */
const LOCAL = new Set(["b0f3a96ded759f6c5f13d27881ffcbfd7821fd6bb5858b0ab819e7a187e46452", "7f59edafa4d502ca0156b8fddf28394634d77b1843838b5783a7c9c95fcbd32f", "c85debb55f2f204d868cc1552c42faa143b4c675f61363ab040dd50b5b5304cd"]);
const withoutLocal = (body: string) => body.replace(/\bsb_secret_[\w-]+|\b[0-9a-f]{64}\b|\b[0-9a-f]{32}\b/g, (k) => (LOCAL.has(createHash("sha256").update(k).digest("hex")) ? "local" : k));
export function checkEnv(repo: Repo): Finding[] {
  if (!repo.git) return [];
  const held = repo.files.filter((f) => envFile(f) && !envSample(f) && !isSample(f) && !isTest(f)).filter((f) => {
    const body = withoutLocal(sourceText(repo, f) ?? "");
    return knownIn(body) || body.split("\n").some((l) => { const m = l.match(/^\s*(?:export\s+)?(\w+)\s*=\s*["']?([^"'\s#]{12,})/); return m && !new RegExp(`^${FRONT}_`).test(m[1]) && /SECRET|TOKEN|PASSW|(?:^|_)KEY$|DATABASE_URL|DB_URL/i.test(m[1]) && !/PUBLIC|PUBLISHABLE/i.test(m[1]) && !/example|^eyJ|placeholder|change[-_]?me|your[-_]|xxx|localhost|127\.0\.0\.1|postgres:postgres|<|\$\{|dummy|insecure|^sb_publishable_|^pk_|^phc_|^(?:test|local|dev)[-_]|^op:\/\/|^encrypted:/i.test(m[2]) && !WORDS.test(m[2]); });
  });
  if (!held.length) return [];
  let shared = new Set<string>();
  try { shared = new Set(execFileSync("git", ["-c", "core.fsmonitor=false", "-C", repo.parts?.find((p) => !p.at)?.dir ?? repo.path, "ls-files", "-z", "--cached", "--", ...held], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0")); } catch { /* then only what would be added is known */ }
  const already = held.some((f) => shared.has(f)), what = held.length > 3 ? `${held.length} files` : held.join(", ");
  return [{
    id: `env:${repo.path}:${already ? "shared" : "open"}`, check: "code", item: `.env files in ${repo.name}`, outcome: "security", action: "review", checked_at: today(), confidence: "low",
    matches: held.map((file): Match => ({ repo: repo.name, file, line: 1, kind: "config" })),
    change: already ? `Git keeps ${what}, with what look like keys or passwords in it. Everyone with the code has them` : `Nothing tells git to leave out ${what}, so the next commit can take the keys in it along`,
    next: already ? "Make new keys and switch the old ones off, because git keeps old versions. Then add .env* to .gitignore and run git rm --cached on the file." : "Add .env* to .gitignore, and !.env.example if you share a sample. Do it before the next commit.",
  }];
}

// ---- Other websites reading answers with a visitor's sign-in

export interface Cross { line: number; sure: boolean }
/** `sure`: any website gets in. Not sure: "*" together with credentials, which browsers refuse. */
export function crossSite(body: string): Cross[] {
  const code = uncomment(body), out: Cross[] = [], at = (i: number, sure: boolean) => out.push({ line: lineAt(code, i), sure });
  // cors({ origin: true, credentials: true }) sends back whatever address asked.
  for (const m of code.matchAll(/\bcors\w*\s*\(\s*(?:[\w.]+\s*,\s*)?\{([^{}]{0,400})\}/gi)) if (/credentials\s*:\s*true/.test(m[1])) { if (/origin\s*:\s*true/.test(m[1])) at(m.index, true); else if (/origin\s*:\s*["']\*["']/.test(m[1])) at(m.index, false); }
  // FastAPI and Starlette do the same for "*" with credentials, and so does Django's cors-headers.
  for (const m of code.matchAll(/CORSMiddleware([^)]{0,500})/g)) if (/allow_origins\s*=\s*\[\s*["']\*["']\s*\]/.test(m[1]) && /allow_credentials\s*=\s*True/.test(m[1])) at(m.index, true);
  const django = code.match(/^\s*CORS_(?:ALLOW_ALL_ORIGINS|ORIGIN_ALLOW_ALL)\s*=\s*True/m);
  if (django && /^\s*CORS_ALLOW_CREDENTIALS\s*=\s*True/m.test(code)) at(django.index! + django[0].search(/\S/), true);
  // Headers written by hand.
  if (/Access-Control-Allow-Credentials["'`]?\s*(?:,|:|,?\s*value\s*:|["'`]?\s*\]?\s*=)\s*(?:value\s*:\s*)?["'`]?true/i.test(code)) for (const m of code.matchAll(/Access-Control-Allow-Origin["'`]?\s*\]?\s*[,:=]\s*(?:value\s*:\s*)?([^\n]{1,120})/gi)) {
    const value = m[1].trim();
    if (/^["'`]\*["'`]/.test(value)) at(m.index, false);
    else {
      const name = value.match(/^([A-Za-z_$][\w$]*)/)?.[1], direct = /^(?:await\s+)?(?:req|request|event|c|ctx)\b[^,;]*origin/i.test(value);
      const given = name && new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\s*=\\s*[^;\\n]*(?:headers|header\\()[^;\\n]*origin`, "i").test(code);
      // Any list, comparison or pattern near it is taken as a check.
      if ((direct || given) && !/allow(?:ed|list)|whitelist|trusted|\.includes\(|\.has\(|\.test\(|\.endsWith\(|\.match\(|origin\s*[!=]==?\s*["'`\w]|["'`]\s*[!=]==?\s*origin/i.test(code.replace(/Access-Control-Allow-\w+/gi, ""))) at(m.index, true);
    }
  }
  return out;
}

// ---- Text put into a page as code

/** Cleaned, made by a tool that escapes, or written by you. */
const CLEAN = /saniti[sz]e|purif|\bxss\b|escape|safe|JSON\.stringify|highlight|shiki|prism|hljs|katex|mermaid|(?:dark|light|code)Html|svg|\bicons?\b|\bcss\b|styles?\b|theme|script\b|^\s*t\s*\(|^\s*["'][^"']*["']\s*$|^\s*`[^`$]*`\s*$/i, OWN = /^\s*[A-Z][A-Z0-9_]+\s*(?:$|\(|\[)/;
export function rawHtml(body: string, ext: string): number[] {
  const code = uncomment(body), out: number[] = [], lines = body.split("\n");
  // A file that cleans text at all is left alone: following each value through it would be guessing.
  if (/\bDOMPurify\b|\bsaniti[sz]e\w*\s*\(|Saniti[sz]er\s*\(|\bxss\s*\(/.test(code)) return [];
  const see = (raw: string, i: number) => {
    // A piece written in capitals is one of your own constants.
    const expr = raw.replace(/\$\{\s*[A-Z][A-Z0-9_]+\b[^}]*\}/g, "");
    if (!expr.trim() || CLEAN.test(expr) || OWN.test(expr)) return;
    const name = expr.trim().match(/^[A-Za-z_$][\w$]*/)?.[0], from = name && code.match(new RegExp(`\\b(?:const|let|var)\\s+(?:${name}|\\{[^}]*\\b${name}\\b[^}]*\\}|\\[\\s*${name}\\b[^\\]]*\\])\\s*(?::[^=]+)?=\\s*([\\s\\S]{0,400}?)(?:;|\\n\\s*(?:const|let|var|return|if|function|export|<))`))?.[1];
    if (/renderToString/.test(from ?? "") || (/\bfrom\s+["']katex/.test(code) && /useMemo/.test(from ?? ""))) return;
    if (from && (CLEAN.test(from.trim()) || OWN.test(from))) return;
    // useState: what is put in it later counts.
    if (name && /useState/.test(from ?? "") && new RegExp(`set${name[0].toUpperCase()}${name.slice(1)}\\s*\\([^;\\n]*(?:${CLEAN.source.split("|^")[0]})`, "i").test(code)) return;
    const line = lineAt(code, i);
    // Someone looked at this place and wrote down why it is fine.
    if (/saniti[sz]e|\bescaped\b|trusted|nosemgrep/i.test(lines.slice(Math.max(0, line - 4), line).join("\n"))) return;
    out.push(line);
  };
  for (const m of code.matchAll(/dangerouslySetInnerHTML\s*=\s*\{\s*\{\s*__html\s*:\s*([\s\S]{1,300}?)\}\s*\}/g)) if (!/<(?:script|style|Script)\b[^<]*$/.test(code.slice(Math.max(0, m.index - 400), m.index))) see(m[1].replace(/,\s*$/, ""), m.index);
  if (ext === ".vue") for (const m of code.matchAll(/\sv-html\s*=\s*"([^"]+)"/g)) see(m[1], m.index);
  if (ext === ".svelte") for (const m of code.matchAll(/\{@html\s+([^}]+)\}/g)) see(m[1], m.index);
  return out;
}

// ---- Records anyone signed in can open

/** Signs that the record is tied to the person who asks, or that only some people may ask. */
const TIED = /\b(?:user|session|auth|member|account|profile|me|caller|viewer|claims|owner|currentUser)\??\.(?:user\??\.)?(?:id|sub|uid|userId|email)\b|\b(?:user|owner|author|member|created_by|creator|customer|account|org|organi[sz]ation|team|tenant|workspace)_?id\b|\bcreated_?by\b|\bsession\.\w|\bverify\w*\s*\(|admin|\brole\b|permission|\bcan[A-Z]\w*\(|\bauthori[sz]e\w*\s*\(|belongs|ownership|service_?role(?!_?key)/i;
/** The last part of a route takes a record by the ID in the address, past the database's own rules. */
export function looseRecords(repo: Repo): { path: string; file: string; line: number }[] {
  return handlerBodies(repo).flatMap(({ path, file, line, code, whole }) => {
    if (!/\bparams\b|\bquery\b|searchParams/.test(code)) return [];
    // The client that answers to row level security is left alone. Only an admin client or a direct database call skips it.
    const admin = new Set([...whole.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?create\w*\s*(?:<[^>]*>)?\(([^;]{0,300})/g)].filter((m) => /SERVICE_ROLE|SECRET_KEY/i.test(m[2]) || /create\w*(?:admin|service)/i.test(m[0])).map((m) => m[1]));
    for (const m of code.matchAll(/\b(\w*(?:admin|service)\w*)\s*(?:\(\))?\s*\.\s*from\s*\(/gi)) admin.add(m[1]);
    const supabase = [...code.matchAll(/\b(\w+)\s*(?:\(\))?\s*\.\s*from\s*\([^)]*\)([\s\S]{0,300}?)\.eq\s*\(\s*["'`]id["'`]\s*,\s*([^)]+)\)/g)].some((m) => admin.has(m[1]));
    const orm = /\b(?:prisma|db)\.\w+\.(?:findUnique|findFirst|findUniqueOrThrow|update|delete)\s*\(\s*\{\s*where\s*:\s*\{\s*id\b[^{},]*,?\s*\}/.test(code);
    // The name of the admin client says nothing about who may ask.
    const rest = [...admin].reduce((s, n) => s.replaceAll(n, "client"), code);
    return (supabase || orm) && !TIED.test(rest) ? [{ path, file, line }] : [];
  });
}

export function checkRisky(repos: Repo[]): Finding[] {
  const out: Finding[] = [];
  for (const repo of repos) {
    out.push(...checkFront(repo), ...checkEnv(repo));
    const cross: Match[] = [], refused: Match[] = [], html: Match[] = [];
    for (const f of repo.files) {
      const ext = extname(f).toLowerCase();
      if (!/^\.(?:[cm]?[jt]sx?|py|vue|svelte|astro)$/.test(ext) || isSample(f) || isTest(f) || /\.min\.\w+$/.test(f)) continue;
      const body = sourceText(repo, f);
      if (!body) continue;
      const at = (line: number): Match => ({ repo: repo.name, file: f, line, kind: "live" } satisfies Line & { repo: string });
      if (/cors|Access-Control-Allow/i.test(body)) for (const x of crossSite(body)) (x.sure ? cross : refused).push(at(x.line));
      if (/dangerouslySetInnerHTML|v-html|\{@html/.test(body)) html.push(...rawHtml(body, ext).map(at));
    }
    const make = (kind: string, item: string, sure: boolean, matches: Match[], change: string, next: string, entries?: string[]) => { if (matches.length) out.push({ id: `${kind}:${repo.path}:${sure ? "open" : "note"}`, check: "code", item: `${item} in ${repo.name}`, outcome: sure ? "security" : "notice", action: "review", checked_at: today(), confidence: "low", matches, change, next, ...(entries ? { entries } : {}) }); };
    make("cross", "access from other websites", true, cross, "Any website can read answers from this app with the sign-in of a visitor who is also signed in here", "List the addresses that may ask, compare the caller's address with that list, and send back only one from it.");
    make("cross", "access from other websites", false, refused, "Every website is allowed, together with sign-in cookies. Browsers refuse that combination, so nobody gets in, but calls that need it fail", "If other websites need it, list their addresses. Don't send back whatever address asked: that would let every website in.");
    const n = html.length, loose = looseRecords(repo), k = loose.length;
    make("html", "text shown as code", false, html, `${n} place${n > 1 ? "s put" : " puts"} text into a page as HTML, with no sign that it is cleaned first. If a stranger can write that text, they can run code for everyone who sees it`, "See where the text comes from. Your own text is fine. If a visitor can write it, show it as plain text or clean it first, for example with DOMPurify.");
    make("record", "records opened by ID", false, loose.map((x) => ({ repo: repo.name, file: x.file, line: x.line, kind: "live" as const })), `${k} API address${k > 1 ? "es take" : " takes"} a record by its ID, with no sign that it has to belong to the person who asks. Someone signed in could try the IDs of others`, "Read each one. It is fine if every signed-in person may see the record. Otherwise also ask for the owner in the query.", loose.map((x) => x.path).sort());
  }
  return out;
}
