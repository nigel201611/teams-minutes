from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Callable

from ..errors import PipelineError
from ..models import Segment
from .whisper_backend import transcribe

ProgressFn = Callable[[float, str], None]


def _ffmpeg_convert(source: Path, destination: Path) -> None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise PipelineError(
            "未安装 ffmpeg，无法解码音频文件。macOS 可执行 `brew install ffmpeg` 安装；"
            "也可以直接使用 Teams 导出的 .vtt/.docx 转写文件跳过语音转写。"
        )
    command = [
        ffmpeg,
        "-y",
        "-i",
        str(source),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        str(destination),
    ]
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode != 0:
        tail = (result.stderr or "").strip()[-500:]
        raise PipelineError(f"ffmpeg 音频解码失败：{tail}")


def audio_to_segments(
    source: Path,
    *,
    work_dir: Path,
    asr_cfg: dict,
    progress: ProgressFn | None = None,
) -> list[Segment]:
    def report(fraction: float, message: str = "") -> None:
        if progress:
            progress(fraction, message)

    work_dir.mkdir(parents=True, exist_ok=True)
    wav_path = work_dir / "audio16k.wav"
    report(0.05, "提取音频…")
    _ffmpeg_convert(source, wav_path)
    try:
        report(0.1, "语音转写中（首次运行会下载模型）…")
        return transcribe(
            wav_path,
            model=asr_cfg.get("model") or "large-v3",
            language=(asr_cfg.get("language") or ""),
            backend=asr_cfg.get("backend") or "auto",
            initial_prompt=asr_cfg.get("initial_prompt") or "",
            progress=lambda fraction: report(0.1 + 0.9 * fraction, "语音转写中…"),
        )
    finally:
        wav_path.unlink(missing_ok=True)
