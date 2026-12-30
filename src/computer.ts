// Check 10: keys left on this computer, outside your projects: in command history, in Claude Code's saved chats and in the settings of AI tools. No network. A key never leaves this file: findings hold its kind, its place and a meaningless code.
import { createHmac, randomBytes } from "node:crypto";
import { lstatSync, readdirSync } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { keysAt, secretsIn } from "./code.js";
import { KINDS } from "./keykinds.js";
import { parseLoose } from "./startup.js";
import { claudeDir, claudeJson, stateDir } from "./state.js";
import type { Finding } from "./types.js";
import { isObject, readJson, sha, tilde, today, writeJson } from "./util.js";

/** What a key can start with: the plain letters to look for, and what must follow. Every kind needs a line here; a test checks that. */
const STARTS: [string, string][] = [
  ["AKIA", "[A-Z2-7]{16}"], ...["ghp_", "gho_", "ghu_", "ghs_", "ghr_"].map((x): [string, string] => [x, "\\w{36}"]), ["github_pat_", ""], ["sk-", "[\\w-]{24}"], ["sk_live_", ""], ["rk_live_", ""], ["xox", "[a-z]-"], ["xapp-", "\\d"], ["hooks.slack.com/", ""],
  ["npm_", "\\w{36}"], ["re_", "[A-Za-z0-9]{8,40}_[A-Za-z0-9]{16}"], ["SG.", "[\\w-]{16}"], [":AA", "[\\w-]{33}"], ["sb_secret_", ""], ["sbp_", "[a-f0-9]{40}"], ...["postgres", "mysql", "mongodb", "redis", "amqp"].map((x): [string, string] => [x, "[a-z+]{0,5}://"]),
  ["AQ.A", "b8"], ["gsk_", "\\w{52}"], ["xai-", "[\\w-]{60}"], ["pplx-", ""], ["hf_", "[A-Za-z]{34}"], ["r8_", "\\w{37}"], ["nvapi-", ""], ["pcsk_", ""], ["lsv2_", ""], ["tvly-", ""], ["fc-", "[a-f0-9]{32}"],
  ...["glpat-", "gldt-", "glrt-", "glptt-", "glsoat-", "glft-", "glimt-", "glagent-", "glcbt-", "glffct-", "gloas-"].map((x): [string, string] => [x, "[\\w-]{20}"]), ...[..."pickar"].map((x): [string, string] => [`vc${x}_`, "[\\w-]{56}"]), ["cfut_", ""], ["cfat_", ""], ["doo_v1_", ""], ["dop_v1_", ""], ["dor_v1_", ""],
  ["napi_", "\\w{64}"], ["pscale_", ""], ["rnd_", "\\w{28}"], ["FlyV1 ", ""], ["HRKU-", ""], [".atlasv1.", ""], ["dapi", "[a-f0-9]{32}"], ["dckr_", ""], ...["dp.pt.", "dp.st.", "dp.ct.", "dp.sa.", "dp.scim.", "dp.audit."].map((x): [string, string] => [x, ""]), ["pypi-AgE", ""], ["rubygems_", ""], ["AccountKey=", ""], ["tskey-", ""],
  ["lin_api_", ""], ["lin_oauth_", ""], ["ntn_", "\\d"], ["figd_", ""], ["figo_", ""], ["figr_", ""], ["pat", "[A-Za-z0-9]{14}\\.[a-f0-9]{64}"], ["ATAT", "[\\w=-]{100}"], ["PMAK-", ""], ["pmak-", ""], ["shpat_", ""], ["shpca_", ""], ["shppa_", ""], ["shpss_", ""], ["sq0atp-", ""], ["sq0csp-", ""], ["EAAA", "[\\w-]{60}(?![\\w/+=-])"],
  ["discord", "(?:app)?\\.com/api"], ["webhook.office.com/", ""], ["xkeysib-", ""], ["polar_", ""], ["sk.eyJ1", ""], ["ops_eyJ", ""], ["sntryu_", ""], ["sntrys_", ""], ["phx_", ""], ["glsa_", ""], ["glc_", ""], ["eyJ", "[\\w-]{10,400}\\.eyJ"], ["-----BEGIN ", "[A-Z ]{0,20}PRIVATE KEY"],
];
const HINT = new RegExp(STARTS.map(([a, b]) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + b).join("|"), "y");
/** Marks the first three letters of each start. Chats can take gigabytes, and going through the bytes is many times faster than a pattern. */
const FIRST = new Uint8Array(1 << 21);
const three = (a: number, b: number, c: number) => ((a & 127) << 14) | ((b & 127) << 7) | (c & 127);
for (const [s] of STARTS) FIRST[three(s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(2))] = 1;
const BEFORE = 120, AFTER = 4000, PART = 4 << 20, LIMIT = 120_000;

