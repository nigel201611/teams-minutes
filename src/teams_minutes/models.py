from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass
class Segment:
    """A single transcript segment."""

    start: float
    end: float
    text: str
    speaker: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


def segments_from_dicts(items: list[dict]) -> list[Segment]:
    return [
        Segment(
            start=float(item.get("start", 0.0)),
            end=float(item.get("end", item.get("start", 0.0))),
            text=str(item.get("text", "")),
            speaker=item.get("speaker"),
        )
        for item in items
    ]
