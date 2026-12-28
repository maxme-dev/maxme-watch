// Check 2: retired AI models, and breaking-change notices from vendors your projects use.
import { getJson, getText, type Fetch, type Result } from "./net.js";
import { findApi, findNames, mentions, type Repo } from "./repos.js";
import type { CustomVendor } from "./state.js";
import type { Finding, Match } from "./types.js";
import { daysSince, quote, sha, today } from "./util.js";

export const FEEDS = ["https://deprecations.info/v1/deprecations.json", "https://raw.githubusercontent.com/deprecations/deprecations-rss/main/docs/v1/deprecations.json"];
export interface Retirement { provider: string; model_id: string; shutdown_date: string | null; deprecation_date?: string | null; replacement_models: string[] | null; url: string; last_observed?: string; scraped_at?: string }
const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) && !Number.isNaN(Date.parse(x));

export async function retirements(f: Fetch = fetch): Promise<Result<Retirement[]>> {
  let error = "";
  for (const url of FEEDS) {
    const r = await getJson<unknown>(url, {}, f);
    if (r.ok && Array.isArray(r.value) && r.value.length > 20) return { ok: true, value: r.value.filter((x): x is Retirement => typeof x?.model_id === "string" && typeof x?.provider === "string") };
    error = r.ok ? "the list was empty or in a new format" : r.error;
  }
  return { ok: false, error };
}

const LIST_SIZE = 8;
const MODEL = /^(?=\S+$)(?=.*[-.:])(?:(?=.*\d)|(?:gpt|chatgpt|codex|claude|gemini|grok|command|text|computer-use|lyria|playai|accounts\/)[-/])/;

export function checkModels(repos: Repo[], list: Retirement[]): Finding[] {
  // Names such as "dashboard" or "command" are ordinary words. A model name has a separator, and a digit or a known family.
  const byName = new Map<string, Retirement[]>();
  for (const r of list) if (MODEL.test(r.model_id) && r.model_id.length > 4) byName.set(r.model_id, [...(byName.get(r.model_id) ?? []), r]);
  const all = new Map<string, Match[]>();
  for (const repo of repos) for (const [name, m] of findNames(repo, new Set(byName.keys()))) all.set(name, [...(all.get(name) ?? []), ...m]);
  // A file that names many retired models is a list about them, not code that calls them.
  const perFile = new Map<string, Set<string>>();
  for (const [name, ms] of all) for (const m of ms) { const k = `${m.repo}/${m.file}`; perFile.set(k, (perFile.get(k) ?? new Set()).add(name)); }
  const lists = [...perFile].filter(([, names]) => names.size >= LIST_SIZE);
  const isList = new Set(lists.map(([k]) => k));
  const out: Finding[] = lists.map(([k, names]) => ({ id: `modellist:${k}`, check: "api", item: k, change: `Names ${names.size} retired or retiring models, so it looks like a list and not calls`, outcome: "notice", action: "review", checked_at: today(), confidence: "low", next: "If the project picks models from this file, check it by hand." }));
  for (const [name, ms] of all) { const rest = ms.filter((m) => !isList.has(`${m.repo}/${m.file}`)); if (rest.length) all.set(name, rest); else all.delete(name); }
  return [...out, ...[...all].map(([name, matches]) => {
    const rs = byName.get(name)!.sort((a, b) => (isDate(a.shutdown_date) ? a.shutdown_date : "9999").localeCompare(isDate(b.shutdown_date) ? b.shutdown_date : "9999"));
    const providers = [...new Map(rs.map((r) => [r.provider, r])).values()], first = rs[0], date = isDate(first.shutdown_date) ? first.shutdown_date.slice(0, 10) : undefined;
    const say = (r: Retirement) => `${quote(r.provider, 40)}: ${isDate(r.shutdown_date) ? `${daysSince(r.shutdown_date) > 0 ? "shut down" : "shuts down"} ${r.shutdown_date.slice(0, 10)}` : "no shutdown date yet"}`;
    const instead = [...new Set(rs.flatMap((r) => r.replacement_models ?? []))].map((x) => quote(x, 60)).slice(0, 4);
    const onlyTests = matches.every((m) => m.kind === "test"), far = date !== undefined && -daysSince(date) > 365;
    return {
      id: `model:${name}`, check: "api", item: `model ${name}`, change: `Being retired. ${providers.map(say).join("; ")}`, outcome: onlyTests || far ? "ignore" : "deadline", action: "replace",
      checked_at: today(), deadline: date, matches, source_url: /^https:\/\/\S+$/.test(first.url) ? first.url : undefined,
      confidence: providers.length > 1 || providers.every((r) => /azure|bedrock|vertex/i.test(r.provider)) || !matches.some((m) => m.kind === "live") ? "low" : "high",
      next: `${instead.length ? `Suggested instead: ${instead.join(", ")}. ` : ""}Confirm on the provider's page${providers.length > 1 ? " for the one you use" : ""}, because the list is collected automatically.`,
    } satisfies Finding;
  })];
}

