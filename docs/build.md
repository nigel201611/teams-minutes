# teams-minutes 构建与打包文档

> 版本 0.1.0 ｜ 2026-12-04

## 1. 前置条件

| 依赖 | 建议版本 | 用途 | 是否必须 |
| --- | --- | --- | --- |
| Python | 3.11+（实测 3.12.15） | 引擎与本地服务 | 必须 |
| uv | 最新版 | Python 环境与依赖管理（可选，见 §2） | 推荐 |
| Node.js | 18.18+（实测 22.22.3） | 构建 Next.js 前端 | 构建 Web UI 时必须；仅用 CLI 不需要 |
| npm | 随 Node 安装（实测 10.9.8） | 前端依赖 | 同上 |
| ffmpeg | 最新版 | 音视频解码 | 仅处理音频/视频时需要 |
| PortAudio | 系统包 | 录音（sounddevice） | 仅录音时需要 |

### uv 是什么？别的用户需要安装吗？

**uv 是 Astral 用 Rust 开发的 Python 包 / 项目管理器**，把 `venv + pip + lockfile + Python 版本管理`
合成一个工具，速度明显快于 pip。本仓库的 `Makefile`、`uv.lock` 与 README 的推荐命令都基于 uv。

- 按 README 的 `make install` / `uv run ...` 方式构建和运行：**需要安装 uv**
- 但 uv **不是运行时硬依赖**。其他用户完全可以用标准 `venv + pip`（见 §4），
  项目本身只依赖 Python 包，不依赖 uv 特性；`uv.lock` 只是给 uv 用户的锁定文件

安装 uv（任选其一）：

```bash
brew install uv
curl -LsSf https://astral.sh/uv/install.sh | sh
pipx install uv
```

## 2. 快速构建（uv 方式，推荐）

```bash
# 1) Python 环境（.venv，Python 3.12）
make install

# 2) 语音转写后端，任选其一（不装则只能处理 .vtt/.docx/.txt 转写文件）
uv pip install -e ".[asr-mac]"   # Apple Silicon：mlx-whisper
uv pip install -e ".[asr]"       # 跨平台：faster-whisper

# 3) 构建 Web UI 并复制进 Python 包（含构建期裁剪，见 §5）
make web

# 4) 运行
uv run teams-minutes serve --open
```

### Makefile 目标

| 目标 | 作用 |
| --- | --- |
| `make install` | `uv venv` + 安装 `.[dev,record]` |
| `make test` | `uv run pytest` |
| `make web` | `npm install` → `next build` → 复制到 `web_dist` → 裁剪无引用 chunk |
| `make wheel: web` | 先构建前端，再清掉 `build/ dist/` 并打包 wheel |
| `make clean` | 清理 `.next`、`web/out`、`web_dist`、`build`、`dist` |
| `make dev-api` / `make dev-web` | 开发模式前后端 |

### 国内网络加速（可选）

```bash
# Python 3.12 工具链（python-build-standalone 南京大学镜像）
export UV_PYTHON_INSTALL_MIRROR=https://mirror.nju.edu.cn/github-release/astral-sh/python-build-standalone/
uv python install 3.12

# PyPI（清华镜像）
UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple \
  uv sync --python 3.12 --extra dev --extra record

# npm（npmmirror）
npm --prefix web install --registry=https://registry.npmmirror.com
```

## 3. 不使用 uv（pip / venv 方式）

```bash
python3.12 -m venv .venv
source .venv/bin/activate

pip install -e ".[dev,record]"
pip install -e ".[asr-mac]"        # 或 ".[asr]"，可跳过

# 前端构建
npm --prefix web install
npm --prefix web run build
rm -rf src/teams_minutes/web_dist
cp -R web/out src/teams_minutes/web_dist
node scripts/prune-next-export.mjs src/teams_minutes/web_dist

# 运行与测试
teams-minutes serve --open
python -m pytest
```

打包 wheel（不装 uv 时）：

