// 生成 Chrome Web Store 用的 1280×800 截图（录制 / 纪要 / 历史 / 设置 / 设置-下拉 共 5 张）。
// 用 Playwright 加载扩展，往 chrome.storage.local 灌演示数据后截图；不联网、不调用真实模型。
// 运行：npm run build && node scripts/screenshots.mjs  → store/screenshots/*.png

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getExtensionId, launchContext, loadPlaywright } from "./playwright-helper.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT_DIR = path.join(ROOT, "dist", "chrome-mv3");
const OUT_DIR = path.join(ROOT, "store", "screenshots");
if (!fs.existsSync(path.join(EXT_DIR, "manifest.json"))) {
  console.error("未找到构建产物 dist/chrome-mv3，请先运行 npm run build");
  process.exit(1);
}

// 仅用于截图：把实时字幕列表撑满面板高度
const LIVE_CSS = `#live-transcript { min-height: 560px; }`;

// 截图流程：按真实侧边栏宽度 420px 截图，再居中合成到 1280×800 的商店画布上。
// （不要用 1280 视口 + CSS 强制 body 宽度：Radix 弹层的 scroll-lock 会按视口宽度加 padding 把布局挤碎）
let composer = null;

async function shot(page, name) {
  if (!composer) {
    composer = await page.context().newPage();
    await composer.setViewportSize({ width: 1280, height: 800 });
  }
  const b64 = (await page.screenshot({ type: "png" })).toString("base64");
  await composer.setContent(`<!doctype html>
<html><body style="margin:0;height:800px;background:linear-gradient(135deg,#dbe4f0 0%,#eef2f9 60%,#e6ecf6 100%);display:flex;justify-content:center;">
  <div style="width:420px;height:800px;box-shadow:0 0 0 1px #c7d2e0,0 24px 70px rgba(15,23,42,0.22);">
    <img src="data:image/png;base64,${b64}" style="display:block;width:420px;height:800px;" />
  </div>
</body></html>`);
  const target = path.join(OUT_DIR, name);
  await composer.screenshot({ path: target });
  console.log("已截图", path.relative(ROOT, target));
}


// ---------- 与 src/lib 等价的小工具（脚本是纯 JS，不直接 import TS 源码） ----------

const pad2 = (n) => String(n).padStart(2, "0");

function clock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${pad2(h)}:${pad2(m % 60)}:${pad2(s % 60)}` : `${pad2(m)}:${pad2(s % 60)}`;
}

function formatTranscript(entries, origin) {
  return entries
    .map((e) => {
      const c = clock(Math.max(0, (e.t - origin) / 1000));
      return e.speaker ? `[${c}] ${e.speaker}: ${e.text}` : `[${c}] ${e.text}`;
    })
    .join("\n");
}

function humanDuration(seconds) {
  const s = Math.round(seconds);
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return m % 60 ? `${h} 小时 ${m % 60} 分钟` : `${h} 小时`;
  return `${m} 分钟`;
}

function composeMinutes(meta, body, opts) {
  const names = (meta.speakers || []).join("、") || "未识别";
  const metaLine = `> 日期：${meta.date} ｜ 时长：${humanDuration(meta.durationS)} ｜ 参会人：${names} ｜ 生成：${opts.provider}/${opts.model}`;
  return `# ${meta.title}\n\n${metaLine}\n\n${String(body).trim()}\n`;
}

const NOW = Date.now();

// ---------- 演示数据 ----------

const T0 = NOW - 3 * 3600_000;
const M1_ENTRIES = [
  [0, "张三", "大家好，今天主要对齐 12 月灰度上线的范围和结算延迟的问题"],
  [95, "李四", "灰度范围我建议先放 10% 流量，观察 24 小时核心指标再全量"],
  [170, "张三", "可以，灰度期间每 2 小时在群里同步一次核心指标"],
  [320, "王五", "结算延迟我排查过了，主因是回调重试队列积压，重试间隔配置有问题"],
  [430, "李四", "排查报告什么时候能出？"],
  [470, "王五", "明天中午之前，附上重试队列的监控截图"],
  [640, "张三", "多币种这次只做评审，不进入发布范围，MVP 先保单币种"],
  [820, "李四", "对账脚本的输出格式需要对齐财务的下游模板，字段现在不一致"],
  [930, "王五", "我后天之前按财务的模板把字段对齐，先给一版样例"],
  [1085, "张三", "好，发布 checklist 李四今天更新，把回滚步骤写清楚"],
].map(([sec, speaker, text]) => ({ t: T0 + sec * 1000, speaker, text }));