export interface Vendor { name: string; feed: string; packages: RegExp; hosts: string[]; files?: RegExp; always?: boolean }
export const VENDORS: Vendor[] = [
  { name: "OpenAI", feed: "https://developers.openai.com/api/docs/changelog.md", packages: /^openai$|^@openai\/|^@ai-sdk\/openai$|^langchain-openai$|^@langchain\/openai$/, hosts: ["api.openai.com"] },
  { name: "Anthropic", feed: "https://platform.claude.com/docs/en/release-notes/overview.md", packages: /^anthropic$|^@anthropic-ai\/|^@ai-sdk\/anthropic$|^langchain-anthropic$|^@langchain\/anthropic$/, hosts: ["api.anthropic.com"] },
  { name: "Supabase", feed: "https://supabase.com/changelog-rss.xml", packages: /^@supabase\/|^supabase$/, hosts: [".supabase.co"], files: /(^|\/)supabase\/config\.toml$/ },
  { name: "Vercel", feed: "https://vercel.com/atom", packages: /^@vercel\/|^vercel$|^next$|^ai$/, hosts: ["api.vercel.com"], files: /(^|\/)vercel\.(json|ts)$/ },
];
const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Yours come first, so adding a vendor by the same name replaces the built-in one. */
export function vendorList(own: CustomVendor[]): Vendor[] {
  const mine = own.map((v): Vendor => ({ name: v.name, feed: v.feed, hosts: v.hosts, always: !v.packages.length && !v.hosts.length, packages: v.packages.length ? new RegExp(`^(?:${v.packages.map((p) => (p.endsWith("*") ? `${escape(p.slice(0, -1))}.*` : escape(p))).join("|")})$`) : /^$/ }));
  return [...mine, ...VENDORS.filter((v) => !mine.some((m) => m.name.toLowerCase() === v.name.toLowerCase()))];
}

const BREAKS = /\b((?:can|may|will|could) break|update your (?:integration|code)|can no longer|deprecat\w*|breaking changes?|sunset\w*|end[- ]of[- ]life|end of support|retir(?:e|es|ed|ing|ement)|will be removed|(?:has|have) been removed|no longer (?:supported?s?|accepts?|returns?|available|works?)|now (?:returns? an? (?:\d+ )?error|requires?|rejects?)|action required|discontinu\w*|shut(?:ting)? down|removal of|migrate (?:from|before|by|to))\b/i;
/** Work inside the vendor's own project, as generated changelogs label it. */
const INTERNAL = /^(?:internal|ci|docs?|chores?|tests?|build|examples?|deps|refactor)(?:\([^)]*\))?:/i;
const STRONG = /\b(breaking change|action required|will be removed|end of support|deprecated)\b/i;

export interface Entry { title: string; link: string; date?: string; body: string; names: string[]; short: boolean }
const plain = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&#x3C;/gi, "<").replace(/&amp;/g, "&");
const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").replace(/\s+/g, " ").trim();

