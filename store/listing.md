# Chrome Web Store 上架文案（草稿）

- 名称（≤45 字符）：`Teams 会议纪要`
- 分类：工作效率（Productivity）
- 语言：中文（简体）
- 简介（≤132 字符）：
  `抓取 Microsoft Teams 网页版实时字幕，调用大模型生成结构化会议纪要。数据只保存在本机。`
- 图标：`icons/icon128.png`（源文件 `icons/icon.svg`，`node scripts/make_icons.mjs` 可重新生成各尺寸）
- 截图（1280×800）：`store/screenshots/` 下已生成 5 张（1-recording / 2-minutes / 3-history / 4-settings / 5-settings-dropdown），可用 `npm run screenshots` 重新生成
- 隐私政策 URL（必填）：`https://github.com/nigel201611/teams-minutes/blob/main/PRIVACY.md`
- 主页 URL：`https://github.com/nigel201611/teams-minutes`
- 支持 URL：`https://github.com/nigel201611/teams-minutes/issues`
- 可见性：`不公开列出（Unlisted）`（只凭链接安装，推荐给同事）或 `公开`（商店可搜索）

## 详细说明（Description）

```
在 Chrome 里开 Teams 网页版会议时，打开「实时字幕」(CC)，再用本扩展一键把字幕转成结构化会议纪要。

功能：
• 实时抓取 Teams 网页版实时字幕（说话人 + 时间戳），无需录音，无需装 Python / ffmpeg / 本地模型
• 停止后一键调用大模型生成纪要：一句话摘要 / 关键要点 / 决议 / 行动项 / 风险 / 待确认问题
• 长会议自动分段总结
• 纪要可在线编辑、复制、下载 Markdown
• 历史记录搜索、重看转写、重新生成、删除
• 支持 DeepSeek / OpenAI / Anthropic / 本机 Ollama / 任意 OpenAI 兼容接口；API Key 只存在本机
• 所有转写与纪要只保存在本机浏览器；只有点「生成纪要」时才会把转写发送给你自己配置的大模型接口

使用前提：
• 使用 Teams 网页版（teams.microsoft.com），不支持桌面客户端录音
• 会议中已开启「实时字幕」(CC)
• 转录时保持 Teams 标签页在前台

数据与隐私：
开发者不收集任何数据，无统计、无广告、无远程代码。详见隐私政策。
```

## 权限用途说明（审核用）

- `storage` / `unlimitedStorage`：在本机保存设置、转写与纪要（`chrome.storage.local`）。
- `sidePanel`：提供侧边栏界面（录制 / 历史 / 设置）。
- `scripting`：当 Teams 页面在安装扩展前已打开时，按需注入字幕抓取脚本。
- 主机权限 `teams.microsoft.com` / `teams.cloud.microsoft` / `teams.live.com`：读取用户当前会议页面上的实时字幕文本。
- 主机权限 `api.deepseek.com` / `api.openai.com` / `api.anthropic.com` / `localhost`：向用户配置的大模型接口发送转写以生成纪要。
- 可选权限 `https://*/*`：仅当用户填写自定义 OpenAI 兼容接口地址时，向该域名请求访问授权。

## 数据收集声明（Privacy practices 表单）

- 是否收集用户数据：**否**（不收集个人身份信息、健康、财务、认证、通讯、位置、网页历史等）
- 是否使用远程代码：**否**（仅请求用户配置的 LLM 接口，返回内容按数据展示，不执行）
- 单项用途说明（Single purpose）：抓取 Teams 网页版实时字幕并生成会议纪要。

## 提交步骤

1. 注册 Chrome Web Store 开发者账号（开发者控制台一次性 $5）
2. `node scripts/pack.mjs` 生成 `release/teams-minutes-<version>.zip`
3. 控制台「新增项目」上传 zip
4. 填上表信息、上传截图、可见性选 Unlisted（或公开）
5. 提交审核（通常 1–3 个工作日），通过后把链接发给同事即可一键安装 + 自动更新
