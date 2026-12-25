// 端到端冒烟测试：用 Playwright 加载扩展，在假的 teams.microsoft.com 页面上模拟实时字幕 DOM，
// 跑通「开始转录 → 抓字幕 → 停止 → 生成纪要 → 历史」全链路（LLM 用演示模式 mock，不联网）。
//
// 运行：
//   npm run build && node scripts/smoke.mjs
// 需要可用的 playwright（脚本会自动尝试 import("playwright")，找不到时扫描 ~/.npm/_npx 里的
// playwright-mcp 安装，也可以用 PLAYWRIGHT_PKG 指向 playwright/index.js）。

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getExtensionId, launchContext, loadPlaywright } from "./playwright-helper.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT_DIR = path.join(ROOT, ".output", "chrome-mv3");
if (!fs.existsSync(path.join(EXT_DIR, "manifest.json"))) {
  console.error("未找到构建产物 .output/chrome-mv3，请先运行 npm run build");
  process.exit(1);
}


const FIXTURE_HTML = `<!doctype html>
<html lang="zh-CN">
  <head><meta charset="utf-8"><title>周会 | Microsoft Teams</title></head>
  <body>
    <div data-tid="call-controls"></div>
    <div data-tid="closed-caption-renderer-wrapper">
      <div data-tid="closed-caption-v2-virtual-list-content" id="caption-list">
        <div class="fui-ChatMessageCompact" id="m1">
          <span data-tid="author">张三</span>
          <div data-tid="closed-caption-text">大家好，今天讨论上线计划</div>
        </div>
        <div class="fui-ChatMessageCompact" id="m2">
          <span data-tid="author">李四</span>
          <div data-tid="closed-caption-text">收到，我先</div>
        </div>
      </div>
    </div>
    <script>
      window.__growCaption = function (id, text) {
        const el = document.querySelector("#" + id + ' [data-tid="closed-caption-text"]');
        el.textContent = text;
      };
      window.__addCaption = function (id, speaker, text) {
        const list = document.getElementById("caption-list");
        const row = document.createElement("div");
        row.className = "fui-ChatMessageCompact";
        row.id = id;
        const author = document.createElement("span");
        author.setAttribute("data-tid", "author");
        author.textContent = speaker;
        const body = document.createElement("div");
        body.setAttribute("data-tid", "closed-caption-text");
        body.textContent = text;
        row.append(author, body);
        list.appendChild(row);
      };
    </script>
  </body>
</html>`;

function log(step) {
  console.log(`[smoke] ${step}`);
}



