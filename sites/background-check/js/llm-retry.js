// llm-retry.js — waits and tries again when a free model provider is busy or stalls.
//
// Free tiers (Google AI Studio, OpenRouter's :free models) often answer a chat request
// with HTTP 503 "high demand" or 429, or accept it and then send nothing for a long
// time. The runtime then shows an error, or the message runs out of its 90 seconds.
// This wraps the page's fetch, only for chat-completion requests:
// - a busy answer (429, 500, 502, 503, 504) is sent again after a short wait;
// - an answer whose first bytes don't arrive in time is stopped and sent again;
// - on Google AI Studio, the tries after the first use a Flash-Lite model;
// - on Google AI Studio, an answer that stops mid-sentence is asked for once more.
//   Gemini sometimes ends a stream early while saying it finished normally, so its
//   answer is read whole before the runtime gets it.
//
// A chat completion changes nothing on any site, so sending it again is safe; site
// actions never go through here. The key still goes only to the provider the visitor
// chose, and nothing else about the request changes.

export class LlmRetry {
  static WAITS_MS = [1500, 4000];
  static FIRST_BYTES_MS = 18000;
  static BUSY = new Set([429, 500, 502, 503, 504]);
  static GOOGLE_HOST = "generativelanguage.googleapis.com";
  static GOOGLE_FALLBACK = "models/gemini-3.5-flash-lite";
  static GOOGLE_SECOND_FALLBACK = "models/gemini-3.1-flash-lite";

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
    const retryInit = LlmRetry.fallback(url, init);
    let response = await LlmRetry.attempt(original, input, init);
    for (let i = 0; i < LlmRetry.WAITS_MS.length && LlmRetry.BUSY.has(response.status); i += 1) {
      if (init.signal?.aborted) {
        break;
      }
      await LlmRetry.wait(LlmRetry.WAITS_MS[i], init.signal);
      if (init.signal?.aborted) {
        break;
      }
      response = await LlmRetry.attempt(original, input, retryInit);
    }
    if (response.ok && LlmRetry.isGoogle(url)) {
      response = await LlmRetry.wholeAnswer(original, input, init, response);
    }
    return response;
  }

  static isGoogle(url) {
    try {
      return new URL(url).hostname === LlmRetry.GOOGLE_HOST;
    } catch {
      return false;
    }
  }

  /**
   * Read a streamed answer whole. If it stops mid-sentence, ask once more and keep the
   * second answer when it looks finished. Either way the runtime gets a complete stream.
   */
  static async wholeAnswer(original, input, init, response) {
    const text = await response.text();
    if (!LlmRetry.looksCut(text) || init.signal?.aborted) {
      return LlmRetry.replay(text, response);
    }
    try {
      const again = await LlmRetry.attempt(original, input, init);
      if (again.ok) {
        const second = await again.text();
        if (!LlmRetry.looksCut(second)) {
          return LlmRetry.replay(second, again);
        }
      }
    } catch (error) {
      if (init.signal?.aborted) {
        throw error;
      }
    }
    return LlmRetry.replay(text, response);
  }

  static replay(text, response) {
    return new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers });
  }

  /**
   * Tell whether a streamed chat answer stopped early: it has text, no tool call, and
   * either no finish reason, a length stop, or text that ends mid-sentence.
   */
  static looksCut(sse) {
    let content = "";
    let finish = null;
    let tools = false;
    for (const line of sse.split("\n")) {
      const data = line.startsWith("data:") ? line.slice(5).trim() : "";
      if (!data || data === "[DONE]") {
        continue;
      }
      try {
        const choice = JSON.parse(data).choices?.[0];
        content += choice?.delta?.content || "";
        tools = tools || Boolean(choice?.delta?.tool_calls?.length);
        finish = choice?.finish_reason || finish;
      } catch {
        return false;
      }
    }
    const tail = content.trimEnd();
    if (!tail || tools) {
      return false;
    }
    if (!finish || /length|max_tokens/i.test(finish)) {
      return true;
    }
    return !/[.!?:)\]}"'`*_|>…。！？]$/u.test(tail);
  }

  /**
   * Send once. Resolve when the first bytes of the answer arrive, or with a 504 answer
   * when they don't arrive in time. The visitor's own stop still throws as before.
   */
  static async attempt(original, input, init) {
    const controller = new AbortController();
    const outer = init.signal;
    const onOuterAbort = () => controller.abort(outer.reason);
    if (outer?.aborted) {
      controller.abort(outer.reason);
    } else {
      outer?.addEventListener?.("abort", onOuterAbort, { once: true });
    }
    let slow = false;
    const timer = setTimeout(() => {
      slow = true;
      controller.abort(new DOMException("The AI provider did not start answering in time.", "TimeoutError"));
    }, LlmRetry.FIRST_BYTES_MS);
    try {
      const response = await original(input, { ...init, signal: controller.signal });
      if (!response.ok || !response.body) {
        return response;
      }
      const reader = response.body.getReader();
      const first = await reader.read();
      const body = new ReadableStream({
        start(sink) {
          if (first.done) {
            sink.close();
          } else {
            sink.enqueue(first.value);
          }
        },
        async pull(sink) {
          const { value, done } = await reader.read();
          if (done) {
            sink.close();
          } else {
            sink.enqueue(value);
          }
        },
        cancel(reason) {
          return reader.cancel(reason);
        },
      });
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (error) {
      if (slow && !outer?.aborted) {
        return LlmRetry.slowAnswer();
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * The answer a stalled try gives: a 504, so it is tried again, and if it was the last
   * try the visitor reads why.
   */
  static slowAnswer() {
    const seconds = Math.round(LlmRetry.FIRST_BYTES_MS / 1000);
    const message = `The AI provider did not start answering within ${seconds} seconds.`;
    return new Response(JSON.stringify({ error: { message } }), { status: 504, headers: { "Content-Type": "application/json" } });
  }

  /**
   * On Google AI Studio, tries after the first ask a Flash-Lite model other than the
   * busy one. Other providers get the same request again.
   */
  static fallback(url, init) {
    try {
      if (new URL(url).hostname !== LlmRetry.GOOGLE_HOST) {
        return init;
      }
      const body = JSON.parse(init.body);
      if (typeof body.model !== "string") {
        return init;
      }
      const current = body.model.replace(/^models\//, "");
      body.model = current === LlmRetry.GOOGLE_FALLBACK.replace(/^models\//, "") ? LlmRetry.GOOGLE_SECOND_FALLBACK : LlmRetry.GOOGLE_FALLBACK;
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
