from __future__ import annotations

import re
from pathlib import Path

from ..errors import PipelineError
from ..models import Segment
from .textfile import parse_plain_text

# Teams .docx exports often contain a speaker header line like "张三   0:12".
HEADER_RE = re.compile(
    r"^(?P<speaker>[^\d\s][^:：]{0,29}?)\s{2,}(?P<ts>\d{1,2}:\d{2}(?::\d{2})?)$"
)


def parse_docx(path: Path) -> list[Segment]:
    try:
        from docx import Document
    except ImportError as exc:  # pragma: no cover - python-docx is a base dependency
        raise PipelineError("缺少 python-docx 依赖，无法解析 .docx 文件。") from exc

    try:
        document = Document(str(path))
    except Exception as exc:
        raise PipelineError(f"无法解析 docx 转写文件：{exc}") from exc

    raw_lines: list[str] = [p.text.strip() for p in document.paragraphs if p.text and p.text.strip()]
    if not raw_lines:
        for table in document.tables:
            for row in table.rows:
                cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                if cells:
                    raw_lines.append("  ".join(cells))

    normalized: list[str] = []
    pending_speaker: str | None = None
    pending_ts = ""
    for line in raw_lines:
        header = HEADER_RE.match(line)
        if header:
            pending_speaker = header.group("speaker").strip()
            pending_ts = header.group("ts")
            continue
        if pending_speaker is not None:
            normalized.append(f"[{pending_ts}] {pending_speaker}: {line}")
            pending_speaker = None
        else:
            normalized.append(line)

    return parse_plain_text("\n".join(normalized))
