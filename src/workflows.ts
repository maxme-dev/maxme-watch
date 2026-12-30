// Check 8: GitHub Actions in your projects. Outside code without a fixed version, and workflows that let a stranger's text or code run with your keys. It reads the files only.
import { execFileSync } from "node:child_process";
import { isSample, sourceText, type Repo } from "./repos.js";
import type { Finding, Match } from "./types.js";
import { today } from "./util.js";

const FILES = /^\.github\/workflows\/[^/]+\.ya?ml$|^\.github\/actions\/(?:.+\/)?action\.ya?ml$|^action\.ya?ml$/;
/** Started by someone else's issue, comment or pull request, while your keys and a token that can write are there. */
const OUTSIDE = /\b(?:pull_request_target|issues|issue_comment|discussion|discussion_comment|workflow_run)\b/g;
/** Text that a stranger can choose, such as the title of an issue or the name of a branch. */
const THEIRS = /github\.(?:head_ref|event\.(?:(?:issue|pull_request|discussion|comment|review|review_comment)\.(?:title|body)|pull_request\.head\.(?:ref|label|repo\.default_branch)|workflow_run\.(?:head_branch|display_title|head_commit\.(?:message|author\.(?:name|email)))|(?:head_commit|commits\b[^}]*)\.(?:message|author\.(?:name|email))|pages\b[^}]*\.page_name))/;
const THEIR_CODE = /\bhead[._-](?:sha|ref|branch)\b|refs\/pull\/|github\.event\.pull_request\.(?:number|merge_commit_sha)|github\.event\.(?:issue\.)?number/;
/** Signs that a person decides first who may start it. */
const GATED = /author_association|\.label\.name|labels\.\*\.name|\.user\.login\s*[=!]=|github\.(?:actor|triggering_actor)\s*[=!]=|head\.repo\.(?:full_name|fork)|head_repository\.|workflow_run\.event\s*==|permission-level|^\s+environment:/m;

const indent = (l: string) => l.match(/^\s*/)![0].length;
const blank = (l: string) => !l.trim() || /^\s*#/.test(l);