```bash
pip install build
rm -rf build dist
python -m build --wheel
```

> 提示：`make install` / `make test` / `make wheel` 内部使用 uv；不用 uv 的用户按本节命令手动执行即可。

## 4. 前端构建细节

`web/next.config.mjs`：

```js
{
  output: "export",        // 纯静态导出，交给 FastAPI 托管
  trailingSlash: true,     // /meeting/、/settings/ 目录形式，便于静态托管
  images: { unoptimized: true },
  reactStrictMode: true,
}
```

- 构建命令：`NEXT_TELEMETRY_DISABLED=1 npm --prefix web run build`
- 产物：`web/out/`（`make web` 会复制到 `src/teams_minutes/web_dist/`）
- 开发模式（两个进程）：

  ```bash
  make dev-api    # http://127.0.0.1:8765，提供 /api 与静态资源
  make dev-web    # http://localhost:3000，web/.env.development 指向 8765
  ```

- 生产构建不包含 API 地址环境变量：前端与 API 同源（`/api`），由 FastAPI 一体化托管

## 5. 构建期裁剪（prune-next-export.mjs）

Next.js 即使项目是纯 App Router，也会在静态导出里带上若干永远加载不到的资产：

| 资产 | 体积 | 为什么用不到 |
| --- | --- | --- |
| `framework-*.js` / `main-*.js` | 约 214 / 126 KiB | Pages Router 运行时，项目没有 pages 目录 |
| `pages/_app-*.js` / `pages/_error-*.js` | 合计约 0.4 KiB | 同上 |
| `_buildManifest.js` / `_ssgManifest.js` | 合计约 0.7 KiB | Pages Router 路由清单，App Router 不读取 |
| `polyfills-*.js`（nomodule） | 约 110 KiB | 只被 `noModule` 脚本引用；会执行它的浏览器不支持 ES Module，本来就跑不了 App Router |

`scripts/prune-next-export.mjs` 在复制后执行：

1. 从所有导出 HTML 中移除 `nomodule` 的 polyfill `<script>` 标签
   （设置 `KEEP_LEGACY_POLYFILLS=1` 可跳过此步并保留 polyfill）
2. 以全部非候选文件为「存活集合」，沿 **文件名、去扩展名文件名、内容 hash** 做引用可达性遍历
   （html/txt/js/css/json/map/xml 都参与匹配）
3. 只删除从存活集合不可达的候选资产；若未来 Next 版本开始引用它们，脚本会自动保留

> 兼容性说明：移除 nomodule bundle 意味着放弃不支持 ES Module 的浏览器（IE11、iOS ≤13 等）。
> App Router 与 React 19 在这些浏览器上本来也无法运行，因此对受支持浏览器没有功能损失。
> 这与 payfi-fe 构建优化中「放弃旧浏览器换取体积」的取舍一致。

同时 `Makefile` 设置了 `NEXT_TELEMETRY_DISABLED=1`，避免构建期遥测。

### 5.1 与 payfi-fe 构建优化的对照

payfi-fe 的 `design-docs/build-optimization.md` 记录了一轮同类产物瘦身，可迁移的部分：

| payfi-fe 优化 | 在本项目的适用性 | 状态 |
| --- | --- | --- |
| `images.unoptimized: true` | 本项目只有 SVG 图标，同样关闭运行时图片优化 | 已启用 |
| 构建后剔除 sharp（-18M） | 本项目不发布 Node standalone，没有 sharp；等价做法是剔除 web_dist 中零引用 JS | 已等价落地 |
| 移除重复的 tsc 门禁 | `make web` 只跑 `next build`（内建类型检查），`web/package.json` 的 `typecheck` 不参与构建 | 无重复 |
| `NEXT_TELEMETRY_DISABLED=1` | 关闭构建期遥测 | 已设置 |
| 放弃旧浏览器兼容换体积 | 移除 nomodule polyfill（可用 `KEEP_LEGACY_POLYFILLS=1` 回退） | 已落地 |
| 仅确认无引用后再删除 | 引用可达性检查，未引用才删 | 已落地 |
| 构建后实测运行时 | 每轮裁剪后用 headless Chrome 走完整流程 | 已执行 |
| `.map` 不随产物发布 | 本项目静态导出默认不生成 sourcemap | 无需处理 |

