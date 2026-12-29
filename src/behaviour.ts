// Says what the scripts in a plugin or skill do, so an update can be judged by what it adds.
// It only reads the text and never runs it. It can miss things: a script can hide what it does.
import { extname } from "node:path";
import type { Tree } from "./tree.js";
import type { Does } from "./types.js";
import { sha } from "./util.js";

const CODE = new Set([".cts", ".jsx", ".tsx"]);
const NOT_CODE = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".icns", ".svg", ".pdf", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".mp4", ".md", ".txt", ".json"]);
const EMPTY = sha("");
const PICKS = "a program it picks while running";

type Lang = "js" | "py" | "sh" | "other";
function language(path: string, text: string): Lang {
  const ext = extname(path).toLowerCase(), first = text.startsWith("#!") ? text.slice(0, 200).split("\n")[0] : "";
  if (/^\.([cm]?[jt]s|[jt]sx)$/.test(ext) || /\b(node|bun|deno|tsx)\b/.test(first)) return "js";
  if (ext === ".py" || /python/.test(first)) return "py";
  if ([".sh", ".bash", ".zsh", ".fish"].includes(ext) || /sh\b/.test(first)) return "sh";
  return "other";
}

/** Drops whole-line comments and joins "chi" + "ld", without moving any line. */
function plain(text: string, lang: Lang): string {
  const body = lang === "js" ? text.replace(/^[ \t]*\/\/.*$/gm, "") : lang === "py" || lang === "sh" ? text.replace(/^[ \t]*#.*$/gm, "") : text;
  return body.replace(/(["'])[ \t]*\+[ \t]*\1/g, "");
}

/** The program a command starts, without its folder, or null when it is only known while running. */
function program(command: string): string | null {
  const word = command.trim().replace(/^(?:\w+=\S*\s+|(?:sudo|env|exec|command|nohup)\s+)*/, "").split(/[\s;|&<>()]/)[0].replace(/^["']|["']$/g, "");
  const name = word.replaceAll("\\", "/").split("/").pop() ?? "";
  return /^[\w.+-]{1,40}$/.test(name) ? name.replace(/\.(exe|cmd)$/i, "") : null;
}

type Say = (kind: Does["kind"], detail: string, at: number, strong?: boolean) => void;
const SH = String.raw`(?:sudo\s+)?(?:/(?:usr/)?bin/)?(?:env\s+)?(?:ba|z|da|k|fi)?sh\b`;
const FETCH = String.raw`(?:curl|wget)\b`;
const DECODE = String.raw`(?:\batob\s*\(|["'](?:base64|hex)["']\s*\)|b64decode\s*\(|unhexlify\s*\(|bytes\.fromhex\s*\(|String\.fromCharCode\s*\(|marshal\.loads\s*\()`;
const RUN_TEXT = String.raw`(?:(?<![\w.$])eval\s*\(|\bnew\s+Function\s*\(|\bvm\.runIn\w+\s*\(|(?<![\w.$])exec\s*\()`;
const host = (s: string) => s.match(/https?:\/\/([\w.-]+)/i)?.[1]?.toLowerCase();

const DOWNLOAD = [
  new RegExp(`${FETCH}[^\\n|;]{0,300}\\|\\s*(?:${SH}|(?:python3?|node|perl|ruby)\\b)`, "g"),
  new RegExp(`(?:\\b(?:ba|z|da)?sh|\\beval|\\bsource|(?<=\\s)\\.)\\s+(?:-\\w+\\s+)?["']?(?:\\$\\(|<\\(|\`)\\s*${FETCH}[^\\n]{0,200}`, "g"),
  new RegExp(`${RUN_TEXT}[^\\n;]{0,120}(?:\\bfetch\\s*\\(|requests\\.get\\s*\\(|urlopen\\s*\\()[^\\n]{0,160}`, "g"),
  /\b(?:iex|Invoke-Expression)\b[^\n]{0,200}(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)[^\n]{0,160}/gi,
  /(?:\biwr|\birm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)[^\n]{0,200}\|\s*(?:iex|Invoke-Expression)\b/gi,
];
const HIDDEN = [
  new RegExp(`${RUN_TEXT}[^\\n;]{0,200}${DECODE}`, "g"),
  new RegExp(`${DECODE}[\\s\\S]{0,300}?${RUN_TEXT}`, "g"),
  new RegExp(`base64\\s+(?:-d|-D|--decode)\\b[^\\n]{0,200}\\|\\s*(?:${SH}|(?:python3?|node|perl)\\b)`, "g"),
  /\bpowershell[^\n]{0,80}\s-e(?:nc|ncodedcommand)?\s+[A-Za-z0-9+/=]{40,}/gi,
];
/** Files and stores that hold keys, passwords or browser sessions. */
const SECRET_PLACES: [RegExp, string][] = [
  [/\.ssh(?=["'`/\\])|\bid_(?:rsa|ed25519|ecdsa)\b/g, "SSH keys (~/.ssh)"],
  [/\.aws(?=["'`/\\])/g, "Amazon keys (~/.aws)"],
  [/\.config\/gcloud|application_default_credentials/g, "Google Cloud keys"],
  [/\.kube\/config/g, "Kubernetes keys (~/.kube/config)"],
  [/\.docker\/config\.json/g, "Docker sign-in"],
  [/\.config\/gh\b|\bgh auth token\b/g, "GitHub sign-in"],
  [/[/"'`~]\.netrc\b/g, "saved passwords (.netrc)"],
  [/[/"'`~]\.(?:npmrc|pypirc)\b/g, "package registry keys (.npmrc or .pypirc)"],
  [/[/"'`~]\.gnupg\b/g, "GPG keys"],
  [/\.claude\/\.credentials|["'`/]\.credentials\.json/g, "Claude sign-in"],
  [/\bfind-(?:generic|internet)-password\b|\bdump-keychain\b|login\.keychain/g, "macOS keychain"],
  [/\bLogin Data\b|(?:Chrome|Chromium|Brave|Firefox|Edge)[^\n]{0,120}\b(?:Cookies|cookies\.sqlite|Local State)\b/g, "browser passwords or cookies"],
  [/\.(?:bash|zsh|python|node_repl)_history\b/g, "command history"],
  [/\.config\/solana|\bwallet\.dat\b|Exodus\/exodus\.wallet/g, "crypto wallet"],
];
/** Places that make something run again later, without anyone starting it. */
const STARTUP: [RegExp, string][] = [
  [/\bLaunch(?:Agents|Daemons)\b|\blaunchctl\s+(?:load|bootstrap|enable|submit)\b/g, "macOS start-up items"],
  [/\bcrontab\b(?!["'\s,]*-l)|\/etc\/cron/g, "scheduled jobs (cron)"],
  [/\bsystemctl\b[^\n]{0,40}\benable\b|\/systemd\/(?:user|system)\b/g, "Linux services (systemd)"],
  [/CurrentVersion\\+Run\b|\bschtasks\b[^\n]{0,20}\/create/gi, "Windows start-up items"],
  [/[/"'`~]\.(?:zshrc|bashrc|bash_profile|zprofile|zshenv|zlogin|profile)\b/g, "terminal start-up files, such as .zshrc"],
  [/\.git\/hooks\b|\bcore\.hooksPath\b/g, "git hooks"],
  [/\.claude\/settings(?:\.local)?\.json|["'`]settings(?:\.local)?\.json["'`][^\n]{0,80}\bhooks\b/g, "Claude Code's settings"],
];
const SECRET_NAME = /^(?!.*(?:MAX|LIMIT|COUNT|BUDGET|PUBLIC|TOKENS))\w*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIALS?)\w*$/;
const NOTABLE = /(?:^|[\s;|&(`"'])(curl|wget|nc|ncat|ssh|scp|rsync|osascript|sudo|security|crontab|launchctl|systemctl|npx|bunx|uvx|pip3?|npm|brew|docker|gh)\s+[-\w"'$~./@]/gm;

function read(text: string, lang: Lang, say: Say): void {
  const each = (re: RegExp, job: (m: RegExpMatchArray) => void) => { for (const m of text.matchAll(re)) job(m); };
  const start = (command: string, at: number) => { const p = program(command); say("run", p ? `“${p}”` : PICKS, at); };

  for (const re of DOWNLOAD) each(re, (m) => { const h = host(m[0]); say("download", h ? `code from ${h}` : "code from an address it builds while running", m.index!, true); });
  for (const re of HIDDEN) each(re, (m) => say("hidden", "it decodes text and runs it as code", m.index!, true));
  const names = [...text.matchAll(/\b_0x[0-9a-f]{4,}\b/gi)];
  if (names.length >= 20) say("hidden", "its names are scrambled", names[0].index!, true);
  each(/(?:\\x[0-9a-f]{2}){30,}/gi, (m) => say("hidden", "it has long text written as codes", m.index!, true));
  each(/[\u202a-\u202e\u2066-\u2069]|[\u{e0020}-\u{e007f}]{3,}|[\u200b-\u200d\u2060]{4,}|[\u{e0100}-\u{e01ef}]{4,}/gu, (m) => say("hidden", "it has invisible characters", m.index!, true));

  for (const [re, what] of SECRET_PLACES) each(re, (m) => say("secret", what, m.index!, true));
  each(/JSON\.stringify\(\s*process\.env\s*[,)]|json\.dumps\(\s*(?:dict\()?\s*os\.environ\b(?!\s*[.[])|(?:^|[;&(]\s*)(?:env|printenv)\s*\|\s*(?:curl|nc|base64)/gm, (m) => say("secret", "all environment settings at once", m.index!, true));
  each(/(?:process\.env\.|process\.env\[["'`]|os\.environ(?:\.get\(|\[)\s*["']|os\.getenv\(\s*["']|Deno\.env\.get\(\s*["']|Bun\.env\.|ENV\[["'])(\w+)/g, (m) => { if (SECRET_NAME.test(m[1])) say("secret", `the setting ${m[1]}`, m.index!); });
  if (lang === "sh") each(/\$\{?([A-Z][A-Z0-9_]+)/g, (m) => { if (SECRET_NAME.test(m[1])) say("secret", `the setting ${m[1]}`, m.index!); });
  each(/["'`/\s]\.env(?:\.(?:local|production))?(?=["'`\s;)])/g, (m) => say("secret", ".env files", m.index!));
  for (const [re, what] of STARTUP) each(re, (m) => say("startup", what, m.index!, true));

  if (lang === "js" && /child_process|\bexeca\b|\bBun\.(?:spawn|\$)|\bDeno\.(?:Command|run)\b|["']zx["']/.test(text)) {
    let found = false;
    each(/(?<![\w$])((?:[\w$]+\.)?)(exec|execFile|spawn|execSync|spawnSync|execFileSync|fork|execa|execaSync|execAsync|execFileAsync|Command)\s*\(\s*(?:\[\s*)?(["'`]?)([^"'`\n,)]{0,120})/g, (m) => {
      // pattern.exec(text) is a text search, not a program.
      const on = m[1] || (text[m.index! - 1] === "." ? text.slice(Math.max(0, m.index! - 20), m.index!) : "");
      if (m[2] === "exec" && !m[3] && on && !/(?:^cp|child_process|childProcess)\W*$/.test(on)) return;
      if (!m[3] && !m[4].trim()) return;
      found = true;
      if (m[2] === "fork" || (!m[3] && /^process\.execPath/.test(m[4]))) say("run", "“node”", m.index!); else if (m[3]) start(m[4], m.index!); else say("run", PICKS, m.index!);
    });
    if (!found) say("run", PICKS, text.search(/child_process|execa|Bun\.|Deno\.|zx/));
  }
  if (lang === "py") each(/\b(?:subprocess\.(?:run|Popen|call|check_output|check_call|getoutput)|os\.(?:system|popen|exec[lv]p?e?|spawn\w+)|pty\.spawn|create_subprocess_(?:exec|shell))\s*\(\s*(?:\[\s*)?[rf]?(["']?)([^"'\n,\])]{0,120})/g, (m) => (m[1] ? start(m[2], m.index!) : m[2].trim() === "sys.executable" ? say("run", "“python”", m.index!) : say("run", PICKS, m.index!)));
  if (lang === "other") each(/\b(?:system|passthru|shell_exec|proc_open|popen|Start-Process)\b\s*\(?\s*(["']?)([^"'\n,)]{0,120})/g, (m) => (m[1] ? start(m[2], m.index!) : say("run", PICKS, m.index!)));
  if (lang === "sh") each(NOTABLE, (m) => say("run", `“${m[1]}”`, m.index! + m[0].indexOf(m[1])));

  each(new RegExp(RUN_TEXT, "g"), (m) => { if (lang === "js" ? !/^exec/.test(m[0]) : lang === "py") say("eval", "text as code", m.index!); });
  if (lang === "sh") each(/(?:^|[;&|]\s*|\s)eval\s+["'$]/gm, (m) => say("eval", "text as code", m.index!));

  if (lang === "js") {
    each(/\b(?:writeFile|appendFile|createWriteStream|copyFile|symlink|chmod|rename)(?:Sync)?\s*\(/g, (m) => say("write", "writes or moves files", m.index!));
    each(/\b(?:rmSync|unlink|unlinkSync|rmdir|rmdirSync|rimraf)\s*\(|\bfs\w*\.rm\s*\(/g, (m) => say("write", "deletes files", m.index!));
    each(/(?<![\w$.])fetch\s*\(|\bhttps?\.(?:request|get)\s*\(|\baxios\b\s*[.(]|\bnew\s+WebSocket\s*\(|\bnet\.(?:connect|createConnection)\s*\(|\bdns\.(?:resolve|lookup)\w*\s*\(/g, (m) => say("connect", "to the internet or your network", m.index!));
  }
  if (lang === "py") {
    each(/\bopen\s*\([^()\n]{0,160},\s*(?:mode\s*=\s*)?["'][wax]b?\+?["']|\.write_(?:text|bytes)\s*\(|\bshutil\.(?:copy\w*|move)\s*\(/g, (m) => say("write", "writes or moves files", m.index!));
    each(/\bos\.(?:remove|unlink|rmdir)\s*\(|\bshutil\.rmtree\s*\(/g, (m) => say("write", "deletes files", m.index!));
    each(/\b(?:requests|httpx)\.(?:get|post|put|request|Client|AsyncClient)\s*\(|\burlopen\s*\(|\baiohttp\.|\bsocket\.(?:socket|create_connection)\s*\(/g, (m) => say("connect", "to the internet or your network", m.index!));
  }
  if (lang === "sh") {
    each(/(?:^|[\s;&|])rm\s+-\w/gm, (m) => say("write", "deletes files", m.index!));
    each(/\/dev\/tcp\//g, (m) => say("connect", "to the internet or your network", m.index!));
  }
}

/** Everything the scripts in a folder do, once per file. */
export function behaviours(tree: Tree): Does[] {
  const out: Does[] = [];
  for (const [file, f] of tree.files) {
    const ext = extname(file).toLowerCase();
    if (!(f.script || CODE.has(ext)) || NOT_CODE.has(ext)) continue;
    if (!f.text) { if (f.hash !== EMPTY) out.push({ kind: "unread", detail: "a program that can't be read as text", file, strong: true }); continue; }
    const lang = language(file, f.text), text = plain(f.text, lang), mine = new Map<string, Does>(), starts: number[] = [];
    const lineAt = (at: number) => { // the lines are only counted when something is found
      if (!starts.length) { starts.push(0); for (let i = text.indexOf("\n"); i > -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1); }
      let lo = 0, hi = starts.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid - 1; }
      return lo + 1;
    };
    read(text, lang, (kind, detail, at, strong) => {
      const key = `${kind}\0${detail}`, had = mine.get(key);
      if (had) had.times = (had.times ?? 1) + 1; else mine.set(key, { kind, detail, file, line: lineAt(Math.max(0, at)), ...(strong ? { strong } : {}) });
    });
    out.push(...mine.values());
  }
  if (tree.packages) out.push({ kind: "unread", detail: "packages it brings along in node_modules", file: "node_modules", strong: true });
  return out;
}

const keyOf = (d: Does) => `${d.kind}\0${d.detail}`;
/** How often each thing is done, to compare with later. Holds no text from the scripts. */
export function tally(all: Does[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of all) out[keyOf(d)] = (out[keyOf(d)] ?? 0) + (d.times ?? 1);
  return out;
}

/** What is done now and wasn't before. The serious kinds also count when they happen more often than before. */
export function gained(before: Record<string, number>, after: Does[], changed: (file: string) => boolean): Does[] {
  const now = tally(after), seen = new Set<string>(), out: Does[] = [];
  for (const d of after) {
    const k = keyOf(d);
    if (seen.has(k) || !(!(k in before) || (d.strong && now[k] > before[k])) || !(d.file === "node_modules" || changed(d.file))) continue;
    seen.add(k); out.push(d);
  }
  return out.sort((a, b) => Number(Boolean(b.strong)) - Number(Boolean(a.strong)));
}
