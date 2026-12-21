// Signs the demo vouch that Lantern Tea House publishes at /.well-known/agent-vouches.json.
//
// Usage: node tools/sign-demo-vouch.mjs [--signer "Name"]
// It reads the tea house's files from disk exactly as a check reads them over the web,
// works out the fingerprint, signs a "checked-clear" statement with a new key, and writes
// the vouch file. The private key is thrown away: the published vouch only needs the
// public key to be verified. Run it after tools/set-urls.mjs, since the fingerprint
// covers the network file, which names its partners' addresses.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TrustCheck, Vouch } from "../sites/background-check/js/trust-check.js";
import { SITES } from "../sites/background-check/js/sites.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "sites/lantern-tea-house");
const args = process.argv.slice(2);
const signer = args.includes("--signer") ? args[args.indexOf("--signer") + 1] : "Agent Background Check demo signer";
const target = TrustCheck.parseTarget(SITES.tea);

// Read the site's own files in place of fetching them. The vouch file is left out, so the
// report does not depend on the vouch it is about to sign.
const fetchFromDisk = async (url) => {
  const relative = url.slice(target.folder.length);
  if (relative.startsWith("/.well-known/agent-vouches.json")) {
    return { ok: false, status: 404, url, text: async () => "" };
  }
  try {
    const text = await readFile(path.join(SITE, relative), "utf8");
    return { ok: true, status: 200, url, text: async () => text };
  } catch {
    return { ok: false, status: 404, url, text: async () => "" };
  }
};
const report = await TrustCheck.inspect(SITES.tea, { fetch: fetchFromDisk, now: new Date() });
if (report.verdict !== "clear") {
  console.error(`The tea house's check says ${report.verdictLabel}; fix that before signing.`);
  process.exit(1);
}
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const vouch = await Vouch.sign(Vouch.statement(report, "checked-clear", signer, new Date()), pair);
const check = await Vouch.verify(vouch);
await mkdir(path.join(SITE, ".well-known"), { recursive: true });
await writeFile(path.join(SITE, ".well-known/agent-vouches.json"), `${JSON.stringify({ vouches: [vouch] }, null, 2)}\n`);
console.log(`Signed ${report.fingerprint} for ${SITES.tea} as "${signer}" (${check.signer}, verifies: ${check.ok}).`);
