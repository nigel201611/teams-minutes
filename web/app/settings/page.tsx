"use client";

import { FormEvent, useEffect, useState } from "react";
import { getConfig, putConfig, type AppConfig, type ProviderConfig } from "@/lib/api";

const LLM_PROVIDERS = [
  { value: "deepseek", label: "DeepSeek" },
  { value: "anthropic", label: "Anthropic（Claude）" },
  { value: "openai", label: "OpenAI" },
  { value: "ollama", label: "Ollama（本地）" },
  { value: "custom", label: "自定义（OpenAI 兼容）" },
  { value: "claude-cli", label: "Claude CLI（本机登录，无需 Key）" },
  { value: "mock", label: "Mock（离线演示）" },
];

const ASR_BACKENDS = [
  { value: "auto", label: "自动（优先 mlx，其次 faster）" },
  { value: "mlx", label: "mlx-whisper（Apple Silicon）" },
  { value: "faster", label: "faster-whisper（跨平台）" },
  { value: "none", label: "不使用（仅处理转写文件）" },
];

const PROVIDER_ORDER = ["anthropic", "openai", "deepseek", "ollama", "custom"];

const PROVIDER_LABELS: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  deepseek: "DeepSeek",
  ollama: "Ollama",
  custom: "自定义（OpenAI 兼容）",
};

const PROVIDER_HINTS: Record<string, string> = {
  anthropic: "Claude 官方 API，模型如 claude-sonnet-4-6。",
  openai: "GPT 系列，默认 base_url 为 https://api.openai.com/v1。",
  deepseek: "兼容 OpenAI 协议，模型如 deepseek-chat。",
  ollama: "本地推理服务，无需 API Key。",
  custom: "任意 OpenAI 兼容服务，需提供 base_url。",
};

