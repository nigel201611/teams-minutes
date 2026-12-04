# teams-minutes

Record, transcribe and summarize Microsoft Teams meetings into structured Markdown minutes.

本地转写 + 大模型总结的 Teams 会议纪要工具，提供 Web UI 与 CLI 双入口。所有数据保存在本机，
纪要归档为 Markdown 文件，可搜索、编辑、下载与删除。

## 功能

- **多种输入**：Teams 录制文件（mp4 / webm / mov 等）、音频（m4a / mp3 / wav 等）、
  Teams 导出的 `.vtt` / `.docx` / `.txt` / `.md` 转写
- **本地语音转写**：mlx-whisper（Apple Silicon，推荐）或 faster-whisper（跨平台），音频解码依赖 ffmpeg
- **纪要生成**：Anthropic、OpenAI、DeepSeek、Ollama、任意 OpenAI 兼容接口、
  本机 `claude` CLI（免 API Key）、Mock 离线演示
- **长会议支持**：转写超过约 26k 字符时自动 map-reduce 分块总结
- **Web UI**：上传拖拽、SSE 实时进度、录音控制、纪要 Markdown 渲染与在线编辑、全文搜索、设置页
- **CLI**：`process` / `summarize` / `transcribe` / `record` / `list` / `doctor` / `serve` / `config`

## 架构

```
Next.js 静态导出（UI） ──> FastAPI 本地服务（API + SSE + 静态托管）
                                └── Python 引擎：ASR / LLM 总结 / 归档 / 录音
```

Next.js 只负责界面，构建为纯静态资源后由 `teams-minutes serve` 托管，运行时不要求常驻 Node.js。
语音转写、录音、多模型适配全部在 Python 侧。

## 文档

- [技术设计文档](docs/tech-design.md)：架构、模块职责、数据流、API、安全设计与扩展点
- [构建与打包文档](docs/build.md)：环境准备、构建流程、体积优化、wheel 打包、测试与故障排查

## 快速开始

