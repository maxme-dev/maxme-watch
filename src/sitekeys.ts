// Check 5d: secret keys that your websites hand to every visitor. It reads the pages and the script files on the site's own address, only looks for the shape of a key, and never tries one.
import { liveSecrets, OPEN_KEY, OPEN_NEXT } from "./code.js";
import type { Fetch } from "./net.js";
import { ownScripts, type Page } from "./pages.js";
import { readText, type Home } from "./sites.js";
import type { Finding } from "./types.js";
import { mapLimit, today } from "./util.js";

const FILES = 150;
export async function checkKeys({ host, url }: Home, pages: Page[], f: Fetch = fetch): Promise<Finding[]> {
  const origin = new URL(url).origin, common = { check: "site" as const, item: `website ${host}`, checked_at: today(), action: "replace" as const };
  const found = new Map<string, { test: boolean; open: boolean; places: Set<string> }>(), files = new Set<string>();
  const look = (text: string, where: string) => { for (const s of liveSecrets(text)) { const x = found.get(s.name) ?? { test: s.test, open: s.open, places: new Set() }; x.places.add(where); found.set(s.name, x); } };
  for (const p of pages) if ("html" in p) {
    look(p.html, `the page ${new URL(p.url).pathname}`);
    for (const s of ownScripts(p.html, p.url)) files.add(s);
  }
  const all = [...files];
  let unread = Math.max(0, all.length - FILES), inARow = 0;
  await mapLimit(all.slice(0, FILES), 4, async (file) => {
    if (inARow >= 4) { unread++; return; } // the site stopped answering, so don't keep knocking
    const miss = () => { unread++; inARow++; };
    try {
      let to = file;
      for (let hop = 0; hop < 4; hop++) {
        const r = await f(to, { redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "user-agent": "maxme-watch" } });
        if (r.status >= 300 && r.status < 400) {
          const next = new URL(r.headers.get("location") ?? "", to);
          await r.body?.cancel();
          if (next.origin !== origin) return; // someone else's address
          to = next.href; continue;
        }
        if (r.status === 404 || r.status === 410) { inARow = 0; await r.body?.cancel(); return; }
        if (!r.ok) { await r.body?.cancel(); return miss(); }
        const { text, whole } = await readText(r);
        inARow = 0;
        look(text, new URL(file).pathname);
        if (!whole) unread++;
        return;
      }
      miss();
    } catch { miss(); }
  });
  const out: Finding[] = [], entries = (want: (x: { test: boolean; open: boolean }) => boolean) => [...found].filter(([, x]) => want(x)).map(([name, x]) => { const at = [...x.places].sort(); return `${name}, in ${at[0]}${at.length > 1 ? ` and ${at.length - 1} more` : ""}`; }).sort();
  const live = entries((x) => !x.test && !x.open), test = entries((x) => x.test), open = entries((x) => x.open);
  if (live.length) out.push({ ...common, id: `keys:${host}`, outcome: "security", entries: live, change: `It hands every visitor ${live.length > 1 ? `${live.length} kinds of secret key` : "a secret key"}`,
    next: "Act as if others have it: make a new one, switch the old one off, and look at what it was used for. Then move the code that needs it to the server. Taking it off the page is not enough. If the page only shows a made-up key, as in a manual, hide this one." });
  if (test.length) out.push({ ...common, id: `keys-test:${host}`, outcome: "notice", entries: test, change: "It hands every visitor a test key. That costs no money, but a live key in the same place would be public too",
    next: "Move the code that needs it to the server before you switch to a live key." });
  if (open.length) out.push({ ...common, action: "review", id: `keys-open:${host}`, outcome: "notice", entries: open, change: OPEN_KEY, next: OPEN_NEXT });
  const lost = pages.filter((p) => "failed" in p).length;
  if (unread || lost) out.push({ ...common, action: "review", id: `unknown:keys:${host}`, outcome: "unknown", change: `Not checked for keys: ${[lost && `${lost} of ${pages.length} pages`, unread && `${unread} of ${all.length} script files`].filter(Boolean).join(" and ")} could not be read in full` });
  return out;
}
