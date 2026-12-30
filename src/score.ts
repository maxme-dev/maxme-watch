// How soon to look at a finding, from 0 to 100, with the reasons. It is not proof that something can be attacked.
import { getJson, type Fetch, type Result } from "./net.js";
import type { Finding, Rating } from "./types.js";
import { daysSince, isObject } from "./util.js";

export type Band = "now" | "week" | "later" | "low";
export const BANDS: { band: Band; from: number; title: string; when: string }[] = [
  { band: "now", from: 80, title: "Critical", when: "Look now" }, { band: "week", from: 60, title: "High", when: "Look this week" }, { band: "later", from: 30, title: "Medium", when: "With the next update" }, { band: "low", from: 0, title: "Low", when: "When you have time" },
];
export const bandOf = (score: number) => BANDS.find((b) => score >= b.from)!;

export interface Context {
  /** Websites you added, by host. */
  sites: string[];
  /** Whether a project's code is public, by folder. Missing when that isn't known. */
  open: Map<string, boolean>;
}

/** Whether a project's folder is named like a website you added: acme.com or acme, for acme.com. */
export const runsSite = (project: string, sites: string[]) => { const p = project.toLowerCase(); return sites.some((s) => { const host = s.toLowerCase().replace(/^www\./, ""); return p === host || (p.length > 3 && p === host.split(".")[0]); }); };

const SEVERITY: Record<string, number> = { CRITICAL: 70, HIGH: 50, MODERATE: 30, MEDIUM: 30, LOW: 10 };

function rateAdvisory(f: Finding, ctx: Context): Rating {
  const a = f.advisory!;
  if (a.severity === "MALICIOUS") return { score: 100, why: ["the package itself is reported as malicious"] };
  const known = SEVERITY[a.severity], why = [known === undefined ? "no published severity" : `published as ${a.severity.toLowerCase()}`], site = f.scopes?.find((s) => runsSite(s, ctx.sites));
  let score = known ?? 50;
  const add = (n: number, reason: string) => { score += n; why.push(reason); };
  if (a.listed) add(10, "your project lists it itself"); else add(-10, "brought in by another package");
  if (site) add(10, `${site} runs a website you watch`);
  if (a.dev) add(-30, "used only for development");
  if (a.exploited) { score = Math.max(score, 90); why.push("attackers already use this problem"); }
  return { score: Math.min(100, Math.max(0, score)), why };
}

/** Findings that aren't about a vulnerable package start from a fixed value. The first match counts. */
const FIXED: [RegExp, number, string][] = [
  [/^keys:/, 95, "every visitor of the website can read the key"],
  [/^files:/, 95, "anyone can download it"],
  [/^scripts:/, 80, "new code runs for visitors of the website"],
  [/^login:/, 70, "a login that may be easy to fake"],
  [/^database:.*:(?:off|write|firebase)$/, 75, "strangers may be able to change data"],
  [/^database:.*:new$/, 35, "the table is probably closed, but nothing else protects it"],
  [/^database:/, 70, "strangers may be able to read private details"],
  [/^front:/, 80, "every visitor of the website may be able to read a secret"],
  [/^env:.*:shared$/, 60, "keys that everyone with the code has"],
  [/^env:/, 50, "the next commit could take keys along"],
  [/^cross:.*:open$/, 60, "other websites can use a visitor's sign-in"],
  [/^cross:/, 20, "browsers refuse this, so nobody gets in"],
  [/^html:/, 40, "a stranger's text might run as code"],
  [/^record:/, 50, "someone signed in might open the records of others"],
  [/^workflow:.*:unpinned$/, 30, "an outside action can change without you"],
  [/^workflow:.*-maybe$/, 40, "a stranger might get near your keys"],
  [/^workflow:/, 70, "a stranger could run something next to your keys"],
  [/^left:settings$/, 20, "many tools are set up this way"],
  [/^left:/, 60, "a possible key in plain text on this computer"],
  [/^route:/, 50, "no sign that the caller is checked"],
  [/^keys-test:/, 30, "a test key, but a live one could end up in the same place"],
  [/^keys-open:/, 30, "fine in public only if the key is limited"],
  [/^site:/, 40, "missing browser protections"],
  [/^waiting:packages$/, 30, "a stolen package could be installed in its first hours"],
  [/^major:/, 20, "older major versions stop getting fixes at some point"],
  [/^modellist:/, 10, "a list of models, not calls"],
  [/^vendor:.*:rest:/, 10, "no match found in your code"],
  [/^vendor:/, 50, "it names something found in your code"],
  [/^(?:scripts-start|samples):|^waiting:exceptions$/, 10, "nothing to fix, only to know"],
];

