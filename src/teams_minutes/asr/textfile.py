from __future__ import annotations

import re

from ..models import Segment
from ..utils import ts_to_seconds

LINE_RE = re.compile(r"^\s*\[?(?P<ts>\d{1,2}:\d{2}(?::\d{2})?)\]?\s*(?P<rest>.*)$")
SPEAKER_RE = re.compile(r"^(?P<speaker>[^:：]{1,30})[:：]\s*(?P<text>.+)$")


def parse_plain_text(content: str) -> list[Segment]:
    """Best-effort parser for plain-text transcripts ("[00:12] Name: text" per line)."""
    segments: list[Segment] = []
    lines = content.replace("\r\n", "\n").split("\n")
    for index, raw_line in enumerate(lines):
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        start: float | None = None
        rest = line
        match = LINE_RE.match(line)
        if match and re.search(r"\d{1,2}:\d{2}", match.group("ts")):
            start = ts_to_seconds(match.group("ts"))
            rest = match.group("rest").strip()
        speaker: str | None = None
        speaker_match = SPEAKER_RE.match(rest)
        if speaker_match and not rest.lower().startswith(("http", "https")):
            speaker = speaker_match.group("speaker").strip() or None
            rest = speaker_match.group("text").strip()
        if not rest:
            continue
        if start is None:
            start = index * 5.0
        segments.append(Segment(start=start, end=start + 5.0, text=rest, speaker=speaker))
    return segments
