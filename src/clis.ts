// Command-line tools: what is installed, and whether a newer version has settled.
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { getJson, getText, npmInfo, pypiInfo, type Fetch, type PackageInfo, type Result } from "./net.js";
import type { Config } from "./state.js";
import { pickVersions } from "./tooling.js";
import type { Finding } from "./types.js";
import { daysSince, mapLimit, quote, today } from "./util.js";
import { compare, isMajor } from "./versions.js";

/** Where each tool's versions are published: npm:<package>, pypi:<package> or github:<owner/repo>. */
export const CLIS: Record<string, string> = {
  claude: "npm:@anthropic-ai/claude-code", codex: "npm:@openai/codex", gemini: "npm:@google/gemini-cli",
  gh: "github:cli/cli", supabase: "npm:supabase", vercel: "npm:vercel", netlify: "npm:netlify-cli", wrangler: "npm:wrangler", firebase: "npm:firebase-tools", stripe: "github:stripe/stripe-cli",
  npm: "npm:npm", pnpm: "npm:pnpm", bun: "npm:bun", uv: "pypi:uv",
};
export const TOOL_SOURCE = /^(npm:(@[\w.~-]+\/)?[\w.~-]+|pypi:[\w.-]+|github:[\w.-]+\/[\w.-]+)$/;

export type Run = (cmd: string) => Promise<{ found: boolean; out: string }>;
const run: Run = (cmd) => new Promise((done) => execFile(cmd, ["--version"], { cwd: homedir(), timeout: 15000, encoding: "utf8", windowsHide: true, env: { ...process.env, DO_NOT_TRACK: "1", NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1", CI: "1" } },
  (e, out, err) => done({ found: (e as NodeJS.ErrnoException | null)?.code !== "ENOENT", out: `${out}\n${err}` })));

/** Some tools say 1.7 where others say 1.7.0. */
const three = (v?: string) => (v && /^\d+\.\d+$/.test(v) ? `${v}.0` : v);

export async function githubInfo(repo: string, f: Fetch = fetch): Promise<Result<PackageInfo>> {
  const r = await getText(`https://github.com/${repo}/releases.atom`, f);
  if (!r.ok) return r;
  const versions = [...r.value.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, x]) => {
    const version = x.match(/\/releases\/tag\/(?:[^"]*?[@/-])?v?(\d+\.\d+[^"&<]*)"/)?.[1], date = x.match(/<updated>([^<]+)<\/updated>/)?.[1];
    return version ? [{ version: three(version)!, date }] : [];
  });
  return versions.length ? { ok: true, value: { versions, url: `https://github.com/${repo}/releases` } } : { ok: false, error: "its release list could not be read" };
}

export async function checkClis(cfg: Config, f: Fetch = fetch, exec: Run = run): Promise<{ findings: Finding[]; checked: string[] }> {
  const findings: Finding[] = [], checked: string[] = [];
  const base = (name: string) => ({ check: "tooling" as const, item: `command-line tool ${name}`, checked_at: today() });
  await mapLimit(Object.entries({ ...CLIS, ...cfg.tools }), 6, async ([name, source]) => {
    if (!/^[\w][\w.-]*$/.test(name) || !TOOL_SOURCE.test(source)) return;
    const r = await exec(name);
    if (!r.found) { if (name in cfg.tools) findings.push({ ...base(name), id: `unknown:cli:${name}`, change: "Not checked: it is not installed, or not on your PATH", outcome: "unknown", action: "review" }); return; }
    checked.push(name);
    const version = r.out.match(/(?:^|[^\w.])v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/)?.[1] ?? three(r.out.match(/(?:^|[^\w.])v?(\d+\.\d+)(?![\w.])/)?.[1]);
    const unknown = (why: string) => void findings.push({ ...base(name), id: `unknown:cli:${name}`, change: `Not checked: ${why}`, outcome: "unknown", action: "review", installed: version });
    if (!version) return unknown("it did not say its version");
    const [kind, where] = [source.slice(0, source.indexOf(":")), source.slice(source.indexOf(":") + 1)];
    const info = await (kind === "npm" ? npmInfo(where, f) : kind === "pypi" ? pypiInfo(where, f) : githubInfo(where, f));
    if (!info.ok) return unknown(info.error);
    const { settled } = pickVersions(info.value, cfg.waitDays), mine = info.value.versions.find((v) => v.version === version);
    if (mine?.deprecated) return void findings.push({ ...base(name), id: `deprecated:cli:${name}`, change: `This version is deprecated: ${quote(mine.deprecated, 160)}`, outcome: "broken", action: "update", installed: version, available: settled, source_url: info.value.url });
    if (!settled || (compare(version, settled) ?? 0) >= 0) return;
    findings.push({
      ...base(name), id: `update:cli:${name}`, change: isMajor(version, settled) ? "A new major version is available" : "A newer version is available", outcome: "update", action: "update", installed: version, available: settled, confidence: "high",
      released_at: info.value.versions.find((v) => v.version === settled)?.date?.slice(0, 10), source_url: info.value.url, next: name === "claude" ? "Update it with: claude update" : "Update it the way you installed it, for example with Homebrew or npm.",
    });
  });
  const node = await exec("node"), major = node.out.match(/v(\d+)\./)?.[1];
  if (node.found && major) {
    checked.push("node");
    const r = await getJson<Record<string, { end?: string }>>("https://raw.githubusercontent.com/nodejs/Release/main/schedule.json", {}, f), end = r.ok ? r.value[`v${major}`]?.end : undefined;
    const item = { ...base("node"), installed: node.out.match(/v(\d+\.\d+\.\d+)/)?.[1], source_url: "https://github.com/nodejs/Release" };
    if (!r.ok || !end) findings.push({ ...item, id: "unknown:cli:node", change: `Not checked: ${r.ok ? "its support dates are not listed" : r.error}`, outcome: "unknown", action: "review" });
    else if (daysSince(end) > -90) findings.push({ ...item, id: "eol:cli:node", change: `Node ${major} ${daysSince(end) > 0 ? "stopped" : "stops"} getting security fixes on ${end}`, outcome: "deadline", action: "update", deadline: end, next: "Move to a supported version, and check your projects run on it." });
  }
  return { findings, checked: checked.sort() };
}
