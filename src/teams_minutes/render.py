from __future__ import annotations

from .models import Segment
from .utils import seconds_to_clock


def transcript_lines(segments: list[Segment]) -> str:
    """Render segments as the compact text format fed to the LLM."""
    lines: list[str] = []
    for seg in segments:
        text = " ".join(seg.text.split())
        if not text:
            continue
        prefix = f"[{seconds_to_clock(seg.start)}]"
        if seg.speaker:
            lines.append(f"{prefix} {seg.speaker}: {text}")
        else:
            lines.append(f"{prefix} {text}")
    return "\n".join(lines)


def render_transcript_md(segments: list[Segment], title: str) -> str:
    body = transcript_lines(segments)
    return f"# 会议转写：{title}\n\n{body}\n"


def unique_speakers(segments: list[Segment]) -> list[str]:
    seen: set[str] = set()
    speakers: list[str] = []
    for seg in segments:
        name = (seg.speaker or "").strip()
        if name and name not in seen:
            seen.add(name)
            speakers.append(name)
    return speakers


def duration_seconds(segments: list[Segment]) -> float:
    return max((seg.end for seg in segments), default=0.0)
