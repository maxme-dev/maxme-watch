// Asks a remote MCP server for its list of tools, without signing in and without calling any tool.
import { sha, isObject } from "./util.js";
import type { Fetch } from "./net.js";

/** The version of Watch. */
export const VERSION = "0.14.0";
const MODERN = "2026-07-28", LEGACY = "2025-06-18", CLIENT = { name: "maxme-watch", version: VERSION }, LIMIT = 8 * 1024 * 1024;
export type ToolList = { ok: true; tools: Record<string, string>; hash: string } | { ok: false; why: "signin" | "failed"; error: string };
type Reply = { status: number; body?: Record<string, unknown>; session?: string };

const canon = (x: unknown): unknown => (Array.isArray(x) ? x.map(canon) : isObject(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);

/** The answer to one request, from plain JSON or from an event stream that may stay open. */
async function read(r: Response, id: number): Promise<Record<string, unknown> | undefined> {
  if (!r.body) return undefined;
  const stream = /text\/event-stream/i.test(r.headers.get("content-type") ?? ""), reader = r.body.getReader(), dec = new TextDecoder();
  let text = "", size = 0;
  const parse = (s: string) => { try { const j: unknown = JSON.parse(s); return isObject(j) ? j : undefined; } catch { return undefined; } };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (value) { size += value.length; if (size > LIMIT) return undefined; text += dec.decode(value, { stream: true }); }
      if (stream) {
        const events = text.split(/\r?\n\r?\n/);
        text = done ? "" : events.pop()!;
        for (const e of events) { const j = parse(e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n")); if (j && j.id === id) return j; }
      }
      if (done) return stream ? undefined : parse(text);
    }
  } finally { reader.cancel().catch(() => {}); }
}

export async function listTools(url: string, f: Fetch = fetch): Promise<ToolList> {
  let id = 0;
  const post = async (method: string, params: Record<string, unknown>, headers: Record<string, string>, note = false): Promise<Reply> => {
    const mine = ++id;
    const r = await f(url, { method: "POST", signal: AbortSignal.timeout(20000), headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": "maxme-watch", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", ...(note ? {} : { id: mine }), method, params }) });
    if (note) { await r.body?.cancel(); return { status: r.status }; }
    return { status: r.status, body: await read(r, mine).catch(() => undefined), session: r.headers.get("mcp-session-id") ?? undefined };
  };
  const all = async (headers: Record<string, string>, meta: Record<string, unknown>): Promise<Reply & { tools?: unknown[] }> => {
    const tools: unknown[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const r = await post("tools/list", { ...meta, ...(cursor ? { cursor } : {}) }, headers), res = r.body?.result;
      if (!isObject(res) || !Array.isArray(res.tools)) return r;
      tools.push(...res.tools);
      if (typeof res.nextCursor !== "string" || !res.nextCursor) return { ...r, tools };
      cursor = res.nextCursor;
    }
    return { status: 0 };
  };
  try {
    let r = await all({ "mcp-protocol-version": MODERN, "mcp-method": "tools/list" }, { _meta: { "io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientInfo": CLIENT, "io.modelcontextprotocol/clientCapabilities": {} } });
    if (!r.tools && r.status !== 401 && r.status !== 403) {
      // An older server: it wants a handshake first.
      const hi = await post("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: CLIENT }, {}), res = hi.body?.result;
      if (hi.status === 401 || hi.status === 403) r = hi;
      else if (isObject(res)) {
        const headers: Record<string, string> = { "mcp-protocol-version": String(res.protocolVersion ?? LEGACY), ...(hi.session ? { "mcp-session-id": hi.session } : {}) };
        await post("notifications/initialized", {}, headers, true);
        if (isObject(res.capabilities) && !res.capabilities.tools) r = { status: 200, tools: [] } as typeof r; else r = await all(headers, {});
        if (hi.session) await f(url, { method: "DELETE", headers, signal: AbortSignal.timeout(5000) }).then((x) => x.body?.cancel()).catch(() => {});
      }
    }
    if (r.status === 401 || r.status === 403) return { ok: false, why: "signin", error: "needs a sign-in" };
    if (!r.tools) return { ok: false, why: "failed", error: r.status >= 400 ? `HTTP ${r.status}` : "it did not give a list of tools" };
    const tools: Record<string, string> = {};
    for (const t of r.tools) if (isObject(t) && typeof t.name === "string") tools[t.name] = sha(JSON.stringify(canon({ title: t.title, description: t.description, inputSchema: t.inputSchema, outputSchema: t.outputSchema, annotations: t.annotations })));
    return { ok: true, tools, hash: sha(JSON.stringify(canon(tools))) };
  } catch (e) { return { ok: false, why: "failed", error: (e as Error).name === "TimeoutError" ? "timed out" : "could not connect" }; }
}
