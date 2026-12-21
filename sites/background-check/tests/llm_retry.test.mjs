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

test("last try on Google AI Studio uses Flash-Lite", async () => {
  const { fn, calls } = fakeFetch([503, 503, 200]);
  const res = await LlmRetry.fetch(fn, GOOGLE, chat("models/gemini-3.8-flash"));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 3);
  assert.equal(JSON.parse(calls[1].body).model, "models/gemini-3.8-flash");
  assert.equal(JSON.parse(calls[2].body).model, LlmRetry.GOOGLE_FALLBACK);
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
