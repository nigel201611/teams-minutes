# teams-minutes 技术设计文档

> 版本 0.1.0 ｜ 2026-12-04

## 1. 背景与目标

Teams 会议录制后缺少可检索、可编辑的结构化纪要。teams-minutes 提供一条本地流水线：
**上传/录制 → 本地语音转写 → 大模型总结 → Markdown 纪要归档**。

设计目标：

- **本地优先**：转写与存储都在本机完成；仅总结阶段按用户配置调用所选 LLM
- **双入口**：CLI 与 Web UI 共用同一套 Python 引擎，行为一致
- **免 Node 运行时**：Next.js 构建为静态资源，由本地 FastAPI 托管
- **可携带的数据**：一个会议一个目录，纪要即 Markdown，便于备份、检索与二次处理

非目标（当前版本）：多人协作、云端同步、实时字幕、说话人分离（diarization）。

## 2. 总体架构

```
┌────────────────────────────┐         ┌──────────────────────────────────────────┐
│ Next.js（App Router）       │         │ FastAPI 本地服务（127.0.0.1）             │
│ 静态导出 → web_dist         │  HTTP   │  /api/*：上传、会议、设置、录音、SSE        │
│ 由 FastAPI 同源托管          │◀───────▶│  静态资源 + SPA 回退 + gzip                │
└────────────────────────────┘         │           │                              │
                                       │           ▼                              │
CLI（Typer） ────────────────────────▶ │ Python 引擎                               │
                                       │  pipeline / asr / summarize / store /    │
                                       │  record / config                         │
                                       └───────────┬──────────────────────────────┘
                                                   ▼
                                   ~/teams-minutes/（会议目录、Markdown、原始输入）
```

关键决策：

1. **UI 与引擎分层**：Next.js 只做界面，不使用 API Routes / Server Actions；引擎能力全部在 Python 侧。
2. **引擎选 Python**：mlx-whisper / faster-whisper、sounddevice、python-docx、ffmpeg 生态成熟。
3. **单用户本地工具**：默认只监听 `127.0.0.1`，无鉴权；不设计为对外服务。
4. **文件即数据库**：`meta.json` + Markdown，无数据库依赖，目录可直接搬运。

## 3. 模块设计

### 3.1 数据模型与存储（models.py / store.py）

`Segment`：`start` / `end`（秒）、`text`、`speaker`（可选）。

会议目录结构（默认 `~/teams-minutes`，可配置）：

```
<data_dir>/
├── uploads/                        # 上传与录音的临时文件
└── meetings/
    └── 2026-12-04-产品周会/
        ├── meta.json               # 元数据
        ├── input.mp4               # 原始输入（保留）
        ├── transcript.json         # 结构化转写（segments）
        ├── transcript.md           # 可读转写（[mm:ss] Speaker: text）
        └── minutes.md              # Markdown 纪要
```

`meta.json` 字段：

| 字段 | 说明 |
| --- | --- |
| `id` | 目录名，`YYYY-MM-DD-<slug>`；冲突时追加 `-2`、`-3` |
| `title` / `date` / `created_at` | 会议标题（清洗后）、日期、创建时间 |
| `status` | `processing` / `transcribed` / `done` / `error` |
| `error` | 失败原因（`status=error` 时） |
| `duration_s` / `transcript_chars` / `speakers` | 转写统计 |
| `source_name` / `source_kind` / `source_path` | 原始输入信息 |
| `provider` / `model` | 生成纪要所用的 LLM |

状态机：

```
processing ──总结成功──▶ done
     │
     ├──--no-summary──▶ transcribed
     └──任意阶段异常──▶ error（写入 error 原因）
```

会议 ID 校验：空、含 `/`、`.`、`..` 均拒绝，防止目录穿越（查询与删除都做校验）。

### 3.2 输入与语音转写（asr/）

`load_source()` 按扩展名分派：

| 输入 | 解析器 | 说明 |
| --- | --- | --- |
| `.vtt` | `parse_vtt` | 解析 cue 时间戳；支持 Teams 的 `<v Speaker>` 语音标签与 `Name:` 行内说话人；相邻同说话人 cue 自动合并 |
| `.docx` | `parse_docx` | 读段落，失败时读表格；识别「说话人␣␣0:12」形式的 Teams 头部行 |
| `.txt` / `.md` | `parse_plain_text` | 逐行尽力解析 `[00:12] Name: text`；无时间戳按 5 秒步长 |
| 音视频 | `audio_to_segments` | ffmpeg 转 16 kHz 单声道 PCM → whisper 后端；临时 `audio16k.wav` 用后删除 |

`whisper_backend`：

- `available_backends()` 探测 `mlx_whisper` 与 `faster_whisper`
- `backend=auto` 时优先 mlx（Apple Silicon 最快），其次 faster
- 模型默认 `large-v3`；语言空串为自动检测；支持 `initial_prompt`
- 未安装任何后端时给出安装提示；转写文件输入无需 ASR

