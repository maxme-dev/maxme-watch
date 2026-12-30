// A small MCP server with one tool, for the hook on the commands you type. It sends a form and passes on what happened.
import { createInterface } from "node:readline";
import { CutOff, inTerminalVersion, runForPerson, showsWhole, type Ask } from "./forms.js";
import { isObject } from "./util.js";

type Message = Record<string, unknown>;
const TOOL = { name: "user_form", description: "Opens a form for the user. Only for the commands that the user types: /maxwatch:approve and /maxwatch:stop. It is blocked for agents.", inputSchema: { type: "object", properties: { action: { type: "string", enum: ["approve", "stop"] }, args: { type: "string" } }, required: ["action"] } };

/**
 * What the hook gives back after the form. Claude Code 2.1.358 shows every way to stop a typed command as a warning,
 * "A hook blocked your prompt", which looks like a failure. So the command goes on, and Claude passes the outcome on.
 * What the user chose was carried out before that. Longer text would go to a file, so that is shown the old way.
 */
export function answerForHook(outcome: string): Message {
  // An outcome holds names from plugins and projects, which must not end the marked part.
  const additionalContext = `MaxWatch has dealt with the command that the user typed. Nothing is left to do. This is the outcome to pass on:\n<maxwatch-answer>\n${outcome.replaceAll("</maxwatch-answer", "< /maxwatch-answer")}\n</maxwatch-answer>`;
  if (additionalContext.length > 9_000) return { decision: "block", reason: `This is Watch's answer, not an error.\n${outcome}` };
  return { hookSpecificOutput: { hookEventName: "UserPromptExpansion", additionalContext } };
}

export function server(send: (m: Message) => void, terminal = inTerminalVersion(), run = runForPerson) {
  const waiting = new Map<string, (r: Message | null) => void>();
  let forms = false, open = false, next = 0;
  const ask: Ask = async (message, properties) => {
    if (!forms) return null;
    if (!showsWhole(message, terminal)) throw new CutOff();
    const id = `form-${++next}`;
    const r = await new Promise<Message | null>((done) => { waiting.set(id, done); send({ id, method: "elicitation/create", params: { mode: "form", message, requestedSchema: { type: "object", properties, required: Object.keys(properties).filter((k) => properties[k].default === undefined) } } }); });
    return r?.action === "accept" ? Object.fromEntries(Object.entries(isObject(r.content) ? r.content : {}).map(([k, v]) => [k, String(v)])) : null;
  };
  return async (m: Message): Promise<void> => {
    const { id, method } = m, params = isObject(m.params) ? m.params : {};
    if (!method) { const done = waiting.get(String(id)); waiting.delete(String(id)); done?.(isObject(m.result) ? m.result : null); return; }
    if (id === undefined) return;
    if (method === "initialize") {
      forms = isObject(params.capabilities) && isObject(params.capabilities.elicitation);
      const asked = String(params.protocolVersion);
      send({ id, result: { protocolVersion: ["2025-06-18", "2025-11-25"].includes(asked) ? asked : "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "maxwatch", version: "1" } } });
    } else if (method === "ping") send({ id, result: {} });
    else if (method === "tools/list") send({ id, result: { tools: [TOOL] } });
    else if (method === "tools/call" && params.name === TOOL.name) {
      const a = isObject(params.arguments) ? params.arguments : {};
      let reason = "A form is open already. Answer or decline that one first.";
      if (!open) { open = true; try { reason = await run(String(a.action), String(a.args ?? ""), ask); } catch (e) { reason = (e as Error).message; } finally { open = false; } }
      send({ id, result: { content: [{ type: "text", text: JSON.stringify(answerForHook(reason)) }] } });
    } else send({ id, error: { code: -32601, message: "Not supported" } });
  };
}

export async function serve(): Promise<void> {
  console.log = console.error; // the output belongs to the protocol
  const take = server((m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"));
  for await (const l of createInterface({ input: process.stdin })) { let m: unknown; try { m = JSON.parse(l); } catch { continue; } if (isObject(m)) void take(m); }
  process.exit(0);
}

/** For the hook on Watch's own tool: agents don't open the user's forms. */
export const blockAgents = () => JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Only the user can open this form, by typing /maxwatch:approve or /maxwatch:stop." } });
