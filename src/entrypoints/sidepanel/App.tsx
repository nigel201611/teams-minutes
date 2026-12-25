import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_SETTINGS, STORAGE_KEYS } from "../../lib/constants";
import type { Diag, LiveSession, Meeting, Settings } from "../../lib/types";
import { sendMessage } from "./api";
import HistoryTab from "./components/HistoryTab";
import RecordTab from "./components/RecordTab";
import SettingsTab from "./components/SettingsTab";
import { cx } from "./ui";

const K = STORAGE_KEYS;

export type TabKey = "record" | "history" | "settings";

export interface ProgressState {
  meetingId: string;
  fraction: number;
  text: string;
}

export interface ToastState {
  text: string;
  kind: "info" | "error";
}

export interface AppActions {
  startCapture: () => Promise<void>;
  stopCapture: () => Promise<void>;
  clearLive: () => Promise<void>;
  summarizeMeeting: (meetingId: string) => Promise<void>;
  saveMeeting: (patch: Partial<Meeting> & { id: string }) => Promise<boolean>;
  deleteMeeting: (meeting: Meeting) => Promise<boolean>;
  toast: (text: string, kind?: "info" | "error") => void;
}

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "record", label: "录制" },
  { key: "history", label: "历史" },
  { key: "settings", label: "设置" },
];

export default function App() {
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS });
  const [live, setLive] = useState<LiveSession | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [diag, setDiag] = useState<Diag | null>(null);
  const [tab, setTab] = useState<TabKey>("record");
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const showToast = useCallback((text: string, kind: "info" | "error" = "info") => {
    setToast({ text, kind });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    chrome.storage.local.get([K.settings, K.live, K.meetings, K.diag]).then((data) => {
      setSettings({ ...DEFAULT_SETTINGS, ...(data[K.settings] || {}) });
      setLive((data[K.live] as LiveSession) || null);
      setMeetings((data[K.meetings] as Meeting[]) || []);
      setDiag((data[K.diag] as Diag) || null);
    });
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local") return;
      if (changes[K.settings]) setSettings({ ...DEFAULT_SETTINGS, ...(changes[K.settings].newValue || {}) });
      if (changes[K.live]) setLive((changes[K.live].newValue as LiveSession) || null);
      if (changes[K.meetings]) setMeetings((changes[K.meetings].newValue as Meeting[]) || []);
      if (changes[K.diag]) setDiag((changes[K.diag].newValue as Diag) || null);
    };
    chrome.storage.onChanged.addListener(onChanged);
    const onMessage = (msg: any) => {
      if (msg?.type !== "tm-progress") return;
      setProgress((prev) =>
        prev && prev.meetingId === msg.meetingId
          ? { meetingId: msg.meetingId, fraction: msg.fraction, text: msg.text }
          : prev
      );
    };
    chrome.runtime.onMessage.addListener(onMessage);
    return () => {
      chrome.storage.onChanged.removeListener(onChanged);
      chrome.runtime.onMessage.removeListener(onMessage);
      window.clearTimeout(toastTimer.current);
    };
  }, []);

  const actions: AppActions = {
    toast: showToast,
    startCapture: async () => {
      const res = await sendMessage({ type: "start-capture" });
      if (!res.ok) showToast(res.error || "无法开始转录", "error");
    },
    stopCapture: async () => {
      const res = await sendMessage({ type: "stop-capture" });
      if (!res.ok) showToast(res.error || "停止失败", "error");
    },
    clearLive: async () => {
      await sendMessage({ type: "clear-live" });
    },
    summarizeMeeting: async (meetingId: string) => {
      setProgress({ meetingId, fraction: 0, text: "准备生成纪要…" });
      const res = await sendMessage({ type: "summarize", meetingId });
      setProgress(null);
      if (!res.ok) showToast(res.error || "生成失败", "error");
    },
    saveMeeting: async (patch) => {
      const res = await sendMessage({ type: "save-meeting", meeting: patch });
      if (!res.ok) {
        showToast(res.error || "保存失败", "error");
        return false;
      }
      return true;
    },
    deleteMeeting: async (meeting) => {
      if (!confirm(`删除「${meeting.title || "Teams 会议"}」？此操作不可恢复。`)) return false;
      const res = await sendMessage({ type: "delete-meeting", id: meeting.id });
      if (!res.ok) {
        showToast(res.error || "删除失败", "error");
        return false;
      }
      showToast("已删除");
      return true;
    },
  };

  return (
    <div className="flex h-full flex-col text-[13px] leading-relaxed text-slate-900">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5">
        <div className="flex items-center gap-2 text-[15px] font-semibold">
          <img
            src="/icons/icon32.png"
            alt=""
            width={26}
            height={26}
            className="rounded-[7px] shadow-[0_1px_3px_rgba(58,47,181,0.35)]"
          />
          <span>Teams 纪要</span>
        </div>
        <nav className="flex gap-0.5 rounded-lg bg-slate-100 p-0.5">
          {TABS.map((t) => (
            <button
              key={t.key}
              data-tab={t.key}
              onClick={() => setTab(t.key)}
              className={cx(
                "tab-btn cursor-pointer rounded-md px-2.5 py-1 text-xs text-slate-500 hover:text-slate-700",
                tab === t.key && "active bg-white font-semibold text-slate-900 shadow-sm"
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <section
          id="tab-record"
          className={cx("tab-panel min-h-0 flex-1 overflow-y-auto p-3", tab !== "record" && "hidden")}
        >
          <RecordTab
            live={live}
            meetings={meetings}
            settings={settings}
            diag={diag}
            progress={progress}
            actions={actions}
          />
        </section>
        <section
          id="tab-history"
          className={cx("tab-panel min-h-0 flex-1 overflow-y-auto p-3", tab !== "history" && "hidden")}
        >
          <HistoryTab meetings={meetings} settings={settings} progress={progress} actions={actions} />
        </section>
        <section
          id="tab-settings"
          className={cx("tab-panel min-h-0 flex-1 overflow-y-auto p-3", tab !== "settings" && "hidden")}
        >
          <SettingsTab settings={settings} actions={actions} />
        </section>
      </main>

      {toast && (
        <div
          id="toast"
          className={cx(
            "fixed bottom-[18px] left-1/2 z-[100] max-w-[90%] -translate-x-1/2 rounded-lg px-3.5 py-2 text-xs text-white shadow-lg",
            toast.kind === "error" ? "bg-red-600" : "bg-slate-900"
          )}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
