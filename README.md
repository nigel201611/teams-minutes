# Teams 会议纪要 · 浏览器插件

从 **Microsoft Teams 网页版** 的「实时字幕」(CC) 抓取转写文本，调用大模型生成结构化会议纪要。
基于 **WXT + React + TypeScript + Tailwind CSS** 构建，扩展本身没有运行时依赖，不需要 Python / ffmpeg / 本地模型。

## 架构

```
Teams 网页 (teams.microsoft.com)
  └─ src/entrypoints/content.ts     抓实时字幕 DOM（MutationObserver + 选择器）
        ↓ chrome.runtime 消息
src/entrypoints/background.ts       会话状态、纪要生成编排（单次 / map-reduce 分段）
        ↓ chrome.storage.local（唯一数据源，侧边栏通过 onChanged 刷新）
src/entrypoints/sidepanel/ (React)  录制 / 历史 / 设置（Tailwind CSS）
        └─ src/lib/llm.ts           直连 LLM API（Anthropic / OpenAI 兼容：DeepSeek、OpenAI、Ollama、自定义）
```

## 安装（Chrome / Edge，≥ 116）

需要 Node.js ≥ 20 与 pnpm（仅构建期需要；扩展产物本身没有运行时依赖）。

```bash
pnpm install
pnpm build           # 构建产物输出到 dist/chrome-mv3
```

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）
2. 打开右上角「开发者模式」
3. 点「加载已解压的扩展程序」，选择 **`dist/chrome-mv3`** 目录
4. 建议把「Teams 会议纪要」固定到工具栏；点击图标即可打开侧边栏（side panel）

开发模式：`pnpm dev`（WXT 自动启动带扩展的浏览器，dev server 端口固定为 5000；页面改动热更新；content script 改动后刷新 Teams 页面）。

## 使用

1. 在浏览器里打开 Teams 网页版并进入会议
2. 在会议控制栏打开「实时字幕」(CC)
3. 点击工具栏图标打开侧边栏 → 可选「检查字幕是否可用」确认能抓到
4. 点「开始转录」，字幕会实时出现在侧边栏
   - **保持 Teams 标签页在前台**：切到后台标签会被 Chrome 节流，可能丢字幕
5. 会议结束点「停止转录」→ 点「生成纪要」
6. 纪要可编辑、复制、下载 `.md`；历史里可搜索、重看转写、重新生成或删除

## 设置

「设置」页配置大模型：

| 服务商 | Base URL | 说明 |
| --- | --- | --- |
| DeepSeek（默认） | `https://api.deepseek.com/v1` | 需 API Key |
| OpenAI | `https://api.openai.com/v1` | 需 API Key |
| Anthropic | `https://api.anthropic.com` | 需 API Key |
| Ollama（本机） | `http://127.0.0.1:11434/v1` | 无需 Key，需本机运行 Ollama |
| 自定义 | 任意 OpenAI 兼容地址 | 保存时会请求该域名的访问权限 |
| 演示模式 | — | 不调用模型，输出固定示例（用来验证流程） |

- API Key 仅保存在本机 `chrome.storage.local`
- 长会议（转写 > 26000 字）自动分段 map-reduce 总结
- 纪要语言可选中文 / English
- 高级：「字幕选择器」可按 JSON 覆盖默认 DOM 选择器（`item` / `author` / `text` / `wrapper`）

## 数据与隐私

- 转写和纪要只保存在本机浏览器（`chrome.storage.local`）；**卸载扩展会清空历史**，重要纪要及时下载
- 只有生成纪要时才会把转写文本发送给你配置的大模型接口；不访问其他任何外部服务

## 已知限制

- 仅支持 **Teams 网页版**（`teams.microsoft.com` / `teams.cloud.microsoft` / `teams.live.com`），Teams 桌面客户端抓不到
- 需在会议中开启实时字幕 (CC)，否则没有内容可抓
- 字幕 DOM 是 Teams 内部实现，改版时可能失效；失效时用「检查字幕是否可用」诊断，再在设置里覆盖选择器
- 说话人来自 Teams 字幕面板自带的署名；`Unknown`/无署名的字幕只保留文本
- 测试期在 headless Chromium 里用**模拟 Teams 字幕 DOM** 跑通了全流程；真实 Teams 的 DOM 若与默认选择器有出入，按上面的诊断步骤调整即可

## 开发与测试

```bash
pnpm test             # Vitest 单元测试（转录/提示词/Markdown/LLM 请求/字幕合并/总结编排）
pnpm run typecheck    # wxt prepare + tsc --noEmit
pnpm build            # 构建扩展到 dist/chrome-mv3
pnpm smoke            # Playwright 端到端冒烟：模拟 Teams 字幕页跑完整流程（演示模式，不联网）
pnpm screenshots      # 重新生成 store/screenshots/ 的 5 张 1280×800 商店截图
pnpm run pack         # 构建 + 打包发布 zip 到 release/（pnpm 自带 `pnpm pack`，脚本要加 run）
pnpm icons            # 改 public/icons/icon.svg 后重新生成各尺寸 PNG 图标
```

冒烟测试需要可用的 Playwright：脚本会先 `import("playwright")`，找不到时自动扫描 `~/.npm/_npx`
里的 playwright 安装，也可用 `PLAYWRIGHT_PKG=/path/to/playwright/index.js` 指定。

### 目录结构

```
wxt.config.ts           WXT + manifest 配置（teams 域名 + LLM 接口 host 权限）
src/
  entrypoints/
    background.ts       service worker：消息路由、会话与会议存储、纪要生成
    content.ts          字幕抓取（DOM 抓取；纯逻辑在 lib/captions.ts）
    sidepanel/          侧边栏 UI（React：App.tsx + components/，Tailwind CSS）
  lib/
    constants.ts        默认设置、服务商预设、字幕选择器、分段阈值
    prompts.ts          纪要提示词（移植自旧 Python 版）
    transcript.ts       时间格式、转写渲染、分块
    llm.ts              Anthropic + OpenAI 兼容请求构造与错误处理
    summarize.ts        单次 / map-reduce 总结、纪要组装、演示模式
    markdown.ts         轻量 Markdown 渲染（先转义再出标签）
    captions.ts         字幕合并纯逻辑（applyScan / 标题解析）
    store.ts            chrome.storage 封装
    types.ts            共享类型
public/icons/           icon.svg（图标源文件）与 icon16/32/48/128.png
tests/                  Vitest 单元测试
scripts/                smoke.mjs（端到端）、screenshots.mjs（商店截图）、pack.mjs（发布打包）、make_icons.mjs（图标渲染）
store/                  商店上架文案与截图
```

## 故障排查

| 现象 | 处理 |
| --- | --- |
| 「未找到打开的 Teams 网页」 | 先在 Chrome 里打开 Teams 会议页面 |
| 「未检测到实时字幕」 | 在会议控制栏打开「实时字幕」(CC)；字幕语言需与会议语言一致 |
| 开始转录后一直没有字幕 | 确认 Teams 标签页在前台；点「检查字幕是否可用」看 `文本数/条目数` |
| 抓到了但 Teams 改版后失效 | 设置 → 高级：覆盖 `item` / `text` / `author` / `wrapper` 选择器 |
| 生成纪要报 HTTP 401/403 | 设置里重新检查 API Key、模型名、Base URL，点「测试连接」 |
| 生成超时 | 默认单次请求 180 秒；长会议自动分段，失败后可在会议页点「重新生成」 |
