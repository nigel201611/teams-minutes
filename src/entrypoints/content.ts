// Teams 网页版实时字幕抓取（content script）。
// 纯逻辑（applyScan / parseMeetingTitle）在 src/lib/captions.ts，这里只做 DOM 抓取与消息通信。

import { applyScan, DEFAULT_SELECTORS, normalize, parseMeetingTitle } from "../lib/captions";
import { TEAMS_URL_PATTERNS } from "../lib/constants";
import type { CaptionSelectors, CaptionEntry, Diag, ScanItem, WorkingEntry } from "../lib/types";

export default defineContentScript({
  matches: TEAMS_URL_PATTERNS,
  runAt: "document_idle",
  main() {
    let capturing = false;
    let entries: WorkingEntry[] = []; // [{ key, t, speaker, text, updatedAt }]
    let selectors: CaptionSelectors = { ...DEFAULT_SELECTORS };
    let elementKeys = new WeakMap<Element, string>();
    let keyCounter = 0;
    let observer: MutationObserver | null = null;
    let pollTimer: number | null = null;
    let flushTimer: number | null = null;
    let flushScheduled = false;

    function keyFor(el: Element): string {
      let key = elementKeys.get(el);
      if (!key) {
        key = `el:${++keyCounter}`;
        elementKeys.set(el, key);
      }
      return key;
    }

    function collectItems(): Element[] {
      let items = Array.from(document.querySelectorAll(selectors.item));
      // 去掉嵌套命中的元素（不同选择器可能同时命中外层与内层）
      if (items.length > 1) {
        items = items.filter((el) => !items.some((other) => other !== el && other.contains(el)));
      }
      if (items.length) return items;
      // 回退：从字幕文本节点向上找所在行容器
      const textEls = Array.from(document.querySelectorAll(selectors.text));
      const containers = new Set<Element>();
      for (const el of textEls) {
        const closest = el.closest(
          '.fui-ChatMessageCompact, [data-tid="closed-caption-chat-message"], [role="listitem"]'
        );
        containers.add(closest || el.parentElement || el);
      }
      return Array.from(containers);
    }

    function readItem(el: Element): ScanItem {
      let text = "";
      if (typeof (el as HTMLElement).querySelectorAll === "function") {
        const textEls = Array.from(el.querySelectorAll(selectors.text));
        if (textEls.length) {
          text = textEls.map((t) => t.textContent || "").join(" ");
        } else {
          text = el.textContent || "";
        }
      }
      let speaker = "";
      const authorEl = el.querySelector(selectors.author);
      if (authorEl) speaker = authorEl.textContent || "";
      return { key: keyFor(el), speaker: normalize(speaker), text: normalize(text) };
    }

    function scan(): boolean {
      if (!capturing) return false;
      const scanned = collectItems()
        .map(readItem)
        .filter((item) => item.text);
      const changed = applyScan(entries, scanned, Date.now());
      if (changed) scheduleFlush();
      return changed;
    }

    function getMeetingTitle(): string {
      try {
        const el =
          document.querySelector('h2[data-tid="chat-title"] span') ||
          document.querySelector('[data-tid="entity-header"] span[dir="auto"]');
        const title = el ? normalize(el.textContent) : "";
        if (title) return title;
      } catch {
        /* 忽略 */
      }
      return parseMeetingTitle(document.title) || "Teams 会议";
    }

    function getDiag(): Diag {
      let itemCount = 0;
      let textElCount = 0;
      let captionsPresent = false;
      try {
        itemCount = collectItems().length;
        textElCount = document.querySelectorAll(selectors.text).length;
        captionsPresent =
          !!document.querySelector(selectors.wrapper) ||
          document.querySelectorAll('[data-tid^="closed-caption"]').length > 0;
      } catch {
        /* 忽略 */
      }
      return {
        url: location.href,
        captionsPresent,
        itemCount,
        textElCount,
        entryCount: entries.length,
        capturing,
        title: getMeetingTitle(),
        sample: entries.slice(-3).map((e) => ({ speaker: e.speaker, text: e.text })),
      };
    }

    function exportEntries(): CaptionEntry[] {
      return entries.map((e) => ({ t: e.t, speaker: e.speaker, text: e.text }));
    }

    function flush(): void {
      if (!capturing) return;
      try {
        chrome.runtime
          .sendMessage({
            type: "captions-update",
            entries: exportEntries(),
            diag: getDiag(),
            title: getMeetingTitle(),
          })
          .catch(() => {});
      } catch {
        /* 扩展被重载时忽略 */
      }
    }

    function scheduleFlush(): void {
      if (flushScheduled) return;
      flushScheduled = true;
      flushTimer = window.setTimeout(() => {
        flushScheduled = false;
        flush();
      }, 400);
    }

    function startCapture(newSelectors?: Partial<CaptionSelectors>) {
      selectors = { ...DEFAULT_SELECTORS, ...(newSelectors || {}) };
      entries = [];
      elementKeys = new WeakMap();
      keyCounter = 0;
      capturing = true;
      scan(); // 先抓屏幕上已有的字幕
      if (!observer) {
        observer = new MutationObserver(() => {
          if (capturing) scan();
        });
        observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      }
      if (pollTimer == null) {
        pollTimer = window.setInterval(() => {
          if (capturing) scan();
        }, 1000);
      }
      scheduleFlush();
      return { ok: true, title: getMeetingTitle(), entries: exportEntries(), diag: getDiag() };
    }

    function stopCapture() {
      if (capturing) scan();
      capturing = false;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (pollTimer != null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (flushTimer != null) {
        window.clearTimeout(flushTimer);
        flushScheduled = false;
        flushTimer = null;
      }
      return { ok: true, entries: exportEntries(), diag: getDiag() };
    }

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "tm-capture-start") sendResponse(startCapture(msg.selectors));
      else if (msg.type === "tm-capture-stop") sendResponse(stopCapture());
      else if (msg.type === "tm-diag") sendResponse(getDiag());
    });
  },
});
