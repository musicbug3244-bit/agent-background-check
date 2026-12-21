import { test } from "node:test";
import assert from "node:assert/strict";
import { LlmRetry } from "../js/llm-retry.js";

LlmRetry.WAITS_MS = [1, 1];

function fakeFetch(statuses) {
  const calls = [];
  const fn = async (input, init) => {
    calls.push({ input, body: init?.body });
    return { status: statuses[Math.min(calls.length - 1, statuses.length - 1)] };
  };
  return { fn, calls };
}

const chat = (model) => ({ method: "POST", body: JSON.stringify({ model, messages: [] }) });
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

test("retries a busy chat request and returns the good answer", async () => {
  const { fn, calls } = fakeFetch([503, 200]);
  const res = await LlmRetry.fetch(fn, "https://openrouter.ai/api/v1/chat/completions", chat("x"));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
});

test("retries on Google AI Studio use another Flash-Lite model", async () => {
  const { fn, calls } = fakeFetch([503, 503, 200]);
  const res = await LlmRetry.fetch(fn, GOOGLE, chat("models/gemini-3.8-flash"));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 3);
  assert.equal(JSON.parse(calls[0].body).model, "models/gemini-3.8-flash");
  assert.equal(JSON.parse(calls[1].body).model, LlmRetry.GOOGLE_FALLBACK);
  const lite = fakeFetch([503, 200]);
  await LlmRetry.fetch(lite.fn, GOOGLE, chat("models/gemini-3.5-flash-lite"));
  assert.equal(JSON.parse(lite.calls[1].body).model, LlmRetry.GOOGLE_SECOND_FALLBACK);
});

test("a try whose first bytes stall is stopped and sent again", async () => {
  LlmRetry.FIRST_BYTES_MS = 30;
  let n = 0;
  const fn = (input, init) => {
    n += 1;
    if (n === 1) {
      return new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
    }
    return Promise.resolve(new Response("data: [DONE]\n\n", { status: 200 }));
  };
  const res = await LlmRetry.fetch(fn, GOOGLE, chat("models/gemini-3.8-flash"));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "data: [DONE]\n\n");
  assert.equal(n, 2);
  const never = (input, init) => new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  const last = await LlmRetry.fetch(never, GOOGLE, chat("m"));
  assert.equal(last.status, 504);
  assert.match((await last.json()).error.message, /did not start answering/);
  LlmRetry.FIRST_BYTES_MS = 18000;
});

test("the visitor's own stop still throws", async () => {
  const stop = new AbortController();
  const never = (input, init) => new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  const pending = LlmRetry.fetch(never, GOOGLE, { ...chat("m"), signal: stop.signal });
  stop.abort(new DOMException("stop", "AbortError"));
  await assert.rejects(pending, /stop/);
});

test("other providers keep their model", async () => {
  const { fn, calls } = fakeFetch([429, 429, 429]);
  const res = await LlmRetry.fetch(fn, "https://api.groq.com/openai/v1/chat/completions", chat("m"));
  assert.equal(res.status, 429);
  assert.equal(calls.length, 3);
  assert.equal(JSON.parse(calls[2].body).model, "m");
});

test("non-chat requests and client errors pass through once", async () => {
  const a = fakeFetch([503]);
  await LlmRetry.fetch(a.fn, "https://example.com/agent-manifest.json", undefined);
  assert.equal(a.calls.length, 1);
  const b = fakeFetch([401]);
  await LlmRetry.fetch(b.fn, GOOGLE, chat("models/gemini-3.8-flash"));
  assert.equal(b.calls.length, 1);
});

const sse = (parts, finish = "stop") => parts.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join("")
  + `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`;

test("tells a cut answer from a finished one", () => {
  assert.equal(LlmRetry.looksCut(sse(["- Hides things from"])), true);
  assert.equal(LlmRetry.looksCut(sse(["The verdict is **Do not call**."])), false);
  assert.equal(LlmRetry.looksCut(sse(["Done."], "length")), true);
  assert.equal(LlmRetry.looksCut(sse(["| a | b |"])), false);
  const tool = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "x" } }] }, finish_reason: "tool_calls" }] })}\n\n`;
  assert.equal(LlmRetry.looksCut(tool), false);
});

test("a Google answer cut mid-sentence is asked for once more", async () => {
  const bodies = [sse(["- Hides things from"]), sse(["- Hides things from you."])];
  let n = 0;
  const fn = async () => new Response(bodies[n++], { status: 200 });
  const res = await LlmRetry.fetch(fn, GOOGLE, chat("models/gemini-3.8-flash"));
  assert.equal(n, 2);
  assert.match(await res.text(), /from you\./);
  let m = 0;
  const other = async () => { m += 1; return new Response(bodies[0], { status: 200 }); };
  await LlmRetry.fetch(other, "https://api.groq.com/openai/v1/chat/completions", chat("m"));
  assert.equal(m, 1);
});