function rateDeadline(f: Finding): Rating {
  if (!f.deadline) return { score: 40, why: ["it has a deadline"] };
  const left = -daysSince(f.deadline);
  return left < 0 ? { score: 60, why: ["the date has passed"] } : left <= 30 ? { score: 50, why: ["less than a month left"] } : left <= 90 ? { score: 40, why: ["less than three months left"] } : { score: 20, why: ["more than three months left"] };
}

/** Undefined for what gets no score: anything that couldn't be checked, and changes to your Claude setup, which wait for your approval. */
export function rate(f: Finding, ctx: Context): Rating | undefined {
  if (["unknown", "changed", "wait", "ignore"].includes(f.outcome) || f.id.startsWith("startup-start:") || f.id.startsWith("update:plugin:")) return undefined;
  if (f.advisory) return rateAdvisory(f, ctx);
  if (f.id.startsWith("secret:")) {
    if (f.outcome === "notice") return { score: 30, why: ["a test key, or one that is often public"] };
    const open = [...ctx.open].find(([path]) => f.id.startsWith(`secret:${path}:`))?.[1];
    return open === undefined ? { score: 75, why: ["a key in code", "Watch can't tell whether the project is public"] } : open ? { score: 90, why: ["a key in code", "the project is public"] } : { score: 60, why: ["a key in code", "the project is private"] };
  }
  const fixed = FIXED.find(([id]) => id.test(f.id));
  if (fixed) return { score: fixed[1], why: [fixed[2]] };
  if (f.check === "cloud") return f.outcome === "security" ? { score: 80, why: ["your cloud provider calls it critical"] } : { score: 30, why: ["a setting your cloud provider points out"] };
  if (f.outcome === "deadline") return rateDeadline(f);
  switch (f.outcome) {
    case "security": return { score: 60, why: ["a security finding"] };
    case "affects": return { score: 50, why: ["it may affect your code"] };
    case "broken": return { score: 30, why: ["broken, or no longer looked after"] };
    case "update": return { score: 10, why: ["a newer version, with no known problem in yours"] };
    default: return { score: 20, why: ["worth knowing"] };
  }
}

const KEV = "https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json";
/** Problems that attackers already use, by CVE number, from the US government's public list. The whole list is downloaded, so nothing about you is sent. */
export async function exploited(f: Fetch = fetch): Promise<Result<Set<string>>> {
  const r = await getJson<{ vulnerabilities?: unknown }>(KEV, {}, f);
  if (!r.ok) return r;
  const ids = Array.isArray(r.value?.vulnerabilities) ? r.value.vulnerabilities.flatMap((v) => (isObject(v) && typeof v.cveID === "string" ? [v.cveID] : [])) : [];
  return ids.length ? { ok: true, value: new Set(ids) } : { ok: false, error: "the list was empty or could not be read" };
}

/** Whether anyone can open a GitHub project. Asked without a sign-in, and only for a project with a key in its code. */
export async function isOpen(url: string | undefined, f: Fetch = fetch): Promise<boolean | undefined> {
  const repo = url?.match(/^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
  if (!repo) return undefined;
  const r = await getJson<{ private?: boolean }>(`https://api.github.com/repos/${repo}`, {}, f);
  return r.ok ? r.value.private === false : r.missing ? false : undefined;
}
