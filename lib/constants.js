// 全局常量：URL 匹配、LLM 服务商预设、默认设置、存储键、字幕 DOM 选择器。

export const TEAMS_URL_PATTERNS = [
  "https://teams.microsoft.com/*",
  "https://teams.cloud.microsoft/*",
  "https://teams.live.com/*",
];

export const PROVIDER_PRESETS = {
  deepseek: { label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o" },
  anthropic: { label: "Anthropic", baseUrl: "https://api.anthropic.com", model: "claude-sonnet-4-6" },
  ollama: { label: "Ollama（本机）", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:14b" },
  custom: { label: "自定义（OpenAI 兼容）", baseUrl: "", model: "" },
  mock: { label: "演示模式（不调用模型）", baseUrl: "", model: "mock" },
};

export const DEFAULT_SETTINGS = {
  provider: "deepseek",
  model: "deepseek-chat",
  baseUrl: "https://api.deepseek.com/v1",
  apiKey: "",
  language: "zh",
  selectors: "",
};

// Teams 网页版实时字幕的 DOM 选择器（2026-12 验证过的社区方案）。
// 可在设置页通过 JSON 覆盖单个键。
export const CAPTION_SELECTORS = {
  item: '[data-tid="closed-caption-chat-message"], .fui-ChatMessageCompact',
  author: '[data-tid="author"], .ui-chat__message__author',
  text: '[data-tid="closed-caption-text"]',
  wrapper: '[data-tid="closed-caption-renderer-wrapper"], [data-tid^="closed-caption"]',
};

export const STORAGE_KEYS = {
  settings: "tm_settings",
  live: "tm_live",
  meetings: "tm_meetings",
  diag: "tm_diag",
};

// 与旧 Python 版保持一致的分段阈值
export const SINGLE_PASS_CHARS = 26000;
export const CHUNK_CHARS = 9000;
export const CHUNK_OVERLAP = 500;
