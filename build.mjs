import { build } from "esbuild";
import { copyFileSync } from "node:fs";
await build({ entryPoints: ["src/cli.ts"], outfile: "plugin/watch.mjs", bundle: true, platform: "node", target: "node20", format: "esm", legalComments: "none" });
copyFileSync("LICENSE", "plugin/LICENSE");
copyFileSync("NOTICE.md", "plugin/NOTICE.md");
copyFileSync("README.md", "plugin/README.md");
console.log("built plugin/watch.mjs");
