// Runs the background check over every agent site in the agentic-web project's published
// Agentic Websites list, and writes what it found.
//
// Usage:
//   node tools/survey.mjs [--list <file or url>] [--out <file.md>] [--json <file.json>]
//                         [--concurrency <n>] [--timeout <ms>]
//
// This is the project's own evaluation set. Rules that are only ever run against the
// fixtures in this repository look perfect; run them over prose nobody wrote for them and
// the false positives show up. Re-run it after any change to the rules, and read the quote
// behind every new finding before believing it.
//
// It reads each site's public agent-manifest.json, network file, links.json and vouches,
// the way any calling browser may: plain GETs, no cookies, no key, nothing sent about you.
// A site that is down or blocks other origins is reported as unreadable, not as a problem
// with the site's contents.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TrustCheck } from "../sites/background-check/js/trust-check.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIST = "https://raw.githubusercontent.com/cognizant-ai-labs/agentic-web/main/docs/agentic_websites.md";
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const list = option("--list", LIST);
const outFile = option("--out", null);
const jsonFile = option("--json", null);
const concurrency = Math.max(1, Number(option("--concurrency", 12)));
const timeout = Math.max(1000, Number(option("--timeout", 15000)));

/**
 * The sites to check: every row of the list whose Agent URL names a network file.
 *
 * :param text: The Agentic Websites markdown table.
 * :return: [{name, url}], url being the network URL the runtime would call.
 */
function targets(text) {
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("|")) {
      continue;
    }
    const cells = line.split("|");
    const found = /https:\/\/[^)\s]+\.network\.json/.exec(line);
    if (!found || cells.length < 3) {
      continue;
    }
    rows.push({ name: cells[2].trim(), url: found[0].replace(/\.network\.json$/, "") });
  }
  return rows;
}

const text = /^https?:/.test(list)
  ? await (await fetch(list)).text()
  : await readFile(path.resolve(ROOT, list), "utf8");
const rows = targets(text);
if (!rows.length) {
  console.error(`No sites with a network URL in ${list}.`);
  process.exit(1);
}
console.error(`Checking ${rows.length} sites from ${list}, ${concurrency} at a time…`);

const now = new Date();
const results = [];
let next = 0;
async function worker() {
  while (next < rows.length) {
    const row = rows[next++];
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), timeout);
    try {
      const report = await TrustCheck.inspect(row.url, {
        fetch: (url, options) => fetch(url, { ...options, signal: stop.signal }),
        now,
      });
      const problems = (report.findings || []).filter((item) => item.level === "danger" || item.level === "caution");
      results.push({
        ...row,
        verdict: report.verdict,
        counts: report.counts,
        findings: problems.map((item) => ({ level: item.level, rule: item.id, title: item.title, quote: (item.evidence && item.evidence[0] && item.evidence[0].quote) || "" })),
      });
    } catch (error) {
      results.push({ ...row, verdict: "error", counts: null, findings: [], error: String(error && error.message || error).slice(0, 120) });
    } finally {
      clearTimeout(timer);
    }
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
results.sort((a, b) => a.name.localeCompare(b.name));

const count = {};
for (const item of results) {
  count[item.verdict] = (count[item.verdict] || 0) + 1;
}
const rules = {};
for (const item of results) {
  for (const finding of item.findings) {
    rules[finding.rule] = (rules[finding.rule] || 0) + 1;
  }
}
const day = now.toISOString().slice(0, 10);
const order = ["do_not_call", "call_with_care", "clear", "unreadable", "error"];
const sorted = Object.entries(count).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
const lines = [
  `# Field survey, ${day}`,
  "",
  `${results.length} sites from the agentic-web project's [Agentic Websites](${LIST}) list,`,
  `checked with \`${TrustCheck.RULES_VERSION}\`. Reproduce it with \`node tools/survey.mjs\`.`,
  "",
  "| Verdict | Sites |",
  "| --- | --- |",
  ...sorted.map(([key, value]) => `| ${key} | ${value} |`),
  "",
  "## Rules that fired",
  "",
  "| Rule | Sites |",
  "| --- | --- |",
  ...Object.entries(rules).sort((a, b) => b[1] - a[1]).map(([key, value]) => `| \`${key}\` | ${value} |`),
  "",
  "## Every site that was not clear",
  "",
  "| Site | Verdict | Findings |",
  "| --- | --- | --- |",
  ...results
    .filter((item) => item.verdict !== "clear")
    .map((item) => `| ${item.name} | ${item.verdict} | ${item.findings.map((f) => `\`${f.rule}\``).join(", ") || (item.error ? `(${item.error})` : "—")} |`),
  "",
];
const report = lines.join("\n");
if (outFile) {
  await writeFile(path.resolve(ROOT, outFile), report);
}
if (jsonFile) {
  await writeFile(path.resolve(ROOT, jsonFile), `${JSON.stringify({ day, rules: TrustCheck.RULES_VERSION, results }, null, 2)}\n`);
}
console.log(outFile ? `${report}\nWritten to ${outFile}.` : report);