### 3.3 纪要生成（summarize/）

- 提示词按语言（`zh` / `en`）分 system / single / map / reduce 四种
- 单次总结阈值 26,000 字符；超出后 map-reduce：9,000 字符分块、500 字符重叠
- 生成后清洗：去代码围栏、去重复 H1、缺少 `##` 时补默认标题
- `pipeline.compose_minutes` 加上会议标题与元信息 blockquote（日期/时长/参会人/模型）

LLM 客户端（`LLMClient` 协议：`name` / `model` / `complete(system, prompt)`）：

| provider | 客户端 | 说明 |
| --- | --- | --- |
| `anthropic` | Anthropic SDK | 需要 API Key，模型如 `claude-sonnet-4-6` |
| `openai` / `deepseek` / `ollama` / `custom` | OpenAI 兼容客户端 | 需要 `base_url`；ollama 无需 Key |
| `claude-cli` | 子进程 `claude -p` | 复用本机已登录的 Claude Code |
| `mock` | 固定输出 | 离线演示与测试，不调用任何模型 |

密钥解析顺序：`providers.<name>.api_key` → 环境变量 `providers.<name>.api_key_env`。
`/api/config` 返回前统一脱敏（`api_key: "***"` + `has_key` 布尔值）。

### 3.4 处理流程（pipeline.py）

```
process_meeting(directory, source, cfg)
  1. 置 meta.status = processing，清空 error
  2. asr.load_source → segments              （进度 0.05–0.45）
  3. 统计 speakers / duration / 字数，写 transcript.json + transcript.md（0.5）
  4. summarize_segments:
       ≤26k 字符：单次生成               （0.55–0.95）
       >26k 字符：map 分块 → reduce 汇总
  5. compose_minutes → minutes.md，status=done（或 transcribed）
  6. 任意异常：status=error，meta.error=原因，并向上抛出
```

`progress(stage, fraction, message)` 由 CLI 进度条或 Web SSE 消费。

### 3.5 录音（record.py）

- 基于 `sounddevice`，后台线程写入 WAV。优先 16 kHz；设备不支持时回退到原生采样率
  （BlackHole / 聚合设备通常为 44.1/48 kHz，转写前由 ffmpeg 统一重采样到 16 kHz）
- 录制设备的所有输入声道会下混为单声道（多声道取均值），因此聚合设备
  （BlackHole + 麦克风）可同时录到对方声音与本地说话人
- `list_input_devices()` / `Recorder.start|stop|status`
- Web：开始/停止按钮 + 计时轮询；停止后创建会议并提交处理任务
- macOS 抓系统声音需 BlackHole：多输出设备（Teams 输出）+ 聚合设备（录音输入，见 README），
  可用 `scripts/make-macos-audio-devices.swift` 自动创建

### 3.6 Web 服务（server/）

`create_app()` 启动时加载配置、创建数据目录、初始化 `JobManager(max_workers=2)` 与
`RecordManager`。API 一览：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 版本、数据目录、ffmpeg/ASR/录音可用性、Web 是否构建 |
| GET | `/api/config` | 脱敏配置 |
| PUT | `/api/config` | 局部更新 LLM / providers / ASR / 数据目录 |
| GET | `/api/meetings?q=` | 会议列表；搜索标题、文件名与纪要全文 |
| GET | `/api/meetings/{id}` | `{meta, minutes, transcript}` |
| PUT | `/api/meetings/{id}/minutes` | 保存编辑后的 Markdown |
| DELETE | `/api/meetings/{id}` | 删除会议目录 |
| POST | `/api/upload` | multipart 上传，返回 `{meeting_id, job_id}` |
| GET | `/api/jobs/{job_id}/events` | SSE 任务进度（0.4s 快照，完成后关闭） |
| GET | `/api/devices` | 输入设备列表 |
| POST | `/api/record/start` / GET `/api/record/status` / POST `/api/record/stop` | 录音控制；停止时返回处理任务 |

其他服务端行为：

- **静态托管**：`_web_dist()` 查找顺序 `TEAMS_MINUTES_WEB_DIST` → 包内 `web_dist` → 开发目录 `web/out`；
  `StaticFiles(html=True)` 挂载在 `/`，非 `/api` 的 404 回退 `index.html`（SPA 路由）
- **gzip**：`GZipMiddleware(minimum_size=1024)`；Starlette 默认排除 `text/event-stream`，SSE 不受影响
- **CORS**：仅放行 localhost / 127.0.0.1 任意端口（开发模式 3000 与生产 8765 之外也兼容）
- **任务状态在内存**：服务重启后丢失；会议文件不受影响，崩溃时会议可能停留在 `processing`，
  需要重新处理（当前没有「重新总结」API，属于已知缺口）

### 3.7 CLI（cli.py）

