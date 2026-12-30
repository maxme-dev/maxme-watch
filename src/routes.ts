// Check 7: addresses of your own app that change something with no sign that the caller is checked. It reads code only and never calls them.
import { isSample, sourceText, type Repo } from "./repos.js";
import type { Finding, Match } from "./types.js";
import { today } from "./util.js";

/** Blanks comments and keeps every line where it was. */
const uncomment = (body: string) => body.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/^[ \t]*\/\/.*$/gm, "").replace(/([;{}),]\s*)\/\/.*$/gm, "$1");

/** Signs that the caller is checked: requireAdmin(…), auth(), supabase.auth.getUser(), a compared secret, a verified signature. */
const CHECKED = new RegExp([
  String.raw`\b(?!\w*(?:configured|enabled|available|turnstile|captcha|bot)\w*\s*\()(?:get|require|verify|check|assert|validate|with|ensure|is|has|can|current|resolve)\w*(?:auth|session|user(?!By|Input|Agent)|admin|member|owner|login|signed|signature|jwt|token|permission|role|access|api_?key|secret|webhook)\w*\s*[(<]`,
  String.raw`\b(?:auth|guard|protect|authenticate|authorize|currentUser|protectedProcedure|constructEvent\w*|timingSafeEqual|safeCompare)\w*\s*\(`,
  String.raw`\.auth\.(?:getUser|getSession|getClaims|protect|api)\b`, String.raw`\bcreateHmac\s*\(`, String.raw`\b(?:webhooks?|wh)\.(?:verify|unwrap|constructEvent)\w*\s*\(`,
  String.raw`["'\x60](?:x-)?(?:authorization|[\w-]*(?:signature|api-key|secret|token))["'\x60]\s*[)\]]`, String.raw`[!=]==?\s*(?:\x60Bearer |process\.env\.\w*(?:SECRET|TOKEN|KEY|PASSWORD))|process\.env\.\w*(?:SECRET|TOKEN|KEY|PASSWORD)\w*\s*[!=]==?`,
].join("|"), "i");
/** Signs that it changes data, sends something or costs money. */
const ACTS = new RegExp([
  String.raw`\.(?:insert|upsert|update|delete|deleteMany|updateMany|createMany|insertOne|updateOne|deleteOne|rpc)\s*\(`, String.raw`\b(?:prisma|db|tx|client)\.\w+\.create\s*\(`, String.raw`\b(?:insert\s+into|update\s+["\w.]+\s+set|delete\s+from|INSERT\s+INTO|UPDATE\s+["\w.]+\s+SET|DELETE\s+FROM)\b`, String.raw`\bmethod\s*:\s*["\x27\x60](?:POST|PUT|PATCH|DELETE)\b`,
  String.raw`\b(?:save|delete|remove|update|insert|upsert|send|charge|refund|publish|approve|cancel|resend|post|book|notify|email)[A-Z]\w*\s*\(`, String.raw`\b(?:writeFile|unlink|rm)(?:Sync)?\s*\(`,
  String.raw`\.(?:emails|messages|chat\.completions|completions|responses|images|embeddings|refunds|charges|payouts|transfers|sessions|paymentIntents|subscriptions)\.(?:send|create|stream|generate|parse)\s*\(`, String.raw`\b(?:generateText|streamText|generateObject|streamObject)\s*\(`,
].join("|"));
/** Meant for people who aren't signed in. */
const OPEN = /(?:^|[/_-])(?:log-?in|log-?out|sign-?(?:in|up|out)|register|auth|oauth|callback|contact|newsletter|subscribe|unsubscribe|waitlist|feedback|health|csp-report|otp|(?:forgot|reset)-password|magic-link|checkout)(?=[/_-]|$)/i;
const TEST = /(^|\/)(tests?|specs?|e2e|__tests__|__mocks__|mocks?)\/|[._-](test|spec|mock)s?\./i;

const ROUTE = /^(?:.*\/)?(?:src\/)?app\/(.*\/)?route\.[cm]?[jt]sx?$/, PAGES = /^(?:.*\/)?(?:src\/)?pages\/(api\/.+)\.[cm]?[jt]sx?$/, FUNCTION = /^(.*\/)?supabase\/functions\/([\w-]+)\/index\.[jt]s$/;
const folderOf = (f: string) => f.replace(/(?:src\/)?(?:app|pages)\/.*$/, "");

/** The address Next.js gives a file, without groups such as (admin). */
export function address(file: string): string | null {
  const m = file.match(ROUTE)?.[1] ?? (ROUTE.test(file) ? "" : file.match(PAGES)?.[1]);
  return m === undefined ? null : `/${m.split("/").filter((p) => p && !/^\(.*\)$|^@/.test(p) && p !== "index").join("/")}`;
}

