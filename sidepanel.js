// 侧边栏 UI：录制 / 历史 / 设置 三个标签页。
// 状态来自 chrome.storage.local（background 写入的唯一来源），通过 storage.onChanged 刷新。

import { DEFAULT_SETTINGS, PROVIDER_PRESETS, STORAGE_KEYS } from "./lib/constants.js";
import { renderMarkdown } from "./lib/markdown.js";
import { formatClock, formatTranscriptEntries, humanDuration } from "./lib/transcript.js";

const K = STORAGE_KEYS;

const state = {
  settings: { ...DEFAULT_SETTINGS },
  live: null,
  meetings: [],
  diag: null,
  tab: "record",
  search: "",
  detailId: null,
  detailSub: "minutes",
  editingMinutes: false,
  editMeetingId: null,
  editDraft: null,
  editingTitle: false,
  titleTarget: null,
  progress: null, // { meetingId, fraction, text }
  checkResult: null, // { ok, text }
  followLive: true,
  historyBuilt: false,
  settingsBuilt: false,
};

const $ = (sel, root = document) => root.querySelector(sel);

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "text") el.textContent = value;
    else if (key === "html") el.innerHTML = value;
    else if (key === "value") el.value = value;
    else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, "");
    else el.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function send(message) {
  return chrome.runtime.sendMessage(message).then(
    (res) => res || { ok: false, error: "后台没有响应，请重试。" },
    (err) => ({ ok: false, error: String(err?.message || err) })
  );
}