/** The names under `on:`. */
export function triggers(body: string): string[] {
  const lines = body.split(/\r?\n/), i = lines.findIndex((l) => /^(["']?)on\1\s*:/.test(l));
  if (i < 0) return [];
  const same = lines[i].replace(/^(["']?)on\1\s*:/, "").replace(/\s#.*$/, "").trim();
  if (same) return same.replace(/[[\]{}"']/g, " ").split(/[\s,:]+/).filter(Boolean);
  const out: string[] = [];
  let level: number | undefined;
  for (const l of lines.slice(i + 1)) {
    if (blank(l)) continue;
    const item = l.match(/^(\s*)(?:-\s*)?["']?([\w]+)["']?\s*:?/);
    if (!item || (indent(l) === 0 && !/^-/.test(l))) break;
    level ??= indent(l);
    if (indent(l) === level) out.push(item[2]);
  }
  return out;
}

export interface Use { name: string; ref: string; note: string; line: number; with: string }
interface Parts { uses: Use[]; scripts: { line: number; text: string }[] }
export function parts(body: string): Parts {
  const lines = body.split(/\r?\n/), uses: Use[] = [], scripts: Parts["scripts"] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], m = l.match(/^(\s*)(-\s+)?["']?(uses|run|script)["']?\s*:\s*(.*)$/);
    if (!m || blank(l)) continue;
    const at = m[1].length + (m[2]?.length ?? 0), value = m[4];
    if (m[3] === "uses") {
      const u = value.match(/^["']?([^\s"'@#]+)(?:@([^\s"'#]+))?["']?\s*(?:#\s*(.*))?$/);
      if (!u) continue;
      // The rest of the same step, before and after this line.
      let from = i, to = i + 1;
      if (!m[2]) while (from > 0 && (blank(lines[from]) || indent(lines[from]) >= at)) { from--; if (!blank(lines[from]) && /^\s*-\s/.test(lines[from]) && lines[from].match(/^\s*-\s+/)![0].length === at) break; }
      while (to < lines.length && (blank(lines[to]) || indent(lines[to]) >= at)) to++;
      uses.push({ name: u[1], ref: u[2] ?? "", note: u[3] ?? "", line: i + 1, with: lines.slice(from, to).filter((x) => !blank(x)).join("\n") });
    } else if (/^[|>]/.test(value)) {
      let to = i + 1;
      while (to < lines.length && (!lines[to].trim() || indent(lines[to]) > at)) { scripts.push({ line: to + 1, text: lines[to] }); to++; }
      i = to - 1;
    } else if (value) scripts.push({ line: i + 1, text: value });
  }
  return { uses, scripts };
}

/** Whose code it is, when that isn't GitHub or the project itself, and nothing fixes the version. */
export function loose(u: Use, own: string): string | null {
  if (u.name.startsWith("./") || u.name.startsWith("../") || u.name.startsWith("$/")) return null;
  if (u.name.startsWith("docker://")) return u.ref.startsWith("sha256:") ? null : `${u.name}${u.ref ? `@${u.ref}` : ""}`;
  const owner = u.name.split("/")[0].toLowerCase();
  if (["actions", "github", own].includes(owner) || /^[a-f\d]{40}(?:[a-f\d]{24})?$/i.test(u.ref)) return null;
  return `${u.name}@${u.ref || "?"}`;
}
/** From version 7 the official checkout refuses a stranger's code here, unless told otherwise. */
const refuses = (u: Use) => u.name === "actions/checkout" && !/allow-unsafe-pr-checkout:\s*["']?true/i.test(u.with) && Number(u.ref.match(/^v(\d+)/)?.[1] ?? u.note.match(/\bv?(\d+)(?:\.|\b)/)?.[1] ?? 0) >= 7;

export interface Risk { file: string; line: number; what: "code" | "text"; sure: boolean }
export function risks(file: string, body: string): Risk[] {
  const on: string[] = triggers(body).join(" ").match(OUTSIDE) ?? [], { uses, scripts } = parts(body), gated = GATED.test(body), out: Risk[] = [];
  const code = on.some((x) => ["pull_request_target", "issue_comment", "workflow_run"].includes(x));
  if (code) {
    for (const u of uses) if (/(?:^|\/)checkout$/.test(u.name)) { const ref = u.with.match(/^\s*(?:-\s+)?ref:\s*(.+)$/m)?.[1]; if (ref && THEIR_CODE.test(ref) && !(refuses(u) && !on.includes("issue_comment"))) out.push({ file, line: u.line, what: "code", sure: !gated }); }
    for (const s of scripts) if (/\bgh\s+pr\s+checkout\b|\bgit\s+fetch\b.*\bpull\//.test(s.text) && !/^\s*#/.test(s.text)) out.push({ file, line: s.line, what: "code", sure: !gated });
  }
  // The same text under another name: env: TITLE, then ${{ env.TITLE }}.
  const renamed = new Set([...body.matchAll(/^[ \t]*(?:-[ \t]+)?([\w-]+)[ \t]*:.*?\$\{\{(.*?)\}\}/gm)].filter((m) => THEIRS.test(m[2])).map((m) => m[1]));
  const theirs = (x: string) => THEIRS.test(x) || [...x.matchAll(/\benv\.([\w-]+)/g)].some((m) => renamed.has(m[1]));
  for (const s of scripts) for (const m of s.text.matchAll(/\$\{\{(.*?)\}\}/g)) if (theirs(m[1])) { out.push({ file, line: s.line, what: "text", sure: on.length > 0 && !gated }); break; }
  return out;
}

export function owner(root: string): string {
  try { return execFileSync("git", ["-C", root, "config", "--get", "remote.origin.url"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).match(/github\.com[:/]([\w.-]+)\//i)?.[1].toLowerCase() ?? ""; } catch { return ""; }
}

export const workflowFiles = (repo: Repo) => repo.files.filter((f) => FILES.test(f) && !isSample(f));

export function checkWorkflows(repos: Repo[]): Finding[] {
  return repos.flatMap((repo): Finding[] => {
    const files = workflowFiles(repo);
    if (!files.length) return [];
    const own = owner(repo.path), open: Risk[] = [], unpinned = new Map<string, Match[]>(), out: Finding[] = [];
    for (const file of files) {
      const body = sourceText(repo, file);
      if (body === undefined) { out.push({ id: `unknown:workflow:${repo.path}:${file}`, check: "code", item: `${repo.name}/${file}`, change: "Not checked: it could not be read", outcome: "unknown", action: "review", checked_at: today() }); continue; }
      open.push(...risks(file, body));
      for (const u of parts(body).uses) { const x = loose(u, own); if (x) unpinned.set(x, [...(unpinned.get(x) ?? []), { repo: repo.name, file, line: u.line, kind: "config" }]); }
    }
    const matches = (xs: Risk[]): Match[] => xs.map((x) => ({ repo: repo.name, file: x.file, line: x.line, kind: "config" }));
    for (const [what, change, next] of [
      ["code", "It fetches the code of a pull request while your keys are there, so a stranger's pull request could run with them", "Build outside pull requests with the pull_request trigger, which gets no keys. Matters most in a public project; in a private one, only people you invited can do this."],
      ["text", "It puts text that others write, such as a title or a branch name, straight into a command, so that text can run as a command", "Put the text in an env: value first and use it as \"$NAME\" in the command. Matters most in a public project; in a private one, only people you invited can do this."],
    ] as const) for (const sure of [true, false]) {
      const xs = open.filter((x) => x.what === what && x.sure === sure);
      if (xs.length) out.push({ id: `workflow:${repo.path}:${what}${sure ? "" : "-maybe"}`, check: "code", item: `GitHub Actions in ${repo.name}`, change: sure ? change : `${change}. Something in the workflow limits who can start it, or keeps your keys out`, outcome: sure ? "security" : "notice", action: "review", checked_at: today(), confidence: "low", matches: matches(xs), next, source_url: "https://docs.github.com/en/actions/reference/security/secure-use" });
    }
    if (unpinned.size) out.push({
      id: `workflow:${repo.path}:unpinned`, check: "code", item: `GitHub Actions in ${repo.name}`, outcome: "notice", action: "review", checked_at: today(), confidence: "high",
      change: `${unpinned.size} outside action${unpinned.size > 1 ? "s have" : " has"} no fixed version, so ${unpinned.size > 1 ? "their owners" : "its owner"}, or someone who breaks in there, can change what runs`,
      entries: [...unpinned.keys()].sort(), matches: [...unpinned.values()].flat(), next: "Replace the version with the full commit it stands for now, and keep the version behind it as a comment. Actions from GitHub itself are left out.", source_url: "https://docs.github.com/en/actions/reference/security/secure-use",
    });
    return out;
  });
}
