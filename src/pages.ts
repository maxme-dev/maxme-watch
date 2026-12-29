// Check 5b: where the pages of your websites load code from. It reads the pages and never downloads or runs code from those places.
import { readText, type Home } from "./sites.js";
import { loadBaseline, saveBaseline } from "./state.js";
import type { BaselineEntry, Finding } from "./types.js";
import type { Fetch } from "./net.js";
import { mapLimit, sha, today } from "./util.js";

const PAGES = 20;
const TAG = String.raw`((?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'>])*)(?:>|$)`;
/** Comments, text that browsers don't run, and scripts, in page order. Every part also matches when it is never closed, as in a browser. */
const PARTS = new RegExp(String.raw`<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(style|textarea|title)\b${TAG}[\s\S]*?(?:</\1|$)|<script(?=[\s/>])${TAG}([\s\S]*?)(?:</script|$)`, "gi");

const plain = (s: string) => s.replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));?/gi, (_, h, d) => { const n = h ? parseInt(h, 16) : Number(d); return n <= 0x10ffff ? String.fromCodePoint(n) : ""; }).replace(/&colon;/gi, ":").replace(/&sol;/gi, "/").replace(/&period;/gi, ".").replace(/&amp;/gi, "&").trim();
function attr(tag: string, name: string): string | undefined {
  const m = tag.match(new RegExp(String.raw`(?:^|[\s"'/])${name}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`, "i"));
  return m ? plain(m[1] ?? m[2] ?? m[3]) : undefined;
}
const at = (url: string, base: string) => { try { return new URL(url, base); } catch { return null; } };

/** Anyone can put a file on these, so the address alone says nothing. The number is how many parts of the path name whose file it is. */
const SHARED: [RegExp, (p: string[]) => number][] = [
  [/(?:^|\.)jsdelivr\.net$/, (p) => (p[0] === "npm" ? (p[1]?.startsWith("@") ? 3 : 2) : p[0] === "gh" ? 3 : p[0] === "ghost" ? 2 : p.length)],
  [/^(?:cdnjs\.cloudflare\.com|firebasestorage\.googleapis\.com)$/, () => 3],
  [/^(?:unpkg\.com|esm\.sh|esm\.run|cdn\.skypack\.dev)$/, (p) => (p[0]?.startsWith("@") ? 2 : 1)],
  [/^(?:raw\.githubusercontent\.com|(?:raw|rawcdn)\.githack\.com|gitlab\.com|bitbucket\.org)$/, () => 2],
  [/^(?:storage\.googleapis\.com|s3[\w.-]*\.amazonaws\.com|gist\.githubusercontent\.com)$/, () => 1],
];
/** Whose code it is: the host, and on a shared host also the package or owner, without the version. */
export function place(u: URL): string {
  const parts = u.pathname.split("/").filter(Boolean), n = SHARED.find(([host]) => host.test(u.hostname))?.[1](parts) ?? 0;
  return [u.host, ...parts.slice(0, n).map((p) => (p.startsWith("@") ? "@" + p.slice(1).split("@")[0] : p.split("@")[0]))].join("/");
}