async function main() {
  const { chromium } = await loadPlaywright();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tm-ext-smoke-"));
  const context = await launchContext(chromium, userDataDir, EXT_DIR);

  const errors = [];
  try {
    log("等待扩展 service worker 启动…");
    const extId = await getExtensionId(context);
    log(`扩展已加载，id=${extId}`);

    // 假的 Teams 会议页
    await context.route("https://teams.microsoft.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: FIXTURE_HTML })
    );
    const teamsPage = await context.newPage();
    teamsPage.on("pageerror", (err) => errors.push(`teams pageerror: ${err.message}`));
    await teamsPage.goto("https://teams.microsoft.com/v2/?meeting=smoke");
    await teamsPage.waitForLoadState("domcontentloaded");

    // 打开扩展页面（以普通标签页打开侧边栏页面）
    const extPage = await context.newPage();
    extPage.on("pageerror", (err) => errors.push(`ext pageerror: ${err.message}`));
    extPage.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`ext console: ${msg.text()}`);
    });
    await extPage.goto(`chrome-extension://${extId}/sidepanel.html`);
    await extPage.waitForSelector(".tab-btn");
    assert.ok(await extPage.isVisible("#tab-record button:has-text('开始转录')"), "空闲页应显示开始转录按钮");

    // 切到演示模式（mock），不联网
    await extPage.evaluate(async () => {
      const data = await chrome.storage.local.get("tm_settings");
      const settings = { ...(data.tm_settings || {}), provider: "mock", model: "mock", language: "zh" };
      await chrome.storage.local.set({ tm_settings: settings });
    });

    log("检查字幕可用性");
    await extPage.click("#tab-record button:has-text('检查字幕是否可用')");
    await extPage.waitForFunction(
      () => document.querySelector(".notice.ok")?.textContent.includes("已检测到实时字幕"),
      null,
      { timeout: 8000 }
    );
    const checkText = await extPage.textContent(".notice.ok");
    assert.ok(checkText.includes("已检测到实时字幕"), `检查结果异常：${checkText}`);

    log("开始转录，等待抓取已有字幕");
    await extPage.click("#tab-record button:has-text('开始转录')");
    await extPage.waitForSelector("#live-transcript .tline", { timeout: 8000 });
    let lines = await extPage.$$eval("#live-transcript .tline", (els) => els.map((e) => e.textContent));
    assert.equal(lines.length, 2, `应有 2 条初始字幕，实际：${JSON.stringify(lines)}`);
    assert.ok(lines[0].includes("张三") && lines[0].includes("大家好"), `首行异常：${lines[0]}`);
    assert.ok(lines[1].includes("李四"), `次行异常：${lines[1]}`);

    log("模拟字幕增量更新与新字幕出现");
    await teamsPage.evaluate(() => {
      window.__growCaption("m2", "收到，我先整理一下方案");
      window.__addCaption("m3", "张三", "好的");
    });
    await extPage.waitForFunction(
      () => document.querySelectorAll("#live-transcript .tline").length >= 3,
      null,
      { timeout: 8000 }
    );
    lines = await extPage.$$eval("#live-transcript .tline", (els) => els.map((e) => e.textContent));
    assert.ok(lines[1].includes("收到，我先整理一下方案"), `增量补全未生效：${lines[1]}`);
    assert.ok(lines[2].includes("好的"), `新字幕未出现：${lines[2]}`);

    const liveData = await extPage.evaluate(() => chrome.storage.local.get("tm_live"));
    assert.equal(liveData.tm_live.entries.length, 3, "tm_live 应有 3 条字幕");
    assert.equal(liveData.tm_live.title, "周会", `会议标题应解析为「周会」，实际：${liveData.tm_live.title}`);

    log("停止转录");
    await extPage.click("#tab-record button:has-text('停止转录')");
    await extPage.waitForSelector("#tab-record button:has-text('生成纪要')", { timeout: 8000 });
    const stored = await extPage.evaluate(() => chrome.storage.local.get(["tm_live", "tm_meetings"]));
    assert.equal(stored.tm_meetings.length, 1, "应保存 1 场会议");
    const meeting = stored.tm_meetings[0];
    assert.equal(meeting.title, "周会");
    assert.equal(meeting.entries.length, 3);
    assert.equal(meeting.status, "transcribed");
    assert.ok(meeting.transcriptText.includes("[00:00]"), `转写文本缺少时间戳：${meeting.transcriptText}`);
    assert.ok(meeting.transcriptText.includes("张三: 好的"));

    log("生成纪要（演示模式）");
    await extPage.click("#tab-record button:has-text('生成纪要')");
    await extPage.waitForSelector("#tab-record article.minutes", { timeout: 10000 });
    const minutesHtml = await extPage.innerHTML("#tab-record article.minutes");
    assert.ok(minutesHtml.includes("一句话摘要"), "纪要应包含固定结构");
    const afterSummarize = await extPage.evaluate(() => chrome.storage.local.get("tm_meetings"));
    assert.equal(afterSummarize.tm_meetings[0].status, "done");
    assert.ok(afterSummarize.tm_meetings[0].minutes.startsWith("# 周会"));

    log("历史页应能看到该会议");
    await extPage.click('.tab-btn[data-tab="history"]');
    await extPage.waitForSelector("#history-list .history-card", { timeout: 5000 });
    const cardText = await extPage.textContent("#history-list .history-card");
    assert.ok(cardText.includes("周会") && cardText.includes("已生成纪要"), `历史卡片异常：${cardText}`);

    log("点开详情，转写/纪要可切换");
    await extPage.click("#history-list .history-card");
    await extPage.waitForSelector("#history-detail .meeting-title");
    await extPage.click("#history-detail .subtab:has-text('转写')");
    await extPage.waitForSelector("#history-detail .transcript.full .tline");
    const transcriptLines = await extPage.$$eval("#history-detail .transcript.full .tline", (els) => els.map((e) => e.textContent));
    assert.equal(transcriptLines.length, 3);

    assert.equal(errors.length, 0, `页面出现错误：\n${errors.join("\n")}`);
    log("全部通过 ✅");
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`[smoke] 失败：${err?.stack || err}`);
  process.exit(1);
});
