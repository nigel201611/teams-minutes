import { useEffect, useState, type ReactNode } from "react";
import { PROVIDER_PRESETS, STORAGE_KEYS } from "../../../lib/constants";
import type { Settings } from "../../../lib/types";
import type { AppActions } from "../App";
import { sendMessage } from "../api";
import { Button, cardClass, cx, inputClass, stackClass } from "../ui";

interface Props {
  settings: Settings;
  actions: AppActions;
}

function FormRow({ label, id, children }: { label: string; id?: string; children: ReactNode }) {
  return (
    <label id={id} className="form-row mb-1.5 grid grid-cols-[72px_minmax(0,1fr)] items-center gap-2.5">
      <span className="form-label text-xs whitespace-nowrap text-slate-500">{label}</span>
      {children}
    </label>
  );
}

async function ensureHostPermission(baseUrl: string): Promise<boolean> {
  try {
    const url = new URL(baseUrl);
    const origin = `${url.protocol}//${url.host}/*`;
    if (await chrome.permissions.contains({ origins: [origin] })) return true;
    return await chrome.permissions.request({ origins: [origin] });
  } catch {
    return true;
  }
}

export default function SettingsTab({ settings, actions }: Props) {
  const [provider, setProvider] = useState(settings.provider);
  const [model, setModel] = useState(settings.model);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [language, setLanguage] = useState(settings.language);
  const [selectors, setSelectors] = useState(settings.selectors);
  const [testResult, setTestResult] = useState("");

  useEffect(() => {
    setProvider(settings.provider);
    setModel(settings.model);
    setBaseUrl(settings.baseUrl);
    setApiKey(settings.apiKey);
    setLanguage(settings.language);
    setSelectors(settings.selectors);
  }, [settings]);

  const showUrlRow = provider !== "anthropic" && provider !== "mock";
  const showKeyRow = provider !== "mock";

  const onProviderChange = (value: string) => {
    setProvider(value);
    const preset = PROVIDER_PRESETS[value];
    if (preset?.model) setModel(preset.model);
    if (preset && preset.baseUrl !== undefined) setBaseUrl(preset.baseUrl);
  };

  const save = async () => {
    const sel = selectors.trim();
    if (sel) {
      try {
        const parsed = JSON.parse(sel);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not object");
      } catch {
        actions.toast('字幕选择器需为 JSON 对象，如 {"item": "..."}', "error");
        return;
      }
    }
    const next: Settings = {
      ...settings,
      provider,
      model: model.trim(),
      baseUrl: showUrlRow ? baseUrl.trim() : "",
      apiKey: apiKey.trim(),
      language,
      selectors: sel,
    };
    await chrome.storage.local.set({ [STORAGE_KEYS.settings]: next });
    if (provider !== "mock" && next.baseUrl) {
      const granted = await ensureHostPermission(next.baseUrl);
      if (!granted) actions.toast("未授权访问该接口地址，自定义接口可能无法调用", "error");
    }
    actions.toast("设置已保存");
  };

  const test = async () => {
    if (provider === "mock") {
      setTestResult("演示模式无需连接测试。");
      return;
    }
    setTestResult("正在测试…");
    const res = await sendMessage<{ reply?: string }>({
      type: "test-llm",
      settings: { provider, model: model.trim(), baseUrl: baseUrl.trim(), apiKey: apiKey.trim() },
    });
    setTestResult(res.ok ? `连接成功：${(res.reply || "OK").slice(0, 60)}` : `连接失败：${res.error || "未知错误"}`);
  };

  return (
    <div className={stackClass}>
      <div className={cx(cardClass, "form")}>
        <FormRow label="服务商">
          <select
            id="set-provider"
            className={inputClass}
            value={provider}
            onChange={(e) => onProviderChange(e.target.value)}
          >
            {Object.entries(PROVIDER_PRESETS).map(([key, preset]) => (
              <option key={key} value={key}>
                {preset.label}
              </option>
            ))}
          </select>
        </FormRow>

        <FormRow label="模型">
          <input
            id="set-model"
            className={inputClass}
            type="text"
            placeholder="模型名称，如 deepseek-chat"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
        </FormRow>

        {showUrlRow && (
          <FormRow label="接口地址" id="set-baseurl-row">
            <input
              id="set-baseurl"
              className={inputClass}
              type="text"
              placeholder="https://api.example.com/v1"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </FormRow>
        )}

        {showKeyRow && (
          <FormRow label="API Key" id="set-apikey-row">
            <input
              id="set-apikey"
              className={inputClass}
              type="password"
              autoComplete="off"
              placeholder={provider === "ollama" ? "Ollama 本机无需填写" : "sk-…"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </FormRow>
        )}

        <FormRow label="纪要语言">
          <select
            id="set-language"
            className={inputClass}
            value={language === "en" ? "en" : "zh"}
            onChange={(e) => setLanguage(e.target.value)}
          >
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </FormRow>

        <div className="form-actions mt-2.5 flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={save}>
            保存
          </Button>
          <Button onClick={test}>测试连接</Button>
          <span id="set-test-result" className="min-w-0 text-xs text-slate-500 break-words">
            {testResult}
          </span>
        </div>
      </div>

      <details className={cx(cardClass, "advanced form")}>
        <summary>高级设置</summary>
        <p className="mb-1.5 mt-0 text-xs text-slate-500">
          Teams 改版抓不到字幕时，用 JSON 覆盖选择器（item / text / author / wrapper）
        </p>
        <textarea
          id="set-selectors"
          className={cx(inputClass, "resize-y font-mono text-xs")}
          rows={3}
          spellCheck={false}
          placeholder='{"item": "…", "text": "…"}'
          value={selectors}
          onChange={(e) => setSelectors(e.target.value)}
        />
      </details>
    </div>
  );
}
