// Check 2: retired AI models, and breaking-change notices from vendors your projects use.
import { getJson, getText, type Fetch, type Result } from "./net.js";
import { findNames, type Repo } from "./repos.js";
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

export function checkModels(repos: Repo[], list: Retirement[]): Finding[] {
  // Names such as "dashboard" are ordinary words; a model name has a digit and a separator.
  const byName = new Map<string, Retirement[]>();
  for (const r of list) if (/\d/.test(r.model_id) && /[-.:]/.test(r.model_id) && r.model_id.length > 4) byName.set(r.model_id, [...(byName.get(r.model_id) ?? []), r]);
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

export interface Vendor { name: string; feed: string; uses: RegExp; files?: RegExp }
export const VENDORS: Vendor[] = [
  { name: "Supabase", feed: "https://supabase.com/changelog-rss.xml", uses: /^@supabase\/|^supabase$/, files: /(^|\/)supabase\/config\.toml$/ },
  { name: "Vercel", feed: "https://vercel.com/atom", uses: /^@vercel\/|^vercel$|^next$|^ai$/, files: /(^|\/)vercel\.(json|ts)$/ },
];
const BREAKS = /\b(deprecat\w*|breaking changes?|sunset\w*|end[- ]of[- ]life|end of support|retir(?:e|es|ed|ing|ement)|will be removed|no longer (?:supported|available|work)|action required|discontinu\w*|shut(?:ting)? down|removal of|migrate (?:from|before|by))\b/i;

export function parseFeed(xml: string): { title: string; link: string; date?: string; body: string }[] | null {
  if (!/<(rss|feed)[\s>]/i.test(xml)) return null;
  const plain = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return [...xml.matchAll(/<(item|entry)[\s>]([\s\S]*?)<\/\1>/g)].map(([, , x]) => {
    const tag = (...names: string[]) => { for (const n of names) { const m = x.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`)); if (m) return plain(m[1]); } return ""; };
    const when = Date.parse(tag("pubDate", "published", "updated"));
    return { title: tag("title"), link: x.match(/<link[^>]*\shref="([^"]+)"/)?.[1] ?? tag("link"), date: Number.isNaN(when) ? undefined : new Date(when).toISOString(), body: tag("content:encoded", "content", "description", "summary") };
  });
}

export const usesVendor = (r: Repo, v: Vendor) => [...r.names].some((n) => v.uses.test(n)) || Boolean(v.files && r.files.some((f) => v.files!.test(f)));

export async function checkVendors(repos: Repo[], f: Fetch = fetch): Promise<Finding[]> {
  const out: Finding[] = [];
  await Promise.all(VENDORS.map(async (v) => {
    const users = repos.filter((r) => usesVendor(r, v)).map((r) => r.name);
    if (!users.length) return;
    const r = await getText(v.feed, f), entries = r.ok ? parseFeed(r.value) : null;
    if (!entries?.length) return void out.push({ id: `unknown:vendor:${v.name}`, check: "api", item: `${v.name} changelog`, change: `Not checked: ${r.ok ? "its format has changed" : r.error}`, outcome: "unknown", action: "review", checked_at: today(), source_url: v.feed });
    for (const e of entries) {
      const age = e.date ? daysSince(e.date) : Infinity;
      if (age > 90 || !(BREAKS.test(e.title) || /\b(breaking change|action required|will be removed|end of support)\b/i.test(e.body.slice(0, 1500)))) continue;
      out.push({ id: `vendor:${v.name}:${sha(e.link || e.title).slice(0, 12)}`, check: "api", item: `${v.name} changelog`, change: `“${quote(e.title, 160)}”`, outcome: "notice", action: "review", checked_at: today(), released_at: e.date?.slice(0, 10), confidence: "low", source_url: /^https:\/\/[^\s<>"')]+$/.test(e.link) ? e.link : v.feed, scopes: users, next: "Picked by its wording, not matched to your code. Read it to see whether it applies." });
    }
  }));
  return out;
}