## 6. 服务端运行行为

- `GZipMiddleware(minimum_size=1024)`：静态资源与 JSON 响应 gzip；Starlette 默认排除
  `text/event-stream`，SSE 进度流不会被压缩或缓冲
- 静态目录查找顺序：`TEAMS_MINUTES_WEB_DIST` → 包内 `web_dist` → 开发目录 `web/out`
- 非 `/api` 的 404 回退到 `index.html`，适配静态导出路由
- 未构建前端时 `/` 返回 JSON 提示；`/api` 与 CLI 不受影响

## 7. 打包 wheel

```bash
make wheel
# 或手动：
rm -rf build dist
uv build --wheel
```

产物：`dist/teams_minutes-0.1.0-py3-none-any.whl`（约 222 KiB），内含：

- `teams_minutes/**` Python 代码
- `teams_minutes/web_dist/**` 裁剪后的静态 UI（由 `[tool.setuptools.package-data]` 打包）

**注意**：`build/` 是 setuptools 的中间缓存目录。修改 `web_dist` 后如果不清理 `build/`，
旧的静态文件会被打进 wheel（本项目实际踩过这个坑）；`make wheel` 已强制清理。

安装与验证：

```bash
python3.12 -m venv /tmp/tm-venv
/tmp/tm-venv/bin/pip install dist/teams_minutes-0.1.0-py3-none-any.whl
/tmp/tm-venv/bin/teams-minutes doctor
/tmp/tm-venv/bin/teams-minutes serve --port 8765
```

## 8. 测试与冒烟验证

```bash
make test                      # 12 个用例：VTT 解析、总结/分块、完整流水线
```

离线冒烟测试（Mock provider，不调用真实模型，写入临时目录）：

```bash
mkdir -p /tmp/tm-smoke
printf '[llm]\nprovider = "mock"\n\n[paths]\ndata_dir = "/tmp/tm-smoke/data"\n' \
  > /tmp/tm-smoke/config.toml

TEAMS_MINUTES_CONFIG=/tmp/tm-smoke/config.toml teams-minutes serve --port 8765 &

curl -s http://127.0.0.1:8765/api/health
curl -s -F "file=@samples/demo-meeting.vtt" -F "title=冒烟测试" \
  http://127.0.0.1:8765/api/upload
curl -s http://127.0.0.1:8765/api/meetings/<meeting_id>
```

检查点：

- `/api/health`：`web_built: true`
- 上传后 SSE 任务以「完成」结束，`minutes.md` 包含演示纪要
- `curl -H 'Accept-Encoding: gzip' -D -` 响应包含 `content-encoding: gzip`（HTML/JS）
- SSE 响应**没有** `content-encoding`，进度帧实时到达

浏览器验证（可选）：用 Playwright 或手动打开首页 → 切到设置 → 打开会议详情，
确认控制台无报错、会议纪要 Markdown（含表格）正常渲染。

### 8.1 Playwright E2E

配置移植自 payfi-fe（`exio-payfi-fe/playwright.config.ts`），适配本地单用户场景：

```bash
make test-e2e                          # 无头运行
npm --prefix web run test:e2e:headed   # 有头调试
```

- 使用系统 Chrome（`channel: "chrome"`），无需 `playwright install` 下载浏览器
- `webServer` 自动拉起 FastAPI（8765）与 Next dev（3100）；已运行的 8765 服务会被复用
- 3100 是 E2E 专用端口：3000 常被本机其他项目（如 payfi-fe）的 dev server 占用，
  `reuseExistingServer` 会误连到别的应用
