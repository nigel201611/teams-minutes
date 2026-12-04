from __future__ import annotations

SYSTEM_MINUTES_ZH = """你是一位资深会议纪要专家。会议转写为中文/英文混合（中英夹杂），请用中文撰写纪要，但保留英文术语、产品名、代号原文（例如 refund、settlement、MVP）。
要求：
1. 只依据提供的转写内容归纳，不要编造；转写可能有语音识别错误，请结合上下文谨慎纠正明显的同音错误。
2. 行动项必须来自原文中明确的承诺、指派或安排；负责人或截止时间原文未提及时填「待定」。
3. 输出 Markdown，不要输出一级标题（#），直接从二级标题开始。
4. 固定使用以下结构（某节确实没有内容时写「无」）：

## 一句话摘要
## 关键要点
## 决议
## 行动项

| 行动项 | 负责人 | 截止时间 | 备注 |
| --- | --- | --- | --- |

## 风险与阻塞
## 待确认问题
"""

SYSTEM_MINUTES_EN = """You are an expert meeting-minutes writer. The meeting transcript is mixed Chinese/English; write the minutes in English while keeping original Chinese terms where relevant.
Rules:
1. Only use facts from the transcript; do not invent content. Carefully fix obvious ASR homophone errors using context.
2. Action items must come from explicit commitments or assignments in the transcript; use "TBD" for unknown owners or due dates.
3. Output Markdown, no level-1 heading; start directly with level-2 headings.
4. Use this exact structure (write "None" when a section has no content):

## One-line summary
## Key points
## Decisions
## Action items

| Action | Owner | Due | Notes |
| --- | --- | --- | --- |

## Risks & blockers
## Open questions
"""

MAP_SUFFIX_ZH = "注意：当前只做分段提炼，不要输出完整纪要结构，只输出项目符号笔记。"
MAP_SUFFIX_EN = "Note: only produce bullet notes for this chunk; do not use the full minutes structure."


def is_chinese(language: str) -> bool:
    return (language or "zh").lower().startswith("zh")


def system_prompt(language: str) -> str:
    return SYSTEM_MINUTES_ZH if is_chinese(language) else SYSTEM_MINUTES_EN


def map_system_prompt(language: str) -> str:
    suffix = MAP_SUFFIX_ZH if is_chinese(language) else MAP_SUFFIX_EN
    return f"{system_prompt(language)}\n{suffix}"


def map_prompt(chunk: str, index: int, total: int, language: str) -> str:
    if is_chinese(language):
        return (
            f"这是会议转写的第 {index}/{total} 段，请提炼：讨论要点、决议、行动项、风险。\n"
            "用简短的项目符号输出，保留发言人线索（如「张三：…」）与英文术语。\n\n"
            f"{chunk}"
        )
    return (
        f"This is chunk {index}/{total} of the meeting transcript. "
        "Extract: key points, decisions, action items, risks.\n"
        'Respond with short bullets, keeping speaker hints (e.g. "Zhang: ...") and English terms.\n\n'
        f"{chunk}"
    )


def single_prompt(transcript_text: str, header: str, language: str) -> str:
    if is_chinese(language):
        return f"会议信息：{header}\n\n完整转写如下：\n{transcript_text}\n\n请输出最终会议纪要。"
    return f"Meeting info: {header}\n\nFull transcript:\n{transcript_text}\n\nProduce the final minutes."


def reduce_prompt(notes: str, header: str, language: str) -> str:
    if is_chinese(language):
        return (
            f"会议信息：{header}\n\n以下是各段落的提炼笔记：\n{notes}\n\n"
            "请去重、合并并补充细节，严格按系统提示的结构输出最终会议纪要。"
        )
    return (
        f"Meeting info: {header}\n\nChunk notes:\n{notes}\n\n"
        "Deduplicate, merge and enrich them, then output the final minutes using the required structure."
    )
