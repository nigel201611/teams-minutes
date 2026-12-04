from __future__ import annotations

import json
import shutil
import threading
import time
import webbrowser
from pathlib import Path

import typer
from rich.console import Console
from rich.progress import BarColumn, Progress, TextColumn, TimeElapsedColumn
from rich.table import Table

from . import __version__
from .asr import SUPPORTED_EXTS, TRANSCRIPT_EXTS
from .asr.whisper_backend import available_backends
from .config import (
    KNOWN_PROVIDERS,
    config_path,
    data_dir,
    load_config,
    llm_settings,
    mask_config,
    save_config,
)
from .errors import TeamsMinutesError
from .pipeline import process_meeting
from .record import RecordError, Recorder, list_input_devices, recording_available
from .store import create_meeting, ensure_data_dirs, list_meetings, save_meta

app = typer.Typer(
    add_completion=False,
    help="Teams 会议记录与纪要工具（本地转写 + 大模型纪要）",
)
config_app = typer.Typer(help="查看/修改配置")
app.add_typer(config_app, name="config")
console = Console()

STATUS_LABELS = {
    "done": "已生成",
    "processing": "处理中",
    "error": "失败",
    "transcribed": "仅转写",
}


@app.callback(invoke_without_command=True)
def main(
    ctx: typer.Context,
    version: bool = typer.Option(
        None, "--version", "-v", is_eager=True, help="显示版本号"
    ),
) -> None:
    if version:
        console.print(__version__)
        raise typer.Exit()
    if ctx.invoked_subcommand is None:
        console.print(ctx.get_help())


def _load_cfg(data_dir_override: Path | None) -> dict:
    cfg = load_config()
    if data_dir_override:
        cfg["paths"]["data_dir"] = str(data_dir_override)
    return cfg


def _process_file(
    cfg: dict,
    path: Path,
    *,
    title: str | None,
    provider: str | None,
    model: str | None,
    summarize: bool,
) -> None:
    directory, meta = create_meeting(
        cfg,
        title=title or path.stem,
        source_name=path.name,
        source_kind=path.suffix.lower().lstrip("."),
    )
    meta["source_path"] = str(path.resolve())
    save_meta(directory, meta)

    with Progress(
        TextColumn("[bold]{task.description}"),
        BarColumn(bar_width=30),
        TextColumn("{task.percentage:>3.0f}%"),
        TimeElapsedColumn(),
        console=console,
        transient=False,
    ) as progress_bar:
        task = progress_bar.add_task("处理中…", total=1.0)

        def on_progress(stage: str, fraction: float, message: str = "") -> None:
            description = f"{stage} {message}".strip()
            progress_bar.update(task, description=description, completed=fraction)

        try:
            meta = process_meeting(
                directory,
                path,
                cfg,
                provider=provider,
                model=model,
                summarize=summarize,
                progress=on_progress,
            )
        except TeamsMinutesError as exc:
            progress_bar.update(task, description="失败", completed=1.0)
            console.print(f"\n[red]✗[/red] {exc}")
            raise typer.Exit(code=1) from exc

    if meta["status"] == "transcribed":
        console.print(f"[green]✓[/green] 转写完成：{directory / 'transcript.md'}")
    else:
        console.print(f"[green]✓[/green] 纪要已生成：{directory / 'minutes.md'}")


@app.command("process", help="处理会议录音或转写文件，生成 Markdown 纪要")
def process_cmd(
    path: Path = typer.Argument(
        ..., exists=True, readable=True, help="音频或转写文件（mp4/m4a/mp3/wav/.vtt/.docx/.txt）"
    ),
    title: str | None = typer.Option(None, "--title", "-t", help="会议标题，默认取文件名"),
    provider: str | None = typer.Option(None, "--provider", "-p", help="覆盖配置中的 LLM provider"),
    model: str | None = typer.Option(None, "--model", "-m", help="覆盖模型名称"),
    no_summary: bool = typer.Option(False, "--no-summary", help="仅转写，不生成纪要"),
    data_dir_opt: Path | None = typer.Option(None, "--data-dir", help="数据目录（覆盖配置）"),
) -> None:
    cfg = _load_cfg(data_dir_opt)
    try:
        ensure_data_dirs(cfg)
        _process_file(
            cfg,
            path,
            title=title,
            provider=provider,
            model=model,
            summarize=not no_summary,
        )
    except TeamsMinutesError as exc:
        console.print(f"[red]✗[/red] {exc}")
        raise typer.Exit(code=1) from exc