/** Middleware that picks paths in its code protects only those, or all but the ones it calls public. If that can't be told, it protects nothing. */
function guards(code: string, path: string): boolean {
  if (!/pathname\s*\??\.\s*(?:startsWith|match|includes|endsWith)|pathname\s*[!=]==?|\(\s*[\w.]*pathname\s*\)|createRouteMatcher/.test(code)) return true;
  const hits = (text: string) => [...text.matchAll(/["'`/^](\\?\/api[\w/\\-]*)/g)].some(([, p]) => { const at = p.replaceAll("\\", "").replace(/\/$/, ""); return path === at || path.startsWith(`${at}/`); });
  const open: string[] = [], rest = code.replace(/\bconst\s+\w*(?:public|open|allow|skip|ignore|unprotected|anonymous)\w*[^=]*=([\s\S]*?)(?:;|\n(?=\S)(?![\])}]))/gi, (_, paths: string) => { open.push(paths); return ""; });
  // A public list next to other paths, such as /admin except /admin/login, says nothing about the rest of the site.
  const named = /pathname\s*\??\.\s*(?:startsWith|match|includes)\(\s*["'`/]|pathname\s*[!=]==?\s*["'`]/.test(rest);
  return open.length && !named ? !open.some(hits) : hits(rest);
}

/** Whether a middleware.ts or proxy.ts that checks the caller also runs for this address. Not readable counts as no. */
export function covers(body: string, path: string): boolean {
  const code = uncomment(body);
  if (!CHECKED.test(code)) return false;
  const at = code.search(/\bmatcher\s*:/);
  if (!guards(at < 0 ? code : code.slice(0, at), path)) return false;
  if (at < 0) return true;
  const rest = code.slice(at), list = rest.match(/^matcher\s*:\s*\[([\s\S]*?)\]\s*,?\s*[}\n]/)?.[1] ?? rest.match(/^matcher\s*:\s*(["'`][^\n]*)/)?.[1] ?? "";
  return [...list.matchAll(/(["'`])(\/.*?)\1/g)].some(([, , p]) => {
    try { return new RegExp(`^${p.replaceAll("\\\\", "\\").replace(/\/:\w+\*/g, "(?:/.*)?").replace(/\/:\w+\+?/g, "/[^/]+")}/?$`).test(path); } catch { return false; }
  });
}

/** Methods of a route file that act, with the line of each. */
function handlers(code: string, pages: boolean): { name: string; line: number }[] {
  const line = (i: number) => code.slice(0, i).split("\n").length;
  if (pages) { const i = code.search(/export\s+default\b/); return i < 0 ? [] : [{ name: "", line: line(i) }]; }
  return [...code.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(POST|PUT|PATCH|DELETE)\b/g)].map((m) => ({ name: m[1], line: line(m.index) }));
}

interface Open { path: string; file: string; line: number }
export function openRoutes(repo: Repo): Open[] {
  const out: Open[] = [], gates = repo.files.filter((f) => /^(?:.*\/)?(?:middleware|proxy)\.[cm]?[jt]s$/.test(f) && !isSample(f)).map((f) => ({ at: f.replace(/(?:src\/)?[^/]+$/, ""), body: sourceText(repo, f) ?? "" }));
  const open = new Map<string, Set<string>>();
  for (const f of repo.files.filter((x) => /(^|\/)supabase\/config\.toml$/.test(x))) {
    const names = [...(sourceText(repo, f) ?? "").matchAll(/^\[functions\.["']?([\w-]+)["']?\]([\s\S]*?)(?=^\[|(?![\s\S]))/gm)].filter((m) => /^\s*verify_jwt\s*=\s*false/m.test(m[2])).map((m) => m[1]);
    open.set(f.replace(/supabase\/config\.toml$/, ""), new Set(names));
  }
  for (const file of repo.files) {
    if (isSample(file) || TEST.test(file)) continue;
    const fn = file.match(FUNCTION), path = fn ? null : address(file);
    if (fn ? !open.get(fn[1] ?? "")?.has(fn[2]) || OPEN.test(fn[2]) : !path || OPEN.test(path)) continue;
    const code = uncomment(sourceText(repo, file) ?? "");
    if (!code || !ACTS.test(code) || CHECKED.test(code)) continue;
    if (fn) { out.push({ path: `Supabase function ${fn[2]}`, file, line: 1 }); continue; }
    if (gates.some((g) => g.at === folderOf(file) && covers(g.body, path!))) continue;
    for (const h of handlers(code, PAGES.test(file) && !ROUTE.test(file))) out.push({ path: `${h.name} ${path}`.trim(), file, line: h.line });
  }
  return out;
}

/** Each handler of an API address, with its own code and that of the whole file. */
export function handlerBodies(repo: Repo): { path: string; file: string; line: number; code: string; whole: string }[] {
  return repo.files.flatMap((file) => {
    const path = isSample(file) || TEST.test(file) ? null : address(file);
    if (!path) return [];
    const whole = uncomment(sourceText(repo, file) ?? "");
    if (PAGES.test(file) && !ROUTE.test(file)) return whole ? [{ path, file, line: 1, code: whole, whole }] : [];
    const starts = [...whole.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)];
    return starts.map((m, i) => ({ path: `${m[1]} ${path}`, file, line: whole.slice(0, m.index).split("\n").length, code: whole.slice(m.index, starts[i + 1]?.index), whole }));
  });
}

export function checkRoutes(repos: Repo[]): Finding[] {
  return repos.flatMap((repo): Finding[] => {
    const found = openRoutes(repo), n = found.length;
    if (!n) return [];
    return [{
      id: `route:${repo.path}:open`, check: "code", item: `API addresses in ${repo.name}`, outcome: "notice", action: "review", checked_at: today(), confidence: "low",
      change: `${n} address${n > 1 ? "es change" : " changes"} data, send${n > 1 ? "" : "s"} something or cost${n > 1 ? "" : "s"} money, with no sign that the caller is checked`,
      entries: found.map((x) => x.path).sort(), matches: found.map((x): Match => ({ repo: repo.name, file: x.file, line: x.line, kind: "live" })),
      next: "Read each one. It is fine if anyone may call it, if a function it uses checks the caller, or if the database itself refuses strangers. Otherwise check who is calling before it does anything.",
    }];
  });
}
