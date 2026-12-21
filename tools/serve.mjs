// Serves one demo site for local checks, with the headers its host sends in production
// (see each site's vercel.json): CORS on the public agent files, the vouch file included,
// and the sandbox worker's Content-Security-Policy.
//
// Usage: node tools/serve.mjs <site folder> --port 8080 [--host 127.0.0.1]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const args = process.argv.slice(2);
const root = path.resolve(args[0]);
const port = Number(args[args.indexOf("--port") + 1] || 8080);
const host = args.includes("--host") ? args[args.indexOf("--host") + 1] : "127.0.0.1";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

function isPublic(urlPath) {
  return /^\/(agent-manifest\.json|links\.json|agent-mcp\.json|[A-Za-z0-9_-]+\.network\.json|\.well-known\/[A-Za-z0-9_-]+\.json)$/.test(urlPath);
}

createServer(async (request, response) => {
  let urlPath = decodeURIComponent(new URL(request.url, "http://x").pathname);
  if (urlPath.endsWith("/")) urlPath += "index.html";
  const file = path.join(root, urlPath);
  if (!file.startsWith(root)) { response.writeHead(403).end(); return; }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error("not a file");
    const headers = { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" };
    if (isPublic(urlPath)) headers["Access-Control-Allow-Origin"] = "*";
    if (urlPath === "/runtime/sandbox-worker.js") headers["Content-Security-Policy"] = WORKER_CSP;
    response.writeHead(200, headers);
    response.end(await readFile(file));
  } catch {
    const headers = { "Content-Type": "text/plain" };
    if (isPublic(urlPath)) headers["Access-Control-Allow-Origin"] = "*";
    response.writeHead(404, headers).end("Not found");
  }
}).listen(port, host, () => console.log(`Serving ${root} at http://${host.includes(":") ? `[${host}]` : host}:${port}/`));
