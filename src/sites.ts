// Check 5: protections your websites ask browsers for. Only sites you add. It opens the home page once, like a visitor who isn't signed in.
import type { Fetch } from "./net.js";
import type { Finding } from "./types.js";
import { mapLimit, today } from "./util.js";

/** A public https address, without its path. Nothing on your own network. */
export function siteAddress(text: string): string | null {
  let u: URL;
  try { u = new URL(/^[a-z]+:/i.test(text) ? text : `https://${text}`); } catch { return null; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password || u.port || !h.includes(".") || /^[\d.]+$|^\[|\.(?:local|localhost|internal|lan|home|test|arpa)$/.test(h)) return null;
  return `https://${h}`;
}

/** What is missing, in words. */
export function missing(h: Headers, html: string): string[] {
  const out: string[] = [], csp = h.get("content-security-policy") ?? "", age = Number(h.get("strict-transport-security")?.match(/max-age\s*=\s*"?(\d+)/i)?.[1] ?? 0);
  const inPage = /<meta[^>]+http-equiv\s*=\s*["']?content-security-policy/i.test(html);
  if (!age) out.push("Strict-Transport-Security (HSTS): browsers aren't told to always use the secure address");
  else if (age < 15552000) out.push("Strict-Transport-Security (HSTS) is set for less than 180 days");
  if (!csp && !inPage) out.push(`Content-Security-Policy (CSP): ${h.get("content-security-policy-report-only") ? "it only reports, so nothing is blocked" : "nothing limits which scripts may run if someone injects one"}`);
  if (!/frame-ancestors/i.test(csp) && !/^\s*(?:deny|sameorigin)/i.test(h.get("x-frame-options") ?? "")) out.push("X-Frame-Options, or frame-ancestors in the CSP: another site can show yours inside its own page");
  if (!/nosniff/i.test(h.get("x-content-type-options") ?? "")) out.push("X-Content-Type-Options: browsers may guess a file's type");
  return out;
}

/** A website's home page, as a visitor gets it. */
export interface Home { host: string; url: string; html: string; whole: boolean }
const LIMIT = 3 * 1024 * 1024;
export async function readText(r: Response): Promise<{ text: string; whole: boolean }> {
  if (!r.body) return { text: "", whole: true };
  const reader = r.body.getReader(), dec = new TextDecoder();
  let text = "";
  try { while (text.length < LIMIT) { const { done, value } = await reader.read(); if (done) return { text: text + dec.decode(), whole: true }; text += dec.decode(value, { stream: true }); } } finally { reader.cancel().catch(() => {}); }
  return { text, whole: false };
}

export async function checkSites(sites: string[], f: Fetch = fetch, more: (home: Home) => Promise<Finding[]> = async () => []): Promise<Finding[]> {
  return (await mapLimit(sites, 4, async (site): Promise<Finding[]> => {
    const host = site.replace("https://", ""), base = { check: "site" as const, item: `website ${host}`, checked_at: today(), action: "review" as const };
    const fail = (why: string): Finding[] => [{ ...base, id: `unknown:site:${host}`, change: `Not checked: ${why}`, outcome: "unknown" }];
    try {
      let url = `${site}/`, r: Response | undefined;
      for (let hop = 0; hop < 6; hop++) {
        r = await f(url, { redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "user-agent": "maxme-watch", accept: "text/html" } });
        const to = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
        if (!to) break;
        await r.body?.cancel();
        const next = new URL(to, url);
        if (!siteAddress(next.origin)) return fail("it sends visitors to an address Watch won't open");
        url = next.href; r = undefined;
      }
      if (!r) return fail("it redirects too many times");
      if (!r.ok) { await r.body?.cancel(); return fail(`it answered with HTTP ${r.status}, and an error page can have other headers`); }
      const { text, whole } = await readText(r), list = missing(r.headers, text), at = new URL(url).hostname, rest = await more({ host, url, html: text, whole });
      if (!list.length) return rest;
      return [...rest, { ...base, id: `site:${host}`, outcome: "notice", change: `${list.length} browser protection${list.length > 1 ? "s are" : " is"} missing${at === host ? "" : ` on ${at}, where it sends visitors`}`, entries: list, source_url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers",
        next: "These limit the damage of another mistake; a missing one is not a break-in by itself. Set them where the site is hosted. Try a CSP in report-only mode first, because a strict one can stop parts of the site from working." }];
    } catch (e) { return fail((e as Error).name === "TimeoutError" ? "timed out" : "could not connect"); }
  })).flat();
}