const STRINGS = /"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|`(?:[^`\\]|\\[\s\S])*`/g;
const UNPACKS = /\beval\s*\(|\bnew\s+Function\s*\(|\batob\s*\(|\bfromCharCode\b|\bunescape\s*\(/;
const hidden = (code: string) => `code that unpacks itself (${sha(code).slice(0, 8)})`;

/** Every outside place one page loads code from. `own` are the site's own hosts. */
export function codeFrom(html: string, page: string, own: string[]): string[] {
  const out = new Set<string>(), base = at(attr(html.match(new RegExp(`<base(?=[\\s/])${TAG}`, "i"))?.[1] ?? "", "href") ?? "", page)?.href ?? page;
  const add = (url: string) => {
    const u = at(url, base);
    if (u?.protocol === "data:") out.add(hidden(u.href));
    if (!u || !/^https?:$/.test(u.protocol) || own.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) return;
    out.add(place(u));
  };
  for (const m of html.matchAll(PARTS)) {
    if (m[3] === undefined) continue;
    const src = attr(m[3], "src") ?? attr(m[3], "(?:xlink:)?href"), type = attr(m[3], "type") ?? "";
    const tags = (text: string) => { for (const x of text.matchAll(/\bGTM-[A-Z0-9]{4,}\b/g)) out.add(`Google Tag Manager ${x[0]}`); };
    if (src) { add(src); tags(src); continue; }
    if (type && !/javascript|ecmascript|module|importmap/i.test(type)) continue;
    const code = m[4] ?? "", clear = code.replace(/\\(?:x([\da-f]{2})|u([\da-f]{4}))/gi, (_, x, u) => String.fromCharCode(parseInt(x ?? u, 16))).replace(/\\+\//g, "/");
    tags(clear);
    for (const x of clear.matchAll(/["'`]((?:https?:)?\/\/[^"'`\s\\<>]+)/gi)) {
      const before = clear.slice(Math.max(0, x.index - 40), x.index), path = at(x[1], base)?.pathname ?? "";
      if (/importmap/i.test(type) || /\.m?js$/i.test(path) || /(?:\.src\s*=|["']src["']\s*,|\bimport\s*\(?|\bfrom|\bimportScripts\s*\(|\bgetScript\s*\()\s*$/.test(before)) add(x[1]);
    }
    // Its texts and numbers can differ per visit, so only its shape is remembered.
    const shape = code.replace(STRINGS, '""').replace(/\d+/g, "0");
    if (UNPACKS.test(shape)) out.add(hidden(shape));
  }
  return [...out].sort();
}

const SKIP = /\.(?!html?$|php$|aspx?$)[a-z0-9]{2,5}$|(?:log|sign)-?(?:out|off)|unsubscribe|delete|\/(?:api|admin|wp-admin|wp-json|cdn-cgi|cart|checkout)(?:\/|$)/i;
/** Up to `max` pages: first those the home page links to, then a spread of the sitemap. Always the same ones for the same site. */
export function choose(home: string, linked: string[], mapped: string[], max = PAGES - 1): string[] {
  const seen = new Set([new URL(home).pathname.replace(/\/$/, "")]), clean = (list: string[]) => list.flatMap((x) => {
    const u = at(plain(x), home);
    if (!u || u.origin !== new URL(home).origin || SKIP.test(u.pathname) || seen.has(u.pathname.replace(/\/$/, ""))) return [];
    seen.add(u.pathname.replace(/\/$/, "")); return [u.origin + u.pathname];
  });
  const a = clean(linked), b = clean(mapped), first = a.slice(0, Math.max(Math.ceil(max / 2), max - b.length)), room = max - first.length;
  return [...first, ...(b.length <= room ? b : Array.from({ length: room }, (_, i) => b[Math.floor((i * b.length) / room)]))];
}

export type Page = { url: string; html: string } | { url: string; gone: true } | { url: string; failed: true };
async function open(url: string, f: Fetch): Promise<Page> {
  try {
    let to = url;
    for (let hop = 0; hop < 4; hop++) {
      const r = await f(to, { redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "user-agent": "maxme-watch", accept: "text/html,application/xml" } });
      const next = r.status >= 300 && r.status < 400 ? at(r.headers.get("location") ?? "", to) : null;
      if (next) { await r.body?.cancel(); if (next.origin !== new URL(url).origin) return { url, gone: true }; to = next.href; continue; }
      if (r.status === 404 || r.status === 410) { await r.body?.cancel(); return { url, gone: true }; }
      if (!r.ok) { await r.body?.cancel(); return { url, failed: true }; }
      const { text, whole } = await readText(r);
      return whole ? { url, html: text } : { url, failed: true };
    }
  } catch { /* counted as not read */ }
  return { url, failed: true };
}

async function sitemap(origin: string, f: Fetch): Promise<string[]> {
  const locs = (p: Page) => ("html" in p ? [...p.html.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map((m) => plain(m[1])) : []);
  const top = await open(`${origin}/sitemap.xml`, f), list = locs(top);
  if (!("html" in top) || !/<sitemapindex/i.test(top.html)) return list;
  const children = list.filter((x) => at(x, origin)?.origin === origin).sort((a, b) => Number(/post|page|blog/i.test(b)) - Number(/post|page|blog/i.test(a))).slice(0, 4);
  return (await mapLimit(children, 2, async (x) => locs(await open(x, f)))).flat();
}

export const scriptsKey = (host: string) => `scripts:${host}`;
/** Adds places to the ones you accept for a site. */
export function allow(host: string, places: string[], by: BaselineEntry["approved_by"]): void {
  const base = loadBaseline() ?? {}, was = base[scriptsKey(host)], files = { ...was?.files, ...Object.fromEntries(places.map((p) => [p, "loads code"])) };
  base[scriptsKey(host)] = { hash: sha(Object.keys(files).sort().join("\n")), label: `website ${host}`, powers: [], files, approved_at: new Date().toISOString(), approved_by: by };
  saveBaseline(base);
}

/** The home page and up to 19 more, read once for every check that needs them. */
export async function readPages({ url, html, whole }: Home, f: Fetch = fetch): Promise<Page[]> {
  const linked = [...html.matchAll(new RegExp(`<a(?=[\\s/])${TAG}`, "gi"))].flatMap((m) => attr(m[1], "href") ?? []);
  return [whole ? { url, html } : { url, failed: true }, ...(await mapLimit(choose(url, linked, await sitemap(new URL(url).origin, f)), 3, (p) => open(p, f)))];
}

/** The site's own script files that one page asks for. */
export function ownScripts(html: string, page: string): string[] {
  const base = at(attr(html.match(new RegExp(`<base(?=[\\s/])${TAG}`, "i"))?.[1] ?? "", "href") ?? "", page)?.href ?? page, out = new Set<string>();
  const add = (src?: string) => { const u = src ? at(src, base) : null; if (u && u.origin === new URL(page).origin) { u.hash = ""; out.add(u.href); } };
  for (const m of html.matchAll(PARTS)) if (m[3] !== undefined) add(attr(m[3], "src"));
  for (const m of html.matchAll(new RegExp(`<link(?=[\\s/])${TAG}`, "gi"))) if (/modulepreload/i.test(attr(m[1], "rel") ?? "") || /^script$/i.test(attr(m[1], "as") ?? "")) add(attr(m[1], "href"));
  return [...out];
}

export async function checkScripts(home: Home, f: Fetch = fetch, read?: Page[]): Promise<Finding[]> {
  const { host, url } = home, pages = read ?? (await readPages(home, f)), common = { check: "site" as const, item: `website ${host}`, checked_at: today(), action: "review" as const };
  const own = [...new Set([host, new URL(url).hostname])].map((h) => h.replace(/^www\./, ""));
  const failed = pages.filter((p) => "failed" in p).length, done = pages.filter((p) => "html" in p).length, found = new Map<string, string[]>(), out: Finding[] = [];
  for (const p of pages) if ("html" in p) for (const x of codeFrom(p.html, p.url, own)) found.set(x, [...(found.get(x) ?? []), new URL(p.url).pathname]);

  if (failed) out.push({ ...common, id: `unknown:scripts:${host}`, outcome: "unknown", change: `Not checked for unknown scripts: ${failed} of ${failed + done} pages could not be read` });
  const all = loadBaseline();
  if (!all) return out;
  if (!all[scriptsKey(host)]) {
    if (failed > done) return out; // too little to call a starting point
    allow(host, [...found.keys()], "first run");
  }
  const base = loadBaseline()![scriptsKey(host)], known = Object.keys(base.files ?? {}), fresh = [...found.keys()].filter((x) => !known.includes(x));
  const where = (x: string) => { const on = found.get(x) ?? []; return on.length ? `${x}, on ${on[0]}${on.length > 1 ? ` and ${on.length - 1} more of the pages read` : ""}` : x; };
  const list = (xs: string[]) => ({ scripts: xs, baselineKeys: [scriptsKey(host)], new_powers: xs.map((x) => ({ type: "script" as const, detail: where(x) })) });
  if (fresh.length) out.push({ ...common, id: `scripts:${host}`, outcome: "security", ...list(fresh), change: `Its pages load code from ${fresh.length > 1 ? `${fresh.length} places` : "a place"} they didn't use before`,
    next: "If you added it, such as a new analytics tool, accept it. If you don't know it, treat it as a break-in: don't open the address, take the code out, and find out how it got in. Change the passwords and keys of the site too." });
  if (base.approved_by === "first run" && known.length) out.push({ ...common, id: `scripts-start:${host}`, outcome: "notice", ...list(known), change: `Its pages already load code from ${known.length > 1 ? `${known.length} places` : "one place"}. This is the starting point, and Watch can't tell whether it is safe`,
    next: "Look for one you don't know. If you know them all, accept this and it won't be shown again." });
  return out;
}
