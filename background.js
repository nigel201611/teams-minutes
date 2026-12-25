// Service worker：消息中枢、会话状态、纪要生成编排。
// 唯一写 tm_live / tm_meetings 的地方，侧边栏通过 storage.onChanged 感知变化。

import {
  CAPTION_SELECTORS,
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  TEAMS_URL_PATTERNS,
} from "./lib/constants.js";
import { complete, resolveLLMConfig } from "./lib/llm.js";
import { composeMinutes, summarize } from "./lib/summarize.js";
import { formatTranscriptEntries, uniqueSpeakers } from "./lib/transcript.js";
import { newId } from "./lib/store.js";

const K = STORAGE_KEYS;
const CAPTIONS_SCRIPT = "content/captions.js";
const summarizing = new Set();

chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.local.get(K.settings);
  if (!data[K.settings]) {
    await chrome.storage.local.set({ [K.settings]: { ...DEFAULT_SETTINGS } });
  }
});

// 点击工具栏图标直接打开侧边栏
chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true })?.catch?.(() => {});

async function setBadge(active) {
  try {
    await chrome.action.setBadgeText({ text: active ? "REC" : "" });
    if (active) await chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
  } catch {
    /* 忽略 */
  }
}

function parseSelectors(raw) {
  const merged = { ...CAPTION_SELECTORS };
  if (!raw) return merged;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const key of Object.keys(CAPTION_SELECTORS)) {
        if (typeof parsed[key] === "string" && parsed[key].trim()) {
          merged[key] = parsed[key].trim();
        }
      }
    }
  } catch {
    /* 非法 JSON 时使用默认选择器 */
  }
  return merged;
}

// ---------- Teams 标签页定位 ----------

async function findTeamsTab() {
  const teamsTabs = await chrome.tabs.query({ url: TEAMS_URL_PATTERNS });
  if (!teamsTabs.length) return null;
  try {
    const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const hit = active && teamsTabs.find((tab) => tab.id === active.id);
    if (hit) return hit;
  } catch {
    /* 忽略 */
  }
  teamsTabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return teamsTabs[0];
}

/** 给标签页发消息；content script 尚未注入时补注入再重试一次。 */
async function sendToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (err) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: [CAPTIONS_SCRIPT] });
    } catch {
      throw err;
    }
    return await chrome.tabs.sendMessage(tabId, message);
  }
}

// ---------- 会话构建 ----------

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatDateStamp(epochMs) {
  const d = new Date(epochMs);
  return (
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ` +
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  );
}

function buildMeetingFromLive(live, entries) {
  const date = new Date(live.startedAt);
  return {
    id: newId(),
    title: live.title || "Teams 会议",
    date: `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
    dateTime: formatDateStamp(live.startedAt),
    startedAt: live.startedAt,
    endedAt: live.endedAt,
    durationS: Math.max(0, Math.round((live.endedAt - live.startedAt) / 1000)),
    speakers: uniqueSpeakers(entries).slice(0, 12),
    entries,
    transcriptText: formatTranscriptEntries(entries, { origin: live.startedAt }),
    minutes: null,
    provider: null,
    model: null,
    status: "transcribed",
    error: null,
  };
}

// ---------- 消息处理 ----------

async function handleMessage(msg, sender) {
  switch (msg?.type) {
    case "start-capture":
      return startCapture();
    case "stop-capture":
      return stopCapture();
    case "summarize":
      return summarizeMeeting(msg.meetingId);
    case "captions-update":
      return onCaptionsUpdate(msg, sender);
    case "check-captions":
      return checkCaptions();
    case "test-llm":
      return testLLM(msg.settings);
    case "save-meeting":
      return saveMeeting(msg.meeting);
    case "delete-meeting":
      return deleteMeeting(msg.id);
    case "clear-live":
      await chrome.storage.local.set({ [K.live]: null });
      await setBadge(false);
      return { ok: true };
    default:
      return { ok: false, error: `未知消息类型：${msg?.type}` };
  }
}

async function startCapture() {
  const data = await chrome.storage.local.get([K.live, K.settings]);
  const live = data[K.live];
  if (live?.capturing) return { ok: false, error: "已有正在进行的转录，请先停止。" };
  const tab = await findTeamsTab();
  if (!tab) {
    return { ok: false, error: "未找到打开的 Teams 网页，请在 Chrome 中打开 Teams 会议页面后重试。" };
  }
  const selectors = parseSelectors((data[K.settings] || {}).selectors);
  let res;
  try {
    res = await sendToTab(tab.id, { type: "tm-capture-start", selectors });
  } catch {
    return { ok: false, error: "无法连接到 Teams 页面，请刷新 Teams 页面后重试。" };
  }
  if (!res?.ok) return { ok: false, error: res?.error || "Teams 页面未响应，请刷新后重试。" };

  const freshLive = {
    id: newId(),
    title: res.title || "Teams 会议",
    startedAt: Date.now(),
    endedAt: null,
    capturing: true,
    tabId: tab.id,
    entries: res.entries || [],
    diag: res.diag || null,
  };
  await chrome.storage.local.set({ [K.live]: freshLive, [K.diag]: res.diag || null });
  await setBadge(true);
  return { ok: true, live: freshLive };
}

