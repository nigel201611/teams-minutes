import { test } from "vitest";
import assert from "node:assert/strict";

import { escapeHtml, renderMarkdown } from "../src/lib/markdown";

test("escapeHtml escapes html special chars", () => {
  assert.equal(escapeHtml(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
});

test("headings, bold, inline code, links", () => {
  const html = renderMarkdown("## 标题 **加粗** `code`\n\n见 [文档](https://example.com)\n");
  assert.ok(html.includes("<h2>标题 <strong>加粗</strong> <code>code</code></h2>"));
  assert.ok(html.includes('<a href="https://example.com" target="_blank" rel="noopener noreferrer">文档</a>'));
});

test("tables render thead/tbody", () => {
  const md = "| 行动项 | 负责人 |\n| --- | --- |\n| 写报告 | 张三 |\n| 评审 | 李四 |";
  const html = renderMarkdown(md);
  assert.ok(html.includes("<table><thead><tr><th>行动项</th><th>负责人</th></tr></thead><tbody>"));
  assert.ok(html.includes("<tr><td>写报告</td><td>张三</td></tr>"));
  assert.ok(html.includes("<tr><td>评审</td><td>李四</td></tr>"));
});

test("lists and blockquote", () => {
  const html = renderMarkdown("- a\n- b\n\n> note\n\n1. one\n2. two");
  assert.ok(html.includes("<ul><li>a</li><li>b</li></ul>"));
  assert.ok(html.includes("<blockquote><p>note</p></blockquote>"));
  assert.ok(html.includes("<ol><li>one</li><li>two</li></ol>"));
});

test("code fence content is escaped", () => {
  const html = renderMarkdown("```js\n<script>alert(1)</script>\n```");
  assert.ok(html.includes("<pre><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>"));
});

test("raw html in text is escaped, markdown still applied", () => {
  const html = renderMarkdown("hello <script>alert(1)</script> **x**");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("<strong>x</strong>"));
});

test("full minutes structure renders without hanging", () => {
  const md = [
    "## 一句话摘要",
    "本期讨论了上线范围。",
    "",
    "## 行动项",
    "",
    "| 行动项 | 负责人 | 截止时间 | 备注 |",
    "| --- | --- | --- | --- |",
    "| 写报告 | 张三 | 待定 | - |",
    "",
    "## 风险与阻塞",
    "- 无",
  ].join("\n");
  const html = renderMarkdown(md);
  assert.ok(html.includes("<h2>一句话摘要</h2>"));
  assert.ok(html.includes("<h2>行动项</h2>"));
  assert.ok(html.includes("<table>"));
  assert.ok(html.includes("<ul><li>无</li></ul>"));
});
