from __future__ import annotations

import json
import shutil
from datetime import datetime
from pathlib import Path
from typing import Any

from .config import data_dir, llm_settings
from .errors import PipelineError
from .models import Segment
from .render import render_transcript_md
from .utils import clean_title, slugify

MEETINGS_DIRNAME = "meetings"
UPLOADS_DIRNAME = "uploads"


def ensure_data_dirs(cfg: dict[str, Any]) -> Path:
    root = data_dir(cfg)
    (root / MEETINGS_DIRNAME).mkdir(parents=True, exist_ok=True)
    (root / UPLOADS_DIRNAME).mkdir(parents=True, exist_ok=True)
    return root


def meetings_root(cfg: dict[str, Any]) -> Path:
    return data_dir(cfg) / MEETINGS_DIRNAME


def meeting_dir(cfg: dict[str, Any], meeting_id: str) -> Path:
    return meetings_root(cfg) / meeting_id


def _unique_dir(root: Path, base_id: str) -> Path:
    candidate = root / base_id
    index = 2
    while candidate.exists():
        candidate = root / f"{base_id}-{index}"
        index += 1
    return candidate


def create_meeting(
    cfg: dict[str, Any],
    *,
    title: str,
    source_name: str,
    source_kind: str,
) -> tuple[Path, dict[str, Any]]:
    root = ensure_data_dirs(cfg) / MEETINGS_DIRNAME
    now = datetime.now()
    base_id = f"{now.strftime('%Y-%m-%d')}-{slugify(title)}"
    directory = _unique_dir(root, base_id)
    directory.mkdir(parents=True)
    settings = llm_settings(cfg)
    meta: dict[str, Any] = {
        "id": directory.name,
        "title": clean_title(title),
        "date": now.strftime("%Y-%m-%d"),
        "created_at": now.isoformat(timespec="seconds"),
        "status": "processing",
        "error": None,
        "duration_s": 0.0,
        "source_name": source_name,
        "source_kind": source_kind,
        "source_path": "",
        "provider": settings["provider"],
        "model": settings["model"],
        "transcript_chars": 0,
        "speakers": [],
    }
    save_meta(directory, meta)
    return directory, meta


def save_meta(directory: Path, meta: dict[str, Any]) -> None:
    payload = json.dumps(meta, ensure_ascii=False, indent=2)
    (directory / "meta.json").write_text(payload + "\n", encoding="utf-8")


def load_meta(directory: Path) -> dict[str, Any] | None:
    meta_file = directory / "meta.json"
    if not meta_file.exists():
        return None
    try:
        return json.loads(meta_file.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None


def list_meetings(cfg: dict[str, Any], query: str = "") -> list[dict[str, Any]]:
    root = meetings_root(cfg)
    if not root.exists():
        return []
    items: list[dict[str, Any]] = []
    needle = (query or "").strip().lower()
    for meta_file in root.glob("*/meta.json"):
        meta = load_meta(meta_file.parent)
        if meta is None:
            continue
        if needle:
            haystack = f"{meta.get('title', '')} {meta.get('source_name', '')}".lower()
            minutes_file = meta_file.parent / "minutes.md"
            if minutes_file.exists():
                haystack += minutes_file.read_text(encoding="utf-8", errors="ignore").lower()
            if needle not in haystack:
                continue
        items.append(meta)
    items.sort(key=lambda item: item.get("created_at", ""), reverse=True)
    return items


def _validate_meeting_id(meeting_id: str) -> None:
    if not meeting_id or "/" in meeting_id or meeting_id in {".", ".."}:
        raise PipelineError("无效的会议 ID")


def get_meeting(cfg: dict[str, Any], meeting_id: str) -> dict[str, Any]:
    _validate_meeting_id(meeting_id)
    directory = meeting_dir(cfg, meeting_id)
    meta = load_meta(directory)
    if meta is None:
        raise PipelineError(f"会议不存在：{meeting_id}")
    minutes_file = directory / "minutes.md"
    transcript_file = directory / "transcript.md"
    return {
        "meta": meta,
        "minutes": minutes_file.read_text(encoding="utf-8") if minutes_file.exists() else "",
        "transcript": transcript_file.read_text(encoding="utf-8") if transcript_file.exists() else "",
    }


def save_minutes(directory: Path, content: str) -> None:
    (directory / "minutes.md").write_text(content, encoding="utf-8")


def delete_meeting(cfg: dict[str, Any], meeting_id: str) -> None:
    _validate_meeting_id(meeting_id)
    directory = meeting_dir(cfg, meeting_id)
    if not (directory / "meta.json").exists():
        raise PipelineError(f"会议不存在：{meeting_id}")
    shutil.rmtree(directory)


def save_transcript(directory: Path, segments: list[Segment], title: str) -> int:
    payload = {
        "title": title,
        "segments": [segment.to_dict() for segment in segments],
    }
    (directory / "transcript.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (directory / "transcript.md").write_text(
        render_transcript_md(segments, title), encoding="utf-8"
    )
    return sum(len(segment.text) for segment in segments)