@app.command("summarize", help="跳过语音转写，直接总结 .vtt/.docx/.txt 转写文件")
def summarize_cmd(
    path: Path = typer.Argument(..., exists=True, readable=True, help="转写文件"),
    title: str | None = typer.Option(None, "--title", "-t", help="会议标题，默认取文件名"),
    provider: str | None = typer.Option(None, "--provider", "-p", help="覆盖配置中的 LLM provider"),
    model: str | None = typer.Option(None, "--model", "-m", help="覆盖模型名称"),
    data_dir_opt: Path | None = typer.Option(None, "--data-dir", help="数据目录（覆盖配置）"),
) -> None:
    if path.suffix.lower() not in TRANSCRIPT_EXTS:
        console.print(
            f"[red]✗[/red] summarize 只接受转写文件（{', '.join(sorted(TRANSCRIPT_EXTS))}）。"
            "音频文件请使用 process。"
        )
        raise typer.Exit(code=1)
    cfg = _load_cfg(data_dir_opt)
    try:
        ensure_data_dirs(cfg)
        _process_file(
            cfg, path, title=title, provider=provider, model=model, summarize=True
        )
    except TeamsMinutesError as exc:
        console.print(f"[red]✗[/red] {exc}")
        raise typer.Exit(code=1) from exc


@app.command("transcribe", help="仅做语音转写，不调用大模型")
def transcribe_cmd(
    path: Path = typer.Argument(..., exists=True, readable=True, help="音频文件"),
    title: str | None = typer.Option(None, "--title", "-t", help="会议标题，默认取文件名"),
    data_dir_opt: Path | None = typer.Option(None, "--data-dir", help="数据目录（覆盖配置）"),
) -> None:
    cfg = _load_cfg(data_dir_opt)
    try:
        ensure_data_dirs(cfg)
        _process_file(
            cfg, path, title=title, provider=None, model=None, summarize=False
        )
    except TeamsMinutesError as exc:
        console.print(f"[red]✗[/red] {exc}")
        raise typer.Exit(code=1) from exc


@app.command("record", help="录制系统音频，停止后自动转写并生成纪要")
def record_cmd(
    device: str | None = typer.Option(
        None, "--device", "-d", help="输入设备名称或索引；系统声音需安装 BlackHole"
    ),
    no_process: bool = typer.Option(False, "--no-process", help="只录音，不处理"),
    title: str | None = typer.Option(None, "--title", "-t", help="会议标题"),
    data_dir_opt: Path | None = typer.Option(None, "--data-dir", help="数据目录（覆盖配置）"),
) -> None:
    if not recording_available():
        console.print(
            "[red]✗[/red] 未安装录音依赖：uv pip install -e '.[record]'"
            "（macOS 若提示 PortAudio 错误，先 brew install portaudio）"
        )
        raise typer.Exit(code=1)
    cfg = _load_cfg(data_dir_opt)
    root = ensure_data_dirs(cfg)

    devices = list_input_devices()
    device_index: int | None = None
    if device:
        if device.isdigit():
            device_index = int(device)
        else:
            matches = [item for item in devices if device.lower() in item["name"].lower()]
            if not matches:
                console.print("[red]未找到匹配的输入设备，可选：[/red]")
                for item in devices:
                    console.print(f"  {item['index']}: {item['name']}")
                raise typer.Exit(code=1)
            device_index = matches[0]["index"]
    if not devices:
        console.print("[red]✗[/red] 没有可用的输入设备。")
        raise typer.Exit(code=1)

    out_path = root / "uploads" / f"recording-{time.strftime('%Y%m%d-%H%M%S')}.wav"
    recorder = Recorder(out_path, device=device_index)
    try:
        recorder.start()
    except RecordError as exc:
        console.print(f"[red]✗[/red] {exc}")
        raise typer.Exit(code=1) from exc

    console.print("[bold red]● 录音中[/bold red]，按 Ctrl+C 停止")
    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        audio_path = recorder.stop()
    console.print(f"\n[green]✓[/green] 音频已保存：{audio_path}")

    if no_process:
        return

    meeting_dir, meta = create_meeting(
        cfg,
        title=title or f"录音 {time.strftime('%Y-%m-%d %H:%M')}",
        source_name=audio_path.name,
        source_kind="audio",
    )
    final_path = meeting_dir / "input.wav"
    shutil.move(str(audio_path), final_path)
    meta["source_path"] = final_path.name
    save_meta(meeting_dir, meta)
    with Progress(
        TextColumn("[bold]{task.description}"),
        BarColumn(bar_width=30),
        TextColumn("{task.percentage:>3.0f}%"),
        TimeElapsedColumn(),
        console=console,
    ) as progress_bar:
        task = progress_bar.add_task("处理中…", total=1.0)

        def on_progress(stage: str, fraction: float, message: str = "") -> None:
            progress_bar.update(
                task, description=f"{stage} {message}".strip(), completed=fraction
            )

        try:
            process_meeting(meeting_dir, final_path, cfg, progress=on_progress)
        except TeamsMinutesError as exc:
            console.print(f"[red]✗[/red] {exc}")
            raise typer.Exit(code=1) from exc
    console.print(f"[green]✓[/green] 纪要已生成：{meeting_dir / 'minutes.md'}")


