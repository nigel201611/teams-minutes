import { useEffect, useState } from "react";
import { humanDuration } from "../../../lib/transcript";
import type { Meeting, Settings } from "../../../lib/types";
import type { AppActions, ProgressState } from "../App";
import { cx, inputClass } from "../ui";
import MeetingView from "./MeetingView";

interface Props {
  meetings: Meeting[];
  settings: Settings;
  progress: ProgressState | null;
  actions: AppActions;
}

export default function HistoryTab({ meetings, settings, progress, actions }: Props) {
  const [search, setSearch] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = detailId ? meetings.find((m) => m.id === detailId) || null : null;

  useEffect(() => {
    if (detailId && !detail) setDetailId(null);
  }, [detailId, detail]);

  const q = search.trim().toLowerCase();
  const items = meetings.filter(
    (m) =>
      !q ||
      [m.title || "", m.minutes || "", m.transcriptText || ""].some((s) => s.toLowerCase().includes(q))
  );

  return (
    <>
      <div className={cx("history-head mb-2.5", detail && "hidden")}>
        <input
          id="history-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索标题 / 纪要 / 转写…"
          autoComplete="off"
          className={inputClass}
        />
      </div>

      <div id="history-list" className={cx("flex flex-col gap-2", detail && "hidden")}>
        {items.length ? (
          items.map((m) => (
            <button
              key={m.id}
              className="history-card flex cursor-pointer flex-col gap-0.5 rounded-[10px] border border-slate-200 bg-white px-3 py-2.5 text-left hover:border-indigo-600"
              onClick={() => setDetailId(m.id)}
            >
              <div className="hc-top flex items-center justify-between gap-2">
                <span className="hc-title font-semibold break-words">{m.title || "Teams 会议"}</span>
                <span
                  className={cx(
                    "badge shrink-0 rounded-full px-1.5 py-px text-[11px]",
                    m.minutes ? "ok bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                  )}
                >
                  {m.minutes ? "已生成纪要" : "仅转写"}
                </span>
              </div>
              <div className="hc-meta text-xs text-slate-500">
                {m.dateTime || m.date} · {humanDuration(m.durationS || 0, "zh")} · {m.entries.length} 条字幕
              </div>
            </button>
          ))
        ) : (
          <div className="empty py-6 text-center text-slate-500">
            {meetings.length ? "没有匹配的会议。" : "还没有会议记录"}
          </div>
        )}
      </div>

      <div id="history-detail" className={cx(!detail && "hidden")}>
        {detail && (
          <MeetingView
            key={detail.id}
            meeting={detail}
            context="history"
            settings={settings}
            progress={progress}
            actions={actions}
            onBack={() => setDetailId(null)}
          />
        )}
      </div>
    </>
  );
}
