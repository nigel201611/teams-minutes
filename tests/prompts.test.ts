import { test } from "vitest";
import assert from "node:assert/strict";

import {
  isChinese,
  mapPrompt,
  mapSystemPrompt,
  reducePrompt,
  singlePrompt,
  systemPrompt,
} from "../src/lib/prompts";

test("isChinese defaults to zh", () => {
  assert.equal(isChinese("zh"), true);
  assert.equal(isChinese("zh-CN"), true);
  assert.equal(isChinese(""), true);
  assert.equal(isChinese(undefined), true);
  assert.equal(isChinese("en"), false);
  assert.equal(isChinese("en-US"), false);
});

test("systemPrompt contains the fixed minutes structure", () => {
  const zh = systemPrompt("zh");
  for (const heading of ["## 一句话摘要", "## 关键要点", "## 决议", "## 行动项", "## 风险与阻塞", "## 待确认问题"]) {
    assert.ok(zh.includes(heading), `missing ${heading}`);
  }
  const en = systemPrompt("en");
  for (const heading of ["## One-line summary", "## Key points", "## Decisions", "## Action items", "## Risks & blockers", "## Open questions"]) {
    assert.ok(en.includes(heading), `missing ${heading}`);
  }
});

test("mapSystemPrompt appends chunk-only note", () => {
  assert.ok(mapSystemPrompt("zh").includes("只做分段提炼"));
  assert.ok(mapSystemPrompt("en").includes("only produce bullet notes"));
});

test("prompt builders embed the inputs", () => {
  assert.ok(mapPrompt("CHUNK", 2, 5, "zh").includes("第 2/5 段"));
  assert.ok(mapPrompt("CHUNK", 2, 5, "zh").includes("CHUNK"));
  assert.ok(mapPrompt("CHUNK", 2, 5, "en").includes("chunk 2/5"));
  assert.ok(singlePrompt("TEXT", "HEADER", "zh").includes("HEADER"));
  assert.ok(singlePrompt("TEXT", "HEADER", "zh").includes("TEXT"));
  assert.ok(reducePrompt("NOTES", "HEADER", "zh").includes("NOTES"));
  assert.ok(reducePrompt("NOTES", "HEADER", "en").includes("NOTES"));
});