- 产物：`web/test-reports/e2e-report/`（HTML 报告）、`web/test-reports/e2e-results/`（失败截图/trace）

## 9. 构建产物与体积（实测）

测试环境：macOS (Apple Silicon)、Next.js 15.5.29、Node 22.22.3、2026-12-04。

### 9.1 构建期裁剪效果

| 产物 | 初始 | 第一轮（无引用 chunk） | 本轮（引用图 + polyfill） |
| --- | ---: | ---: | ---: |
| `web_dist` 原始体积（文件数） | 1042.2 KiB（28） | 702.8 KiB（26） | **591.3 KiB（21）** |
| `web_dist` gzip 体积 | 323.2 KiB | 219.9 KiB | **181.0 KiB** |
| wheel | 365 KiB | 263 KiB | **222 KiB** |

本轮脚本一次移除 7 个零引用资产共 450.5 KiB，其中相比第一轮新增：
`pages/_app-*`、`pages/_error-*`、`_buildManifest.js`、`_ssgManifest.js`（合计约 1.1 KiB）
与 legacy polyfill bundle `polyfills-*.js`（110.0 KiB），并从 5 个 HTML 中去掉 `noModule` 脚本标签。
相对初始状态：**raw −43.3%，gzip −43.9%，wheel −39%**。

### 9.2 优化后 web_dist 构成

| 类型 | 文件数 | 原始 | gzip |
| --- | ---: | ---: | ---: |
| JS | 11 | 534.5 KiB | 161.1 KiB |
| HTML | 5 | 34.8 KiB | 11.9 KiB |
| RSC payload（`.txt`） | 3 | 12.1 KiB | 5.0 KiB |
| CSS | 1 | 9.4 KiB | 2.8 KiB |
| SVG（favicon） | 1 | 0.5 KiB | 0.3 KiB |

### 9.3 页面首屏传输（现代浏览器）

服务端 gzip 生效后，单页实际传输（脚本 + CSS，gzip）：

| 页面 | 优化前（无压缩） | 优化后（gzip） | 变化 |
| --- | ---: | ---: | --- |
| 首页 `/` | 371.5 KiB | 110.6 KiB | −70.2% |
| 会议详情 `/meeting/` | 520.2 KiB | 154.9 KiB | −70.2% |
| 设置 `/settings/` | 363.0 KiB | 107.0 KiB | −70.5% |

> legacy polyfill 本来只会被不支持 ES Module 的浏览器下载，所以移除它不影响现代浏览器的首屏传输；
> 收益体现在 `web_dist` 与 wheel 体积（见 9.1）。

体积大头说明：

- `4bd1b696`（53.0 KiB gz）：React / Next 共享运行时
- `255`（45.6 KiB gz）：共享基础设施
- `574`（45.5 KiB gz）：react-markdown + remark-gfm，仅在会议详情页加载

> legacy polyfill 已在本轮裁剪中移除（原 110 KiB 原始 / 38.5 KiB gz）。

### 9.4 还可选的优化（未默认启用）

| 选项 | 收益 | 代价 / 风险 |
| --- | --- | --- |
| 换更轻的 Markdown 渲染器（如 marked + sanitizer） | 会议页 −30 KiB 左右 gzip | 需要自行处理 XSS 与 GFM 表格兼容 |
| 懒加载 Markdown 栈 | 详情页首屏 JS 变小 | 默认标签页就是纪要，收益有限，多一次加载 |
| 静态资源预压缩（`.gz` 文件） | 每次请求少一次压缩 CPU | 本地单用户收益很小，当前 gzip 足够 |

## 10. 常见问题

**`uv sync` 卡在下载 Python / 报锁超时**
GitHub 直连慢会导致 python-build-standalone 下载卡住；先确认没有上一次残留的 uv 进程
（`ps aux | grep "uv sync"`），有则终止，然后用 §2 的 `UV_PYTHON_INSTALL_MIRROR` 镜像重装。

