// Evaluates the fixes that Watch makes by itself. Run: npm run evals:fixes
// Each case is a small project made for it. "fix" cases have one right answer, and Watch has to reach it. "leave" cases look alike, but Watch has to keep its hands off and say why.
// The package managers are real and talk to a registry on this computer. Only git's look at GitHub is played back, except in the live part.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { addWaiting, pinActions, type Changed } from "../src/changes.js";
import { applyPackage, route, type Run } from "../src/fix.js";
import { VERSION } from "../src/mcp.js";
import { readRepo } from "../src/repos.js";
import type { Finding } from "../src/types.js";
import { checkWorkflows } from "../src/workflows.js";

process.env.PATH = `${resolve("evals/tools/node_modules/.bin")}${delimiter}${process.env.PATH}`;
const home = realpathSync(mkdtempSync(join(tmpdir(), "watch-evals-")));
/** Poetry leaves folders that can't be written to, and those can't be emptied. A link is never followed. */
const writable = (dir: string): void => { chmodSync(dir, 0o700); for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) writable(join(dir, e.name)); };
const clear = () => { writable(home); rmSync(home, { recursive: true, force: true }); };
Object.assign(process.env, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), MAXME_WATCH_DIR: join(home, ".maxme-watch"), POETRY_VIRTUALENVS_PATH: join(home, "venvs"), CI: "true", COREPACK_ENABLE_STRICT: "0", YARN_ENABLE_TELEMETRY: "0" });
for (const k of Object.keys(process.env)) if (/^(?:npm|bun|uv|poetry|pnpm)_config_|^YARN_HTTPS?_PROXY$/i.test(k)) delete process.env[k];
// The registry and each group of cases have a process of their own, because waiting for a package manager stops everything else in this one.
const part = process.argv.find((a) => a.startsWith("--part="))?.slice(7), shop = part ? undefined : spawn(process.execPath, ["--import", "tsx", resolve("evals/registry.mts")], { stdio: ["ignore", "pipe", "inherit"] });
const url = process.env.EVAL_REGISTRY ?? (await new Promise<string>((done, fail) => { shop!.stdout!.once("data", (x) => done(String(x).trim())); shop!.once("exit", () => fail(new Error("the registry stopped"))); }));

type Files = Record<string, string>;
interface Case { feature: Feature; name: string; want: "fix" | "leave"; tool?: string; files: Files; setup?: string[][]; go: (dir: string) => Promise<Outcome>; right?: (dir: string, was: Files) => string | null }
type Feature = "GitHub Actions" | "Waiting time" | "Package updates";
interface Outcome { changed: boolean; why: string }
interface Score { feature: Feature; name: string; want: string; got: "right" | "wrong change" | "missed" | "skipped"; say: string; ms: number }