let toastTimer = null;
function toast(text, kind = "info") {
  const el = $("#toast");
  el.textContent = text;
  el.className = `toast ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
}

function copyText(text) {
  navigator.clipboard
    .writeText(String(text || ""))
    .then(() => toast("已复制"))
    .catch((err) => toast(`复制失败：${err?.message || err}`, "error"));
}

// ---------- 数据加载 ----------

async function loadFromStorage() {
  const data = await chrome.storage.local.get([K.settings, K.live, K.meetings, K.diag]);
  state.settings = { ...DEFAULT_SETTINGS, ...(data[K.settings] || {}) };
  state.live = data[K.live] || null;
  state.meetings = data[K.meetings] || [];
  state.diag = data[K.diag] || null;
}

function onStorageChanged(changes, area) {
  if (area !== "local") return;
  let changed = false;
  if (changes[K.settings]) {
    state.settings = { ...DEFAULT_SETTINGS, ...(changes[K.settings].newValue || {}) };
    changed = true;
  }
  if (changes[K.live]) {
    state.live = changes[K.live].newValue || null;
    changed = true;
  }
  if (changes[K.meetings]) {
    state.meetings = changes[K.meetings].newValue || [];
    changed = true;
  }
  if (changes[K.diag]) {
    state.diag = changes[K.diag].newValue || null;
    changed = true;
  }
  if (changed) renderActive();
}

function onRuntimeMessage(msg) {
  if (msg?.type === "tm-progress" && state.progress && msg.meetingId === state.progress.meetingId) {
    state.progress = { meetingId: msg.meetingId, fraction: msg.fraction, text: msg.text };
    renderActive();
  }
}

// ---------- 标签页切换 ----------

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll(".tab-btn").forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tab));
  document.querySelectorAll(".tab-panel").forEach((panel) => panel.classList.toggle("hidden", panel.id !== `tab-${tab}`));
  if (tab === "history" && !state.historyBuilt) buildHistoryTab();
  if (tab === "settings") {
    if (!state.settingsBuilt) buildSettingsTab();
    syncSettingsForm();
  }
  renderActive();
}

function renderActive() {
  if (state.tab === "record") renderRecord();
  else if (state.tab === "history") renderHistoryList();
}

// ---------- 录制页 ----------

function renderRecord() {
  const root = $("#tab-record");
  const live = state.live;

  if (live?.capturing) {
    if (root.dataset.mode === "capturing" && root.dataset.liveId === live.id) {
      updateCapturing(live);
    } else {
      root.dataset.mode = "capturing";
      root.dataset.liveId = live.id;
      root.replaceChildren(renderCapturing(live));
      scrollLiveToBottom();
    }
    return;
  }
  root.dataset.mode = "";
  root.dataset.liveId = "";

  if (live?.meetingId) {
    const meeting = state.meetings.find((m) => m.id === live.meetingId);
    if (meeting) {
      root.replaceChildren(renderMeetingView(meeting, { context: "record" }));
      return;
    }
  }
  if (live && !live.capturing) {
    root.replaceChildren(renderEmptyStopped());
    return;
  }
  root.replaceChildren(renderIdle());
}

function renderIdle() {
  const result = state.checkResult
    ? h("div", { class: `notice ${state.checkResult.ok ? "ok" : "warn"}` }, state.checkResult.text)
    : null;
  return h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "card" },
      h("div", { class: "card-title" }, "开始一场会议纪要"),
      h(
        "ol",
        { class: "steps" },
        h("li", {}, "在 Chrome 中打开 Teams 网页版并进入会议"),
        h("li", {}, "在会议控制栏打开「实时字幕」(CC)"),
        h("li", {}, "点击下方「开始转录」，插件会实时抓取字幕")
      ),
      h("button", { class: "btn primary block", onclick: startCapture }, "开始转录"),
      h("button", { class: "btn ghost block", onclick: checkCaptions }, "检查字幕是否可用"),
      result,
      h("p", { class: "hint" }, "提示：转录时请保持 Teams 标签页在前台，后台标签会被浏览器节流。")
    )
  );
}

function renderEmptyStopped() {
  return h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "card" },
      h("div", { class: "card-title" }, "没有捕获到字幕"),
      h("p", { class: "muted" }, "本次转录没有抓到任何字幕。请确认："),
      h(
        "ul",
        { class: "tips" },
        h("li", {}, "已在 Teams 会议中打开「实时字幕」(CC)"),
        h("li", {}, "字幕语言与会议语言一致"),
        h("li", {}, "Teams 标签页保持在前台")
      ),
      h(
        "div",
        { class: "row gap" },
        h("button", { class: "btn primary", onclick: startCapture }, "重新开始"),
        h("button", { class: "btn ghost", onclick: discardLive }, "关闭")
      )
    )
  );
}

function isCaptionsDetected(live) {
  if ((live.entries || []).length) return true;
  const diag = live.diag || state.diag || {};
  return !!diag.captionsPresent;
}

function renderCapturing(live) {
  const entries = live.entries || [];
  const detected = isCaptionsDetected(live);
  const statusCard = h(
    "div",
    { class: "card status-card" },
    h(
      "div",
      { class: "status-row" },
      h("span", { class: "dot recording" }),
      h("strong", {}, "正在转录"),
      h("span", { class: "elapsed", id: "elapsed" }, formatClock((Date.now() - live.startedAt) / 1000)),
      h("span", { class: "muted small", id: "live-count" }, `${entries.length} 条字幕`),
      h("button", { class: "btn danger small", onclick: stopCapture }, "停止转录")
    ),
    h("div", { class: "muted small" }, `会议：${live.title || "Teams 会议"}`)
  );
  const notice = h(
    "div",
    { class: `notice warn${detected ? " hidden" : ""}`, id: "live-notice" },
    "还没检测到实时字幕：请在 Teams 会议中打开「实时字幕」(CC)。"
  );
  const list = h("div", { class: "transcript live-transcript", id: "live-transcript" });
  fillTranscriptList(list, entries, live.startedAt);
  list.addEventListener("scroll", () => {
    state.followLive = list.scrollTop + list.clientHeight >= list.scrollHeight - 28;
  });
  startElapsedTicker();
  return h("div", { class: "stack" }, statusCard, notice, list);
}

function updateCapturing(live) {
  const count = $("#live-count");
  if (count) count.textContent = `${(live.entries || []).length} 条字幕`;
  const notice = $("#live-notice");
  if (notice) notice.classList.toggle("hidden", isCaptionsDetected(live));
  const box = $("#live-transcript");
  if (box) fillTranscriptList(box, live.entries || [], live.startedAt);
}

function fillTranscriptList(list, entries, origin) {
  if (!entries.length) {
    list.replaceChildren(h("div", { class: "muted empty-inline" }, "等待字幕…"));
    return;
  }
  list.replaceChildren(...entries.map((entry) => renderTranscriptLine(entry, origin)));
  if (state.followLive) list.scrollTop = list.scrollHeight;
}

function scrollLiveToBottom() {
  const box = $("#live-transcript");
  if (box && state.followLive) box.scrollTop = box.scrollHeight;
}

function renderTranscriptLine(entry, origin) {
  const clock = formatClock(Math.max(0, (entry.t - origin) / 1000));
  return h(
    "div",
    { class: "tline" },
    h("span", { class: "tclock" }, clock),
    entry.speaker ? h("span", { class: "tspeaker" }, `${entry.speaker}：`) : null,
    h("span", { class: "ttext" }, entry.text)
  );
}

let elapsedTimer = null;
function startElapsedTicker() {
  clearInterval(elapsedTimer);
  elapsedTimer = setInterval(() => {
    const el = document.getElementById("elapsed");
    const live = state.live;
    if (!el || !live?.capturing) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
      return;
    }
    el.textContent = formatClock((Date.now() - live.startedAt) / 1000);
  }, 1000);
}

// ---------- 会议工作区（录制页与历史详情共用） ----------

function renderMeetingView(meeting, opts = {}) {
  const isHistory = opts.context === "history";
  const wrap = h("div", { class: "stack meeting-view" });

  let titleNode;
  if (state.editingTitle && state.titleTarget === meeting.id) {
    const input = h("input", { class: "title-input", value: meeting.title || "" });
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        input.blur();
      } else if (ev.key === "Escape") {
        state.editingTitle = false;
        state.titleTarget = null;
        renderActive();
      }
    });
    input.addEventListener("blur", () => saveTitle(meeting, input.value));
    titleNode = input;
  } else {
    titleNode = h("h2", { class: "meeting-title" }, meeting.title || "Teams 会议");
  }

  const header = h(
    "div",
    { class: "meeting-head" },
    isHistory ? h("button", { class: "btn ghost small", onclick: closeDetail }, "← 返回") : null,
    titleNode,
    h("button", { class: "btn ghost small", onclick: () => beginEditTitle(meeting) }, "重命名")
  );

  const speakers = meeting.speakers || [];
  const meta = h(
    "div",
    { class: "meta-line muted small" },
    `${meeting.dateTime || meeting.date || ""} ｜ 时长 ${humanDuration(meeting.durationS || 0, "zh")} ｜ ` +
      `${(meeting.entries || []).length} 条字幕 ｜ 参会人：${speakers.slice(0, 6).join("、") || "未知"}`
  );

  const sub = state.detailSub || "minutes";
  const subTabs = h(
    "div",
    { class: "subtabs" },
    h(
      "button",
      {
        class: `subtab${sub === "minutes" ? " active" : ""}`,
        onclick: () => {
          state.detailSub = "minutes";
          renderActive();
        },
      },
      "纪要"
    ),
    h(
      "button",
      {
        class: `subtab${sub === "transcript" ? " active" : ""}`,
        onclick: () => {
          state.detailSub = "transcript";
          renderActive();
        },
      },
      `转写（${(meeting.entries || []).length}）`
    )
  );

  wrap.append(header, meta, subTabs, sub === "minutes" ? renderMinutesArea(meeting) : renderTranscriptArea(meeting));

  if (!isHistory) {
    wrap.append(
      h(
        "div",
        { class: "row end" },
        h(
          "button",
          {
            class: "btn ghost small",
            onclick: () => send({ type: "clear-live" }).then(renderActive),
          },
          "关闭本场，回到开始页"
        )
      )
    );
  }
  return wrap;
}

function providerSummary() {
  const s = state.settings;
  if ((s.provider || "deepseek") === "mock") return "演示模式";
  return `${s.provider}/${s.model || "?"}`;
}

function progressBlock() {
  const p = state.progress || {};
  const pct = Math.max(0, Math.min(100, Math.round((p.fraction || 0) * 100)));
  return h(
    "div",
    { class: "progress-wrap" },
    h("div", { class: "progress-bar" }, h("div", { class: "progress-fill", style: `width:${pct}%` })),
    h("div", { class: "muted small" }, p.text || "生成中…")
  );
}

function renderMinutesArea(meeting) {
  const box = h("div", { class: "stack" });
  const busy = state.progress && state.progress.meetingId === meeting.id;

  if (state.editingMinutes && state.editMeetingId === meeting.id) {
    const textarea = h("textarea", { class: "minutes-editor", rows: 18 });
    textarea.value = state.editDraft ?? meeting.minutes ?? "";
    textarea.addEventListener("input", () => {
      state.editDraft = textarea.value;
    });
    box.append(
      textarea,
      h(
        "div",
        { class: "row gap" },
        h("button", { class: "btn primary small", onclick: () => saveMinutes(meeting) }, "保存"),
        h(
          "button",
          {
            class: "btn ghost small",
            onclick: () => {
              state.editingMinutes = false;
              state.editMeetingId = null;
              state.editDraft = null;
              renderActive();
            },
          },
          "取消"
        )
      )
    );
    return box;
  }

  if (busy) box.append(progressBlock());
  if (meeting.error && !meeting.minutes) {
    box.append(h("div", { class: "notice error" }, `上次生成失败：${meeting.error}`));
  }

  if (meeting.minutes) {
    const article = h("article", { class: "minutes markdown-body", html: renderMarkdown(meeting.minutes) });
    box.append(
      h(
        "div",
        { class: "toolbar" },
        h("button", { class: "btn small", onclick: () => copyText(meeting.minutes) }, "复制"),
        h("button", { class: "btn small", onclick: () => downloadMeeting(meeting, "minutes") }, "下载 .md"),
        h("button", { class: "btn small", onclick: () => beginEditMinutes(meeting) }, "编辑"),
        h("button", { class: "btn small", disabled: busy, onclick: () => regenerate(meeting) }, "重新生成"),
        h("button", { class: "btn danger small", onclick: () => deleteMeeting(meeting) }, "删除")
      ),
      article
    );
  } else {
    box.append(
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-title" }, meeting.error ? "重新生成纪要" : "生成会议纪要"),
        h(
          "p",
          { class: "muted small" },
          `将把 ${(meeting.entries || []).length} 条字幕（约 ${(meeting.transcriptText || "").length} 字）发送给 ${providerSummary()} 生成纪要。`
        ),
        h(
          "div",
          { class: "row gap" },
          h(
            "button",
            { class: "btn primary", disabled: busy, onclick: () => summarizeMeeting(meeting.id) },
            busy ? "生成中…" : meeting.error ? "重试生成" : "生成纪要"
          ),
          h("button", { class: "btn ghost small", onclick: () => deleteMeeting(meeting) }, "丢弃本场")
        )
      )
    );
  }
  return box;
}

function renderTranscriptArea(meeting) {
  const text =
    meeting.transcriptText ||
    formatTranscriptEntries(meeting.entries || [], { origin: meeting.startedAt });
  const box = h("div", { class: "stack" });
  box.append(
    h(
      "div",
      { class: "toolbar" },
      h("button", { class: "btn small", onclick: () => copyText(text) }, "复制转写"),
      h("button", { class: "btn small", onclick: () => downloadMeeting(meeting, "transcript") }, "下载 .md")
    )
  );
  const pre = h("div", { class: "transcript full" });
  if (!(meeting.entries || []).length) {
    pre.append(h("div", { class: "muted empty-inline" }, "没有转写内容"));
  } else {
    pre.append(...meeting.entries.map((entry) => renderTranscriptLine(entry, meeting.startedAt)));
  }
  box.append(pre);
  return box;
}

// ---------- 操作 ----------

async function startCapture() {
  state.checkResult = null;
  const res = await send({ type: "start-capture" });
  if (!res.ok) toast(res.error || "无法开始转录", "error");
  renderActive();
}

async function stopCapture() {
  const res = await send({ type: "stop-capture" });
  if (!res.ok) toast(res.error || "停止失败", "error");
  renderActive();
}

async function discardLive() {
  await send({ type: "clear-live" });
  renderActive();
}

async function checkCaptions() {
  state.checkResult = { ok: true, text: "正在检查…" };
  renderRecord();
  const res = await send({ type: "check-captions" });
  if (!res.ok) {
    state.checkResult = { ok: false, text: res.error };
  } else {
    const d = res.diag || {};
    if (d.captionsPresent && ((d.textElCount || 0) > 0 || (d.itemCount || 0) > 0)) {
      state.checkResult = {
        ok: true,
        text: `已检测到实时字幕：当前屏幕上 ${d.textElCount} 条字幕文本（会议：${d.title || "未知"}）。`,
      };
    } else if (d.captionsPresent) {
      state.checkResult = { ok: true, text: "已检测到字幕面板，但还没有字幕内容——等待有人说话即可。" };
    } else {
      state.checkResult = { ok: false, text: "未检测到实时字幕。请在 Teams 会议中开启「实时字幕」(CC) 后再试。" };
    }
  }
  renderRecord();
}

async function summarizeMeeting(meetingId) {
  state.progress = { meetingId, fraction: 0, text: "准备生成纪要…" };
  renderActive();
  const res = await send({ type: "summarize", meetingId });
  state.progress = null;
  if (!res.ok) toast(res.error || "生成失败", "error");
  renderActive();
}

function regenerate(meeting) {
  if (!confirm("重新生成会覆盖当前纪要，继续？")) return;
  summarizeMeeting(meeting.id);
}

function beginEditTitle(meeting) {
  state.editingTitle = true;
  state.titleTarget = meeting.id;
  renderActive();
}

async function saveTitle(meeting, value) {
  if (!state.editingTitle || state.titleTarget !== meeting.id) return;
  state.editingTitle = false;
  state.titleTarget = null;
  const title = String(value || "").trim();
  if (title && title !== meeting.title) {
    await send({ type: "save-meeting", meeting: { id: meeting.id, title } });
  }
  renderActive();
}

function beginEditMinutes(meeting) {
  state.editingMinutes = true;
  state.editMeetingId = meeting.id;
  state.editDraft = meeting.minutes || "";
  renderActive();
}

async function saveMinutes(meeting) {
  const draft = state.editDraft ?? "";
  state.editingMinutes = false;
  state.editMeetingId = null;
  state.editDraft = null;
  const res = await send({ type: "save-meeting", meeting: { id: meeting.id, minutes: draft } });
  if (!res.ok) toast(res.error || "保存失败", "error");
  else toast("已保存");
  renderActive();
}

async function deleteMeeting(meeting) {
  if (!confirm(`删除「${meeting.title || "Teams 会议"}」？此操作不可恢复。`)) return;
  if (state.editingMinutes && state.editMeetingId === meeting.id) {
    state.editingMinutes = false;
    state.editMeetingId = null;
    state.editDraft = null;
  }
  const res = await send({ type: "delete-meeting", id: meeting.id });
  if (!res.ok) {
    toast(res.error || "删除失败", "error");
    return;
  }
  if (state.detailId === meeting.id) state.detailId = null;
  toast("已删除");
  renderActive();
}

function downloadMeeting(meeting, kind) {
  const content =
    kind === "transcript"
      ? meeting.transcriptText ||
        formatTranscriptEntries(meeting.entries || [], { origin: meeting.startedAt })
      : meeting.minutes || "";
  const base =
    `${meeting.date || ""} ${meeting.title || "Teams会议"}`.replace(/[\\/:*?"<>|]/g, "_").trim() || "meeting";
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${base}${kind === "transcript" ? "-转写" : ""}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- 历史页 ----------

function buildHistoryTab() {
  state.historyBuilt = true;
  const input = $("#history-search");
  input.addEventListener("input", () => {
    state.search = input.value.trim();
    renderHistoryList();
  });
}

function renderHistoryList() {
  const listEl = $("#history-list");
  const detailEl = $("#history-detail");
  const head = document.querySelector(".history-head");
  if (!listEl || !detailEl || !head) return;

  if (state.detailId) {
    const meeting = state.meetings.find((m) => m.id === state.detailId);
    if (meeting) {
      head.classList.add("hidden");
      listEl.classList.add("hidden");
      detailEl.classList.remove("hidden");
      detailEl.replaceChildren(renderMeetingView(meeting, { context: "history" }));
      return;
    }
    state.detailId = null;
  }
  head.classList.remove("hidden");
  detailEl.classList.add("hidden");
  listEl.classList.remove("hidden");

  const q = state.search.toLowerCase();
  const items = state.meetings.filter(
    (m) =>
      !q ||
      [m.title || "", m.minutes || "", m.transcriptText || ""].some((s) => s.toLowerCase().includes(q))
  );
  if (!items.length) {
    listEl.replaceChildren(
      h(
        "div",
        { class: "empty" },
        state.meetings.length ? "没有匹配的会议。" : "还没有会议记录。去「录制」开始第一场会议吧。"
      )
    );
    return;
  }
  listEl.replaceChildren(...items.map(renderHistoryCard));
}

function renderHistoryCard(meeting) {
  return h(
    "button",
    { class: "history-card", onclick: () => openDetail(meeting.id) },
    h(
      "div",
      { class: "hc-top" },
      h("span", { class: "hc-title" }, meeting.title || "Teams 会议"),
      h("span", { class: `badge${meeting.minutes ? " ok" : ""}` }, meeting.minutes ? "已生成纪要" : "仅转写")
    ),
    h(
      "div",
      { class: "hc-meta muted small" },
      `${meeting.dateTime || meeting.date || ""} · ${humanDuration(meeting.durationS || 0, "zh")} · ${
        (meeting.entries || []).length
      } 条字幕`
    )
  );
}

function openDetail(id) {
  state.detailId = id;
  state.detailSub = "minutes";
  state.editingMinutes = false;
  state.editingTitle = false;
  state.editDraft = null;
  renderHistoryList();
}

function closeDetail() {
  state.detailId = null;
  state.editingMinutes = false;
  state.editingTitle = false;
  state.editDraft = null;
  renderHistoryList();
}

// ---------- 设置页 ----------

function field(label, control) {
  return h("label", { class: "field" }, h("span", { class: "field-label" }, label), control);
}

function buildSettingsTab() {
  state.settingsBuilt = true;
  const root = $("#tab-settings");

  const providerSelect = h(
    "select",
    { id: "set-provider" },
    Object.entries(PROVIDER_PRESETS).map(([key, preset]) =>
      h("option", { value: key }, preset.label)
    )
  );
  providerSelect.addEventListener("change", () => {
    const preset = PROVIDER_PRESETS[providerSelect.value] || {};
    const modelInput = $("#set-model");
    const urlInput = $("#set-baseurl");
    if (preset.model) modelInput.value = preset.model;
    if (preset.baseUrl !== undefined) urlInput.value = preset.baseUrl;
    updateSettingsVisibility();
  });

  const modelInput = h("input", { id: "set-model", type: "text", placeholder: "模型名称，如 deepseek-chat" });
  const urlInput = h("input", { id: "set-baseurl", type: "text", placeholder: "https://api.example.com/v1" });
  const keyInput = h("input", { id: "set-apikey", type: "password", placeholder: "sk-…", autocomplete: "off" });
  const langSelect = h(
    "select",
    { id: "set-language" },
    h("option", { value: "zh" }, "中文"),
    h("option", { value: "en" }, "English")
  );
  const selectorsArea = h("textarea", {
    id: "set-selectors",
    rows: 3,
    placeholder: '{"item": "…", "text": "…"}',
    spellcheck: "false",
  });

  root.replaceChildren(
    h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "card form" },
        h("div", { class: "card-title" }, "大模型设置"),
        field("服务商", providerSelect),
        field("模型", modelInput),
        field("接口地址（Base URL）", h("div", { id: "set-baseurl-row" }, urlInput)),
        field("API Key", h("div", { id: "set-apikey-row" }, keyInput)),
        field("纪要语言", langSelect),
        h(
          "div",
          { class: "row gap" },
          h("button", { class: "btn primary", onclick: saveSettingsForm }, "保存"),
          h("button", { class: "btn", onclick: testLLM }, "测试连接")
        ),
        h("div", { id: "set-test-result", class: "muted small" }),
        h("p", { class: "hint" }, "API Key 仅保存在本机浏览器存储中（chrome.storage.local）。")
      ),
      h(
        "div",
        { class: "card form" },
        h("div", { class: "card-title" }, "高级：字幕选择器（可选）"),
        h(
          "p",
          { class: "muted small" },
          "默认选择器适用于当前 Teams 网页版。若 Teams 改版导致抓不到字幕，可在此覆盖（JSON，只需填要改的键：item / author / text / wrapper）。"
        ),
        selectorsArea
      ),
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-title" }, "说明"),
        h(
          "ul",
          { class: "tips" },
          h("li", {}, "转录与纪要全部保存在本机浏览器，不会上传到其他服务器（仅生成纪要时会请求你配置的大模型接口）。"),
          h("li", {}, "需使用 Teams 网页版，并在会议中开启「实时字幕」(CC)。"),
          h("li", {}, "转录时保持 Teams 标签页在前台，后台标签会被浏览器节流。")
        )
      )
    )
  );
}

function updateSettingsVisibility() {
  const provider = $("#set-provider")?.value;
  if (!provider) return;
  const urlRow = $("#set-baseurl-row");
  const keyRow = $("#set-apikey-row");
  if (urlRow) urlRow.classList.toggle("hidden", provider === "anthropic" || provider === "mock");
  if (keyRow) keyRow.classList.toggle("hidden", provider === "mock");
  const keyInput = $("#set-apikey");
  if (keyInput) keyInput.placeholder = provider === "ollama" ? "Ollama 本机无需填写" : "sk-…";
}

function syncSettingsForm() {
  const s = state.settings;
  const provider = PROVIDER_PRESETS[s.provider] ? s.provider : "deepseek";
  $("#set-provider").value = provider;
  $("#set-model").value = s.model || "";
  $("#set-baseurl").value = s.baseUrl || "";
  $("#set-apikey").value = s.apiKey || "";
  $("#set-language").value = s.language === "en" ? "en" : "zh";
  $("#set-selectors").value = s.selectors || "";
  $("#set-test-result").textContent = "";
  updateSettingsVisibility();
}

async function ensureHostPermission(baseUrl) {
  try {
    const url = new URL(baseUrl);
    const origin = `${url.protocol}//${url.host}/*`;
    if (await chrome.permissions.contains({ origins: [origin] })) return true;
    return await chrome.permissions.request({ origins: [origin] });
  } catch {
    return true;
  }
}

