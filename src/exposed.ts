// Check 5c: files that should never be public on your websites. It asks for a short list of names, reads the first bytes to tell a real file from an error page, and keeps nothing of what it read.
import type { Home } from "./sites.js";
import type { Fetch } from "./net.js";
import type { Finding } from "./types.js";
import { mapLimit, today } from "./util.js";

const START = 4096;
const starts = (...bytes: number[]) => (b: Uint8Array) => bytes.every((x, i) => b[i] === x);
const text = (re: RegExp) => (b: Uint8Array) => { const s = new TextDecoder().decode(b).replace(/^\uFEFF/, ""); return !/^\s*<(?!\?php)/.test(s) && re.test(s); };
const ENV = text(/^\s*(?:export\s+)?[A-Z][A-Z0-9_]+\s*=/m), SQL = text(/^\s*(?:--|\/\*|(?:CREATE|INSERT|DROP|SET|BEGIN|PRAGMA|USE|LOCK)\b)/i), ZIP = starts(0x50, 0x4b, 3, 4), GZIP = starts(0x1f, 0x8b), SQLITE = text(/^SQLite format 3/);
const LISTING = (b: Uint8Array) => /<title>\s*(?:Index of|Directory listing for) \//i.test(new TextDecoder().decode(b));

/** What each kind of file gives away. */
const KINDS = {
  settings: "a settings file, which usually holds passwords and keys",
  code: "the project's git data, from which its code and history can be rebuilt",
  copy: "a copy of the database or the site",
  key: "a password or a private key",
  log: "an error log, which can show how the site works inside",
};
interface Probe { path: string; kind: keyof typeof KINDS; is: (b: Uint8Array) => boolean }
export function probes(host: string): Probe[] {
  const all = (kind: Probe["kind"], is: Probe["is"], ...paths: string[]) => paths.map((path) => ({ path, kind, is })), name = host.replace(/^www\./, "");
  return [
    ...all("settings", ENV, "/.env", "/.env.local", "/.env.production", "/.env.backup", "/.env.bak"),
    ...all("settings", text(/DB_PASSWORD/), "/wp-config.php.bak", "/wp-config.php.old", "/wp-config.php~", "/wp-config.txt"),
    ...all("settings", text(/"(?:password|connection)"/), "/config.production.json", "/.vscode/sftp.json"),
    ...all("code", text(/^(?:ref: refs\/|[0-9a-f]{40}\s*$)/), "/.git/HEAD"),
    ...all("code", SQLITE, "/.svn/wc.db"),
    ...all("copy", SQL, "/backup.sql", "/dump.sql", "/database.sql", "/db.sql", `/${name}.sql`),
    ...all("copy", GZIP, "/backup.sql.gz", "/dump.sql.gz", "/database.sql.gz", "/backup.tar.gz", `/${name}.tar.gz`),
    ...all("copy", ZIP, "/backup.zip", "/site.zip", "/www.zip", `/${name}.zip`),
    ...all("copy", SQLITE, "/database.sqlite", "/db.sqlite3", "/data.db"),
    ...all("copy", LISTING, "/backup/", "/backups/"),
    ...all("key", text(/aws_access_key_id/i), "/.aws/credentials"),
    ...all("key", text(/^-----BEGIN [A-Z ]*PRIVATE KEY-----/), "/id_rsa", "/.ssh/id_rsa", "/server.key"),
    ...all("key", text(/^[^\s:<]+:(?:\$|\{SHA\})/), "/.htpasswd"),
    ...all("log", text(/PHP (?:Notice|Warning|Fatal|Deprecated|Parse)/), "/wp-content/debug.log"),
  ];
}

async function head(r: Response): Promise<Uint8Array> {
  const out = new Uint8Array(START);
  let n = 0;
  if (!r.body) return out.slice(0, 0);
  const reader = r.body.getReader();
  try { while (n < START) { const { done, value } = await reader.read(); if (done) break; const part = value.subarray(0, START - n); out.set(part, n); n += part.length; } } finally { reader.cancel().catch(() => {}); }
  return out.slice(0, n);
}

export async function checkExposed({ host, url }: Home, f: Fetch = fetch): Promise<Finding[]> {
  const origin = new URL(url).origin, list = probes(new URL(url).hostname), common = { check: "site" as const, item: `website ${host}`, checked_at: today(), action: "review" as const };
  const unclear: string[] = [];
  let inARow = 0;
  const open = (await mapLimit(list, 2, async (p): Promise<Probe[]> => {
    const skip = (why: string) => { unclear.push(`${p.path}: ${why}`); inARow++; return []; };
    if (inARow >= 4) { unclear.push(`${p.path}: not asked, because the site stopped answering`); return []; } // the site stopped answering, so don't keep knocking
    try {
      const r = await f(origin + p.path, { redirect: "manual", signal: AbortSignal.timeout(15000), headers: { "user-agent": "maxme-watch", range: `bytes=0-${START - 1}`, "accept-encoding": "identity" } });
      // A firewall that asks a question, or a server in trouble, says nothing about the file.
      if (r.status === 429 || r.status >= 500 || r.headers.has("cf-mitigated") || r.headers.has("x-vercel-mitigated")) { await r.body?.cancel(); return skip(r.status === 429 ? "too many requests" : r.status >= 500 ? `HTTP ${r.status}` : "a firewall stopped it"); }
      inARow = 0;
      if (!r.ok) { await r.body?.cancel(); return []; }
      return p.is(await head(r)) ? [p] : [];
    } catch (e) { return skip((e as Error).name === "TimeoutError" ? "timed out" : "could not connect"); }
  })).flat();
  const out: Finding[] = [];
  if (open.length) out.push({ ...common, id: `files:${host}`, outcome: "security", change: `Anyone can download ${open.length > 1 ? `${open.length} files` : "a file"} that should not be public`, entries: open.map((p) => `${p.path}: ${KINDS[p.kind]}`),
    next: "Take it off the site first, and clear the cache of a service such as Cloudflare. Then act as if others have it: replace every password and key in it, and if it holds people's data, find out what you have to tell them." });
  if (unclear.length) out.push({ ...common, id: `unknown:files:${host}`, outcome: "unknown", change: `Not checked for public files: ${unclear.length} of ${list.length} names got no clear answer`, entries: unclear });
  return out;
}
