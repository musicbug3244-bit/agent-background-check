// llm-retry.js — waits and tries again when a free model provider is busy.
//
// Free tiers (Google AI Studio, OpenRouter's :free models) often answer a chat request
// with HTTP 503 "high demand" or 429 for a few seconds. The runtime then shows an error
// and the visitor must send the message again. This wraps the page's fetch, only for
// chat-completion requests, and tries the same request again after a short wait. On
// Google AI Studio, when the chosen Flash model stays busy, the last try uses Flash-Lite.
//
// A chat completion changes nothing on any site, so sending it again is safe; site
// actions never go through here. Nothing else about the request changes, and the key
// still goes only to the provider the visitor chose.

export class LlmRetry {
  static WAITS_MS = [1500, 4000];
  static BUSY = new Set([429, 500, 502, 503, 504]);
  static GOOGLE_HOST = "generativelanguage.googleapis.com";
  static GOOGLE_FALLBACK = "models/gemini-3.5-flash-lite";

  /**
   * Wrap globalThis.fetch once.
   */
  static install() {
    if (globalThis.fetch.__llmRetry) {
      return;
    }
    const original = globalThis.fetch.bind(globalThis);
    const wrapped = (input, init) => LlmRetry.fetch(original, input, init);
    wrapped.__llmRetry = true;
    globalThis.fetch = wrapped;
  }

  /**
   * Tell whether a request is a chat completion with a body we can send again.
   */
  static isChat(url, init) {
    return Boolean(init && String(init.method || "").toUpperCase() === "POST" && typeof init.body === "string" && /\/chat\/completions(\?|$)/.test(url));
  }

  static async fetch(original, input, init) {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url || "";
    if (!LlmRetry.isChat(url, init)) {
      return original(input, init);
    }
    let response = await original(input, init);
    for (let attempt = 0; attempt < LlmRetry.WAITS_MS.length && LlmRetry.BUSY.has(response.status); attempt += 1) {
      if (init.signal?.aborted) {
        break;
      }
      await LlmRetry.wait(LlmRetry.WAITS_MS[attempt], init.signal);
      const last = attempt === LlmRetry.WAITS_MS.length - 1;
      response = await original(input, last ? LlmRetry.fallback(url, init) : init);
    }
    return response;
  }

  /**
   * On Google AI Studio, the last try asks Flash-Lite instead of a busy Flash model.
   */
  static fallback(url, init) {
    try {
      if (new URL(url).hostname !== LlmRetry.GOOGLE_HOST) {
        return init;
      }
      const body = JSON.parse(init.body);
      if (typeof body.model !== "string" || /flash-lite/.test(body.model)) {
        return init;
      }
      body.model = LlmRetry.GOOGLE_FALLBACK;
      return { ...init, body: JSON.stringify(body) };
    } catch {
      return init;
    }
  }

  static wait(ms, signal) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener?.("abort", () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
    });
  }
}
