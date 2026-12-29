// Remote MCP servers: records each one's tools, to notice when they change.
import { listTools } from "./mcp.js";
import type { Snapshot } from "./tooling.js";
import type { Finding, Inventory } from "./types.js";
import { isObject, mapLimit, sha, today } from "./util.js";

export const toolKey = (m: Inventory["mcp"][number]) => `tools:${m.source}:${m.name}`;

export async function toolSnapshots(inv: Inventory, only?: Set<string>, list = listTools): Promise<{ items: Snapshot[]; signin: string[]; findings: Finding[] }> {
  const items: Snapshot[] = [], signin: string[] = [], findings: Finding[] = [];
  await mapLimit(inv.mcp.filter((m) => typeof m.def.url === "string" && (!only || only.has(toolKey(m)))), 6, async (m) => {
    const url = String(m.def.url), fail = (why: string) => void findings.push({ id: `unknown:${toolKey(m)}`, check: "tooling", item: `tools of MCP server ${m.name} (${m.source})`, change: `Not checked: ${why}`, outcome: "unknown", action: "review", checked_at: today() });
    // Your own keys are never sent, so a server that is set up with one counts as needing a sign-in.
    if ((isObject(m.def.headers) && Object.keys(m.def.headers).length) || m.def.headersHelper || m.def.oauth) return void signin.push(m.name);
    if (m.def.type === "sse") return; // reported separately, as an old connection type
    if (!url.trim()) return fail("its address is empty, so it isn't set up");
    if (/[$][{(]/.test(url)) return fail("its address has a variable in it");
    if (!/^https:\/\//.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url)) return fail("its address is not secure (https)");
    const r = await list(url);
    if (r.ok) items.push({ key: toolKey(m), label: `tools of MCP server ${m.name} (${m.source})`, hash: sha(url + r.hash), powers: [], files: r.tools });
    else if (r.why === "signin") signin.push(m.name); else fail(r.error);
  });
  return { items, signin: [...new Set(signin)].sort(), findings };
}
