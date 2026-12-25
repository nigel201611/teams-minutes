// 字幕抓取的纯逻辑（无 DOM / chrome 依赖），content script 与单测共用。

import type { CaptionSelectors, ScanItem, WorkingEntry } from "./types";

export const DEFAULT_SELECTORS: CaptionSelectors = {
  item: '[data-tid="closed-caption-chat-message"], .fui-ChatMessageCompact',
  author: '[data-tid="author"], .ui-chat__message__author',
  text: '[data-tid="closed-caption-text"]',
  wrapper: '[data-tid="closed-caption-renderer-wrapper"], [data-tid^="closed-caption"]',
};

export function normalize(text: string | null | undefined): string {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

function sameSpeaker(a: string, b: string): boolean {
  return normalize(a).toLowerCase() === normalize(b).toLowerCase();
}

/** 字幕被 Teams 增量补全：新文本包含旧文本（或反之）则视为同一条 */
function isSameOrGrowing(a: string, b: string): boolean {
  return a === b || b.startsWith(a) || a.startsWith(b);
}

/**
 * 合并一次扫描结果到已有条目。
 * entries: 既有条目数组（原地修改，按首次出现顺序）
 * scanned: 本次 DOM 中可见的字幕元素
 * 返回是否有变化。
 */
export function applyScan(
  entries: WorkingEntry[],
  scanned: ScanItem[],
  now: number,
  opts: { continuationWindowMs?: number; recentLookBack?: number } = {}
): boolean {
  const windowMs = opts.continuationWindowMs ?? 20000;
  const lookBack = opts.recentLookBack ?? 4;
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const visible = new Set<string>();
  for (const item of scanned) {
    if (item.key) visible.add(item.key);
  }
  let changed = false;
  for (const item of scanned) {
    const text = normalize(item.text);
    if (!text || !item.key) continue;
    const speaker = normalize(item.speaker);
    const existing = byKey.get(item.key);
    if (existing) {
      if (existing.text !== text) {
        existing.text = text;
        existing.updatedAt = now;
        changed = true;
      }
      if (speaker && existing.speaker !== speaker) {
        existing.speaker = speaker;
        changed = true;
      }
      continue;
    }
    // 元素被重挂载（虚拟列表滚动 / 重渲染）：找最近一条已不可见、同说话人、文本包含关系的条目并沿用
    const candidates = entries.slice(-Math.max(lookBack, 1)).filter((e) => !visible.has(e.key));
    const match = candidates.find(
      (e) =>
        sameSpeaker(e.speaker, speaker) &&
        isSameOrGrowing(e.text, text) &&
        Math.abs(now - (e.updatedAt || e.t)) <= windowMs
    );
    if (match) {
      byKey.delete(match.key);
      match.key = item.key;
      byKey.set(item.key, match);
      match.updatedAt = now;
      if (match.text !== text) {
        match.text = text;
        changed = true;
      }
      if (speaker && match.speaker !== speaker) {
        match.speaker = speaker;
        changed = true;
      }
      continue;
    }
    const fresh: WorkingEntry = { key: item.key, t: now, speaker, text, updatedAt: now };
    entries.push(fresh);
    byKey.set(item.key, fresh);
    changed = true;
  }
  return changed;
}

/** 从 document.title 解析会议标题（"Meeting | Microsoft Teams" / "Chat | Meeting | Microsoft Teams"）。 */
export function parseMeetingTitle(rawTitle: string): string {
  const title = normalize(rawTitle);
  let match = title.match(/^(?:Chat\s*\|\s*)?(.+?)\s*\|\s*Microsoft Teams$/i);
  if (match) return match[1].trim();
  match = title.match(/^(?:Chat\s*\|\s*)?(.+?)\s*\|\s*Teams$/i);
  if (match) return match[1].trim();
  return "";
}