async function saveSettingsForm() {
  const provider = $("#set-provider").value;
  const selectors = $("#set-selectors").value.trim();
  if (selectors) {
    try {
      const parsed = JSON.parse(selectors);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not object");
    } catch {
      toast('字幕选择器需为 JSON 对象，如 {"item": "..."}', "error");
      return;
    }
  }
  const settings = {
    ...state.settings,
    provider,
    model: $("#set-model").value.trim(),
    baseUrl: provider === "anthropic" || provider === "mock" ? "" : $("#set-baseurl").value.trim(),
    apiKey: $("#set-apikey").value.trim(),
    language: $("#set-language").value,
    selectors,
  };
  await chrome.storage.local.set({ [K.settings]: settings });
  if (provider !== "mock" && settings.baseUrl) {
    const granted = await ensureHostPermission(settings.baseUrl);
    if (!granted) toast("未授权访问该接口地址，自定义接口可能无法调用", "error");
  }
  toast("设置已保存");
}

async function testLLM() {
  const out = $("#set-test-result");
  const provider = $("#set-provider").value;
  if (provider === "mock") {
    out.textContent = "演示模式无需连接测试。";
    return;
  }
  const settings = {
    provider,
    model: $("#set-model").value.trim(),
    baseUrl: $("#set-baseurl").value.trim(),
    apiKey: $("#set-apikey").value.trim(),
  };
  out.textContent = "正在测试…";
  const res = await send({ type: "test-llm", settings });
  out.textContent = res.ok
    ? `连接成功：${(res.reply || "OK").slice(0, 60)}`
    : `连接失败：${res.error || "未知错误"}`;
}

// ---------- 初始化 ----------

async function init() {
  await loadFromStorage();
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  chrome.storage.onChanged.addListener(onStorageChanged);
  chrome.runtime.onMessage.addListener(onRuntimeMessage);
  renderActive();
}

init();
