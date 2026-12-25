import test from "node:test";
import assert from "node:assert/strict";

import {
  buildHeader,
  chunkText,
  durationSeconds,
  formatClock,
  formatTranscriptEntries,
  humanDuration,
  uniqueSpeakers,
} from "../lib/transcript.js";

test("formatClock formats MM:SS and HH:MM:SS", () => {
  assert.equal(formatClock(0), "00:00");
  assert.equal(formatClock(59.9), "00:59");
  assert.equal(formatClock(60), "01:00");
  assert.equal(formatClock(3600), "01:00:00");
  assert.equal(formatClock(3661), "01:01:01");
  assert.equal(formatClock(-5), "00:00");
});

test("formatTranscriptEntries renders clock/speaker/text", () => {
  const origin = 1_700_000_000_000;
  const entries = [
    { t: origin + 5000, speaker: "Alice", text: "  hi  there " },
    { t: origin + 70000, speaker: "", text: "ok" },
    { t: origin + 71000, speaker: "", text: "   " },
  ];
  assert.equal(
    formatTranscriptEntries(entries, { origin }),
    "[00:05] Alice: hi there\n[01:10] ok"
  );
  assert.equal(formatTranscriptEntries([], { origin }), "");
});

test("uniqueSpeakers preserves order and dedupes", () => {
  const speakers = uniqueSpeakers([
    { speaker: "张三", text: "a" },
    { speaker: "李四", text: "b" },
    { speaker: "张三", text: "c" },
    { speaker: "  ", text: "d" },
  ]);
  assert.deepEqual(speakers, ["张三", "李四"]);
});

test("durationSeconds prefers start/end, falls back to entries", () => {
  assert.equal(durationSeconds([], 1000, 1000 + 90_000), 90);
  assert.equal(durationSeconds([{ t: 1000 }, { t: 1000 + 5000 }]), 5);
  assert.equal(durationSeconds([], undefined, undefined), 0);
});

test("humanDuration zh/en", () => {
  assert.equal(humanDuration(30, "zh"), "30 秒");
  assert.equal(humanDuration(120, "zh"), "2 分钟");
  assert.equal(humanDuration(3720, "zh"), "1 小时 2 分钟");
  assert.equal(humanDuration(7200, "zh"), "2 小时");
  assert.equal(humanDuration(30, "en"), "30s");
  assert.equal(humanDuration(3720, "en"), "1h 2m");
});

test("buildHeader zh/en", () => {
  const meta = { title: "周会", date: "2026-12-25", durationS: 3720, speakers: ["张三", "李四"] };
  assert.equal(
    buildHeader(meta, "zh"),
    "标题：周会；日期：2026-12-25；时长：1 小时 2 分钟；参会人：张三、李四"
  );
  assert.equal(
    buildHeader(meta, "en"),
    "Meeting: 周会; Date: 2026-12-25; Duration: 1h 2m; Participants: 张三, 李四"
  );
});

test("chunkText splits on line boundaries with overlap and covers all lines", () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i} ${"x".repeat(20)}`);
  const text = lines.join("\n");
  const chunks = chunkText(text, 200, 50);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) assert.ok(chunk.length <= 250, `chunk too big: ${chunk.length}`);
  for (const line of lines) assert.ok(chunks.some((c) => c.includes(line)), `line lost: ${line}`);
  const firstLines = chunks[0].split("\n");
  const lastLineFirst = firstLines[firstLines.length - 1];
  assert.ok(chunks[1].split("\n").includes(lastLineFirst), "second chunk should overlap the first");
});