interface Hit { name: string; mark: string; line: number }
/** Text in a chat is written with \n for a new line, and colours as codes. Both would stick to a key. Everything keeps its place. */
const plain = (s: string) => s.replace(/\\+u001[bB]\[[\d;]*m|\\+[nrt]/g, (m) => " ".repeat(m.length));

/** The keys in one file, read in parts, so that a large chat doesn't fill the memory. */
export async function keysInFile(file: string, mark: (value: string) => string): Promise<Hit[]> {
  const out = new Map<string, { name: string; at: number }>(), f = await open(file, "r");
  try {
    const buf = Buffer.allocUnsafe(PART + BEFORE + AFTER);
    let kept = 0, base = 0;
    for (;;) {
      const { bytesRead } = await f.read(buf, kept, PART), last = !bytesRead, size = kept + bytesRead;
      // The start was looked at with the part before it, and the end comes back with the next part.
      const end = last ? size - 2 : size - AFTER;
      let i = base ? BEFORE : 0, text: string | undefined;
      for (let a = buf[i], b = buf[i + 1]; i < end; i++) {
        const c = buf[i + 2];
        if (FIRST[((a & 127) << 14) | ((b & 127) << 7) | (c & 127)]) {
          text ??= buf.toString("latin1", 0, size);
          HINT.lastIndex = i;
          const m = HINT.exec(text);
          if (m) {
            const start = Math.max(0, i - BEFORE), at = i - start;
            for (const k of keysAt(plain(text.slice(start, Math.min(size, i + AFTER))))) {
              if (k.test || k.open || k.at > at + m[0].length || k.at + k.value.length <= at || (!k.at && start)) continue;
              const id = mark(k.value);
              if (!out.has(id)) out.set(id, { name: k.name, at: base + i });
            }
          }
        }
        a = b; b = c;
      }
      if (last) break;
      const cut = Math.max(0, end - BEFORE);
      buf.copyWithin(0, cut, size); kept = size - cut; base += cut;
    }
    if (!out.size) return [];
    // Only now the lines: most files hold no key.
    const found = [...out].map(([id, x]) => ({ name: x.name, mark: id, at: x.at, line: 1 })), far = Math.max(...found.map((x) => x.at));
    for (let from = 0; from < far; ) {
      const { bytesRead } = await f.read(buf, 0, Math.min(PART, far - from), from);
      if (!bytesRead) break;
      const part = buf.subarray(0, bytesRead);
      for (let n = part.indexOf(10); n >= 0; n = part.indexOf(10, n + 1)) for (const x of found) if (from + n < x.at) x.line++;
      from += bytesRead;
    }
    return found.map(({ name, mark: id, line }) => ({ name, mark: id, line }));
  } finally { await f.close(); }
}

interface Place { file: string; time: number; size: number }
function filesIn(dir: string, want: (name: string) => boolean, deep = 6): Place[] {
  let names;
  try { names = readdirSync(dir, { withFileTypes: true }); } catch (e) { if (["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "")) return []; throw e; }
  return names.flatMap((d) => (d.isDirectory() ? (deep ? filesIn(join(dir, d.name), want, deep - 1) : []) : d.isFile() && want(d.name) ? one(join(dir, d.name)) : []));
}
/** A list, so that a missing file is simply not in it. */
function one(file: string): Place[] { try { const s = lstatSync(file); return s.isFile() && s.size ? [{ file, time: s.mtimeMs, size: s.size }] : []; } catch { return []; } }

export function places(home = homedir(), env = process.env): { history: Place[]; chats: Place[] } {
  const own = env.HISTFILE?.startsWith("/") ? [env.HISTFILE] : [], data = env.XDG_DATA_HOME || join(home, ".local/share");
  const history = [...new Set([...[".zsh_history", ".bash_history", ".python_history", ".node_repl_history", ".psql_history", ".mysql_history"].map((f) => join(home, f)), join(data, "fish/fish_history"), ...own])].flatMap(one);
  // With a Claude folder of your own, the usual one can still hold older chats.
  const dirs = [...new Set([claudeDir(), join(home, ".claude")])];
  return {
    history: [...history, ...[".zsh_sessions", ".bash_sessions"].flatMap((d) => filesIn(join(home, d), (n) => /\.(?:history|historynew)$/.test(n), 0))],
    chats: dirs.flatMap((dir) => [...one(join(dir, "history.jsonl")), ...filesIn(join(dir, "paste-cache"), () => true, 1), ...filesIn(join(dir, "projects"), (n) => /\.(?:jsonl|txt|json|md)$|\.jsonl\./.test(n))]),
  };
}

const HOLDERS = new Set(["env", "headers", "http_headers"]);
/** Keys written in a settings file, with the name each was given. */
export function keysInSettings(json: unknown): { kind: string; as: string; value: string }[] {
  const out: { kind: string; as: string; value: string }[] = [];
  const see = (as: string, value: string, named: boolean) => {
    const bare = value.replace(/^(?:Bearer|Basic|token)\s+/i, ""), name = /^authorization$/i.test(as) ? "auth_token" : as.replace(/\W/g, "_");
    for (const s of secretsIn(named ? `${name}: "${bare}"` : value)) if (s.sure || named) out.push({ kind: s.name, as, value: bare });
  };
  const walk = (x: unknown, as: string, holder: boolean): void => {
    if (typeof x === "string") return see(as, x, holder);
    if (Array.isArray(x)) return x.forEach((v) => walk(v, as, false));
    if (isObject(x)) for (const [k, v] of Object.entries(x)) walk(v, k, HOLDERS.has(as));
  };
  walk(json, "", false);
  return out;
}

const settingsFiles = (home: string) => [...[claudeDir(), join(home, ".claude")].flatMap((d) => [join(d, "settings.json"), join(d, "settings.local.json")]), claudeJson(), join(home, ".claude.json"), join(home, ".cursor/mcp.json"), join(home, ".gemini/settings.json"), join(home, ".codex/config.toml")];

/** Turns a key into a code that says nothing about it. The secret half stays in Watch's own folder. */
export function marker(): (value: string) => string {
  const file = join(stateDir(), "marks.json"), had = readJson(file)?.salt, salt = typeof had === "string" && had.length >= 32 ? had : randomBytes(32).toString("hex");
  if (salt !== had) writeJson(file, { salt });
  return (v) => createHmac("sha256", salt).update(v).digest("hex").slice(0, 12);
}

/** What was found in files that haven't changed since, so that a check only reads new chats. Holds kinds, codes and lines, never a key. */
type Read = Record<string, { time: number; size: number; hits: Hit[] }>;
const RULES = sha(HINT.source + KINDS.map((k) => k.find.source).join()).slice(0, 12), readList = () => join(stateDir(), "read.json");
function loadRead(): Read { try { const r = readJson<{ rules?: string; files?: Read }>(readList()); return r?.rules === RULES && isObject(r.files) ? r.files : {}; } catch { return {}; } }

const many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const unread = (id: string, item: string, change: string): Finding => ({ id: `unknown:left:${id}`, check: "computer", item, change: `Not checked for keys: ${change}`, outcome: "unknown", action: "review", checked_at: today() });

export async function checkComputer(home = homedir(), limit = LIMIT): Promise<Finding[]> {
  const out: Finding[] = [], mark = marker(), stop = Date.now() + limit, before = loadRead(), now: Read = {};
  const look = async (id: string, item: string, list: Place[], change: (n: number) => string, next: string) => {
    const kinds = new Map<string, Map<string, { file: string; line: number; time: number; files: number }>>();
    let failed = 0, late = 0;
    for (const p of [...list].sort((a, b) => b.time - a.time)) {
      const same = before[p.file]?.size === p.size && before[p.file].time === p.time ? before[p.file] : undefined;
      if (!same && Date.now() > stop) { late++; continue; }
      try {
        now[p.file] = same ?? { time: p.time, size: p.size, hits: await keysInFile(p.file, mark) };
        for (const h of now[p.file].hits) {
          const keys = kinds.get(h.name) ?? new Map(), had = keys.get(h.mark);
          if (had) had.files++; else keys.set(h.mark, { file: p.file, line: h.line, time: p.time, files: 1 });
          kinds.set(h.name, keys);
        }
      } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") failed++; }
    }
    const marks = [...kinds.values()].flatMap((k) => [...k.keys()]).sort();
    if (marks.length) out.push({
      id: `left:${id}`, check: "computer", item, outcome: "security", action: "replace", checked_at: today(), confidence: "high", marks, change: change(marks.length), next,
      entries: [...kinds].sort(([a], [b]) => a.localeCompare(b)).map(([name, keys]) => { const [first] = keys.values(); return `${name}${keys.size > 1 ? ` (${keys.size} different ones)` : ""}, last in ${tilde(first.file)}:${first.line}, ${new Date(first.time).toISOString().slice(0, 10)}`; }),
    });
    if (failed || late) out.push(unread(id, item, [failed && `${many(failed, "file")} could not be read`, late && `${late} of ${many(list.length, "file")} left for the next check, the oldest ones, because reading took too long`].filter(Boolean).join(", and ")));
  };

  const { history, chats } = places(home);
  await look("history", "command history", history, (n) => `Holds ${n === 1 ? "a key" : `${n} different keys`} in plain text, where any program you run can read ${n === 1 ? "it" : "them"}`,
    "If a key is real and still works, make a new one and switch the old one off. Then close your other terminals and delete the line from the file.");
  await look("chats", "Claude Code's saved chats", chats, (n) => `Hold ${n === 1 ? "a key" : `${n} different keys`} in plain text, because ${n === 1 ? "it was" : "they were"} pasted, or shown by a command or file`,
    "If a key is real and still works, make a new one and switch the old one off. Claude Code deletes most chats after 30 days, but keeps your typed prompts and chats from the desktop app. This shows what one project has: claude purge <folder> --dry-run");

  writeJson(readList(), { rules: RULES, files: now });

  const entries: string[] = [], marks = new Set<string>(), broken: string[] = [];
  for (const file of new Set(settingsFiles(home))) {
    if (!one(file).length) continue;
    try {
      const body = await readFile(file, "utf8");
      const found = file.endsWith(".toml") ? body.split("\n").flatMap((l) => (/^\s*#/.test(l) ? [] : secretsIn(l).map((s) => ({ kind: s.name, as: l.match(/^\s*["']?([\w.-]+)/)?.[1] ?? "", value: l })))) : keysInSettings(parseLoose(body));
      for (const k of found) { marks.add(mark(k.value)); entries.push(`${k.kind}${k.as ? `, as ${k.as}` : ""}, in ${tilde(file)}`); }
    } catch { broken.push(basename(file)); }
  }
  if (entries.length) out.push({ id: "left:settings", check: "computer", item: "settings of your AI tools", outcome: "notice", action: "review", checked_at: today(), confidence: "high", marks: [...marks].sort(), entries: [...new Set(entries)].sort(), change: `Hold ${marks.size === 1 ? "a key" : `${marks.size} different keys`} in plain text`,
    next: "Many tools are set up this way, and it works. It is safer to name an environment variable there, if the tool allows it, or to sign in instead. Don't share or publish these files." });
  if (broken.length) out.push(unread("settings", "settings of your AI tools", `${broken.join(", ")} could not be read`));
  return out;
}
