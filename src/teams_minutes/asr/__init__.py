from __future__ import annotations

from pathlib import Path
from typing import Callable

from ..errors import PipelineError
from ..models import Segment
from .audio import audio_to_segments
from .docx_transcript import parse_docx
from .textfile import parse_plain_text
from .vtt import parse_vtt

ProgressFn = Callable[[float, str], None]

TRANSCRIPT_EXTS = {".vtt", ".docx", ".txt", ".md"}
AUDIO_EXTS = {".mp4", ".m4a", ".mp3", ".wav", ".aac", ".flac", ".ogg", ".webm", ".mov", ".mkv"}
SUPPORTED_EXTS = TRANSCRIPT_EXTS | AUDIO_EXTS


def load_source(
    path: Path,
    *,
    work_dir: Path,
    asr_cfg: dict,
    progress: ProgressFn | None = None,
) -> list[Segment]:
    """Load transcript segments from an audio file or a transcript document."""

    def report(fraction: float, message: str = "") -> None:
        if progress:
            progress(fraction, message)

    ext = path.suffix.lower()
    segments: list[Segment]
    if ext == ".vtt":
        report(1.0, "解析 VTT 转写…")
        segments = parse_vtt(path.read_text(encoding="utf-8", errors="ignore"))
    elif ext == ".docx":
        report(1.0, "解析 DOCX 转写…")
        segments = parse_docx(path)
    elif ext in (".txt", ".md"):
        report(1.0, "解析文本转写…")
        segments = parse_plain_text(path.read_text(encoding="utf-8", errors="ignore"))
    elif ext in AUDIO_EXTS:
        segments = audio_to_segments(path, work_dir=work_dir, asr_cfg=asr_cfg, progress=report)
    else:
        raise PipelineError(
            f"不支持的文件类型：{ext or path.name}。"
            "支持音频（mp4/m4a/mp3/wav 等）与转写文件（.vtt/.docx/.txt/.md）。"
        )
    if not segments:
        raise PipelineError("转写结果为空，请检查源文件内容。")
    return segments
