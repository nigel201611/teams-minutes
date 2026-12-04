from teams_minutes.asr.textfile import parse_plain_text
from teams_minutes.asr.vtt import parse_vtt

VTT = """WEBVTT

00:00:01.000 --> 00:00:04.000
<v 张三>大家好，今天过一下上线范围。

00:00:04.500 --> 00:00:08.000
<v Alice>We should postpone multi-currency to Q1.

00:00:08.500 --> 00:00:12.000
<v 张三>同意，结算延迟问题下周给方案。
"""


def test_parse_vtt_speakers_and_timing():
    segments = parse_vtt(VTT)
    assert len(segments) == 3
    assert segments[0].speaker == "张三"
    assert segments[1].speaker == "Alice"
    assert segments[0].start == 1.0
    assert segments[0].end == 4.0
    assert "multi-currency" in segments[1].text


def test_parse_vtt_inline_speaker():
    content = "WEBVTT\n\n00:00:10.000 --> 00:00:12.000\n李四: 风险提醒一下\n"
    segments = parse_vtt(content)
    assert len(segments) == 1
    assert segments[0].speaker == "李四"
    assert segments[0].text == "风险提醒一下"


def test_parse_vtt_merges_same_speaker():
    content = (
        "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<v 张三>第一句\n\n"
        "00:00:02.000 --> 00:00:03.000\n<v 张三>第二句\n"
    )
    segments = parse_vtt(content)
    assert len(segments) == 1
    assert segments[0].text == "第一句 第二句"


def test_parse_plain_text():
    content = "[00:05] 张三: 先过一下议程\nWe need a decision on launch scope.\n"
    segments = parse_plain_text(content)
    assert len(segments) == 2
    assert segments[0].speaker == "张三"
    assert segments[0].start == 5.0
    assert segments[1].speaker is None
