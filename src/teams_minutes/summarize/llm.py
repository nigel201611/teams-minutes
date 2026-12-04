from __future__ import annotations

import re
import shutil
import subprocess
from typing import Any, Callable, Protocol

from ..config import OPENAI_COMPAT_PROVIDERS, llm_settings
from ..errors import ConfigError, PipelineError
from ..models import Segment
from ..render import transcript_lines
from .prompts import (
    map_prompt,
    map_system_prompt,
    reduce_prompt,
    single_prompt,
    system_prompt,
)

SINGLE_PASS_CHARS = 26000
CHUNK_CHARS = 9000
CHUNK_OVERLAP = 500


class LLMClient(Protocol):
    name: str
    model: str

    def complete(self, system: str, prompt: str) -> str: ...


def chunk_text(text: str, size: int = CHUNK_CHARS, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """Split long text on line boundaries into overlapping chunks."""
    lines = text.split("\n")
    chunks: list[str] = []
    current: list[str] = []
    current_len = 0
    for line in lines:
        if current and current_len + len(line) + 1 > size:
            chunks.append("\n".join(current))
            tail: list[str] = []
            tail_len = 0
            for previous in reversed(current):
                if tail_len + len(previous) + 1 > overlap:
                    break
                tail.insert(0, previous)
                tail_len += len(previous) + 1
            current = tail
            current_len = tail_len
        current.append(line)
        current_len += len(line) + 1
    if current:
        chunks.append("\n".join(current))
    return chunks


class AnthropicClient:
    name = "anthropic"

    def __init__(self, *, api_key: str, model: str, timeout: float):
        import anthropic

        self._client = anthropic.Anthropic(api_key=api_key, timeout=timeout)
        self.model = model

    def complete(self, system: str, prompt: str) -> str:
        try:
            response = self._client.messages.create(
                model=self.model,
                max_tokens=5000,
                temperature=0.3,
                system=system,
                messages=[{"role": "user", "content": prompt}],
            )
        except Exception as exc:
            raise PipelineError(f"调用 Anthropic 失败：{exc}") from exc
        text = "".join(getattr(block, "text", "") or "" for block in response.content).strip()
        if not text:
            raise PipelineError("Anthropic 返回了空内容。")
        return text


class OpenAICompatClient:
    """DeepSeek / OpenAI / Ollama / any OpenAI-compatible endpoint."""

    def __init__(self, *, name: str, api_key: str, base_url: str, model: str, timeout: float):
        import openai

        self._client = openai.OpenAI(
            api_key=api_key or "not-needed",
            base_url=base_url,
            timeout=timeout,
            max_retries=1,
        )
        self.name = name
        self.model = model

    def complete(self, system: str, prompt: str) -> str:
        kwargs: dict[str, Any] = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": prompt},
            ],
            "temperature": 0.3,
        }
        try:
            response = self._client.chat.completions.create(**kwargs)
        except Exception as exc:
            # Reasoning-style models (o-series and some others) reject temperature.
            if "temperature" in str(exc).lower():
                kwargs.pop("temperature", None)
                try:
                    response = self._client.chat.completions.create(**kwargs)
                except Exception as retry_exc:
                    raise PipelineError(f"调用 {self.name} 失败：{retry_exc}") from retry_exc
            else:
                raise PipelineError(f"调用 {self.name} 失败：{exc}") from exc
        content = (response.choices[0].message.content or "").strip()
        if not content:
            raise PipelineError(f"{self.name} 返回了空内容。")
        return content


class ClaudeCliClient:
    """Use a locally logged-in `claude` CLI, no API key required."""

    name = "claude-cli"

    def __init__(self, *, model: str = "", timeout: float = 300):
        self.model = model or "default"
        self._timeout = timeout

    def complete(self, system: str, prompt: str) -> str:
        executable = shutil.which("claude")
        if not executable:
            raise ConfigError("未找到 claude CLI，请安装 Claude Code 或改用其他 provider。")
        command = [executable, "-p"]
        if self.model != "default":
            command.extend(["--model", self.model])
        command.append(f"{system}\n\n{prompt}")
        try:
            result = subprocess.run(
                command, capture_output=True, text=True, timeout=self._timeout
            )
        except subprocess.TimeoutExpired as exc:
            raise PipelineError("claude CLI 调用超时。") from exc
        if result.returncode != 0:
            detail = (result.stderr or "").strip()[:400]
            raise PipelineError(f"claude CLI 执行失败：{detail}")
        text = (result.stdout or "").strip()
        if not text:
            raise PipelineError("claude CLI 返回了空内容。")
        return text


