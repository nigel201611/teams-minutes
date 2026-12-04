from __future__ import annotations

import copy
import os
import tomllib
from pathlib import Path
from typing import Any

import tomli_w

# Providers that speak the OpenAI-compatible chat completions protocol.
OPENAI_COMPAT_PROVIDERS = ("openai", "deepseek", "ollama", "custom")
# Providers shown in the UI / accepted by config.
KNOWN_PROVIDERS = ("anthropic", *OPENAI_COMPAT_PROVIDERS, "claude-cli", "mock")

DEFAULT_CONFIG: dict[str, Any] = {
    "llm": {
        "provider": "deepseek",
        "model": "",
        "minutes_language": "zh",
        "timeout": 180,
    },
    "providers": {
        "anthropic": {
            "model": "claude-sonnet-4-6",
            "api_key_env": "ANTHROPIC_API_KEY",
            "base_url": "",
        },
        "openai": {
            "model": "gpt-4o",
            "api_key_env": "OPENAI_API_KEY",
            "base_url": "https://api.openai.com/v1",
        },
        "deepseek": {
            "model": "deepseek-chat",
            "api_key_env": "DEEPSEEK_API_KEY",
            "base_url": "https://api.deepseek.com/v1",
        },
        "ollama": {
            "model": "qwen2.5:14b",
            "api_key_env": "",
            "base_url": "http://127.0.0.1:11434/v1",
        },
        "custom": {
            "model": "",
            "api_key_env": "CUSTOM_API_KEY",
            "base_url": "",
        },
    },
    "asr": {
        "backend": "auto",
        "model": "large-v3",
        "language": "",
        "initial_prompt": "",
    },
    "paths": {
        "data_dir": "~/teams-minutes",
    },
}


def config_path() -> Path:
    override = os.environ.get("TEAMS_MINUTES_CONFIG")
    if override:
        return Path(override).expanduser()
    xdg = os.environ.get("XDG_CONFIG_HOME")
    base = Path(xdg) if xdg else Path.home() / ".config"
    return base / "teams-minutes" / "config.toml"


def default_config() -> dict[str, Any]:
    return copy.deepcopy(DEFAULT_CONFIG)


def _deep_merge(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    merged = copy.deepcopy(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = value
    return merged


def merge_config(cfg: dict[str, Any], updates: dict[str, Any]) -> dict[str, Any]:
    return _deep_merge(cfg, updates)


def load_config(path: str | Path | None = None) -> dict[str, Any]:
    config_file = Path(path).expanduser() if path else config_path()
    cfg = default_config()
    if config_file.exists():
        data = tomllib.loads(config_file.read_text(encoding="utf-8"))
        cfg = _deep_merge(cfg, data)
    return cfg


def save_config(cfg: dict[str, Any], path: str | Path | None = None) -> Path:
    config_file = Path(path).expanduser() if path else config_path()
    config_file.parent.mkdir(parents=True, exist_ok=True)
    config_file.write_text(tomli_w.dumps(cfg), encoding="utf-8")
    os.chmod(config_file, 0o600)
    return config_file


def data_dir(cfg: dict[str, Any]) -> Path:
    return Path(os.path.expanduser(cfg["paths"]["data_dir"]))


def llm_settings(
    cfg: dict[str, Any],
    provider: str | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    provider = (provider or cfg["llm"].get("provider") or "deepseek").strip()
    provider_cfg: dict[str, Any] = cfg.get("providers", {}).get(provider, {}) or {}
    resolved_model = model or cfg["llm"].get("model") or provider_cfg.get("model") or ""
    env_name = provider_cfg.get("api_key_env") or ""
    api_key = provider_cfg.get("api_key") or (os.environ.get(env_name, "") if env_name else "")
    return {
        "provider": provider,
        "model": resolved_model,
        "base_url": provider_cfg.get("base_url") or "",
        "api_key": api_key,
        "api_key_env": env_name,
        "timeout": float(cfg["llm"].get("timeout") or 180),
        "minutes_language": cfg["llm"].get("minutes_language") or "zh",
    }


def mask_config(cfg: dict[str, Any]) -> dict[str, Any]:
    """Return a deep copy safe to expose over HTTP (no raw API keys)."""
    out = copy.deepcopy(cfg)
    for provider_cfg in out.get("providers", {}).values():
        if not isinstance(provider_cfg, dict):
            continue
        api_key = provider_cfg.get("api_key")
        env_name = provider_cfg.get("api_key_env") or ""
        env_key = os.environ.get(env_name, "") if env_name else ""
        provider_cfg["has_key"] = bool(api_key or env_key)
        if api_key:
            provider_cfg["api_key"] = "***"
    return out
