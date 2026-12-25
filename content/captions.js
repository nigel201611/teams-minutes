// Teams 网页版实时字幕抓取（content script，经典脚本，无 import）。
// 核心逻辑（applyScan / parseMeetingTitle）不依赖 DOM，放在顶部便于单测。
(() => {
  if (globalThis.__tmCaptionsLoaded) return;
  globalThis.__tmCaptionsLoaded = true;

  const DEFAULT_SELECTORS = {
    item: '[data-tid="closed-caption-chat-message"], .fui-ChatMessageCompact',
    author: '[data-tid="author"], .ui-chat__message__author',
    text: '[data-tid="closed-caption-text"]',
    wrapper: '[data-tid="closed-caption-renderer-wrapper"], [data-tid^="closed-caption"]',
  };

  // ---------- 纯逻辑（无 DOM 依赖） ----------

  function normalize(text) {
    return String(text ?? "").replace(/\s+/g, " ").trim();
  }

  function sameSpeaker(a, b) {
    return normalize(a).toLowerCase() === normalize(b).toLowerCase();
  }

  /** 字幕被 Teams 增量补全：新文本包含旧文本（或反之）则视为同一条 */
  function isSameOrGrowing(a, b) {
    return a === b || b.startsWith(a) || a.startsWith(b);
  }

  /**
   * 合并一次扫描结果到已有条目。
   * entries: [{ key, t, speaker, text, updatedAt }]（原地修改，按首次出现顺序）
   * scanned: [{ key, speaker, text }]（本次 DOM 中可见的字幕元素）
   * 返回是否有变化。
   */
  function applyScan(entries, scanned, now, opts = {}) {
    const windowMs = opts.continuationWindowMs ?? 20000;
    const lookBack = opts.recentLookBack ?? 4;
    const byKey = new Map(entries.map((e) => [e.key, e]));
    const visible = new Set();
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
      const candidates = entries
        .slice(-Math.max(lookBack, 1))
        .filter((e) => !visible.has(e.key));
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
      const fresh = { key: item.key, t: now, speaker, text, updatedAt: now };
      entries.push(fresh);
      byKey.set(item.key, fresh);
      changed = true;
    }
    return changed;
  }

  /** 从 document.title 解析会议标题（"Meeting | Microsoft Teams" / "Chat | Meeting | Microsoft Teams"）。 */
  function parseMeetingTitle(rawTitle) {
    const title = normalize(rawTitle);
    let match = title.match(/^(?:Chat\s*\|\s*)?(.+?)\s*\|\s*Microsoft Teams$/i);
    if (match) return match[1].trim();
    match = title.match(/^(?:Chat\s*\|\s*)?(.+?)\s*\|\s*Teams$/i);
    if (match) return match[1].trim();
    return "";
  }

  globalThis.__tmCaptions = { normalize, applyScan, parseMeetingTitle };

  // 非扩展环境（如单测 vm）到此为止
  if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.id) return;

  // ---------- DOM 抓取 ----------

  let capturing = false;
  let entries = []; // [{ key, t, speaker, text, updatedAt }]
  let selectors = { ...DEFAULT_SELECTORS };
  let elementKeys = new WeakMap();
  let keyCounter = 0;
  let observer = null;
  let pollTimer = null;
  let flushTimer = null;
  let flushScheduled = false;

  function keyFor(el) {
    let key = elementKeys.get(el);
    if (!key) {
      key = `el:${++keyCounter}`;
      elementKeys.set(el, key);
    }
    return key;
  }

  function collectItems() {
    let items = Array.from(document.querySelectorAll(selectors.item));
    // 去掉嵌套命中的元素（不同选择器可能同时命中外层与内层）
    if (items.length > 1) {
      items = items.filter((el) => !items.some((other) => other !== el && other.contains(el)));
    }
    if (items.length) return items;
    // 回退：从字幕文本节点向上找所在行容器
    const textEls = Array.from(document.querySelectorAll(selectors.text));
    const containers = new Set();
    for (const el of textEls) {
      const closest = el.closest(
        '.fui-ChatMessageCompact, [data-tid="closed-caption-chat-message"], [role="listitem"]'
      );
      containers.add(closest || el.parentElement || el);
    }
    return Array.from(containers);
  }

  function readItem(el) {
    let text = "";
    if (typeof el.querySelectorAll === "function") {
      const textEls = Array.from(el.querySelectorAll(selectors.text));
      if (textEls.length) {
        text = textEls.map((t) => t.textContent || "").join(" ");
      } else if (el.matches && el.matches(selectors.text)) {
        text = el.textContent || "";
      } else {
        text = el.textContent || "";
      }
    }
    let speaker = "";
    if (typeof el.querySelector === "function") {
      const authorEl = el.querySelector(selectors.author);
      if (authorEl) speaker = authorEl.textContent || "";
    }
    return { key: keyFor(el), speaker: normalize(speaker), text: normalize(text) };
  }

  function scan() {
    if (!capturing) return false;
    const scanned = collectItems()
      .map(readItem)
      .filter((item) => item.text);
    const changed = applyScan(entries, scanned, Date.now());
    if (changed) scheduleFlush();
    return changed;
  }

  function getMeetingTitle() {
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

  function getDiag() {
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

  function exportEntries() {
    return entries.map((e) => ({ t: e.t, speaker: e.speaker, text: e.text }));
  }

  function flush() {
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

  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    flushTimer = setTimeout(() => {
      flushScheduled = false;
      flush();
    }, 400);
  }

  function startCapture(newSelectors) {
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
    if (!pollTimer) {
      pollTimer = setInterval(() => {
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
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushScheduled = false;
      flushTimer = null;
    }
    return { ok: true, entries: exportEntries(), diag: getDiag() };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "tm-capture-start") sendResponse(startCapture(msg.selectors));
    else if (msg.type === "tm-capture-stop") sendResponse(stopCapture());
    else if (msg.type === "tm-diag") sendResponse(getDiag());
  });
})();
