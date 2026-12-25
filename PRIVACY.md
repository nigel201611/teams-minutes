# 隐私政策 · Teams 会议纪要

最后更新：2026-12-25

「Teams 会议纪要」（下称"本扩展"）是一个浏览器扩展，用于从 Microsoft Teams 网页版的实时字幕中抓取会议转写，并调用大模型生成会议纪要。

## 我们收集什么

**本扩展的开发者不收集、不上传、不出售任何用户数据。**

- 会议转写与纪要**只保存在本机浏览器**的扩展存储（`chrome.storage.local`）中
- 本扩展不包含统计、埋点、广告或远程代码
- 卸载扩展会清空本机保存的转写和纪要

## 数据会发送到哪里

仅当你主动点击「生成纪要」时，本扩展才会把会议转写文本发送到**你在设置中自行配置的大模型接口**
（如 DeepSeek、OpenAI、Anthropic、本机 Ollama 或你填写的其他 OpenAI 兼容地址），
用于生成纪要。数据流向由你配置的接口决定，适用该服务商自己的隐私政策。
若不配置任何接口（或使用"演示模式"），转写文本不会离开本机。

## 使用的浏览器权限

| 权限 | 用途 |
| --- | --- |
| `storage`、`unlimitedStorage` | 在本机保存设置、转写与纪要 |
| `sidePanel` | 侧边栏界面 |
| `scripting` | 按需向 Teams 页面注入字幕抓取脚本 |
| `teams.microsoft.com` / `teams.cloud.microsoft` / `teams.live.com` | 读取你正在参加的会议的字幕文本 |
| `api.deepseek.com` / `api.openai.com` / `api.anthropic.com` / `localhost` | 调用你配置的大模型接口 |
| `https://*/*`（可选授权） | 仅当你填写自定义接口地址时请求该域名的访问权限 |

## 联系

如对本隐私政策有疑问，请通过本扩展仓库的 Issues 联系开发者：
https://github.com/nigel201611/teams-minutes

---

# Privacy Policy (English)

**The developer of Teams Minutes does not collect, transmit, or sell any user data.**

Meeting transcripts and generated minutes are stored only locally in your browser (`chrome.storage.local`).
When you explicitly click "Generate minutes", the transcript is sent solely to the LLM endpoint
you configured in Settings (e.g. DeepSeek, OpenAI, Anthropic, local Ollama, or your own
OpenAI-compatible endpoint). The extension contains no analytics, tracking, ads, or remote code.
Uninstalling the extension removes all locally stored data.