要求：Python ≥ 3.11、[uv](https://docs.astral.sh/uv/)（推荐；也可用 pip/venv，见构建文档）、
Node.js ≥ 18（仅构建 Web UI 时需要）、ffmpeg（`brew install ffmpeg`，音频输入需要；
brew 下载卡住时的替代方案见[构建文档](docs/build.md)的故障排查）。

```bash
make install        # 创建 .venv，安装核心 + 测试 + 录音依赖

# 转写后端任选其一：
uv pip install -e ".[asr-mac]"   # Apple Silicon（mlx-whisper，推荐）
uv pip install -e ".[asr]"       # 跨平台（faster-whisper）
# 默认模型 large-v3（首次运行自动下载）；追求速度可换 turbo：
# uv run teams-minutes config set asr.model mlx-community/whisper-large-v3-turbo

make web            # npm install + next build，并把静态产物复制进 Python 包
uv run teams-minutes serve --open
```

浏览器打开 http://127.0.0.1:8765/ 即可使用。

不使用 uv 的用户请参考[构建文档](docs/build.md)中的 pip/venv 等价步骤。

### 开发模式

```bash
uv run teams-minutes serve --port 8765   # 终端 1：API 服务
npm --prefix web run dev                 # 终端 2：前端 http://localhost:3000
```

`web/.env.development` 已把前端请求指向 `http://127.0.0.1:8765`。

### 国内网络加速（可选）

GitHub / PyPI / npm 直连较慢时，可使用镜像：

```bash
# 下载 Python 3.12（python-build-standalone 的南京大学镜像）
export UV_PYTHON_INSTALL_MIRROR=https://mirror.nju.edu.cn/github-release/astral-sh/python-build-standalone/
uv python install 3.12

# 安装 Python 依赖（清华 PyPI 镜像）
UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple \
  uv sync --python 3.12 --extra dev --extra record

# 安装前端依赖（npmmirror）
npm --prefix web install --registry=https://registry.npmmirror.com

# 首次转写下载 whisper 模型（HuggingFace 镜像）
export HF_ENDPOINT=https://hf-mirror.com
# hf-mirror 下载大文件慢/易超时，可从 ModelScope 下载同款模型（快很多），
# 具体命令见构建文档「故障排查」
```

## 配置

- 配置文件：`~/.config/teams-minutes/config.toml`（可用环境变量 `TEAMS_MINUTES_CONFIG` 覆盖），
  写入时权限为 600
- 推荐在 Web「设置」页修改 LLM / ASR / 数据目录；也可用 CLI：

```bash
uv run teams-minutes config show          # 查看当前配置（API Key 已脱敏）
uv run teams-minutes config path          # 显示配置文件路径
uv run teams-minutes config set llm.provider deepseek
uv run teams-minutes doctor               # 检查依赖、Key、数据目录与 Web 构建状态
```

- API Key 可以写在配置文件（设置页的 API Key 输入框），也可以使用环境变量：
  `ANTHROPIC_API_KEY`、`OPENAI_API_KEY`、`DEEPSEEK_API_KEY`、`CUSTOM_API_KEY`
- 默认 provider 为 `deepseek`（模型 `deepseek-chat`）。没有 API Key 时，
  可把 `llm.provider` 设为 `mock` 离线体验完整流程，或在本机登录 `claude` CLI 后使用 `claude-cli`

## CLI 用法

```bash
# 录音：Ctrl+C 停止后自动转写并生成纪要
uv run teams-minutes record
uv run teams-minutes record --title "产品周会" --device 2
uv run teams-minutes record --no-process            # 只录音，不处理

# 直接处理音视频 / 转写文件
uv run teams-minutes process meeting.mp4 -t "产品周会"
uv run teams-minutes process Teams导出.vtt --provider anthropic --model claude-sonnet-4-6
uv run teams-minutes process audio.m4a --no-summary # 仅转写

# 跳过语音转写，直接总结转写文件
uv run teams-minutes summarize 转写.docx

# 仅做语音转写（不调用大模型）
uv run teams-minutes transcribe audio.m4a

# 浏览与检查
uv run teams-minutes list --grep 周会
uv run teams-minutes list --data-dir /path/to/data
uv run teams-minutes doctor

# 启动本地 Web 服务
uv run teams-minutes serve --port 8765 --open
```

离线演示（使用仓库内置示例，不调用任何模型）：

```bash
uv run teams-minutes process samples/demo-meeting.vtt -t "演示会议" --provider mock
```

## 录制系统音频（macOS）

Teams 会议的声音来自系统输出，需要虚拟声卡做回环：

1. 安装 BlackHole：`brew install blackhole-2ch`（或从 existential.audio 官网下载安装包）
2. 打开「音频 MIDI 设置」，创建「多输出设备」，同时勾选 BlackHole 2ch 与当前扬声器/耳机
3. Teams 的音频输出选择该「多输出设备」（这样你能听到声音，同时 BlackHole 收到一份）
4. 再创建一个「聚合设备」，同时勾选 BlackHole 2ch 与你的麦克风——这样对方的声音和你自己的
   声音都会录进去；如果只想录对方的声音，输入设备直接选 BlackHole 2ch 本身即可
5. 在 Web 录音卡片（或 `record --device N`）中点「刷新」，输入设备选择该「聚合设备」后开始录音。
   应用会把多声道混合成单声道，并在设备不支持 16 kHz 时自动使用设备原生采样率（转写前再重采样）

步骤 2 和 4 也可以自动完成（需要已安装 BlackHole）：

```bash
swift scripts/make-macos-audio-devices.swift [BlackHole 2ch] [输出设备名] [输入设备名]
```

脚本会创建「多输出（会议）」与「聚合（会议录音）」，已存在则跳过；设备名不确定时先
直接运行一次，它会列出系统里所有设备。注意：脚本通过 CoreAudio API 创建，重启后若设备
消失，重跑脚本或在「音频 MIDI 设置」里手动创建一次即可。

仅录麦克风时，直接选择内置或外置麦克风即可。若提示 PortAudio 错误，先执行 `brew install portaudio`。

## Web UI

- 首页：拖拽上传音频/转写文件、填写会议标题、录制会议；查看历史会议并可搜索标题与纪要内文
- 会议详情：Markdown 纪要渲染、在线编辑保存、完整转写查看、下载 Markdown、删除会议
- 任务进度：SSE 实时推送转写/总结阶段与百分比
- 设置页：LLM provider 与模型、各 provider 的 API Key、ASR 后端与模型、纪要语言、数据目录

## 数据目录

默认 `~/teams-minutes`（可在设置页修改），每个会议一个目录：

```
~/teams-minutes/
├── uploads/                        # 上传 / 录音的临时文件
└── meetings/
    └── 2026-12-04-产品周会/
        ├── meta.json               # 元数据（状态、时长、speakers、所用模型）
        ├── input.mp4               # 原始输入文件
        ├── transcript.json         # 结构化转写（分段 + 时间戳）
        ├── transcript.md           # 可读转写文本
        └── minutes.md              # Markdown 会议纪要
```

## 项目结构

```
src/teams_minutes/
├── asr/            # VTT / DOCX / 文本解析，mlx & faster-whisper 转写，ffmpeg 解码
├── summarize/      # 多 provider LLM 客户端与提示词（map-reduce）
├── server/         # FastAPI 应用、任务管理、SSE
├── record.py       # sounddevice 录音
├── pipeline.py     # 转写 → 总结 → 归档主流程
├── store.py        # 会议目录与元数据
├── render.py       # 转写渲染
├── config.py       # TOML 配置加载/保存/脱敏
└── cli.py          # Typer CLI
web/                # Next.js App Router 前端（静态导出）
scripts/            # 构建与设备配置脚本（Next 产物裁剪、macOS 音频设备创建等）
docs/               # 技术设计与构建文档
samples/            # 示例 VTT
tests/              # pytest
```

## 测试

```bash
make test           # 或 uv run pytest
make test-e2e       # Playwright 冒烟 E2E（使用系统 Chrome，自动拉起服务）
```

## 许可

MIT
