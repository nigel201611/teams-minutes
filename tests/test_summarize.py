from teams_minutes.config import mask_config, default_config
from teams_minutes.summarize.llm import MockClient, chunk_text


def test_chunk_text_covers_content():
    text = "\n".join(
        f"[00:{index % 60:02d}] 张三: 这是第 {index} 行的会议内容，包含一些 mixed content。"
        for index in range(600)
    )
    chunks = chunk_text(text, size=2000, overlap=200)
    assert len(chunks) > 1
    assert chunks[0].startswith("[00:00]")
    assert "第 599 行" in chunks[-1]


def test_chunk_text_short_text_single_chunk():
    assert chunk_text("abc", 1000, 100) == ["abc"]


def test_mock_client_returns_minutes_structure():
    body = MockClient().complete("system", "prompt")
    assert "## 一句话摘要" in body
    assert "## 行动项" in body


def test_mask_config_hides_api_keys(monkeypatch):
    cfg = default_config()
    cfg["providers"]["deepseek"]["api_key"] = "sk-secret"
    masked = mask_config(cfg)
    assert masked["providers"]["deepseek"]["api_key"] == "***"
    assert masked["providers"]["deepseek"]["has_key"] is True
    assert cfg["providers"]["deepseek"]["api_key"] == "sk-secret"
