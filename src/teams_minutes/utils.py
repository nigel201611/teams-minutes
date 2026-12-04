from __future__ import annotations

import re

_SLUG_RE = re.compile(r"[^\w-]+")


def slugify(text: str, fallback: str = "meeting", max_len: int = 48) -> str:
    slug = _SLUG_RE.sub("-", (text or "").strip().lower()).strip("-_")
    slug = re.sub(r"-{2,}", "-", slug)
    if not slug:
        slug = fallback
    return slug[:max_len].strip("-_") or fallback


def ts_to_seconds(value: str) -> float:
    value = (value or "").strip().replace(",", ".")
    if not value:
        return 0.0
    parts = value.split(":")
    try:
        if len(parts) == 3:
            hours, minutes, seconds = parts
            return int(hours) * 3600 + int(minutes) * 60 + float(seconds)
        if len(parts) == 2:
            minutes, seconds = parts
            return int(minutes) * 60 + float(seconds)
        return float(value)
    except ValueError:
        return 0.0


def seconds_to_clock(seconds: float) -> str:
    seconds = max(0, int(round(seconds)))
    hours, rem = divmod(seconds, 3600)
    minutes, secs = divmod(rem, 60)
    if hours:
        return f"{hours:02d}:{minutes:02d}:{secs:02d}"
    return f"{minutes:02d}:{secs:02d}"


def human_duration(seconds: float) -> str:
    seconds = max(0, int(round(seconds)))
    hours, rem = divmod(seconds, 3600)
    minutes, _ = divmod(rem, 60)
    if hours:
        return f"{hours} 小时 {minutes} 分钟" if minutes else f"{hours} 小时"
    if minutes:
        return f"{minutes} 分钟"
    return f"{max(1, seconds)} 秒"


def clean_title(value: str) -> str:
    title = re.sub(r"\s+", " ", (value or "").strip())
    return title[:80] or "未命名会议"
