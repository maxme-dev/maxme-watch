// Check 3: packages in your projects. Known vulnerabilities, deprecated packages and major versions behind.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { advisories, npmInfo, pypiInfo, type Fetch, type Locked } from "./net.js";
import type { Dep, Repo } from "./repos.js";
import { isPrivate, type Config } from "./state.js";
import { exploited } from "./score.js";
import { pickVersions } from "./tooling.js";
import type { Finding } from "./types.js";
import { mapLimit, quote, today } from "./util.js";
import { compare, isMajor, isStable } from "./versions.js";

/** Scopes that .npmrc sends to another registry are private, so their names stay here. */
export function privateScopes(repos: string[]): { patterns: string[]; everything: boolean } {
  const patterns: string[] = [];
  let everything = false;
  for (const f of [join(homedir(), ".npmrc"), ...repos.map((r) => join(r, ".npmrc"))]) {
    let body = "";
    try { body = readFileSync(f, "utf8"); } catch { continue; }
    for (const m of body.matchAll(/^\s*(?:(@[\w.-]+):)?registry\s*=\s*["']?(\S+)/gm)) if (!/^https:\/\/registry\.npmjs\.org/.test(m[2])) { if (m[1]) patterns.push(`${m[1]}/*`); else everything = true; }
  }
  return { patterns, everything };
}

/** The smallest fixed version above the installed one. */
export const pickFix = (installed: string, fixes: string[]) => fixes.filter((x) => isStable(x) && (compare(x, installed) ?? -1) > 0).sort((a, b) => compare(a, b) ?? 0)[0] as string | undefined;

const RANK = ["MALICIOUS", "CRITICAL", "HIGH", "MODERATE", "MEDIUM", "UNRATED", "LOW"];

export async function checkPackages(repos: Repo[], cfg: Config, f: Fetch = fetch): Promise<{ findings: Finding[]; notes: string[] }> {
  const out: Finding[] = [], notes: string[] = [];
  const own = privateScopes(repos.flatMap((r) => [r.path, ...(r.parts ?? []).flatMap((p) => [join(r.path, p.at), ...(p.dir ? [p.dir] : [])])])), patterns = [...cfg.private, ...own.patterns];
  const open = (p: Locked) => !isPrivate(p.name, patterns) && !(p.ecosystem === "npm" && own.everything);
  const users = new Map<string, { p: Locked; repos: Set<string>; direct?: Dep; samples: Set<string>; needed?: boolean }>();
  let hidden = 0;
  for (const r of repos) for (const p of [...r.direct, ...r.locked]) {
    if (!open(p)) { hidden++; continue; }
    const k = `${p.ecosystem}:${p.name}@${p.version}`, u = users.get(k) ?? { p: { ecosystem: p.ecosystem, name: p.name, version: p.version }, repos: new Set(), samples: new Set() };
    (p.sample ? u.samples : u.repos).add(r.name);
    if ("file" in p && !p.sample) u.direct ??= p as Dep;
    if (!p.sample && !("file" in p) && !p.devOnly) u.needed = true;
    users.set(k, u);
  }
  if (hidden) notes.push(`${hidden} package entries were not looked up, because they are private or use another registry.`);
  const flagged = new Set<string>(), samples = new Map<string, string[]>();

  if (users.size) {
    const r = await advisories([...users.values()].map((u) => u.p), pickFix, f);
    if (!r.ok) out.push({ id: "unknown:osv", check: "package", item: "known vulnerabilities", change: `Not checked: osv.dev: ${r.error}`, outcome: "unknown", action: "review", checked_at: today(), source_url: "https://osv.dev" });
    else {
      if (r.value.incomplete) out.push({ id: "unknown:osv-part", check: "package", item: "known vulnerabilities", change: `Partly checked: ${r.value.incomplete}`, outcome: "unknown", action: "review", checked_at: today(), source_url: "https://osv.dev" });
      const kev = r.value.found.size ? await exploited(f) : null;
      if (kev && !kev.ok) out.push({ id: "unknown:kev", check: "package", item: "problems attackers already use", change: `Not checked: ${kev.error}. The scores of vulnerable packages can be too low`, outcome: "unknown", action: "review", checked_at: today(), source_url: "https://github.com/cisagov/kev-data" });
      for (const [k, list] of r.value.found) {
        const u = users.get(k)!, worst = list.sort((a, b) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity))[0], bad = worst.severity === "MALICIOUS";
        const fixed = list.every((a) => a.fixed) ? list.map((a) => a.fixed!).sort((a, b) => compare(b, a) ?? 0)[0] : undefined;
        flagged.add(k);
        // Practice material isn't installed or run, so old packages in it are no danger. A malicious one still is, if anyone tries it.
        if (!u.repos.size && !bad) { for (const r of u.samples) samples.set(r, [...(samples.get(r) ?? []), `${u.p.name} ${u.p.version}`]); continue; }
        const used = kev?.ok ? list.some((a) => [a.id, ...a.aliases].some((x) => kev.value.has(x))) : false;
        out.push({
          advisory: { severity: worst.severity, listed: Boolean(u.direct), ...(u.needed ? {} : { dev: true }), ...(used ? { exploited: true } : {}) },
          id: `security:${k}`, check: "package", item: `${u.p.name} ${u.p.version}`, outcome: "security", action: bad ? "remove" : fixed ? "update" : "review", checked_at: today(), confidence: u.direct && !u.direct.exact ? "low" : "high",
          change: `${worst.severity.toLowerCase()}: ${quote(worst.summary, 140) || worst.id}${list.length > 1 ? `, and ${list.length - 1} more` : ""}`, installed: u.p.version, available: fixed, scopes: [...new Set([...u.repos, ...u.samples])], source_url: `https://osv.dev/vulnerability/${encodeURIComponent(worst.id)}`,
          next: `${u.direct ? `Listed in ${u.direct.file}.` : "Brought in by another package."} ${bad ? "Remove it now, and treat keys on that machine as exposed." : fixed ? `Fixed in ${fixed}. Security fixes skip the waiting period, but still need your approval.` : "No single version fixes everything reported."}`,
        });
      }
    }
  }

  const direct = [...users.entries()].filter(([, u]) => u.direct), names = [...new Map(direct.map(([, u]) => [`${u.p.ecosystem}:${u.p.name}`, u.p])).values()];
  const infos = new Map(await mapLimit(names, 6, async (p) => [`${p.ecosystem}:${p.name}`, await (p.ecosystem === "npm" ? npmInfo(p.name, f) : pypiInfo(p.name, f))] as const));
  let small = 0;
  const majors = new Map<string, string[]>();
  const failed: string[] = [];
  for (const p of names) if (!infos.get(`${p.ecosystem}:${p.name}`)!.ok) failed.push(p.name);
  if (failed.length) out.push({ id: "unknown:packages", check: "package", item: `${failed.length} packages`, change: `Not checked for updates: ${failed.slice(0, 8).map((x) => quote(x, 50)).join(", ")}${failed.length > 8 ? ` and ${failed.length - 8} more` : ""}`, outcome: "unknown", action: "review", checked_at: today(), next: "If they are private, add them with: watch private <name>" });
  for (const [k, u] of direct) {
    const info = infos.get(`${u.p.ecosystem}:${u.p.name}`)!;
    if (!info.ok) continue;
    const base = { check: "package" as const, item: `${u.p.name} ${u.p.version}`, checked_at: today(), installed: u.p.version, scopes: [...u.repos], source_url: info.value.url };
    const mine = info.value.versions.find((v) => v.version === u.p.version), { latest, settled } = pickVersions(info.value, cfg.waitDays);
    if (mine?.deprecated) { out.push({ ...base, id: `deprecated:${k}`, change: `Deprecated: ${quote(mine.deprecated, 160)}`, outcome: "broken", action: "replace", available: settled }); continue; }
    if (flagged.has(k) || !latest || (compare(u.p.version, latest) ?? 0) >= 0) continue;
    if (!settled || !isMajor(u.p.version, settled)) { small++; continue; }
    for (const r of u.repos) majors.set(r, [...(majors.get(r) ?? []), `${u.p.name} ${u.p.version} → ${settled}`]);
  }
  for (const [r, list] of samples) out.push({ id: `samples:${r}`, check: "package", item: `sample files in ${r}`, change: `${list.length} package${list.length > 1 ? "s" : ""} with known vulnerabilities, listed only in sample files`, outcome: "notice", action: "review", checked_at: today(), packages: [...list].sort(), next: "These files are examples in an agent skill, or test fixtures. Your project doesn't install them, so nothing needs updating unless you use them for real." });
  // One finding per project: a long list of major versions is a plan to make, not a set of alarms.
  for (const [r, list] of majors) out.push({ id: `major:${r}`, check: "package", item: r, change: `${list.length} direct package${list.length > 1 ? "s are" : " is"} a major version behind`, outcome: "update", action: "review", checked_at: today(), available: [...list].sort().join(", "), packages: [...list].sort(), next: "Read the breaking changes before you plan any of these." });
  if (small) notes.push(`${small} direct packages have smaller updates, left out to keep this short.`);
  return { findings: out, notes };
}
