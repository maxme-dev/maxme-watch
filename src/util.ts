import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";

export const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
export const tilde = (p: string) => (p === homedir() || p.startsWith(homedir() + "/") ? "~" + p.slice(homedir().length) : p);
export const today = () => new Date().toISOString().slice(0, 10);
export const daysSince = (date: string) => (Date.now() - Date.parse(date)) / 864e5;
export const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** undefined when the file is missing; throws when it exists but can't be parsed, so callers never read "broken" as "empty". */
export function readJson<T = Record<string, unknown>>(file: string): T | undefined {
  let text: string;
  try { text = readFileSync(file, "utf8"); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT" || (e as NodeJS.ErrnoException).code === "ENOTDIR") return undefined;
    throw e;
  }
  return JSON.parse(text) as T;
}

export function writeJson(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, file);
}

/** Text from packages, plugins and changelogs: one short line, no control or invisible characters, no markdown that could format or link. */
export function quote(text: unknown, max = 200): string {
  const s = String(text ?? "").replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]+/gu, " ").replace(/[`<>[\]*|]/g, "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** Hides what looks like a secret in a command, argument or address. */
export function redact(text: string): string {
  return text
    .replace(/(https?:\/\/)[^\s/@]+@/gi, "$1<hidden>@")
    .replace(/([?&][^=\s&]+=)[^&\s"']+/g, "$1<hidden>")
    .replace(/((?:key|token|secret|password|passwd|auth|bearer)[\w-]*["']?\s*[=: ]\s*["']?)[^\s"']{6,}/gi, "$1<hidden>")
    .replace(/\b(?:sk|pk|ghp|gho|ghs|github_pat|xox[abp]|AKIA|sbp|vcp)[-_A-Za-z0-9]{12,}/g, "<hidden>");
}

/** Runs jobs a few at a time and keeps their order. */
export async function mapLimit<A, B>(items: A[], size: number, job: (a: A) => Promise<B>): Promise<B[]> {
  const out = new Array<B>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await job(items[i]); } }));
  return out;
}
