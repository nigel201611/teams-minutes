from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Callable

from ..errors import PipelineError
from ..models import Segment

ProgressFn = Callable[[float], None]

_INSTALL_HINT = (
    "未安装 ASR 后端。请任选一种安装：\n"
    "  • Apple Silicon（推荐）：uv pip install -e '.[asr-mac]'（mlx-whisper）\n"
    "  • 跨平台：uv pip install -e '.[asr]'（faster-whisper）\n"
    "也可以直接使用 Teams 导出的 .vtt/.docx 转写文件，跳过语音转写。"
)


def available_backends() -> list[str]:
    backends: list[str] = []
    if importlib.util.find_spec("mlx_whisper") is not None:
        backends.append("mlx")
    if importlib.util.find_spec("faster_whisper") is not None:
        backends.append("faster")
    return backends


def transcribe(
    path: Path,
    *,
    model: str,
    language: str = "",
    backend: str = "auto",
    initial_prompt: str = "",
    progress: ProgressFn | None = None,
) -> list[Segment]:
    backends = available_backends()
    if backend in ("", "auto"):
        backend = "mlx" if "mlx" in backends else ("faster" if "faster" in backends else "")
    if backend == "mlx":
        if "mlx" not in backends:
            raise PipelineError("配置的 ASR 后端为 mlx，但未安装 mlx-whisper。\n" + _INSTALL_HINT)
        return _transcribe_mlx(path, model, language, initial_prompt, progress)
    if backend == "faster":
        if "faster" not in backends:
            raise PipelineError("配置的 ASR 后端为 faster，但未安装 faster-whisper。\n" + _INSTALL_HINT)
        return _transcribe_faster(path, model, language, initial_prompt, progress)
    if backend == "none":
        raise PipelineError("ASR 后端被配置为 none。请修改 asr.backend 或使用转写文件输入。")
    raise PipelineError(_INSTALL_HINT)


def _mlx_repo(model: str) -> str:
    return model if "/" in model else f"mlx-community/whisper-{model}-mlx"


def _transcribe_mlx(
    path: Path,
    model: str,
    language: str,
    initial_prompt: str,
    progress: ProgressFn | None,
) -> list[Segment]:
    import mlx_whisper  # type: ignore[import-not-found]

    try:
        result = mlx_whisper.transcribe(
            str(path),
            path_or_hf_repo=_mlx_repo(model),
            language=language or None,
            initial_prompt=initial_prompt or None,
        )
    except Exception as exc:
        raise PipelineError(f"mlx-whisper 转写失败：{exc}") from exc
    segments: list[Segment] = []
    for item in result.get("segments", []):
        text = (item.get("text") or "").strip()
        if not text:
            continue
        segments.append(
            Segment(
                start=float(item.get("start", 0.0)),
                end=float(item.get("end", 0.0)),
                text=text,
            )
        )
    if progress:
        progress(1.0)
    return segments


def _transcribe_faster(
    path: Path,
    model: str,
    language: str,
    initial_prompt: str,
    progress: ProgressFn | None,
) -> list[Segment]:
    from faster_whisper import WhisperModel  # type: ignore[import-not-found]

    try:
        whisper = WhisperModel(model, device="auto", compute_type="int8")
        raw_segments, info = whisper.transcribe(
            str(path),
            language=language or None,
            vad_filter=True,
            initial_prompt=initial_prompt or None,
        )
        total = float(getattr(info, "duration", 0.0) or 0.0)
        segments: list[Segment] = []
        for item in raw_segments:
            text = (item.text or "").strip()
            if not text:
                continue
            segments.append(Segment(start=float(item.start), end=float(item.end), text=text))
            if progress and total:
                progress(min(0.99, float(item.end) / total))
    except PipelineError:
        raise
    except Exception as exc:
        raise PipelineError(f"faster-whisper 转写失败：{exc}") from exc
    if progress:
        progress(1.0)
    return segments