const M1_BODY = `## 一句话摘要
本次周会确认 12 月灰度上线范围，并明确了结算延迟排查与对账脚本对齐的负责人和时间点。

## 关键要点
- 12 月 26 日先放 10% 流量灰度，观察 24 小时核心指标后再全量
- 结算延迟主因是回调重试队列积压，重试间隔配置有问题
- 多币种本周只做评审，不进入本次发布范围
- 对账脚本输出字段需对齐财务的下游模板

## 决议
- MVP 暂缓多币种，优先保障单币种灰度上线
- 灰度期间每 2 小时在群里同步一次核心指标

## 行动项

| 行动项 | 负责人 | 截止时间 | 备注 |
| --- | --- | --- | --- |
| 输出结算延迟排查报告 | 王五 | 12-26 中午 | 附重试队列监控截图 |
| 更新灰度发布 checklist | 李四 | 12-25 | 含回滚步骤 |
| 按财务模板对齐对账脚本字段 | 王五 | 12-27 | 先给一版样例 |

## 风险与阻塞
- 汇率服务灰度状态未知，可能影响全量时间点
- 对账脚本目前只在测试环境验证过

## 待确认问题
- 提现链路是否需要同步灰度？
- 财务侧对账模板何时冻结？
`;

const m1 = {
  id: "demo-m1",
  title: "支付链路周会",
  date: "2026-12-25",
  dateTime: "2026-12-25 10:00",
  startedAt: T0,
  endedAt: T0 + 1860_000,
  durationS: 1860,
  speakers: ["张三", "李四", "王五"],
  entries: M1_ENTRIES,
  transcriptText: formatTranscript(M1_ENTRIES, { origin: T0 }),
  provider: "deepseek",
  model: "deepseek-chat",
  status: "done",
  error: null,
};
m1.minutes = composeMinutes(m1, M1_BODY, { provider: "deepseek", model: "deepseek-chat", language: "zh" });

const T2 = NOW - 27 * 3600_000;
const M2_ENTRIES = [
  [0, "李四", "这周主要是评审组件库升级的方案"],
  [60, "张三", "表格组件改造成本有点高，建议分两期"],
  [130, "李四", "好，那第一期先升级按钮和表单"],
].map(([sec, speaker, text]) => ({ t: T2 + sec * 1000, speaker, text }));
const m2 = {
  id: "demo-m2",
  title: "前端技术评审",
  date: "2026-12-24",
  dateTime: "2026-12-24 16:00",
  startedAt: T2,
  endedAt: T2 + 1500_000,
  durationS: 1500,
  speakers: ["李四", "张三"],
  entries: M2_ENTRIES,
  transcriptText: formatTranscript(M2_ENTRIES, { origin: T2 }),
  provider: "deepseek",
  model: "deepseek-chat",
  status: "done",
  error: null,
};
m2.minutes = composeMinutes(
  m2,
  `## 一句话摘要
评审组件库升级方案，决定分两期实施，第一期只升级按钮和表单组件。

## 关键要点
- 表格组件改造成本较高，放到第二期
- 第一期升级按钮、表单组件，并补齐单测

## 决议
- 组件库升级分两期，第一期本周启动

## 行动项

| 行动项 | 负责人 | 截止时间 | 备注 |
| --- | --- | --- | --- |
| 排期第一期升级任务 | 李四 | 待定 | 按钮 + 表单 |

## 风险与阻塞
- 无

## 待确认问题
- 第二期表格组件是否依赖设计稿更新？
`,
  { provider: "deepseek", model: "deepseek-chat", language: "zh" }
);

const T3 = NOW - 51 * 3600_000;
const M3_ENTRIES = [
  [0, "张三", "需求文档里提现部分的字段还要再对一下"],
  [45, "王五", "我这边看到的状态枚举和文档不一致"],
  [100, "张三", "那先把差异点列出来，明天约产品一起确认"],
  [180, "王五", "好，我整理完发群里"],
].map(([sec, speaker, text]) => ({ t: T3 + sec * 1000, speaker, text }));
const m3 = {
  id: "demo-m3",
  title: "需求对齐会",
  date: "2026-12-23",
  dateTime: "2026-12-23 15:30",
  startedAt: T3,
  endedAt: T3 + 980_000,
  durationS: 980,
  speakers: ["张三", "王五"],
  entries: M3_ENTRIES,
  transcriptText: formatTranscript(M3_ENTRIES, { origin: T3 }),
  minutes: null,
  provider: null,
  model: null,
  status: "transcribed",
  error: null,
};

