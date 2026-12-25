import { test } from "vitest";
import assert from "node:assert/strict";

import { LLMError, buildRequest, complete, extractText, resolveLLMConfig } from "../src/lib/llm";

test("resolveLLMConfig validates required fields", () => {
  assert.throws(
    () => resolveLLMConfig({ provider: "deepseek", model: "", baseUrl: "https://api.deepseek.com/v1", apiKey: "k" }),
    LLMError
  );
  assert.throws(
    () => resolveLLMConfig({ provider: "deepseek", model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1", apiKey: "" }),
    /API Key/
  );
  assert.throws(
    () => resolveLLMConfig({ provider: "anthropic", model: "claude-sonnet-4-6", apiKey: "" }),
    /API Key/
  );
  assert.throws(
    () => resolveLLMConfig({ provider: "custom", model: "m", baseUrl: "", apiKey: "k" }),
    /Base URL/
  );
  // openai 缺省 baseUrl 时回落到预设地址
  assert.equal(
    resolveLLMConfig({ provider: "openai", model: "gpt-4o", baseUrl: "", apiKey: "k" }).baseUrl,
    "https://api.openai.com/v1"
  );
  const ollama = resolveLLMConfig({ provider: "ollama", model: "qwen2.5:14b", baseUrl: "http://127.0.0.1:11434/v1", apiKey: "" });
  assert.equal(ollama.provider, "ollama");
  assert.equal(resolveLLMConfig({ provider: "mock" }).provider, "mock");
});

test("buildRequest builds OpenAI-compatible request", () => {
  const req = buildRequest(
    { provider: "deepseek", model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1/", apiKey: "sk-1" },
    "sys",
    "hi"
  );
  assert.equal(req.url, "https://api.deepseek.com/v1/chat/completions");
  assert.equal((req.init.headers as Record<string, string>).Authorization, "Bearer sk-1");
  const body = JSON.parse(req.init.body as string);
  assert.equal(body.model, "deepseek-chat");
  assert.deepEqual(body.messages, [
    { role: "system", content: "sys" },
    { role: "user", content: "hi" },
  ]);
  assert.equal(body.temperature, 0.3);
});

test("buildRequest builds Anthropic request", () => {
  const req = buildRequest(
    { provider: "anthropic", model: "claude-sonnet-4-6", baseUrl: "https://api.anthropic.com", apiKey: "ak" },
    "sys",
    "hi"
  );
  assert.equal(req.url, "https://api.anthropic.com/v1/messages");
  const headers = req.init.headers as Record<string, string>;
  assert.equal(headers["x-api-key"], "ak");
  assert.equal(headers["anthropic-version"], "2023-06-01");
  assert.equal(headers["anthropic-dangerous-direct-browser-access"], "true");
  const body = JSON.parse(req.init.body as string);
  assert.equal(body.system, "sys");
  assert.equal(body.max_tokens, 5000);
  assert.deepEqual(body.messages, [{ role: "user", content: "hi" }]);
});

test("extractText handles both response shapes", () => {
  assert.equal(extractText("anthropic", { content: [{ text: "ab" }, { text: "cd" }] }), "abcd");
  assert.equal(extractText("openai", { choices: [{ message: { content: " hi " } }] }), "hi");
  assert.equal(extractText("openai", { choices: [{ message: { content: [{ type: "text", text: "yo" }] } }] }), "yo");
  assert.equal(extractText("openai", {}), "");
});

test("complete returns content with fake fetch", async () => {
  let seenUrl = "";
  const fakeFetch: any = async (url: string) => {
    seenUrl = url;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "  hello " } }] }) };
  };
  const text = await complete(
    { provider: "openai", model: "gpt-4o", baseUrl: "https://api.openai.com/v1", apiKey: "k" },
    "sys",
    "hi",
    { fetchImpl: fakeFetch }
  );
  assert.equal(text, "hello");
  assert.equal(seenUrl, "https://api.openai.com/v1/chat/completions");
});

test("complete throws on HTTP error", async () => {
  const fakeFetch: any = async () => ({ ok: false, status: 401, text: async () => "unauthorized" });
  await assert.rejects(
    () =>
      complete(
        { provider: "deepseek", model: "m", baseUrl: "https://api.deepseek.com/v1", apiKey: "k" },
        "s",
        "p",
        { fetchImpl: fakeFetch }
      ),
    /HTTP 401/
  );
});

test("complete retries without temperature when rejected", async () => {
  const bodies: any[] = [];
  let calls = 0;
  const fakeFetch: any = async (_url: string, init: any) => {
    calls++;
    bodies.push(JSON.parse(init.body));
    if (calls === 1) {
      return { ok: false, status: 400, text: async () => "Unsupported parameter: temperature" };
    }
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "ok" } }] }) };
  };
  const text = await complete(
    { provider: "openai", model: "o3", baseUrl: "https://api.openai.com/v1", apiKey: "k" },
    "s",
    "p",
    { fetchImpl: fakeFetch }
  );
  assert.equal(text, "ok");
  assert.equal(calls, 2);
  assert.ok("temperature" in bodies[0]);
  assert.ok(!("temperature" in bodies[1]));
});

test("complete throws on network error", async () => {
  const fakeFetch: any = async () => {
    throw new Error("boom");
  };
  await assert.rejects(
    () =>
      complete(
        { provider: "openai", model: "gpt-4o", baseUrl: "https://api.openai.com/v1", apiKey: "k" },
        "s",
        "p",
        { fetchImpl: fakeFetch }
      ),
    /网络错误：boom/
  );
});