const sh: Run = (cmd, args, cwd) => { const r = spawnSync(cmd, args, { cwd, encoding: "utf8", input: "", timeout: 120000 }); return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "", missing: (r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT", timedOut: false }; };
const must = (cmd: string[], cwd: string) => { const r = sh(cmd[0], cmd.slice(1), cwd); if (r.code !== 0) throw new Error(`${cmd.join(" ")}: ${(r.out + r.err).slice(-600)}`); return r.out; };
const read = (d: string, f: string) => (existsSync(join(d, f)) ? readFileSync(join(d, f), "utf8") : "");
/** Every file git would share, except packages. */
const snapshot = (d: string): Files => Object.fromEntries(must(["git", "ls-files", "-co", "--exclude-standard"], d).split("\n").filter((f) => f && !f.startsWith("node_modules/")).map((f) => [f, read(d, f)]));
/** The lines that are new and gone, as a check that nothing else moved. */
const delta = (a: string, b: string) => { const x = a.split("\n"), y = b.split("\n"); return { gone: x.filter((l) => !y.includes(l)), added: y.filter((l) => !x.includes(l)) }; };

// ---- GitHub Actions

const S = { v4: "a".repeat(40), v3: "b".repeat(40), main: "c".repeat(40), tagObject: "d".repeat(40) };
const REFS = [`${S.main}\trefs/heads/main`, `${S.main}\trefs/heads/both`, `${S.v3}\trefs/tags/both`, `${S.tagObject}\trefs/tags/v4`, `${S.v4}\trefs/tags/v4^{}`, `${S.v4}\trefs/tags/v4.2.1`, `${S.v3}\trefs/tags/v3`, `${S.v3}\trefs/tags/v3.9.0`, `${S.v3}\trefs/tags/v3.10.0`, `${S.v3}\trefs/tags/nightly`].join("\n");
const played: Run = (cmd, args, cwd) => (cmd === "git" && args[0] === "ls-remote" ? { code: /\/gone\//.test(args.at(-1)!) ? 128 : 0, out: REFS, missing: false, timedOut: false } : sh(cmd, args, cwd));
const flow = (...uses: string[]) => `name: ci\non: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n${uses.map((u) => `      - ${u}\n        with:\n          token: x\n`).join("")}`;
const pin = (dir: string, go: Run = played): Outcome => { const x: Changed = pinActions(readRepo(dir), go); return { changed: x.done.length > 0, why: x.left.join("; ") }; };
/** `to` is the whole line that has to be there. Nothing else may change. */
const action = (name: string, uses: string, to?: string, at = ".github/workflows/ci.yml"): Case => ({
  feature: "GitHub Actions", name, want: to ? "fix" : "leave", files: { [at]: flow(uses) }, go: async (d) => pin(d),
  right: (d, was) => { const c = delta(was[at], read(d, at)); return c.gone.join() !== `      - ${uses}` || c.added.join() !== `      - ${to}` ? `wrong line: ${c.added.join(" | ")}` : checkWorkflows([readRepo(d)]).some((f) => f.id.endsWith(":unpinned")) ? "the check still finds it" : null; },
});
const actions: Case[] = [
  action("major version", "uses: acme/tool@v4", `uses: acme/tool@${S.v4} # v4.2.1`),
  action("the newest exact name wins", "uses: acme/tool@v3", `uses: acme/tool@${S.v3} # v3.10.0`),
  action("exact version", "uses: acme/tool@v4.2.1", `uses: acme/tool@${S.v4} # v4.2.1`),
  action("in quotes", 'uses: "acme/tool@v4"', `uses: "acme/tool@${S.v4}" # v4.2.1`),
  action("keeps a comment", "uses: acme/tool@v4 # needed for the release", `uses: acme/tool@${S.v4} # v4.2.1 needed for the release`),
  action("replaces an old version comment", "uses: acme/tool@v4 # v4.0.0", `uses: acme/tool@${S.v4} # v4.2.1`),
  action("folder inside a repository", "uses: acme/tool/sub/dir@v4", `uses: acme/tool/sub/dir@${S.v4} # v4.2.1`),
  action("shared workflow", "uses: acme/tool/.github/workflows/build.yml@v4", `uses: acme/tool/.github/workflows/build.yml@${S.v4} # v4.2.1`),
  action("version without numbers", "uses: acme/tool@nightly", `uses: acme/tool@${S.v3} # v3.10.0`),
  action("the project's own action file", "uses: acme/tool@v4", `uses: acme/tool@${S.v4} # v4.2.1`, ".github/actions/build/action.yml"),
  action("follows a branch", "uses: acme/tool@main"),
  action("a version and a branch with one name", "uses: acme/tool@both"),
  action("version that doesn't exist", "uses: acme/tool@v9"),
  action("short commit", "uses: acme/tool@aaaaaaa"),
  action("repository that is gone", "uses: gone/tool@v4"),
  action("already fixed", `uses: acme/tool@${S.v4} # v4.2.1`),
  action("GitHub's own", "uses: actions/setup-node@v4"),
  action("in the project itself", "uses: ./.github/actions/build"),
  action("container image", "uses: docker://alpine:3.20"),
  action("needs its version name", "uses: slsa-framework/slsa-github-generator/.github/workflows/generator_generic_slsa3.yml@v4"),
  action("in a comment", "# uses: acme/tool@v4"),
  { ...action("in a test example", "uses: acme/tool@v4"), files: { "fixtures/.github/workflows/ci.yml": flow("uses: acme/tool@v4") } },
];

// ---- The package managers

const YARN = "4.19.0", yarnrc = `npmRegistryServer: "${url}"\nunsafeHttpWhitelist:\n  - 127.0.0.1\nenableTelemetry: false\nnodeLinker: node-modules\n`;
const pkg = (deps: Files, more: object = {}) => `${JSON.stringify({ name: "app", version: "1.0.0", ...more, dependencies: deps }, null, 2)}\n`;
const py = (deps: string[], more = "") => `[project]\nname = "app"\nversion = "0.1.0"\nrequires-python = ">=3.9"\ndependencies = [${deps.map((d) => `"${d}"`).join(", ")}]\n${more}`;
const uvIndex = `\n[[tool.uv.index]]\nurl = "${url}/simple/"\ndefault = true\n`, poetrySource = `\n[tool.poetry]\npackage-mode = false\n\n[[tool.poetry.source]]\nname = "local"\nurl = "${url}/simple/"\npriority = "primary"\n`;
interface Kit { lock: string; files: (deps: Files) => Files; install: string[]; frozen: string[] }
const range = (n: string, v: string) => (v.startsWith("^") ? `${n}>=${v.slice(1)},<${Number(v[1]) + 1}` : /^\d/.test(v) ? `${n}==${v}` : `${n}${v}`), list = (d: Files) => Object.entries(d).map(([n, v]) => range(n, v));
const KITS: Record<string, Kit> = {
  npm: { lock: "package-lock.json", files: (d) => ({ "package.json": pkg(d), ".npmrc": `registry=${url}/\n` }), install: ["npm", "install", "--no-audit", "--no-fund"], frozen: ["npm", "ci", "--no-audit", "--no-fund"] },
  pnpm: { lock: "pnpm-lock.yaml", files: (d) => ({ "package.json": pkg(d), ".npmrc": `registry=${url}/\n` }), install: ["pnpm", "install", "--no-frozen-lockfile"], frozen: ["pnpm", "install", "--frozen-lockfile"] },
  yarn: { lock: "yarn.lock", files: (d) => ({ "package.json": pkg(d, { packageManager: `yarn@${YARN}` }), ".yarnrc.yml": yarnrc, "yarn.lock": "" }), install: ["yarn", "install", "--no-immutable"], frozen: ["yarn", "install", "--immutable"] },
  bun: { lock: "bun.lock", files: (d) => ({ "package.json": pkg(d), "bunfig.toml": `[install]\nregistry = "${url}"\n` }), install: ["bun", "install"], frozen: ["bun", "install", "--frozen-lockfile"] },
  uv: { lock: "uv.lock", files: (d) => ({ "pyproject.toml": py(list(d), uvIndex) }), install: ["uv", "lock"], frozen: ["uv", "sync", "--locked"] },
  poetry: { lock: "poetry.lock", files: (d) => ({ "pyproject.toml": py(list(d), poetrySource) }), install: ["poetry", "lock"], frozen: ["poetry", "install"] },
};
const versions = (d: string) => readRepo(d).locked.map((p) => `${p.name}@${p.version}`).sort();
const deps = (tool: string, d: Files) => KITS[tool].files(d);

// ---- Waiting time: the setting is right when the real tool then skips the version from an hour ago, and before it didn't.

const wait = async (d: string): Promise<Outcome> => { const x = await addWaiting(readRepo(d), sh); return { changed: x.done.length > 0, why: x.left.join("; ") }; };
/** Adds `fresh` to a copy, and says which version the tool takes. */
function takes(d: string, tool: string): string {
  const copy = mkdtempSync(join(home, "try-")), k = KITS[tool];
  for (const [f, b] of Object.entries(snapshot(d))) { mkdirSync(dirname(join(copy, f)), { recursive: true }); writeFileSync(join(copy, f), b); }
  if (existsSync(join(copy, "package.json"))) { const j = JSON.parse(read(copy, "package.json")); j.dependencies.fresh = "^1.0.0"; writeFileSync(join(copy, "package.json"), JSON.stringify(j, null, 2)); }
  else writeFileSync(join(copy, "pyproject.toml"), read(copy, "pyproject.toml").replace("dependencies = [", 'dependencies = ["fresh>=1.0.0", '));
  must(["git", "init", "-q"], copy); must(k.install, copy);
  return versions(copy).filter((x) => x.startsWith("fresh@")).join();
}
const waits = (tool: string, name: string, extra: (f: Files) => Files = (f) => f, want: Case["want"] = "fix"): Case => ({
  feature: "Waiting time", name: `${tool}: ${name}`, want, tool, files: extra(deps(tool, { left: "^1.0.0" })), setup: [KITS[tool].install], go: wait,
  right: (d, was) => {
    const now = snapshot(d), other = Object.keys(now).filter((f) => now[f] !== (was[f] ?? "")).flatMap((f) => delta(was[f] ?? "", now[f]).gone.map((l) => `${f}: ${l}`));
    if (other.length) return `lines went missing: ${other.join(" | ")}`;
    must(KITS[tool].frozen, d);
    const before = mkdtempSync(join(home, "was-")); for (const [f, b] of Object.entries(was)) writeFileSync(join(before, f), b); must(["git", "init", "-q"], before);
    const a = takes(before, tool), b = takes(d, tool);
    return a !== "fresh@1.0.1" ? `the case is wrong: it took ${a} before` : b !== "fresh@1.0.0" ? `the tool still takes ${b}` : null;
  },
});
const waiting: Case[] = [
  waits("npm", "no setting"), waits("npm", "settings file without a last line break", (f) => ({ ...f, ".npmrc": f[".npmrc"].trimEnd() })), waits("pnpm", "no workspace file"), waits("pnpm", "workspace file with other settings", (f) => ({ ...f, "pnpm-workspace.yaml": "packages:\n  - .\n" })),
  waits("yarn", "no setting", (f) => ({ ...f, "package.json": f["package.json"].replace(YARN, "4.12.0"), ".yarnrc.yml": `${yarnrc}yarnPath: ${resolve("evals/tools/node_modules/yarn-older/bin/yarn.js")}\n` })), waits("bun", "table is there"), waits("uv", "no table"), waits("uv", "table with other settings", (f) => ({ "pyproject.toml": f["pyproject.toml"].replace("\n[[tool.uv.index]]", "\n[tool.uv]\nmanaged = true\n\n[[tool.uv.index]]") })), waits("poetry", "no settings file"),
  waits("npm", "a shorter wait, set on purpose", (f) => ({ ...f, ".npmrc": `${f[".npmrc"]}min-release-age=0.5\n` }), "leave"), waits("npm", "already waits", (f) => ({ ...f, ".npmrc": `${f[".npmrc"]}min-release-age=3\n` }), "leave"), waits("pnpm", "switched off", (f) => ({ ...f, "pnpm-workspace.yaml": "minimumReleaseAge: 0\n" }), "leave"),
  { ...waits("npm", "settings file that git leaves out", (f) => ({ ...f, ".gitignore": ".npmrc\nnode_modules\n" }), "leave") }, waits("yarn", "version of Yarn unknown", (f) => ({ ...f, "package.json": f["package.json"].replace(`"packageManager": "yarn@${YARN}",`, "") }), "leave"),
  waits("uv", "would move a package that is already there", (f) => ({ "pyproject.toml": f["pyproject.toml"].replace('"left>=1.0.0,<2"', '"fresh"') }), "leave"),
];

// ---- Package updates: `left` 1.2.0 is vulnerable, 1.2.3 is the fix, 2.0.0 is a major version.

const bad = (eco: "npm" | "PyPI"): Finding => ({ id: `security:${eco}:left@1.2.0`, check: "package", item: "left 1.2.0", change: "", outcome: "security", action: "update", checked_at: "", installed: "1.2.0", available: "1.2.3" });
const isPy = (tool: string) => ["uv", "poetry"].includes(tool);
/** Starts with 1.2.0 in the lock file, and then lets the project ask for what the case says. */
const update = (tool: string, name: string, first: Files, then: Files, want: Case["want"], more: (f: Files) => Files = (f) => f): Case => ({
  feature: "Package updates", name: `${tool}: ${name}`, want, tool, files: more(deps(tool, first)), setup: [KITS[tool].install],
  go: async (d) => {
    for (const f of ["package.json", "pyproject.toml"]) if (existsSync(join(d, f))) writeFileSync(join(d, f), deps(tool, then)[f]);
    const again = tool === "uv" || tool === "poetry" ? KITS[tool].install : tool === "bun" ? ["bun", "install", "--lockfile-only"] : KITS[tool].install; must(again, d);
    // Yarn takes the newest version for a range it hasn't seen, so it is told to keep the old one.
    if (tool === "yarn") for (const r of ["^1.2.0", "^1.0.0", ">=1.0.0"]) if (read(d, "yarn.lock").includes(`"left@npm:${r}":`)) must(["yarn", "set", "resolution", `left@npm:${r}`, "npm:1.2.0"], d);
    if (!versions(d).includes("left@1.2.0")) throw new Error(`the case is wrong: ${versions(d)}`);
    must(["git", "add", "-A"], d); before.set(d, { files: snapshot(d), versions: versions(d) });
    const why = applyPackage(d, readRepo(d).files, route(bad(isPy(tool) ? "PyPI" : "npm")), sh);
    // Watch puts everything back when it stops, so a reason counts as leaving it alone.
    if (why) must(["git", "checkout-index", "-a", "-f"], d);
    return { changed: !why, why: why ?? "" };
  },
  right: (d) => {
    const was = before.get(d)!, now = versions(d), left = now.filter((x) => x.startsWith("left@"));
    if (left.join() !== "left@1.2.3") return `left is now ${left}`;
    const others = [was.versions, now].map((x) => x.filter((y) => !y.startsWith("left@")).join());
    if (others[0] !== others[1]) return `other packages moved: ${others.join(" to ")}`;
    const files = Object.entries(snapshot(d)).filter(([f, b]) => b !== was.files[f]).map(([f]) => f).filter((f) => ![KITS[tool].lock, "package.json", "pyproject.toml"].includes(f));
    if (files.length) return `other files changed: ${files}`;
    must(KITS[tool].frozen, d);
    return null;
  },
});
const before = new Map<string, { files: Files; versions: string[] }>();
const updates: Case[] = ["npm", "pnpm", "yarn", "bun", "uv", "poetry"].flatMap((t): Case[] => [
  update(t, "the project lists it", { left: "1.2.0" }, { left: "^1.2.0" }, "fix"),
  ...(t === "pnpm" ? [] : [update(t, "another package brings it in", { left: "1.2.0", other: "2.0.0" }, { other: "2.0.0" }, "fix")]),
  update(t, "another package holds the old one", { holder: "1.0.0" }, { holder: "1.0.0" }, "leave"),
  ...(t === "pnpm" ? [] : [update(t, t === "uv" ? "a loose range, held to the exact fix" : "a loose range would jump a major version", { left: "1.2.0", open: "1.0.0" }, { open: "1.0.0" }, t === "uv" ? "fix" : "leave")]),
]);
updates.push(
  update("yarn", "installed packages kept in git", { left: "1.2.0" }, { left: "^1.2.0" }, "leave", (f) => ({ ...f, ".yarnrc.yml": yarnrc.replace("node-modules", "pnp") })),
  { feature: "Package updates", name: "yarn 1: can't change only the lock file", want: "leave", files: { "package.json": pkg({ left: "^1.2.0" }), "yarn.lock": '# yarn lockfile v1\n\n\nleft@^1.2.0:\n  version "1.2.0"\n' }, go: async (d) => { const why = applyPackage(d, readRepo(d).files, route(bad("npm")), sh); return { changed: !why, why: why ?? "" }; } },
);

// ---- Running them

const have = new Map<string, boolean>();
const there = (tool: string) => { if (!have.has(tool)) { const v = sh(tool, ["--version"], home).out.match(/\d+\.\d+\.\d+/)?.[0]; have.set(tool, Boolean(v) && !(tool === "yarn" && v!.startsWith("1."))); if (v) used[tool] = v; } return have.get(tool)!; };
const used: Record<string, string> = {};
let ok = true;

async function score(c: Case): Promise<Score> {
  const start = Date.now(), end = (got: Score["got"], say = ""): Score => ({ feature: c.feature, name: c.name, want: c.want, got, say: say.split(home).join("~").slice(0, 400), ms: Date.now() - start });
  if (c.tool && !there(c.tool)) return end("skipped", `${c.tool} isn't installed here`);
  const d = mkdtempSync(join(home, "case-"));
  for (const [f, b] of Object.entries({ ".gitignore": "node_modules\n.venv\n.yarn\n", ...c.files })) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), b); }
  must(["git", "init", "-q"], d);
  for (const s of c.setup ?? []) must(s, d);
  must(["git", "add", "-A"], d);
  let was = snapshot(d);
  const out = await c.go(d);
  was = before.get(d)?.files ?? was;
  if (c.want === "leave") {
    const now = snapshot(d), moved = Object.keys({ ...was, ...now }).filter((f) => was[f] !== now[f]);
    return out.changed || moved.length ? end("wrong change", `changed ${moved.join(", ")}`) : end("right", out.why);
  }
  if (!out.changed) return end("missed", out.why);
  const wrong = c.right?.(d, was) ?? null;
  return wrong ? end("wrong change", wrong) : end("right");
}

/** Real actions. Git fetches the version itself and says which commit it got, so a mistake in reading its list of versions shows. The last one is a branch. */
const LIVE = ["pnpm/action-setup@v4", "docker/login-action@v3", "docker/build-push-action@v6", "aws-actions/configure-aws-credentials@v4", "softprops/action-gh-release@v2", "astral-sh/setup-uv@v6", "oven-sh/setup-bun@v2", "peter-evans/create-pull-request@v7", "codecov/codecov-action@v5", "ruby/setup-ruby@v1"];
async function live(): Promise<Score[]> {
  return Promise.all(LIVE.map(async (what): Promise<Score> => {
    const start = Date.now(), d = mkdtempSync(join(home, "live-")), f = ".github/workflows/ci.yml", [name, ref] = what.split("@");
    mkdirSync(join(d, ".github/workflows"), { recursive: true }); writeFileSync(join(d, f), flow(`uses: ${what}`)); must(["git", "init", "-q"], d);
    const x = pin(d, sh), wrote = read(d, f).match(new RegExp(`${name}@([a-f\\d]{40}) # (\\S+)`)), sha = (r: string) => (sh("git", ["fetch", "-q", "--depth", "1", "--filter=tree:0", "--no-tags", `https://github.com/${name}`, `refs/tags/${r}`], d).code === 0 ? sh("git", ["rev-parse", "FETCH_HEAD^{commit}"], d).out.trim() : "");
    if (what === LIVE.at(-1)) return { feature: "GitHub Actions", name: `live: ${what}`, want: "leave", got: wrote ? "wrong change" : "right", say: x.why, ms: Date.now() - start };
    const real = sha(ref), label = wrote ? sha(wrote[2]) : "", ok = Boolean(wrote) && wrote![1] === real && label === real;
    return { feature: "GitHub Actions", name: `live: ${what}`, want: "fix", got: ok ? "right" : wrote ? "wrong change" : "missed", say: ok ? `# ${wrote![2]}` : `${x.why} wrote ${wrote?.[1]}, git fetched ${real}`, ms: Date.now() - start };
  }));
}

const only = process.argv.slice(2).find((a) => !a.startsWith("--")), cases = [...actions, ...waiting, ...updates].filter((c) => !only || `${c.feature} ${c.name}`.toLowerCase().includes(only.toLowerCase()));
const mine = (c: Case, p: string) => (c.tool ?? "none") === p, scores: Score[] = [];
if (part) {
  if (part === "live") scores.push(...(await live()));
  else for (const c of cases.filter((x) => mine(x, part))) scores.push(await score(c).catch((e): Score => ({ feature: c.feature, name: c.name, want: c.want, got: "wrong change", say: `the case stopped: ${(e as Error).message}`.slice(0, 700), ms: 0 })));
  writeFileSync(process.env.EVAL_OUT!, JSON.stringify({ scores, used })); clear(); process.exit(0);
}
await Promise.all([...new Set(cases.map((c) => c.tool ?? "none")), ...(process.argv.includes("--live") ? ["live"] : [])].map((p) => new Promise<void>((done) => {
  const out = join(home, `${p}.json`);
  // The person's own PATH, but none of their settings.
  spawn(process.execPath, ["--import", "tsx", resolve("evals/fixes.mts"), ...process.argv.slice(2), `--part=${p}`], { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, EVAL_REGISTRY: url, EVAL_OUT: out } }).once("exit", () => { const x = existsSync(out) ? (JSON.parse(readFileSync(out, "utf8")) as { scores: Score[]; used: Record<string, string> }) : undefined; if (!x) { console.error(`The part ${p} stopped`); process.exitCode = 1; ok = false; } else { scores.push(...x.scores); Object.assign(used, x.used); } done(); });
})));
shop!.kill(); clear();