**`npm install` 报 cache 中包含 root 属主文件**
说明 `~/.npm` 被 root 写坏过。绕过方式：

```bash
npm --prefix web install --cache /tmp/npm-cache-teams-minutes
```

永久修复需用户执行 `sudo chown -R $(id -u):$(id -g) ~/.npm`。

**wheel 里还是旧的 web_dist**
setuptools 的 `build/` 缓存导致，执行 `make clean` 或 `rm -rf build dist` 后重新打包。

**需要兼容不支持 ES Module 的老浏览器**
`KEEP_LEGACY_POLYFILLS=1 make web` 会保留 nomodule polyfill 及其脚本标签。
注意 App Router / React 19 本身无法在这类浏览器中运行，保留通常没有实际收益。

**`/api/health` 显示 `ffmpeg: false`**
`brew install ffmpeg`。不影响 `.vtt/.docx/.txt` 输入。

**`brew install ffmpeg` 卡在下载（ghcr.io）**
国内网络访问 GitHub Container Registry 经常停滞（下载几 MB 后不动）。可用 PyPI 的静态
ffmpeg 二进制替代；`uv run` 会把 `.venv/bin` 放进 PATH，应用可直接找到：

```bash
uv pip install imageio-ffmpeg
ln -sf "$(uv run python -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())')" .venv/bin/ffmpeg
uv run teams-minutes doctor   # ffmpeg 一栏应显示 .venv/bin/ffmpeg
```

注意：重建 venv 后需要重新软链；之后若 brew 装好了 ffmpeg，删掉软链即可切回。

**首次转写下载 whisper 模型很慢 / 卡死**
- 设置 `HF_ENDPOINT=https://hf-mirror.com` 走镜像；单连接约 780 KB/s，较慢但可用
- 不要用 hf-xet：经镜像传输会停滞，`HF_HUB_DISABLE_XET=1` 可关闭；huggingface_hub 2.x
  也已不支持 hf_transfer
- hf-mirror 下载大文件常超时，可改用 ModelScope（实测 8–10 MB/s）下载同款文件：
  `https://modelscope.cn/api/v1/models/mlx-community/whisper-large-v3-turbo/repo?Revision=master&FilePath=weights.safetensors`
- 手动下载后两种用法：按 HF 缓存布局放到
  `~/.cache/huggingface/hub/models--mlx-community--whisper-large-v3-turbo/`
  （`blobs/<sha256>` + `snapshots/<commit>/weights.safetensors` 软链），或把 `asr.model`
  设为模型所在本地目录的绝对路径（mlx-whisper 支持本地目录）

**`asr_backends: []`**
未安装 mlx-whisper / faster-whisper：`uv pip install -e ".[asr-mac]"`（Apple Silicon）或
`".[asr]"`（跨平台）；也可以直接使用 Teams 导出的转写文件。

**录音不可用 / PortAudio 错误**
安装录音依赖（`.[record]`）与 `brew install portaudio`；抓系统声音还需要 BlackHole
（多输出 + 聚合设备可用 `scripts/make-macos-audio-devices.swift` 自动创建，见 README）。

**页面打开是 JSON 提示 `web_built: false`**
前端未构建或 `web_dist` 未复制：执行 `make web`。

**端口被占用**
`teams-minutes serve --port <其它端口>`。

## 11. 发布检查清单

- [ ] 版本号同步：`pyproject.toml`、`web/package.json`、`src/teams_minutes/__init__.py`
- [ ] `make test` 全绿
- [ ] `make wheel` 成功，`dist/*.whl` 中包含最新 `web_dist`
- [ ] 干净 venv 安装 wheel → `teams-minutes doctor` 正常 → `serve` 打开页面
- [ ] `web_dist/`、`web/out/`、`dist/`、`build/`、`node_modules/` 均未提交（`.gitignore` 已覆盖）
- [ ] README / 文档中的命令与实际行为一致