| 命令 | 作用 |
| --- | --- |
| `process <file>` | 音视频/转写文件 → 纪要（`--no-summary` 仅转写；可覆盖 provider/model） |
| `summarize <file>` | 跳过转写，直接总结 `.vtt/.docx/.txt/.md` |
| `transcribe <file>` | 仅语音转写，不调用 LLM |
| `record` | 录系统音频/麦克风，Ctrl+C 停止后自动处理（`--no-process` 仅录音） |
| `list` | 历史会议表格（`--grep` 过滤） |
| `doctor` | 检查 LLM Key、ffmpeg、ASR、录音、数据目录、Web 构建 |
| `serve` | 启动本地 Web 服务（`--open` 自动打开浏览器） |
| `config show/path/set` | 查看（脱敏）/路径/修改配置 |

### 3.8 前端（web/）

- App Router + TypeScript；`output: "export"`、`trailingSlash: true`、`images.unoptimized`
- 页面：

| 路由 | 职责 |
| --- | --- |
| `/` | 上传卡片、录音卡片、历史列表（搜索防抖 250ms） |
| `/meeting/?id=` | 纪要渲染（react-markdown + remark-gfm）、编辑保存、转写查看、下载、删除 |
| `/settings/` | LLM provider/模型/语言/超时、各 provider Key、ASR、数据目录 |
| `/icon.svg` | 站点图标（App Router `app/icon.svg`） |

- 组件：`UploadCard`（拖拽上传）、`RecordCard`（设备选择 + 计时 + 录音）、
  `JobProgress`（EventSource 消费 SSE，完成回调刷新列表）
- `lib/api.ts`：fetch 封装（错误取 `detail`）、类型定义、日期/时长格式化、状态中文映射
- 会议详情页用 `useSearchParams` 读取 `?id=`，外层包 `<Suspense>` 以满足静态预渲染要求
- 设置页的 API Key 是只写字段：留空表示保持现状，输入新值才更新

构建优化（详见构建文档）：

- 构建后按引用可达性移除纯 App Router 导出中用不到的 Pages Router 资产
  （`framework-*`、`main-*`、`pages/_app-*`、`pages/_error-*`、两个 manifest）
- 移除 legacy `polyfills-*.js`（仅被 `noModule` 脚本引用；目标浏览器需支持 ES Module，
  与 App Router 本身的要求一致），可通过 `KEEP_LEGACY_POLYFILLS=1` 保留
- 服务端 gzip，典型页面传输从 ~370 KiB 降到 ~110 KiB

## 4. 安全设计

- **本地边界**：默认 `127.0.0.1:8765`，无登录鉴权；不要通过反向代理暴露到公网
- **密钥**：配置文件权限 `0600`；HTTP 层永不返回明文 Key；支持仅用环境变量
- **上传**：`Path(filename).name` 去目录、扩展名白名单（转写文件 + 常见音视频）
- **路径遍历**：会议 ID 校验（查询与删除），`id` 不允许 `/`、`.`、`..`
- **Markdown**：react-markdown 默认不渲染原始 HTML，避免纪要注入脚本
- **自定义 base_url / claude CLI**：属于用户本机信任配置；工具不代用户发起任意网络访问，
  仅把转写文本发送到用户配置的 LLM 端点

## 5. 可靠性与异常

- 失败原因写入 `meta.error` 并原样展示在 Web 详情页与 SSE `error` 帧
- `JobManager` 将异常转换为任务错误，不让后台线程崩溃
- 长会议通过 map-reduce 控制单次请求大小
- 上传文件先落 `uploads/` 再移动到会议目录，避免半成品出现在历史列表
- 已知缺口：任务状态纯内存；进程重启后前端无法恢复进度；崩溃的会议需要手动重跑

## 6. 构建与体积

- 前端静态产物初始约 1.02 MiB（gzip 323 KiB），wheel 约 365 KiB
- 构建期裁剪零引用资产与 legacy polyfill 后 web_dist 约 591 KiB（gzip 181 KiB），wheel 约 222 KiB
- 服务端 gzip 后单页首屏传输约 107–155 KiB
- 详见 [build.md](build.md)

## 7. 扩展点

- **新 LLM provider**：实现 `LLMClient` 协议 + 在 `build_llm` 注册 + 配置/设置页选项
- **新 ASR 后端**：在 `whisper_backend.available_backends` 探测并在 `transcribe` 分派
- **说话人分离**：可接 pyannote，将 speaker 写入 `Segment.speaker`
- **导出格式**：基于 `minutes.md` 增加 PDF/HTML/Word 导出
- **桌面端**：静态产物可直接嵌入 Tauri，Python 引擎作为 sidecar
- **鉴权**：若需远程使用，可在 FastAPI 前加 token 中间件并收紧 CORS

## 8. 已知限制

- 无实时转写，仅支持事后处理
- 转写文件之外没有说话人分离；whisper 输出不带说话人
- 纪要语言仅支持中文 / English 提示词
- 单用户、单机；多客户端并发编辑同一纪要没有冲突控制
- 录音抓系统音频依赖 macOS BlackHole