async function stopCapture() {
  const data = await chrome.storage.local.get(K.live);
  const live = data[K.live];
  if (!live) return { ok: false, error: "当前没有正在进行的转录。" };
  let entries = live.entries || [];
  if (live.capturing) {
    try {
      const res = await sendToTab(live.tabId, { type: "tm-capture-stop" });
      if (Array.isArray(res?.entries) && res.entries.length) entries = res.entries;
    } catch {
      /* 标签页可能已关闭，使用已保存的条目 */
    }
  }
  const endedAt = Date.now();
  const stoppedLive = { ...live, capturing: false, endedAt, entries };
  await setBadge(false);

  let meeting = null;
  if (entries.length) {
    meeting = buildMeetingFromLive(stoppedLive, entries);
    const meetings = (await chrome.storage.local.get(K.meetings))[K.meetings] || [];
    meetings.unshift(meeting);
    await chrome.storage.local.set({ [K.meetings]: meetings });
    stoppedLive.meetingId = meeting.id;
  }
  await chrome.storage.local.set({ [K.live]: stoppedLive });
  return { ok: true, live: stoppedLive, meeting };
}

async function onCaptionsUpdate(msg, sender) {
  const data = await chrome.storage.local.get(K.live);
  const live = data[K.live];
  if (!live?.capturing) return { ok: false };
  if (sender?.tab?.id != null && live.tabId != null && sender.tab.id !== live.tabId) {
    return { ok: false };
  }
  live.entries = Array.isArray(msg.entries) ? msg.entries : live.entries;
  if (msg.diag) live.diag = msg.diag;
  if (msg.title && msg.title !== "Teams 会议") live.title = msg.title;
  await chrome.storage.local.set({ [K.live]: live, [K.diag]: live.diag || null });
  return { ok: true };
}

async function checkCaptions() {
  const tab = await findTeamsTab();
  if (!tab) return { ok: false, error: "未找到打开的 Teams 网页。" };
  let diag;
  try {
    diag = await sendToTab(tab.id, { type: "tm-diag" });
  } catch {
    return { ok: false, error: "无法连接到 Teams 页面，请刷新后重试。" };
  }
  await chrome.storage.local.set({ [K.diag]: diag });
  return { ok: true, diag };
}

async function summarizeMeeting(meetingId) {
  const meetings = (await chrome.storage.local.get(K.meetings))[K.meetings] || [];
  const meeting = meetings.find((m) => m.id === meetingId);
  if (!meeting) return { ok: false, error: "未找到该会议记录。" };
  if (summarizing.has(meetingId)) return { ok: false, error: "该会议正在生成纪要，请稍候。" };
  summarizing.add(meetingId);

  const progress = (fraction, text) => {
    chrome.runtime.sendMessage({ type: "tm-progress", meetingId, fraction, text }).catch(() => {});
  };

  try {
    const settings = (await chrome.storage.local.get(K.settings))[K.settings] || { ...DEFAULT_SETTINGS };
    progress(0, "准备生成纪要…");
    const { body, provider, model } = await summarize(meeting.entries || [], meeting, settings, progress);
    const minutes = composeMinutes(meeting, body, { provider, model, language: settings.language || "zh" });

    const fresh = (await chrome.storage.local.get(K.meetings))[K.meetings] || [];
    const target = fresh.find((m) => m.id === meetingId);
    if (target) {
      target.minutes = minutes;
      target.provider = provider;
      target.model = model;
      target.status = "done";
      target.error = null;
      await chrome.storage.local.set({ [K.meetings]: fresh });
    }
    progress(1, "纪要生成完成");
    return { ok: true, minutes };
  } catch (err) {
    const fresh = (await chrome.storage.local.get(K.meetings))[K.meetings] || [];
    const target = fresh.find((m) => m.id === meetingId);
    if (target) {
      target.error = err?.message || String(err);
      await chrome.storage.local.set({ [K.meetings]: fresh });
    }
    return { ok: false, error: err?.message || String(err) };
  } finally {
    summarizing.delete(meetingId);
  }
}

async function testLLM(settings) {
  try {
    const cfg = resolveLLMConfig(settings || {});
    if (cfg.provider === "mock") return { ok: true, reply: "演示模式无需连接" };
    const reply = await complete(cfg, "你是一个连接测试助手。", "请只回复：OK", { timeoutMs: 30000 });
    return { ok: true, reply };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

async function saveMeeting(meeting) {
  if (!meeting?.id) return { ok: false, error: "缺少会议 id。" };
  const fresh = (await chrome.storage.local.get(K.meetings))[K.meetings] || [];
  const index = fresh.findIndex((m) => m.id === meeting.id);
  if (index < 0) return { ok: false, error: "未找到该会议记录。" };
  fresh[index] = { ...fresh[index], ...meeting };
  await chrome.storage.local.set({ [K.meetings]: fresh });
  return { ok: true, meeting: fresh[index] };
}

async function deleteMeeting(id) {
  const fresh = (await chrome.storage.local.get(K.meetings))[K.meetings] || [];
  const next = fresh.filter((m) => m.id !== id);
  await chrome.storage.local.set({ [K.meetings]: next });
  // 若删的是当前 live 关联的会议，清掉 live
  const live = (await chrome.storage.local.get(K.live))[K.live];
  if (live?.meetingId === id) await chrome.storage.local.set({ [K.live]: null });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg, sender)
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
  return true;
});