/** The marks that a kind of fix has to reach before it is released. */
const PASS = { fixed: 1, wrong: 0 };
const rows = (["GitHub Actions", "Waiting time", "Package updates"] as Feature[]).flatMap((feature) => {
  const mine = scores.filter((s) => s.feature === feature), ran = mine.filter((s) => s.got !== "skipped"), fix = ran.filter((s) => s.want === "fix"), leave = ran.filter((s) => s.want === "leave"), n = (xs: Score[], g: Score["got"]) => xs.filter((s) => s.got === g).length;
  if (!mine.length) return [];
  const row = { feature, fixed: n(fix, "right"), toFix: fix.length, left: n(leave, "right"), toLeave: leave.length, wrong: n(ran, "wrong change"), skipped: mine.length - ran.length }, pass = !row.skipped && row.wrong <= PASS.wrong && row.fixed >= PASS.fixed * row.toFix && row.left === row.toLeave;
  ok &&= pass;
  return [{ ...row, pass }];
});
for (const s of scores.filter((x) => x.got !== "right" || process.argv.includes("--all"))) console.log(`${s.got}: ${s.feature}, ${s.name}${s.say ? `\n    ${s.say}` : ""}`);
console.log(`\n| Kind of fix | Fixed right | Left alone right | Wrong changes | Skipped | Result |\n| --- | --- | --- | --- | --- | --- |\n${rows.map((r) => `| ${r.feature} | ${r.fixed} of ${r.toFix} | ${r.left} of ${r.toLeave} | ${r.wrong} | ${r.skipped} | ${r.pass ? "pass" : "FAIL"} |`).join("\n")}\n\nTools: ${Object.entries(used).map(([t, v]) => `${t} ${v}`).join(", ") || "none"}`);
if (process.argv.includes("--save") && !only) writeFileSync(resolve(`evals/results/fixes-${VERSION}.json`), `${JSON.stringify({ watch: VERSION, date: new Date().toISOString().slice(0, 10), tools: used, rows, cases: scores.map(({ ms, ...s }) => s).sort((a, b) => `${a.feature}${a.name}`.localeCompare(`${b.feature}${b.name}`)) }, null, 1)}\n`);
process.exit(ok ? 0 : 1);