const COMMON = new Set(["package.json", "next.config.js", "next.config.ts", "node.js", "next.js", "vercel.json", "config.toml", "tsconfig.json", "content-type", "read-only", "status_code", "end_user", "created_at", "updated_at", "user_id", "use-client", "anthropic-version", "anthropic-beta", "e.g", "i.e"]);
/** API names in an entry: endpoints, and marked-up fields, headers and options. Plain words are too common to search for. */
export function apiNames(raw: string): string[] {
  const marked = [...raw.matchAll(/`([^`\n]{4,80})`/g), ...raw.matchAll(/<code[^>]*>([^<]{4,80})<\/code>/g)].map((m) => m[1]);
  const paths = [...raw.matchAll(/(?<![\w.])\/?(v\d+(?:alpha|beta)?\d*\/[a-z][\w/-]+)/g)].map((m) => m[1]);
  const clean = marked.map((x) => plain(x).trim().replace(/^(?:GET|POST|PUT|PATCH|DELETE)\s+/, "").replace(/^\/+|\/+$|\(\)$|[:=].*$/g, "").replace(/^["']|["']$/g, ""));
  return [...new Set([...clean, ...paths])].filter((x) => x.length >= 4 && /^[A-Za-z@][\w./@-]*$/.test(x) && (/[_/-]|\w\.\w/.test(x) || /[a-z][A-Z]/.test(x)) && !COMMON.has(x.toLowerCase()));
}

export function parseFeed(xml: string): Entry[] | null {
  if (!/<(rss|feed)[\s>]/i.test(xml.slice(0, 2000))) return null;
  return [...xml.matchAll(/<(item|entry)[\s>]([\s\S]*?)<\/\1>/g)].map(([, , x]) => {
    const tag = (...names: string[]) => { for (const n of names) { const m = x.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`)); if (m) return plain(m[1]); } return ""; };
    const when = Date.parse(tag("pubDate", "published", "updated")), raw = tag("content:encoded", "content", "description", "summary"), title = strip(tag("title"));
    return { title, link: x.match(/<link[^>]*\shref="([^"]+)"/)?.[1] ?? strip(tag("link")), date: Number.isNaN(when) ? undefined : new Date(when).toISOString(), body: strip(raw), names: apiNames(`${tag("title")}\n${raw}`), short: false };
  });
}

/** The line that starts an entry when one date has several, as in "Update · API: v1/responses". */
const LABEL = /^(?:Feature|Update|Fix|Announcement|Deprecat\w+)(?:\s*·.*)?\s*$/;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** A Markdown changelog with dated headings: "December 22, 2026", "December, 2026" then "Dec 21", or "1.2.0 (2026-12-01)". */
export function parseMarkdown(md: string, page: string): Entry[] | null {
  if (/^\s*<(!doctype|html)/i.test(md)) return null;
  const out: Entry[] = [], link = /^https:\/\/(developers\.openai|platform\.claude)\.com\//.test(page) ? page.replace(/\.md$/, "") : page;
  let year: number | undefined, date: string | undefined, block: string[] = [], code = false;
  const flush = () => {
    if (date) {
      const items: string[] = [];
      const bullets = block.some((l) => /^[*-]\s/.test(l)) && !block.some((l) => l.trim() && !/^([*-]\s|\s|<\/?\w)/.test(l));
      if (bullets) for (const l of block) { if (/^[*-]\s/.test(l)) items.push(l.slice(2)); else if (items.length) items[items.length - 1] += `\n${l}`; }
      else for (const l of block) { if (!items.length || LABEL.test(l)) items.push(l); else items[items.length - 1] += `\n${l}`; }
      for (const raw of items) { const lines = raw.trim().split("\n"), body = strip(raw), text = strip((LABEL.test(lines[0]) ? lines.slice(1) : lines).join("\n")); if (body) out.push({ title: (text || body).match(/^.{20,}?[.!?](?=\s|$)/)?.[0] ?? (text || body), link, date, body, names: apiNames(raw), short: true }); }
    }
    block = [];
  };
  for (const line of md.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) code = !code;
    const h = !code && line.match(/^(#{1,5})\s+(.*)$/);
    if (!h) { block.push(line); continue; }
    const t = strip(h[2]), iso = t.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/), full = t.match(/\b([A-Z][a-z]{2})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,? (20\d\d)\b/), month = t.match(/^([A-Z][a-z]{2})[a-z]*,? (20\d\d)$/), day = t.match(/^([A-Z][a-z]{2})[a-z]*\.? (\d{1,2})$/);
    const make = (y: number, m: string, d: string) => { const n = MONTHS.indexOf(m.toLowerCase()); return n < 0 ? undefined : new Date(Date.UTC(y, n, Number(d))).toISOString(); };
    if (!iso && !full && !month && !day && h[1].length > 3 && date) { block.push(t); continue; }
    flush();
    if (iso) date = new Date(`${iso[0]}T00:00:00Z`).toISOString();
    else if (full) date = make(Number(full[3]), full[1], full[2]);
    else if (month) { year = Number(month[2]); date = undefined; }
    else if (day && year) date = make(year, day[1], day[2]);
    else if (h[1].length <= 2) date = undefined;
  }
  flush();
  return out.length ? out : null;
}

