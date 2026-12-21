// Points the three demo sites at their addresses, then rebuilds both networks.
//
// Usage:
//   node tools/set-urls.mjs --self <url> --tea <url> --dummy <url>
// Each <url> is a network URL: the site's folder, then the network name, such as
//   https://agent-background-check.vercel.app/background_check
//
// It replaces the current addresses (read from sites/background-check/js/sites.js) in
// every file that names them, so the network files, allowed_peers, link_labels, the
// page's examples and the bridge's links all agree. Then it runs the official build.
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL = process.env.AGENTIFY_SKILL_DIR || path.join(process.env.HOME, "ext/agentic-web/skills/agentify-website");
const FILES = [
  "sites/background-check/js/sites.js",
  "sites/lantern-tea-house/js/sites.js",
  "sites/lantern-tea-house/lantern_tea_house.hocon",
  "sites/lantern-tea-house/agent-manifest.json",
];

const args = process.argv.slice(2);
const wanted = {};
for (const key of ["self", "tea", "dummy"]) {
  const index = args.indexOf(`--${key}`);
  if (index < 0 || !args[index + 1]) {
    console.error("Usage: node tools/set-urls.mjs --self <url> --tea <url> --dummy <url>");
    process.exit(2);
  }
  wanted[key] = args[index + 1].replace(/\/$/, "");
  new URL(wanted[key]);
}
const current = JSON.parse((await readFile(path.join(ROOT, FILES[0]), "utf8")).match(/SITES = (\{[\s\S]*?\});/)[1]);
const pairs = [];
for (const key of Object.keys(wanted)) {
  pairs.push([current[key], wanted[key]]);
  pairs.push([new URL(current[key]).origin, new URL(wanted[key]).origin]);
}
for (const file of FILES) {
  const full = path.join(ROOT, file);
  let text = await readFile(full, "utf8");
  // Replace whole URLs first, then bare origins, through placeholders so one change
  // never feeds the next.
  pairs.forEach(([from], i) => { text = text.split(from).join(`\u0000${i}\u0000`); });
  pairs.forEach(([, to], i) => { text = text.split(`\u0000${i}\u0000`).join(to); });
  await writeFile(full, text);
  console.log(`updated ${file}`);
}
for (const [site, network] of [["background-check", "background_check"], ["lantern-tea-house", "lantern_tea_house"]]) {
  const dir = path.join(ROOT, "sites", site);
  execFileSync("node", [path.join(SKILL, "scripts/build_network.mjs"), `${network}.hocon`, "--manifest", "agent-manifest.json"], { cwd: dir, stdio: "inherit" });
}