const TABS = [
  { id: "llm", label: "大模型" },
  { id: "asr", label: "语音转写" },
  { id: "paths", label: "数据目录" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function ProviderSection({
  name,
  values,
  apiKey,
  onApiKeyChange,
  onFieldChange,
}: {
  name: string;
  values: ProviderConfig;
  apiKey: string;
  onApiKeyChange: (value: string) => void;
  onFieldChange: (key: "model" | "base_url" | "api_key_env", value: string) => void;
}) {
  return (
    <section className="settings-card">
      <h2>{PROVIDER_LABELS[name] ?? name}</h2>
      <p className="provider-hint">{PROVIDER_HINTS[name] ?? ""}</p>
      <div className="form-row">
        <label htmlFor={`${name}-model`}>模型</label>
        <input
          id={`${name}-model`}
          className="input"
          value={values.model}
          placeholder="如 gpt-4o / deepseek-chat"
          onChange={(event) => onFieldChange("model", event.target.value)}
        />
      </div>
      <div className="form-row">
        <label htmlFor={`${name}-base-url`}>Base URL</label>
        <input
          id={`${name}-base-url`}
          className="input"
          value={values.base_url}
          placeholder="OpenAI 兼容接口地址"
          onChange={(event) => onFieldChange("base_url", event.target.value)}
        />
      </div>
      <div className="form-row">
        <label htmlFor={`${name}-key-env`}>API Key 环境变量名</label>
        <input
          id={`${name}-key-env`}
          className="input"
          value={values.api_key_env}
          placeholder="如 OPENAI_API_KEY"
          onChange={(event) => onFieldChange("api_key_env", event.target.value)}
        />
      </div>
      <div className="form-row">
        <label htmlFor={`${name}-api-key`}>API Key</label>
        <input
          id={`${name}-api-key`}
          className="input"
          type="password"
          autoComplete="new-password"
          value={apiKey}
          placeholder={values.has_key ? "已配置（留空保持不变）" : "未配置"}
          onChange={(event) => onApiKeyChange(event.target.value)}
        />
        <span className="key-hint">
          {values.has_key ? "当前状态：已配置。" : "当前状态：未配置。"}
          {values.api_key_env
            ? ` 也可通过环境变量 ${values.api_key_env} 提供；填入新值会覆盖配置文件中的旧值。`
            : " 该 Provider 通常无需 API Key。"}
        </span>
      </div>
    </section>
  );
}

export default function SettingsPage() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("llm");

  useEffect(() => {
    getConfig()
      .then((data) => {
        setConfig(data);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, []);

  function setLlm<K extends keyof AppConfig["llm"]>(key: K, value: AppConfig["llm"][K]) {
    setConfig((current) =>
      current ? { ...current, llm: { ...current.llm, [key]: value } } : current,
    );
  }

  function setProvider(name: string, key: "model" | "base_url" | "api_key_env", value: string) {
    setConfig((current) =>
      current
        ? {
            ...current,
            providers: {
              ...current.providers,
              [name]: { ...current.providers[name], [key]: value },
            },
          }
        : current,
    );
  }

  function setAsr<K extends keyof AppConfig["asr"]>(key: K, value: AppConfig["asr"][K]) {
    setConfig((current) =>
      current ? { ...current, asr: { ...current.asr, [key]: value } } : current,
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!config) {
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const providers: Record<string, unknown> = {};
      for (const [name, values] of Object.entries(config.providers)) {
        const key = apiKeys[name]?.trim();
        providers[name] = {
          model: values.model,
          base_url: values.base_url,
          api_key_env: values.api_key_env,
          ...(key ? { api_key: key } : {}),
        };
      }
      const updated = await putConfig({
        llm: {
          provider: config.llm.provider,
          model: config.llm.model,
          minutes_language: config.llm.minutes_language,
          timeout: Number(config.llm.timeout) || 180,
        },
        providers,
        asr: config.asr,
        paths: config.paths,
      });
      setConfig(updated);
      setApiKeys({});
      setNotice("设置已保存。正在运行的任务需要重新开始才会使用新配置。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="page loading">加载中…</div>;
  }

  if (!config) {
    return (
      <div className="page">
        <div className="banner error">{error ?? "无法加载配置。"}</div>
      </div>
    );
  }

  const selectedProvider = config.llm.provider;
  const selectedProviderValues = config.providers[selectedProvider];
  const selectedProviderLabel =
    LLM_PROVIDERS.find((item) => item.value === selectedProvider)?.label ?? selectedProvider;

  return (
    <div className="page settings-wrap">
      <h1 className="detail-title">设置</h1>
      <p className="subtitle">
        配置保存在本机（~/.config/teams-minutes/config.toml），API Key 不会离开本机。
      </p>

      {notice ? <div className="banner success">{notice}</div> : null}
      {error ? <div className="banner error">{error}</div> : null}

      <form onSubmit={handleSubmit}>
        <div className="tabs" role="tablist" aria-label="设置分类">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`tab${tab === item.id ? " active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === "llm" ? (
          <>
            <section className="settings-card">
              <h2>默认设置</h2>
              <p className="provider-hint">
                用于生成会议纪要，支持官方 API、本机 claude CLI 与离线 Mock。
              </p>
              <div className="form-row">
                <label htmlFor="llm-provider">默认 Provider</label>
                <select
                  id="llm-provider"
                  className="input"
                  value={config.llm.provider}
                  onChange={(event) => setLlm("provider", event.target.value)}
                >
                  {LLM_PROVIDERS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-row">
                <label htmlFor="llm-model">模型覆盖（可选）</label>
                <input
                  id="llm-model"
                  className="input"
                  value={config.llm.model}
                  placeholder="留空则使用所选 Provider 的默认模型"
                  onChange={(event) => setLlm("model", event.target.value)}
                />
              </div>
              <div className="form-row">
                <label htmlFor="llm-language">纪要语言</label>
                <select
                  id="llm-language"
                  className="input"
                  value={config.llm.minutes_language}
                  onChange={(event) => setLlm("minutes_language", event.target.value)}
                >
                  <option value="zh">中文</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div className="form-row">
                <label htmlFor="llm-timeout">请求超时（秒）</label>
                <input
                  id="llm-timeout"
                  className="input"
                  type="number"
                  min={30}
                  value={config.llm.timeout}
                  onChange={(event) => setLlm("timeout", Number(event.target.value) || 0)}
                />
              </div>
            </section>

            {selectedProviderValues ? (
              <ProviderSection
                name={selectedProvider}
                values={selectedProviderValues}
                apiKey={apiKeys[selectedProvider] ?? ""}
                onApiKeyChange={(value) =>
                  setApiKeys((current) => ({ ...current, [selectedProvider]: value }))
                }
                onFieldChange={(key, value) => setProvider(selectedProvider, key, value)}
              />
            ) : (
              <section className="settings-card">
                <h2>凭据</h2>
                <p className="provider-hint">
                  当前 Provider（{selectedProviderLabel}）无需 API Key，选中后保存即可使用。
                </p>
              </section>
            )}
          </>
        ) : null}

        {tab === "asr" ? (
          <section className="settings-card">
            <h2>语音转写（ASR）</h2>
            <p className="provider-hint">
              .vtt / .docx / .txt 转写文件无需 ASR；音频与视频需要安装 mlx-whisper 或 faster-whisper。
            </p>
            <div className="form-row">
              <label htmlFor="asr-backend">后端</label>
              <select
                id="asr-backend"
                className="input"
                value={config.asr.backend}
                onChange={(event) => setAsr("backend", event.target.value)}
              >
                {ASR_BACKENDS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <label htmlFor="asr-model">模型</label>
              <input
                id="asr-model"
                className="input"
                value={config.asr.model}
                placeholder="如 large-v3"
                onChange={(event) => setAsr("model", event.target.value)}
              />
            </div>
            <div className="form-row">
              <label htmlFor="asr-language">语言（可选）</label>
              <input
                id="asr-language"
                className="input"
                value={config.asr.language}
                placeholder="如 zh / en，留空自动检测"
                onChange={(event) => setAsr("language", event.target.value)}
              />
            </div>
            <div className="form-row">
              <label htmlFor="asr-prompt">初始提示词（可选）</label>
              <input
                id="asr-prompt"
                className="input"
                value={config.asr.initial_prompt ?? ""}
                placeholder="如：以下是关于支付结算的团队会议录音"
                onChange={(event) => setAsr("initial_prompt", event.target.value)}
              />
            </div>
          </section>
        ) : null}

        {tab === "paths" ? (
          <section className="settings-card">
            <h2>数据目录</h2>
            <p className="provider-hint">
              会议纪要、转写和原始文件都保存在该目录下。修改后新会议写入新目录，已有会议不会迁移。
            </p>
            <div className="form-row">
              <label htmlFor="data-dir">保存路径</label>
              <input
                id="data-dir"
                className="input"
                value={config.paths.data_dir}
                onChange={(event) =>
                  setConfig((current) =>
                    current
                      ? { ...current, paths: { ...current.paths, data_dir: event.target.value } }
                      : current,
                  )
                }
              />
            </div>
          </section>
        ) : null}

        <div className="settings-actions">
          <button className="btn" type="submit" disabled={saving}>
            {saving ? "保存中…" : "保存设置"}
          </button>
        </div>
      </form>
    </div>
  );
}
