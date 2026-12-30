import "./home.js";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkSecrets, secretsIn } from "../src/code.js";
import { KINDS } from "../src/keykinds.js";
import { readRepo } from "../src/repos.js";
import { checkKeys } from "../src/sitekeys.js";
import { MADE, mix } from "./made-keys.js";

const names = (line: string, file?: "env" | "yaml") => secretsIn(line, file).map((s) => s.name);
const folder = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "mw-keys-"));
  for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), body); }
  return root;
};

test("kinds of key: each is recognized by its shape, under one name", () => {
  assert.deepEqual(Object.keys(MADE).sort(), KINDS.map((k) => k.name).sort(), "every kind has an example here");
  for (const [name, keys] of Object.entries(MADE)) for (const k of keys) for (const line of [`start("${k}");`, `VALUE=${k}`, `  - ${k}`]) assert.deepEqual(names(line), [name], `${name}: ${line.slice(0, 40)}`);
});

test("kinds of key: look-alikes and placeholders are left alone", () => {
  for (const s of [
    "glpat-your-token-goes-here-now", "glft-side-panel-with-long-class-name", `hf_${"a".repeat(34)}`, "hf_transformers_model_name_or_path_x", "rnd_generateRandomNumberInRangeX", `EAAA${mix(300)}`, `data:font/woff2;base64,d09GMgABAAAAAA+EAAA${mix(60)}/`,
    "xai-org-grok-prompts-main-ask-grok-system-prompt-and-other-long-file-names-v2-with-words", "AKIA0189ABCDEFGHIJKL", "figd_component_name_with_words_only_in_it_ok", `gsk_${"x".repeat(52)}`, `AIza${"X".repeat(35)}`, "sk-or-v1-<your key>", `sha512-${mix(86)}==`, "path.to.atlasv1.module", "https://discord.com/api/webhooks/{id}/{token}", `pk_live_${mix(24)}`, `phc_${mix(43)}`,
  ]) assert.deepEqual(names(`x = ${s}`).filter((n) => !n.startsWith("Possible")), [], s);
});

test("keys written without quotes, as a fallback or in an address", () => {
  const possible = ["Possible key or password"], address = ["Possible password in a web address"];
  for (const s of [`api_key: ${mix(32)}`, `  - client-secret: ${mix(32)} # old`, `DB_PASSWORD: ${mix(20)}`]) { assert.deepEqual(names(s, "yaml"), possible, s); assert.deepEqual(names(s), [], "only in a YAML file"); }
  for (const s of [`process.env.JWT_SECRET || "${mix(32)}"`, `process.env["JWT_SECRET"] ?? '${mix(32)}'`, `os.environ.get("APP_SECRET", "${mix(32)}")`, `os.getenv('API_TOKEN', '${mix(32)}')`]) assert.deepEqual(names(s), possible, s);
  assert.deepEqual(names(`git clone https://deploy:${mix(20)}@git.acme.test/x.git`), address);
  for (const s of ["api_key: ${{ secrets.API_KEY }}", "token: $TOKEN_FROM_THE_ENVIRONMENT", "secretName: my-app-secret-name-1", "password: !vault some-long-value-1", "token_url: https://acme.test/oauth2/token/v1", "access_key: {{ .Values.accessKey1 }}"]) assert.deepEqual(names(s, "yaml"), [], s);
  for (const s of [`process.env.NEXT_PUBLIC_API_KEY || "${mix(32)}"`, 'process.env.TOKEN || "development-token"', 'setCookie("token", "/some/path/to/file1")', "https://user:password@acme.test/x", "https://acme.test:8443/a@b", "https://${user}:${password}@acme.test", "https://x-access-token:${{ github.token }}@github.com"]) assert.deepEqual(names(s), [], s);
});

test("Google keys: a note, in code and on a website, because many are public on purpose", async () => {
  const key = MADE["Google API key"][0], found = checkSecrets([readRepo(folder({ "src/map.ts": `load("${key}");\n`, "src/pay.ts": `pay("${MADE["Groq key"][0]}");\n` }))]);
  assert.deepEqual(found.map((f) => [f.item.split(" in ")[0], f.outcome]).sort(), [["Google API key", "notice"], ["Groq key", "security"]]);
  const at = { host: "acme.test", url: "https://acme.test/" } as Parameters<typeof checkKeys>[0];
  const site = await checkKeys(at, [{ url: at.url, html: `<script>load("${key}");ask("${MADE["OpenRouter key"][0]}")</script>` } as Parameters<typeof checkKeys>[1][0]], (async () => new Response("")) as typeof fetch);
  assert.deepEqual(site.map((f) => [f.id, f.outcome]), [["keys:acme.test", "security"], ["keys-open:acme.test", "notice"]]);
  assert.ok(!JSON.stringify([found, site]).includes(key.slice(4)), "the key itself is never in a finding");
});