@app.command("list", help="列出历史会议纪要")
def list_cmd(
    query: str = typer.Option("", "--grep", "-g", help="按标题或纪要内容过滤"),
    data_dir_opt: Path | None = typer.Option(None, "--data-dir", help="数据目录（覆盖配置）"),
) -> None:
    cfg = _load_cfg(data_dir_opt)
    meetings = list_meetings(cfg, query)
    if not meetings:
        console.print("暂无会议记录。")
        return
    table = Table(show_header=True, header_style="bold")
    table.add_column("日期", style="cyan")
    table.add_column("标题")
    table.add_column("状态")
    table.add_column("时长", justify="right")
    table.add_column("字数", justify="right")
    table.add_column("ID", style="dim")
    for meeting in meetings:
        duration = meeting.get("duration_s") or 0
        minutes = int(duration // 60)
        table.add_row(
            meeting.get("date", ""),
            meeting.get("title", ""),
            STATUS_LABELS.get(meeting.get("status", ""), meeting.get("status", "")),
            f"{minutes} 分钟" if minutes else "-",
            str(meeting.get("transcript_chars") or "-"),
            meeting.get("id", ""),
        )
    console.print(table)


@app.command("doctor", help="检查环境依赖与配置")
def doctor_cmd(
    data_dir_opt: Path | None = typer.Option(None, "--data-dir", help="数据目录（覆盖配置）"),
) -> None:
    cfg = _load_cfg(data_dir_opt)
    table = Table(show_header=False)
    table.add_column("项目", style="bold")
    table.add_column("状态")

    settings = llm_settings(cfg)
    if settings["provider"] in ("mock", "claude-cli", "ollama"):
        key_status = "无需 Key"
    else:
        key_status = "已配置" if settings["api_key"] else f"未配置（环境变量 {settings['api_key_env'] or '见设置页'}）"
    table.add_row(
        "LLM",
        f"{settings['provider']} / {settings['model'] or '(未设置模型)'} · {key_status}",
    )

    ffmpeg_path = shutil.which("ffmpeg")
    table.add_row(
        "ffmpeg",
        ffmpeg_path if ffmpeg_path else "未安装（音频输入需要：brew install ffmpeg）",
    )

    backends = available_backends()
    table.add_row(
        "ASR 后端",
        "、".join(backends) if backends else "未安装（uv pip install -e '.[asr-mac]' 或 '.[asr]'）",
    )

    table.add_row(
        "录音依赖",
        "可用" if recording_available() else "未安装（uv pip install -e '.[record]'）",
    )

    try:
        root = ensure_data_dirs(cfg)
        probe = root / ".write-test"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
        table.add_row("数据目录", f"{root}（可写）")
    except Exception as exc:  # noqa: BLE001
        table.add_row("数据目录", f"{data_dir(cfg)}（不可写：{exc}）")

    from .server.app import _web_dist

    dist = _web_dist()
    table.add_row("Web 界面", str(dist) if dist else "未构建（make web）")
    table.add_row("配置路径", str(config_path()))
    table.add_row("claude CLI", shutil.which("claude") or "未安装")
    console.print(table)


@app.command("serve", help="启动本地 Web 服务（API + Next.js 界面）")
def serve_cmd(
    host: str = typer.Option("127.0.0.1", "--host", help="监听地址"),
    port: int = typer.Option(8765, "--port", help="监听端口"),
    open_browser: bool = typer.Option(False, "--open", help="启动后自动打开浏览器"),
) -> None:
    import uvicorn

    from .server.app import create_app

    url = f"http://{host}:{port}/"
    console.print(f"[green]teams-minutes[/green] 已启动：{url}  (Ctrl+C 停止)")
    if open_browser:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    uvicorn.run(create_app(), host=host, port=port, log_level="info")


@config_app.command("show", help="显示当前配置（API Key 已脱敏）")
def config_show() -> None:
    cfg = mask_config(load_config())
    console.print_json(json.dumps(cfg, ensure_ascii=False, indent=2))


@config_app.command("path", help="显示配置文件路径")
def config_path_cmd() -> None:
    console.print(str(config_path()))


def _parse_scalar(value: str):  # type: ignore[no-untyped-def]
    lowered = value.strip().lower()
    if lowered in ("true", "false"):
        return lowered == "true"
    try:
        return int(value)
    except ValueError:
        pass
    try:
        return float(value)
    except ValueError:
        pass
    return value


@config_app.command("set", help="设置配置项，如 llm.provider deepseek")
def config_set(key: str = typer.Argument(...), value: str = typer.Argument(...)) -> None:
    cfg = load_config()
    parts = key.split(".")
    if key == "llm.provider" and value not in KNOWN_PROVIDERS:
        console.print(
            f"[red]✗[/red] 未知 provider：{value}。可选：{', '.join(KNOWN_PROVIDERS)}"
        )
        raise typer.Exit(code=1)
    node: dict = cfg
    for part in parts[:-1]:
        child = node.get(part)
        if not isinstance(child, dict):
            child = {}
            node[part] = child
        node = child
    node[parts[-1]] = _parse_scalar(value)
    path = save_config(cfg)
    console.print(f"[green]✓[/green] 已更新 {key} = {value}（{path}）")
