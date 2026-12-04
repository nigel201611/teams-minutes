from pathlib import Path

import pytest

from teams_minutes.errors import PipelineError
from teams_minutes.pipeline import process_meeting
from teams_minutes.store import (
    create_meeting,
    get_meeting,
    list_meetings,
    load_meta,
    save_meta,
)

SAMPLE = Path(__file__).resolve().parents[1] / "samples" / "demo-meeting.vtt"


def _seed_meeting(cfg, source: Path, title: str = "演示会议"):
    directory, meta = create_meeting(
        cfg, title=title, source_name=source.name, source_kind="vtt"
    )
    meta["source_path"] = str(source)
    save_meta(directory, meta)
    return directory


def test_pipeline_with_mock_provider(cfg):
    directory = _seed_meeting(cfg, SAMPLE)
    result = process_meeting(directory, SAMPLE, cfg)
    assert result["status"] == "done"
    assert result["provider"] == "mock"
    assert result["transcript_chars"] > 0
    assert result["duration_s"] == 40.0
    assert "张三" in result["speakers"]

    meeting = get_meeting(cfg, directory.name)
    assert meeting["minutes"].startswith("# 演示会议")
    assert "## 一句话摘要" in meeting["minutes"]
    assert "## 行动项" in meeting["minutes"]
    assert meeting["transcript"].startswith("# 会议转写")

    listed = list_meetings(cfg)
    assert listed[0]["title"] == "演示会议"
    assert list_meetings(cfg, "multi-currency") or list_meetings(cfg, "演示") == listed


def test_pipeline_transcribe_only(cfg):
    directory = _seed_meeting(cfg, SAMPLE)
    result = process_meeting(directory, SAMPLE, cfg, summarize=False)
    assert result["status"] == "transcribed"
    meeting = get_meeting(cfg, directory.name)
    assert meeting["minutes"] == ""
    assert "张三" in meeting["transcript"]


def test_pipeline_missing_source_marks_error(cfg):
    directory = _seed_meeting(cfg, Path("/nonexistent/meeting.vtt"))
    with pytest.raises(PipelineError):
        process_meeting(directory, Path("/nonexistent/meeting.vtt"), cfg)
    assert load_meta(directory)["status"] == "error"
    assert load_meta(directory)["error"]


def test_store_search_and_delete(cfg):
    from teams_minutes.store import delete_meeting

    directory = _seed_meeting(cfg, SAMPLE, title="支付网关周会")
    process_meeting(directory, SAMPLE, cfg)
    assert len(list_meetings(cfg, "支付网关")) == 1
    assert list_meetings(cfg, "不存在的关键词") == []
    delete_meeting(cfg, directory.name)
    assert list_meetings(cfg) == []
