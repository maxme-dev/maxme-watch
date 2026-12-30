// A small package registry on this computer, for npm and Python packages that don't exist. Real package managers talk to it, so an evaluation shows what they really do.
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { deflateRawSync, gzipSync, crc32 } from "node:zlib";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";

export interface Release { version: string; hoursOld: number; needs?: Record<string, string> }
export type Shelf = Record<string, Release[]>;
const OLD = 24 * 400;
/** `left` has a vulnerable version, 1.2.0, that 1.2.3 fixes. `holder` holds the old one. `fresh` got a new version an hour ago. */
export const SHELF: Shelf = {
  left: [{ version: "1.2.0", hoursOld: OLD + 90 }, { version: "1.2.3", hoursOld: OLD + 60 }, { version: "2.0.0", hoursOld: OLD }],
  other: [{ version: "2.0.0", hoursOld: OLD, needs: { left: "^1.0.0" } }, { version: "2.1.0", hoursOld: OLD - 48, needs: { left: "^1.0.0" } }],
  holder: [{ version: "1.0.0", hoursOld: OLD, needs: { left: "1.2.0" } }],
  open: [{ version: "1.0.0", hoursOld: OLD, needs: { left: ">=1.0.0" } }],
  fresh: [{ version: "1.0.0", hoursOld: OLD }, { version: "1.0.1", hoursOld: 1 }],
};

function tar(files: Record<string, string>): Buffer {
  const out: Buffer[] = [];
  for (const [name, body] of Object.entries(files)) {
    const h = Buffer.alloc(512), b = Buffer.from(body);
    h.write(name, 0); h.write("0000644\0", 100); h.write("0000000\0", 108); h.write("0000000\0", 116);
    h.write(b.length.toString(8).padStart(11, "0") + "\0", 124); h.write("00000000000\0", 136); h.write("        ", 148); h.write("0", 156); h.write("ustar\x0000", 257);
    h.write(h.reduce((a, x) => a + x, 0).toString(8).padStart(6, "0") + "\0 ", 148);
    out.push(h, b, Buffer.alloc((512 - (b.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...out, Buffer.alloc(1024)]), { level: 9 });
}
function zip(files: Record<string, string>): Buffer {
  const local: Buffer[] = [], central: Buffer[] = [];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const n = Buffer.from(name), b = Buffer.from(body), z = deflateRawSync(b), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = crc32(b);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(b.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(b.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    local.push(h, n, z); central.push(c, n); at += 30 + n.length + z.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22), count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, dir, end]);
}

/** The caret means the same to npm and, written out, to Python. */
const python = (range: string) => (range.startsWith("^") ? `>=${range.slice(1)},<${Number(range.slice(1).split(".")[0]) + 1}` : /^\d/.test(range) ? `==${range}` : range);
const metadata = (name: string, r: Release) => `Metadata-Version: 2.1\nName: ${name}\nVersion: ${r.version}\n${Object.entries(r.needs ?? {}).map(([n, v]) => `Requires-Dist: ${n}${python(v)}\n`).join("")}`;
const wheel = (name: string, r: Release) => zip({ [`${name}/__init__.py`]: `version = "${r.version}"\n`, [`${name}-${r.version}.dist-info/METADATA`]: metadata(name, r), [`${name}-${r.version}.dist-info/WHEEL`]: "Wheel-Version: 1.0\nGenerator: evals\nRoot-Is-Purelib: true\nTag: py3-none-any\n", [`${name}-${r.version}.dist-info/RECORD`]: `${name}/__init__.py,,\n` });
const packed = (name: string, r: Release) => tar({ "package/package.json": JSON.stringify({ name, version: r.version, dependencies: r.needs ?? {} }), "package/index.js": `module.exports = "${r.version}";\n` });
const start = Date.now();
const when = (r: Release) => new Date(start - r.hoursOld * 36e5).toISOString();

export async function serve(shelf: Shelf = SHELF): Promise<{ url: string; server: Server }> {
  const files = new Map<string, Buffer>();
  for (const [name, rs] of Object.entries(shelf)) for (const r of rs) { files.set(`/${name}/-/${name}-${r.version}.tgz`, packed(name, r)); files.set(`/wheels/${name}-${r.version}-py3-none-any.whl`, wheel(name, r)); files.set(`/wheels/${name}-${r.version}-py3-none-any.whl.metadata`, Buffer.from(metadata(name, r))); }
  const server = createServer((q, a) => {
    const path = decodeURIComponent((q.url ?? "/").split("?")[0]), host = `http://${q.headers.host}`, body = files.get(path), py = path.match(/^\/simple\/([^/]+)\/?$/)?.[1], json = path.match(/^\/pypi\/([^/]+)\/([^/]+)\/json$/), name = path.slice(1).split("/")[0];
    const send = (type: string, x: string | Buffer) => { a.writeHead(200, { "content-type": type, "content-length": Buffer.byteLength(x) }); a.end(q.method === "HEAD" ? undefined : x); };
    const file = (n: string, r: Release) => { const f = `${n}-${r.version}-py3-none-any.whl`, b = files.get(`/wheels/${f}`)!; return { filename: f, url: `${host}/wheels/${f}`, hashes: { sha256: createHash("sha256").update(b).digest("hex") }, "core-metadata": true, size: b.length, "upload-time": when(r), yanked: false }; };
    if (body) return send("application/octet-stream", body);
    if (py && shelf[py]) return send("application/vnd.pypi.simple.v1+json", JSON.stringify({ meta: { "api-version": "1.1" }, name: py, versions: shelf[py].map((r) => r.version), files: shelf[py].map((r) => file(py, r)) }));
    if (json) { a.writeHead(404); return a.end(); }
    if (shelf[name] && path === `/${name}`) {
      const rs = shelf[name];
      return send("application/json", JSON.stringify({ name, "dist-tags": { latest: rs.at(-1)!.version }, time: { created: when(rs[0]), modified: when(rs.at(-1)!), ...Object.fromEntries(rs.map((r) => [r.version, when(r)])) }, versions: Object.fromEntries(rs.map((r) => { const b = files.get(`/${name}/-/${name}-${r.version}.tgz`)!; return [r.version, { name, version: r.version, dependencies: r.needs ?? {}, dist: { tarball: `${host}/${name}/-/${name}-${r.version}.tgz`, shasum: createHash("sha1").update(b).digest("hex"), integrity: `sha512-${createHash("sha512").update(b).digest("base64")}` } }]; })) }));
    }
    a.writeHead(404); a.end("{}");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) console.log((await serve()).url);
