// 转写文本处理：时间格式、给 LLM 的文本渲染、说话人/时长统计、长文分块。

import { CHUNK_CHARS, CHUNK_OVERLAP } from "./constants";
import type { CaptionEntry } from "./types";

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 秒 → "MM:SS"，超过 1 小时 → "HH:MM:SS" */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return hh > 0 ? `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}` : `${pad2(mm)}:${pad2(ss)}`;
}

export function normalizeText(text: unknown): string {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

/**
 * 把字幕条目渲染成喂给 LLM 的紧凑文本：
 *   [MM:SS] 说话人: 文本
 * entries: [{ t: epoch ms, speaker, text }]；origin 为会议开始时间戳。
 */
export function formatTranscriptEntries(entries: CaptionEntry[], opts: { origin?: number } = {}): string {
  const list = entries || [];
  const base = typeof opts.origin === "number" ? opts.origin : (list[0]?.t ?? 0);
  const lines: string[] = [];
  for (const e of list) {
    const text = normalizeText(e.text);
    if (!text) continue;
    const clock = formatClock(Math.max(0, (e.t - base) / 1000));
    const speaker = normalizeText(e.speaker);
    lines.push(speaker ? `[${clock}] ${speaker}: ${text}` : `[${clock}] ${text}`);
  }
  return lines.join("\n");
}

export function uniqueSpeakers(entries: Array<{ speaker?: string }>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of entries || []) {
    const name = normalizeText(e.speaker);
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

export function durationSeconds(
  entries: Array<{ t?: number }>,
  startedAt?: number,
  endedAt?: number
): number {
  if (typeof startedAt === "number" && typeof endedAt === "number" && endedAt >= startedAt) {
    return Math.round((endedAt - startedAt) / 1000);
  }
  const times = (entries || [])
    .map((e) => e.t)
    .filter((t): t is number => typeof t === "number");
  if (!times.length) return 0;
  return Math.max(0, Math.round((Math.max(...times) - Math.min(...times)) / 1000));
}

export function humanDuration(seconds: number, language = "zh"): string {
  const s = Math.max(0, Math.round(seconds || 0));
  if (language === "en") {
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    if (h > 0) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
    return `${m}m`;
  }
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return m % 60 ? `${h} 小时 ${m % 60} 分钟` : `${h} 小时`;
  return `${m} 分钟`;
}

export function buildHeader(
  meta: { title: string; date: string; durationS: number; speakers?: string[] },
  language = "zh"
): string {
  const speakers =
    (meta.speakers || []).join(language === "en" ? ", " : "、") || (language === "en" ? "unknown" : "未知");
  if (language === "en") {
    return `Meeting: ${meta.title}; Date: ${meta.date}; Duration: ${humanDuration(meta.durationS, "en")}; Participants: ${speakers}`;
  }
  return `标题：${meta.title}；日期：${meta.date}；时长：${humanDuration(meta.durationS, "zh")}；参会人：${speakers}`;
}

/** 按整行边界切分长文本，带重叠（移植自旧 Python 版 chunk_text）。 */
export function chunkText(text: string, size = CHUNK_CHARS, overlap = CHUNK_OVERLAP): string[] {
  const lines = String(text || "").split("\n");
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLen = 0;
  const join = (arr: string[]) => arr.join("\n");
  for (const line of lines) {
    if (current.length && currentLen + line.length + 1 > size) {
      chunks.push(join(current));
      const tail: string[] = [];
      let tailLen = 0;
      for (let i = current.length - 1; i >= 0; i--) {
        const previous = current[i];
        if (tailLen + previous.length + 1 > overlap) break;
        tail.unshift(previous);
        tailLen += previous.length + 1;
      }
      current = tail;
      currentLen = tailLen;
    }
    current.push(line);
    currentLen += line.length + 1;
  }
  if (current.length) chunks.push(join(current));
  return chunks;
}
