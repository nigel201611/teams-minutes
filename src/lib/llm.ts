// LLM 调用：Anthropic 与 OpenAI 兼容接口（DeepSeek / OpenAI / Ollama / 自定义）。

import { PROVIDER_PRESETS } from "./constants";
import type { FetchLike, Settings } from "./types";

export class LLMError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LLMError";
  }
}

export interface LLMConfig {
  provider: string;
  model: string;
  baseUrl: string;
  apiKey: string;
}

export interface LLMRequest {
  url: string;
  bodyObj: Record<string, unknown>;
  init: RequestInit;
}

/** 把设置补全为可调用的配置，缺少必填项时抛出带中文提示的 LLMError。 */
export function resolveLLMConfig(settings: Partial<Settings> | null | undefined): LLMConfig {
  const provider = settings?.provider || "deepseek";
  if (provider === "mock") {
    return { provider: "mock", model: "mock", baseUrl: "", apiKey: "" };
  }
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.custom;
  const model = (settings?.model || "").trim();
  const baseUrl = (settings?.baseUrl || preset.baseUrl || "").trim();
  const apiKey = (settings?.apiKey || "").trim();
  if (!model) throw new LLMError("请先在「设置」中填写模型名称。");
  if (provider === "anthropic") {
    if (!apiKey) throw new LLMError("未配置 Anthropic API Key，请在「设置」中填写。");
    return { provider, model, baseUrl: baseUrl || "https://api.anthropic.com", apiKey };
  }
  if (!baseUrl) throw new LLMError("请先在「设置」中填写 Base URL（OpenAI 兼容接口地址）。");
  if ((provider === "openai" || provider === "deepseek") && !apiKey) {
    throw new LLMError(`未配置 ${preset.label} API Key，请在「设置」中填写。`);
  }
  return { provider, model, baseUrl, apiKey };
}

/** 构造请求。返回 { url, init, bodyObj }，bodyObj 便于在需要时重试（去掉 temperature）。 */
export function buildRequest(cfg: LLMConfig, system: string, prompt: string): LLMRequest {
  if (cfg.provider === "anthropic") {
    const base = (cfg.baseUrl || "https://api.anthropic.com").replace(/\/+$/, "");
    const url = base.endsWith("/v1") ? `${base}/messages` : `${base}/v1/messages`;
    const bodyObj = {
      model: cfg.model,
      max_tokens: 5000,
      temperature: 0.3,
      system,
      messages: [{ role: "user", content: prompt }],
    };
    return {
      url,
      bodyObj,
      init: {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
          // 让 Anthropic 允许来自扩展环境的直连请求
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify(bodyObj),
      },
    };
  }
  const base = (cfg.baseUrl || "").replace(/\/+$/, "");
  const url = `${base}/chat/completions`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  const bodyObj = {
    model: cfg.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: prompt },
    ],
    temperature: 0.3,
  };
  return { url, bodyObj, init: { method: "POST", headers, body: JSON.stringify(bodyObj) } };
}

export function extractText(provider: string, data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const obj = data as Record<string, any>;
  if (provider === "anthropic") {
    return (obj.content || [])
      .map((block: any) => (typeof block === "string" ? block : block?.text || ""))
      .join("")
      .trim();
  }
  const content = obj.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part: any) => (typeof part === "string" ? part : part?.text || ""))
      .join("")
      .trim();
  }
  return "";
}

async function doFetch(fetchImpl: FetchLike, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (err) {
    const e = err as Error;
    if (e?.name === "AbortError") {
      throw new LLMError(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
    }
    throw new LLMError(`网络错误：${e?.message || err}`);
  } finally {
    clearTimeout(timer);
  }
}

async function readErrorBody(res: Response): Promise<string> {
  try {
    const text = await res.text();
    return String(text || "").replace(/\s+/g, " ").slice(0, 400);
  } catch {
    return "";
  }
}

/**
 * 调用模型补全。返回文本；失败抛出 LLMError。
 * opts: { timeoutMs, fetchImpl }（fetchImpl 用于测试注入）。
 */
export async function complete(
  cfg: LLMConfig,
  system: string,
  prompt: string,
  opts: { timeoutMs?: number; fetchImpl?: FetchLike } = {}
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 180000;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const req = buildRequest(cfg, system, prompt);

  let res = await doFetch(fetchImpl, req.url, req.init, timeoutMs);
  if (!res.ok) {
    const detail = await readErrorBody(res);
    // 推理类模型（o 系列及部分模型）不接受 temperature，去掉后再试一次
    if (/temperature/i.test(detail) && req.bodyObj && "temperature" in req.bodyObj) {
      const bodyObj = { ...req.bodyObj };
      delete bodyObj.temperature;
      res = await doFetch(fetchImpl, req.url, { ...req.init, body: JSON.stringify(bodyObj) }, timeoutMs);
    } else {
      throw new LLMError(`调用 ${cfg.provider} 失败（HTTP ${res.status}）：${detail}`);
    }
  }
  if (!res.ok) {
    const detail = await readErrorBody(res);
    throw new LLMError(`调用 ${cfg.provider} 失败（HTTP ${res.status}）：${detail}`);
  }
  const data = await res.json().catch(() => null);
  const text = extractText(cfg.provider, data);
  if (!text) throw new LLMError(`${cfg.provider} 返回了空内容。`);
  return text;
}
