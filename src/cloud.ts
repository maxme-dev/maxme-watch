// Check 6: settings of your cloud accounts. Off until you add one. It asks the vendor's own command-line tool, signed in as you, and only to read. Watch never sees the key.
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import type { Cloud } from "./state.js";
import type { Finding } from "./types.js";
import { isObject, mapLimit, quote, today } from "./util.js";

export type Ask = (cmd: string, args: string[]) => Promise<{ found: boolean; out: string; err: string }>;
// From the home folder, so a project's own .env can't point the tool at another account.
const ask: Ask = (cmd, args) => new Promise((done) => execFile(cmd, args, { cwd: homedir(), timeout: 90000, maxBuffer: 32 << 20, encoding: "utf8", windowsHide: true, env: { ...process.env, DO_NOT_TRACK: "1", SUPABASE_TELEMETRY_DISABLED: "1", VERCEL_TELEMETRY_DISABLED: "1", NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1", CI: "1" } },
  (e, out, err) => done({ found: (e as NodeJS.ErrnoException | null)?.code !== "ENOENT", out, err })));

export const CLOUDS = ["supabase", "vercel"] as const;
const ID = { supabase: /^[a-z]{20}$/, vercel: /^[a-z0-9][\w-]{0,99}$/i };
const LOGIN = { supabase: "supabase login", vercel: "vercel login" };
export const isCloud = (kind: unknown, id: unknown): boolean => (kind === "supabase" || kind === "vercel") && typeof id === "string" && ID[kind].test(id);
export const cloudName = (c: Cloud) => `${c.kind === "supabase" ? "Supabase project" : "Vercel team"} ${quote(c.name, 60)}`;

type Json = Record<string, unknown>;
type Answer = { ok: true; value: Json } | { ok: false; error: string };
const list = (x: unknown) => (Array.isArray(x) ? x.filter(isObject) : []);
const str = (x: unknown) => (typeof x === "string" ? x : "");

async function read(kind: Cloud["kind"], args: string[], exec: Ask): Promise<Answer> {
  const r = await exec(kind, args);
  if (!r.found) return { ok: false, error: `the ${kind} command-line tool isn't installed` };
  let value: unknown;
  try { value = JSON.parse(r.out); } catch { value = undefined; }
  const no = `${r.out}\n${r.err}`;
  if (isObject(value) && value._tag !== "Error" && value.status !== "error") return { ok: true, value };
  if (/not.?logged.?in|login_required|access token not provided|unauthori[sz]ed|\b401\b/i.test(no)) return { ok: false, error: `the ${kind} tool isn't signed in. Run ${LOGIN[kind]} in your own terminal` };
  if (/not_authorized|forbidden|\b403\b/i.test(no)) return { ok: false, error: `your ${kind} sign-in may not read this` };
  if (/unknown (?:sub)?command|unrecogni[sz]ed|unknown flag|unknown option/i.test(no)) return { ok: false, error: `this version of the ${kind} tool can't do it. Update it` };
  return { ok: false, error: `the ${kind} tool gave no answer Watch can read` };
}

/** Finds the project or team someone wants to add, with your sign-in. */
export async function findCloud(kind: Cloud["kind"], wanted: string, exec: Ask = ask): Promise<Cloud | string> {
  if (kind === "vercel") {
    if (!isCloud(kind, wanted)) return "Give the team's short name, as in vercel.com/<team>.";
    const r = await read(kind, VERCEL(wanted), exec);
    return r.ok ? (isObject(r.value.report) ? { kind, id: wanted, name: wanted } : "The vercel tool gave no answer Watch can read.") : `Not added: ${r.error}.`;
  }
  const r = await read(kind, ["projects", "list", "--output-format", "json"], exec);
  if (!r.ok) return `Not added: ${r.error}.`;
  const all = list(r.value.projects).map((p) => ({ kind, id: str(p.ref) || str(p.id), name: str(p.name) })).filter((c) => isCloud(kind, c.id)), hits = all.filter((c) => c.id === wanted || c.name === wanted);
  return hits.length === 1 ? hits[0] : `${hits.length ? "More than one project has that name. Use its ID" : "No such project"}. Yours: ${all.map((c) => `${quote(c.name, 60)} (${c.id})`).join(", ") || "none"}.`;
}

async function supabase(c: Cloud, exec: Ask): Promise<Finding[] | string> {
  const r = await read("supabase", ["issues", `--remote=${c.id}`, "--type", "security", "--output-format", "json"], exec);
  if (!r.ok) return r.error;
  const done = list(r.value.checks).some((x) => x.type === "security" && x.status === "complete");
  if (!Array.isArray(r.value.issues) || !done) return "Supabase could not finish its security check";
  return list(r.value.issues).map((i): Finding => {
    const entries = list(i.affected).map((a) => str(a.detail) || str(isObject(a.resource) ? a.resource.name : "")).filter(Boolean).sort(), n = Math.max(entries.length, 1), critical = i.severity === "critical", url = str(i.docs_url);
    return {
      id: `cloud:supabase:${c.id}:${str(i.id)}`, check: "cloud", item: cloudName(c), outcome: critical ? "security" : "notice", action: "review", checked_at: today(), entries,
      change: `${str(i.title) || str(i.id)}${n > 1 ? ` (${n})` : ""}. Supabase calls this ${critical ? "critical" : i.severity === "warning" ? "a warning" : "a note"}`,
      ...(/^https:\/\/supabase\.com\/[\w./?=&#-]*$/.test(url) ? { source_url: url } : {}),
      next: critical ? "Someone may be able to read or change data they shouldn't. Read the source, then change it in a migration and check that the app still works." : str(i.id) === "rls_enabled_no_policy" ? "These tables answer nobody through Supabase's API, which is the safe side. Nothing to do if only your server uses them." : "Read the source to see whether it matters here.",
    };
  });
}

const VERCEL = (team: string) => ["security", "check", "--json", "--limit", "100", "--scope", team];
/** What each Vercel check means. The ones about people and their tokens give a count only, so no name or email lands in a report. */
const POSTURE: Record<string, { say: (n: string) => string; next: string; count?: true }> = {
  "members-no-mfa": { count: true, say: (n) => `${n} team member(s) sign in without a second step`, next: "Turn on two-factor sign-in for them." },
  "members-too-many-owners": { count: true, say: (n) => `${n} team owner(s) to review`, next: "An owner can change everything. Keep it to those who need it." },
  "pats-no-expiration": { count: true, say: (n) => `${n} access token(s) never expire`, next: "Replace them with tokens that end on a date, and delete unused ones." },
  "env-vars-creds-instead-of-oidc": { say: (n) => `${n} long-lived cloud key(s) where a short-lived sign-in (OIDC) is possible`, next: "A leaked long-lived key keeps working until someone switches it off." },
  "depl-no-git-fork-protection": { say: (n) => `${n} project(s) build pull requests from outsiders without asking`, next: "Such a build may read the project's environment variables. Turn on Git fork protection in the project's settings." },
  "proj-no-preview-depl-protection": { say: (n) => `${n} project(s) with preview versions anyone with the address can open`, next: "Turn on Deployment Protection if previews show unfinished work or use real data." },
  "env-vars-non-sensitive": { say: (n) => `${n} environment variable(s) that team members can read back`, next: "Mark the ones that hold a key or password as Sensitive. Others can stay." },
  "env-vars-non-sensitive-stale": { say: (n) => `${n} readable environment variable(s) older than 90 days`, next: "Replace the ones that hold a key or password, and mark them Sensitive." },
  "env-vars-exposed-web-app-fwk": { say: (n) => `${n} environment variable(s) sent to every visitor's browser`, next: "Their names start with a public prefix, such as NEXT_PUBLIC_. That's fine for public values, never for a secret." },
};

async function vercel(c: Cloud, exec: Ask): Promise<Finding[] | string> {
  const r = await read("vercel", VERCEL(c.id), exec);
  if (!r.ok) return r.error;
  const report = isObject(r.value.report) ? r.value.report : {}, out: Finding[] = [], skipped: string[] = [], refused: string[] = [];
  for (const [slug, about] of Object.entries(POSTURE)) {
    const p = report[slug], id = `cloud:vercel:${c.id}:${slug}`;
    if (isObject(p) && p.unavailableReason === "muted") continue;
    if (!isObject(p) || p.unavailable || typeof p.violationsCount !== "number") { (isObject(p) && /insufficient|permission|access/i.test(str(p.unavailableReason)) ? refused : skipped).push(slug); continue; }
    if (!p.violationsCount) continue;
    const entries = about.count ? [] : [...new Set(list(p.samples).flatMap((s) => (Array.isArray(s.samples) ? list(s.samples).map((x) => `${str(s.label)} / ${str(x.label)}`) : [str(s.label)])))].sort();
    out.push({ id, check: "cloud", item: cloudName(c), outcome: "notice", action: "review", checked_at: today(), change: about.say(`${p.violationsCount}${p.truncated ? "+" : ""}`), next: about.next, source_url: "https://vercel.com/docs/cli/security", ...(entries.length ? { entries } : {}) });
  }
  if (skipped.length === Object.keys(POSTURE).length) return "Vercel answered, but with none of the checks Watch knows";
  if (refused.length) out.push(unknown(c, `your account in this team may not read ${refused.join(", ")}`, ":refused"));
  if (skipped.length) out.push(unknown(c, `Vercel gave no answer for ${skipped.join(", ")}`, ":some"));
  return out;
}

const unknown = (c: Cloud, why: string, part = ""): Finding => ({ id: `unknown:cloud:${c.kind}:${c.id}${part}`, check: "cloud", item: cloudName(c), change: `Not checked: ${why}`, outcome: "unknown", action: "review", checked_at: today() });

export async function checkClouds(clouds: Cloud[], exec: Ask = ask): Promise<Finding[]> {
  return (await mapLimit(clouds, 3, async (c) => { const r = await (c.kind === "supabase" ? supabase : vercel)(c, exec); return typeof r === "string" ? [unknown(c, r)] : r; })).flat();
}
