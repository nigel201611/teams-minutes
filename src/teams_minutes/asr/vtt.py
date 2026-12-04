from __future__ import annotations

import re

from ..models import Segment
from ..utils import ts_to_seconds

CUE_TS_RE = re.compile(
    r"^\s*(?P<start>(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*"
    r"(?P<end>(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})"
)
TAG_RE = re.compile(r"<[^>]+>")
VOICE_TAG_RE = re.compile(r"<v(?:\.[^\s>]+)?[ \t]+([^>]+)>", re.IGNORECASE)
INLINE_SPEAKER_RE = re.compile(r"^\s*([^:：\n]{1,30})[:：]\s*(.+)$")


def _merge(segments: list[Segment]) -> list[Segment]:
    merged: list[Segment] = []
    for seg in segments:
        if not seg.text:
            continue
        if merged and merged[-1].speaker and seg.speaker == merged[-1].speaker:
            previous = merged[-1]
            previous.end = max(previous.end, seg.end)
            previous.text = f"{previous.text} {seg.text}".strip()
        else:
            merged.append(seg)
    return merged


def parse_vtt(content: str) -> list[Segment]:
    """Parse WebVTT content (Teams transcripts use <v Speaker> voice tags)."""
    normalized = content.replace("\r\n", "\n").replace("\r", "\n")
    segments: list[Segment] = []
    for block in re.split(r"\n\s*\n", normalized):
        lines = [line.rstrip() for line in block.split("\n") if line.strip()]
        if not lines:
            continue
        timestamp_index = -1
        timestamp_match: re.Match[str] | None = None
        for index, line in enumerate(lines):
            match = CUE_TS_RE.match(line)
            if match:
                timestamp_index, timestamp_match = index, match
                break
        if timestamp_match is None:
            continue
        text_lines = lines[timestamp_index + 1 :]
        if not text_lines:
            continue
        raw = " ".join(text_lines)
        speaker: str | None = None
        voice = VOICE_TAG_RE.search(raw)
        if voice:
            speaker = voice.group(1).strip()
        cleaned = " ".join(TAG_RE.sub("", raw).split())
        if not cleaned:
            continue
        if not speaker:
            inline = INLINE_SPEAKER_RE.match(cleaned)
            if inline and not cleaned.lower().startswith(("http", "https")):
                candidate = inline.group(1).strip()
                if candidate and len(candidate.split()) <= 4:
                    speaker = candidate
                    cleaned = inline.group(2).strip()
        if not cleaned:
            continue
        segments.append(
            Segment(
                start=ts_to_seconds(timestamp_match.group("start")),
                end=ts_to_seconds(timestamp_match.group("end")),
                text=cleaned,
                speaker=speaker,
            )
        )
    return _merge(segments)