class MockClient:
    """Offline demo provider: validates the pipeline without calling a real model."""

    name = "mock"
    model = "mock"

    def complete(self, system: str, prompt: str) -> str:
        if "分段提炼" in system or "bullet notes" in system:
            return "- 演示模式分段笔记：确认上线范围\n- 行动项：待定"
        return (
            "## 一句话摘要\n"
            "（演示模式）未调用真实大模型，本纪要仅用于验证完整流程。\n\n"
            "## 关键要点\n"
            "- 演示要点一：确认 12 月上线范围\n"
            "- 演示要点二：结算延迟问题待跟进\n\n"
            "## 决议\n"
            "- 示例决议：MVP 暂缓多币种\n\n"
            "## 行动项\n\n"
            "| 行动项 | 负责人 | 截止时间 | 备注 |\n"
            "| --- | --- | --- | --- |\n"
            "| 输出结算延迟排查报告 | 张三 | 待定 | 演示数据 |\n\n"
            "## 风险与阻塞\n"
            "- 演示风险：汇率服务灰度状态未知\n\n"
            "## 待确认问题\n"
            "- 演示问题：提现链路是否受影响\n"
        )


def build_llm(
    cfg: dict[str, Any],
    provider: str | None = None,
    model: str | None = None,
) -> LLMClient:
    settings = llm_settings(cfg, provider=provider, model=model)
    name = settings["provider"]
    timeout = settings["timeout"]

    if name == "mock":
        return MockClient()
    if name == "claude-cli":
        return ClaudeCliClient(model=settings["model"], timeout=max(timeout, 300))
    if name == "anthropic":
        if not settings["model"]:
            raise ConfigError("请为 Anthropic 配置模型名称（如 claude-sonnet-4-6）。")
        if not settings["api_key"]:
            raise ConfigError(
                "未配置 Anthropic API Key。请设置环境变量 ANTHROPIC_API_KEY，"
                "或在 Web 设置页 / 配置文件中填入。"
            )
        return AnthropicClient(
            api_key=settings["api_key"], model=settings["model"], timeout=timeout
        )
    if name in OPENAI_COMPAT_PROVIDERS:
        if not settings["model"]:
            raise ConfigError(f"请为 provider「{name}」配置模型名称。")
        if not settings["base_url"]:
            raise ConfigError(f"请为 provider「{name}」配置 base_url。")
        if name in ("openai", "deepseek") and not settings["api_key"]:
            hint = f"环境变量 {settings['api_key_env']}" if settings["api_key_env"] else "配置文件"
            raise ConfigError(
                f"未配置 {name} API Key（{hint}），"
                "或在 Web 设置页 / 配置文件中填入。"
            )
        return OpenAICompatClient(
            name=name,
            api_key=settings["api_key"],
            base_url=settings["base_url"],
            model=settings["model"],
            timeout=timeout,
        )
    raise ConfigError(
        f"未知的 LLM provider：{name}。可选：anthropic、openai、deepseek、ollama、"
        "custom、claude-cli、mock。"
    )


def _clean_minutes(body: str) -> str:
    text = body.strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n", "", text)
        if text.endswith("```"):
            text = text[:-3]
        text = text.strip()
    lines = text.split("\n")
    if lines and lines[0].startswith("# "):
        lines = lines[1:]
        while lines and not lines[0].strip():
            lines.pop(0)
    if not any(line.startswith("## ") for line in lines):
        lines = ["## 会议纪要", ""] + lines
    return "\n".join(lines).strip() + "\n"


def summarize_segments(
    segments: list[Segment],
    cfg: dict[str, Any],
    *,
    header: str,
    provider: str | None = None,
    model: str | None = None,
    progress: Callable[[float, str], None] | None = None,
) -> tuple[str, LLMClient]:
    llm = build_llm(cfg, provider=provider, model=model)
    language = cfg["llm"].get("minutes_language", "zh")
    text = transcript_lines(segments)
    report = progress or (lambda fraction, message: None)

    if len(text) <= SINGLE_PASS_CHARS:
        report(0.2, "生成纪要…")
        body = llm.complete(system_prompt(language), single_prompt(text, header, language))
    else:
        chunks = chunk_text(text)
        notes: list[str] = []
        for index, chunk in enumerate(chunks, start=1):
            fraction = 0.1 + 0.5 * (index - 1) / max(1, len(chunks))
            report(fraction, f"分段提炼 {index}/{len(chunks)}…")
            notes.append(
                llm.complete(
                    map_system_prompt(language),
                    map_prompt(chunk, index, len(chunks), language),
                )
            )
        report(0.7, "汇总生成纪要…")
        body = llm.complete(
            system_prompt(language),
            reduce_prompt("\n\n".join(notes), header, language),
        )

    report(1.0, "纪要生成完成")
    return _clean_minutes(body), llm