const settings = {
  provider: "deepseek",
  model: "deepseek-chat",
  baseUrl: "https://api.deepseek.com/v1",
  apiKey: "sk-demo-key-0000000000000000",
  language: "zh",
  selectors: "",
};

const liveStart = NOW - 272_000; // 4 分 32 秒前
const liveEntries = [
  [0, "张三", "大家好，今天主要对齐 12 月灰度上线的范围和结算延迟的问题"],
  [28, "李四", "灰度范围我建议先放 10% 流量，观察 24 小时核心指标再全量"],
  [61, "张三", "可以，灰度期间每 2 小时在群里同步一次核心指标"],
  [95, "王五", "结算延迟我排查过了，主因是回调重试队列积压，重试间隔配置有问题"],
  [128, "李四", "排查报告什么时候能出？"],
  [140, "王五", "明天中午之前，附上重试队列的监控截图"],
  [172, "张三", "多币种这次只做评审，不进入发布范围，MVP 先保单币种"],
  [205, "李四", "对账脚本的输出格式需要对齐财务的下游模板，字段现在不一致"],
  [236, "王五", "我后天之前按财务的模板把字段对齐，先给一版样例"],
  [262, "张三", "好，发布 checklist 李四今天更新，把回滚步骤写清楚"],
].map(([sec, speaker, text]) => ({ t: liveStart + sec * 1000, speaker, text }));

const liveCapturing = {
  id: "demo-live",
  title: "支付链路周会",
  startedAt: liveStart,
  endedAt: null,
  capturing: true,
  tabId: 1,
  entries: liveEntries,
  diag: {
    url: "https://teams.microsoft.com/v2/",
    captionsPresent: true,
    itemCount: liveEntries.length,
    textElCount: liveEntries.length,
    entryCount: liveEntries.length,
    capturing: true,
    title: "支付链路周会",
    sample: [],
  },
};

// ---------- 截图 ----------

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { chromium } = await loadPlaywright();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tm-ext-shots-"));
  const context = await launchContext(chromium, userDataDir, EXT_DIR);
  try {
    const extId = await getExtensionId(context);
    const page = await context.newPage();
    await page.setViewportSize({ width: 420, height: 800 });
    await page.goto(`chrome-extension://${extId}/sidepanel.html`);
    await page.waitForSelector(".tab-btn");

    // 1) 录制中（实时字幕列表）
    await page.evaluate(
      async ({ settings, meetings, live }) => {
        await chrome.storage.local.set({ tm_settings: settings, tm_meetings: meetings, tm_live: live });
      },
      { settings, meetings: [m1, m2, m3], live: liveCapturing }
    );
    await page.reload();
    await page.waitForSelector("#live-transcript .tline");
    await page.addStyleTag({ content: LIVE_CSS });
    await page.waitForTimeout(300);
    await shot(page, "1-recording.png");

    // 2) 生成好的纪要
    await page.evaluate(async (meetingId) => {
      const { tm_live } = await chrome.storage.local.get("tm_live");
      await chrome.storage.local.set({ tm_live: { ...tm_live, capturing: false, endedAt: Date.now(), meetingId } });
    }, m1.id);
    await page.waitForSelector("#tab-record article.minutes");
    await page.waitForTimeout(200);
    await shot(page, "2-minutes.png");

    // 3) 历史列表
    await page.click('.tab-btn[data-tab="history"]');
    await page.waitForSelector("#history-list .history-card");
    await page.waitForTimeout(200);
    await shot(page, "3-history.png");

    // 4) 设置
    await page.click('.tab-btn[data-tab="settings"]');
    await page.waitForSelector("#set-provider");
    await page.waitForTimeout(200);
    await shot(page, "4-settings.png");

    // 5) 设置页：展开服务商下拉
    await page.click("#set-provider");
    await page.waitForSelector('[role="listbox"]');
    await page.waitForTimeout(200);
    await shot(page, "5-settings-dropdown.png");

    console.log("完成：store/screenshots/ 下共 5 张 1280×800 截图");
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`[screenshots] 失败：${err?.stack || err}`);
  process.exit(1);
});
