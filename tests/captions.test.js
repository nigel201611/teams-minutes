import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// content script 是经典脚本，在 vm 里加载纯逻辑部分（无 chrome/DOM 环境时会提前返回）
function loadContentLogic() {
  const code = readFileSync(new URL("../content/captions.js", import.meta.url), "utf8");
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: "content/captions.js" });
  return sandbox.__tmCaptions;
}

const { applyScan, parseMeetingTitle, normalize } = loadContentLogic();

test("normalize collapses whitespace", () => {
  assert.equal(normalize("  a \n b  "), "a b");
  assert.equal(normalize(null), "");
});

test("applyScan adds new entries and updates growing text in place", () => {
  const entries = [];
  let changed = applyScan(entries, [{ key: "el:1", speaker: "Alice", text: "你好" }], 1000);
  assert.equal(changed, true);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].text, "你好");
  assert.equal(entries[0].t, 1000);

  changed = applyScan(entries, [{ key: "el:1", speaker: "Alice", text: "你好 世界" }], 1500);
  assert.equal(changed, true);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].text, "你好 世界");
  assert.equal(entries[0].t, 1000);

  // 文本未变 → 无变化
  changed = applyScan(entries, [{ key: "el:1", speaker: "Alice", text: "你好 世界" }], 2000);
  assert.equal(changed, false);
});

test("applyScan merges remounted element with same speaker and growing text", () => {
  const entries = [];
  applyScan(entries, [{ key: "el:1", speaker: "Alice", text: "hello wor" }], 1000);
  // 元素重挂载：旧 key 不在本次扫描里，新 key + 文本继续增长
  const changed = applyScan(entries, [{ key: "el:2", speaker: "Alice", text: "hello world" }], 2000);
  assert.equal(changed, true);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].key, "el:2");
  assert.equal(entries[0].text, "hello world");
});

test("applyScan keeps different speakers separate even for identical text", () => {
  const entries = [];
  applyScan(entries, [{ key: "el:1", speaker: "Alice", text: "ok" }], 1000);
  applyScan(entries, [{ key: "el:2", speaker: "Bob", text: "ok" }], 1100);
  assert.equal(entries.length, 2);
});

test("applyScan does not merge stale entries outside continuation window", () => {
  const entries = [];
  applyScan(entries, [{ key: "el:1", speaker: "Alice", text: "hello" }], 1000);
  applyScan(entries, [{ key: "el:2", speaker: "Alice", text: "hello world" }], 60000);
  assert.equal(entries.length, 2);
});

test("applyScan ignores blank text and missing key", () => {
  const entries = [];
  applyScan(entries, [{ key: "el:1", speaker: "A", text: "  " }, { speaker: "A", text: "x" }], 1000);
  assert.equal(entries.length, 0);
});

test("applyScan keeps both entries when different speakers visible at once", () => {
  const entries = [];
  applyScan(
    entries,
    [
      { key: "el:1", speaker: "Alice", text: "first line" },
      { key: "el:2", speaker: "Bob", text: "second line" },
    ],
    1000
  );
  assert.equal(entries.length, 2);
  assert.equal(entries[0].speaker, "Alice");
  assert.equal(entries[1].speaker, "Bob");
});

test("parseMeetingTitle extracts meeting name from document.title", () => {
  assert.equal(parseMeetingTitle("周会 | Microsoft Teams"), "周会");
  assert.equal(parseMeetingTitle("Chat | 项目同步 | Microsoft Teams"), "项目同步");
  assert.equal(parseMeetingTitle("Chat | 项目同步 | Teams"), "项目同步");
  assert.equal(parseMeetingTitle("Teams"), "");
  assert.equal(parseMeetingTitle(""), "");
});