export const readChangelog = (body: string, page: string) => parseFeed(body) ?? parseMarkdown(body, page);
export const usesVendor = (r: Repo, v: Vendor) => Boolean(v.always) || [...r.names].some((n) => v.packages.test(n)) || Boolean(v.files && r.files.some((f) => v.files!.test(f))) || mentions(r, v.hosts);

export async function checkVendors(repos: Repo[], own: CustomVendor[] = [], f: Fetch = fetch): Promise<{ findings: Finding[]; checked: string[] }> {
  const out: Finding[] = [], checked: string[] = [];
  await Promise.all(vendorList(own).map(async (v) => {
    const users = repos.filter((r) => usesVendor(r, v));
    if (!users.length) return;
    const item = `${v.name} changelog`, r = await getText(v.feed, f), entries = r.ok ? readChangelog(r.value, v.feed) : null;
    if (!entries?.length) return void out.push({ id: `unknown:vendor:${v.name}`, check: "api", item, change: `Not checked: ${r.ok ? "its format can't be read" : r.error}`, outcome: "unknown", action: "review", checked_at: today(), source_url: v.feed });
    checked.push(v.name);
    // In a long post only strong wording counts; a one-line entry is read in full.
    const hits = entries.filter((e) => e.date && daysSince(e.date) <= 90 && !INTERNAL.test(e.title) && (BREAKS.test(e.title) || (e.short ? BREAKS.test(e.body) : STRONG.test(e.body.slice(0, 1500)))));
    // Quote the sentence that was picked, not just the first one.
    for (const e of hits) if (e.short && !BREAKS.test(e.title)) { const part = e.body.split(/(?<=[.!?])\s+(?=[A-Z])/).find((x) => BREAKS.test(x)); if (part) e.title = `${quote(e.title, 110)} … ${part}`; }
    const wanted = new Set(hits.flatMap((e) => e.names)), found = new Map<string, Match[]>();
    if (wanted.size) for (const repo of users) for (const [n, m] of findApi(repo, wanted)) found.set(n, [...(found.get(n) ?? []), ...m]);
    const base = { check: "api" as const, item, action: "review" as const, checked_at: today(), confidence: "low" as const, scopes: users.map((x) => x.name) }, rest: Entry[] = [];
    for (const e of hits) {
      const names = e.names.filter((n) => found.get(n)?.some((m) => m.kind !== "test")), matches = [...new Map(names.flatMap((n) => found.get(n)!).map((m) => [`${m.repo}/${m.file}:${m.line}`, m])).values()];
      if (!matches.length) { rest.push(e); continue; }
      out.push({
        ...base, id: `vendor:${v.name}:${sha(e.short ? e.body : e.link || e.title).slice(0, 12)}`, change: `“${quote(e.title, 220)}”`, outcome: "affects", released_at: e.date?.slice(0, 10), matches,
        source_url: /^https:\/\/[^\s<>"')]+$/.test(e.link) ? e.link : v.feed, next: `Your code uses ${names.slice(0, 5).map((n) => quote(n, 60)).join(", ")}, which this entry names. Read it to see whether your use is affected.`,
      });
    }
    // One item for the rest. Its id changes when an entry is added, so hiding it doesn't hide later ones.
    if (rest.length) out.push({
      ...base, id: `vendor:${v.name}:rest:${sha(rest.map((e) => e.link + e.title).sort().join("\n")).slice(0, 12)}`, outcome: "notice", source_url: (rest.length === 1 || rest[0].short) && /^https:\/\/[^\s<>"')]+$/.test(rest[0].link) ? rest[0].link : v.feed,
      change: `${rest.length} recent ${rest.length > 1 ? "entries mention" : "entry mentions"} something removed, retired or deprecated, with no match found in your code`,
      entries: rest.sort((a, b) => b.date!.localeCompare(a.date!)).map((e) => `${e.date!.slice(0, 10)}: ${quote(e.title, 160)}`), next: "Picked by wording. A missing match is not proof that your code is unaffected.",
    });
  }));
  return { findings: out, checked: checked.sort() };
}
