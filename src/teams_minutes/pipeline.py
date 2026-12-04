from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

from .asr import load_source
from .errors import PipelineError, TeamsMinutesError
from .render import duration_seconds, unique_speakers
from .store import load_meta, save_meta, save_minutes, save_transcript
from .summarize.llm import summarize_segments
from .utils import human_duration

Progress = Callable[[str, float, str], None]


def build_header(meta: dict[str, Any]) -> str:
    speakers = "、".join(meta.get("speakers") or []) or "未知"
    return (
        f"标题：{meta['title']}；日期：{meta['date']}；"
        f"时长：{human_duration(meta.get('duration_s', 0))}；参会人：{speakers}"
    )


def compose_minutes(
    meta: dict[str, Any],
    body: str,
    *,
    llm_name: str,
    llm_model: str,
    speakers: list[str],
) -> str:
    speakers_text = "、".join(speakers[:12]) or "未识别"
    meta_line = (
        f"> 日期：{meta['date']} ｜ 时长：{human_duration(meta.get('duration_s', 0))} ｜ "
        f"参会人：{speakers_text} ｜ 生成：{llm_name}/{llm_model}"
    )
    return f"# {meta['title']}\n\n{meta_line}\n\n{body.strip()}\n"


def process_meeting(
    meeting_dir: Path,
    source_path: Path,
    cfg: dict[str, Any],
    *,
    provider: str | None = None,
    model: str | None = None,
    summarize: bool = True,
    progress: Progress | None = None,
) -> dict[str, Any]:
    def report(stage: str, fraction: float, message: str = "") -> None:
        if progress:
            progress(stage, max(0.0, min(1.0, fraction)), message)

    meta = load_meta(meeting_dir)
    if meta is None:
        raise PipelineError(f"会议元数据不存在：{meeting_dir}")

    meta["status"] = "processing"
    meta["error"] = None
    save_meta(meeting_dir, meta)

    try:
        if not source_path.exists():
            raise PipelineError(f"源文件不存在：{source_path}")
        report("准备", 0.02, "读取源文件…")

        segments = load_source(
            source_path,
            work_dir=meeting_dir,
            asr_cfg=cfg["asr"],
            progress=lambda fraction, message="": report(
                "转写", 0.05 + 0.4 * fraction, message
            ),
        )
        speakers = unique_speakers(segments)
        duration = duration_seconds(segments)
        chars = save_transcript(meeting_dir, segments, meta["title"])
        meta.update(
            {
                "duration_s": duration,
                "transcript_chars": chars,
                "speakers": speakers[:12],
            }
        )
        save_meta(meeting_dir, meta)
        report("转写", 0.5, f"转写完成（{chars} 字）")

        if summarize:
            header = build_header(meta)
            report("总结", 0.55, "调用大模型生成纪要…")
            body, llm = summarize_segments(
                segments,
                cfg,
                header=header,
                provider=provider,
                model=model,
                progress=lambda fraction, message: report(
                    "总结", 0.55 + 0.4 * fraction, message
                ),
            )
            minutes = compose_minutes(
                meta,
                body,
                llm_name=llm.name,
                llm_model=llm.model,
                speakers=speakers,
            )
            save_minutes(meeting_dir, minutes)
            meta.update({"provider": llm.name, "model": llm.model, "status": "done"})
        else:
            meta.update({"status": "transcribed"})
        save_meta(meeting_dir, meta)
        report("完成", 1.0, "处理完成")
        return meta
    except Exception as exc:
        meta["status"] = "error"
        meta["error"] = (
            str(exc)
            if isinstance(exc, TeamsMinutesError)
            else f"{type(exc).__name__}: {exc}"
        )
        save_meta(meeting_dir, meta)
        raise
