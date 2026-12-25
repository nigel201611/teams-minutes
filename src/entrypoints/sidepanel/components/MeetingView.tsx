import { useState } from "react";
import { renderMarkdown } from "../../../lib/markdown";
import { formatTranscriptEntries, humanDuration } from "../../../lib/transcript";
import type { Meeting, Settings } from "../../../lib/types";
import type { AppActions, ProgressState } from "../App";
import { copyText, downloadMeeting } from "../helpers";
import { Button, cardClass, cx, inputClass, stackClass } from "../ui";
import TranscriptLine from "./TranscriptLine";

interface Props {
  meeting: Meeting;
  context: "record" | "history";
  settings: Settings;
  progress: ProgressState | null;
  actions: AppActions;
  onBack?: () => void;
}

function providerSummary(settings: Settings): string {
  if ((settings.provider || "deepseek") === "mock") return "演示模式";
  return `${settings.provider}/${settings.model || "?"}`;
}

function ProgressBlock({ progress }: { progress: ProgressState }) {
  const pct = Math.max(0, Math.min(100, Math.round((progress.fraction || 0) * 100)));
  return (
    <div className="flex flex-col gap-1">
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full rounded-full bg-indigo-600 transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="text-xs text-slate-500">{progress.text || "生成中…"}</div>
    </div>
  );
}

export default function MeetingView({ meeting, context, settings, progress, actions, onBack }: Props) {
  const [sub, setSub] = useState<"minutes" | "transcript">("minutes");
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(meeting.title || "");
  const [editingMinutes, setEditingMinutes] = useState(false);
  const [draft, setDraft] = useState("");
  const busy = progress?.meetingId === meeting.id;

  const commitTitle = async () => {
    setEditingTitle(false);
    const title = titleDraft.trim();
    if (title && title !== meeting.title) await actions.saveMeeting({ id: meeting.id, title });
  };

  const saveMinutes = async () => {
    const ok = await actions.saveMeeting({ id: meeting.id, minutes: draft });
    if (ok) {
      setEditingMinutes(false);
      actions.toast("已保存");
    }
  };

  const regenerate = () => {
    if (!confirm("重新生成会覆盖当前纪要，继续？")) return;
    actions.summarizeMeeting(meeting.id);
  };

  const onCopy = async (text: string) => {
    const ok = await copyText(text);
    actions.toast(ok ? "已复制" : "复制失败", ok ? "info" : "error");
  };

  return (
    <div className={cx(stackClass, "meeting-view")}>
      <div className="meeting-head flex flex-wrap items-center gap-1.5">
        {context === "history" && (
          <Button variant="ghost" sm onClick={onBack}>
            ← 返回
          </Button>
        )}
        {editingTitle ? (
          <input
            autoFocus
            className={cx(inputClass, "min-w-0 flex-1 font-semibold")}
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                (e.target as HTMLInputElement).blur();
              } else if (e.key === "Escape") {
                setEditingTitle(false);
                setTitleDraft(meeting.title || "");
              }
            }}
            onBlur={commitTitle}
          />
        ) : (
          <h2 className="meeting-title m-0 min-w-0 flex-1 text-base font-semibold break-words">
            {meeting.title || "Teams 会议"}
          </h2>
        )}
        <Button
          variant="ghost"
          sm
          onClick={() => {
            setTitleDraft(meeting.title || "");
            setEditingTitle(true);
          }}
        >
          重命名
        </Button>
      </div>

      <div className="meta-line text-xs leading-normal text-slate-500">
        {meeting.dateTime || meeting.date} ｜ 时长 {humanDuration(meeting.durationS || 0, "zh")} ｜{" "}
        {meeting.entries.length} 条字幕 ｜ 参会人：{meeting.speakers.slice(0, 6).join("、") || "未知"}
      </div>

      <div className="subtabs flex gap-1 border-b border-slate-200">
        <button
          className={cx(
            "subtab -mb-px cursor-pointer border-b-2 border-transparent bg-transparent px-2.5 py-1.5 text-[13px] text-slate-500",
            sub === "minutes" && "active border-indigo-600 font-semibold text-indigo-600"
          )}
          onClick={() => setSub("minutes")}
        >
          纪要
        </button>
        <button
          className={cx(
            "subtab -mb-px cursor-pointer border-b-2 border-transparent bg-transparent px-2.5 py-1.5 text-[13px] text-slate-500",
            sub === "transcript" && "active border-indigo-600 font-semibold text-indigo-600"
          )}
          onClick={() => setSub("transcript")}
        >
          转写（{meeting.entries.length}）
        </button>
      </div>

      {sub === "minutes" ? (
        <div className={stackClass}>
          {editingMinutes ? (
            <>
              <textarea
                className="minutes-editor w-full resize-y rounded-lg border border-slate-200 px-2 py-2 font-mono text-[12.5px] leading-normal focus:border-indigo-600 focus:outline-none"
                rows={18}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <div className="flex items-center gap-2">
                <Button variant="primary" sm onClick={saveMinutes}>
                  保存
                </Button>
                <Button variant="ghost" sm onClick={() => setEditingMinutes(false)}>
                  取消
                </Button>
              </div>
            </>
          ) : (
            <>
              {busy && progress && <ProgressBlock progress={progress} />}
              {meeting.error && !meeting.minutes && (
                <div className="notice error rounded-lg bg-red-50 px-2.5 py-2 text-xs text-red-700">
                  上次生成失败：{meeting.error}
                </div>
              )}
              {meeting.minutes ? (
                <>
                  <div className="toolbar flex flex-wrap gap-1.5">
                    <Button sm onClick={() => onCopy(meeting.minutes || "")}>
                      复制
                    </Button>
                    <Button sm onClick={() => downloadMeeting(meeting, "minutes")}>
                      下载 .md
                    </Button>
                    <Button
                      sm
                      onClick={() => {
                        setDraft(meeting.minutes || "");
                        setEditingMinutes(true);
                      }}
                    >
                      编辑
                    </Button>
                    <Button sm disabled={busy} onClick={regenerate}>
                      重新生成
                    </Button>
                    <Button variant="danger" sm onClick={() => actions.deleteMeeting(meeting)}>
                      删除
                    </Button>
                  </div>
                  <article
                    className="minutes markdown-body rounded-[10px] border border-slate-200 bg-white px-3.5 py-3 break-words"
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(meeting.minutes) }}
                  />
                </>
              ) : (
                <div className={cardClass}>
                  <div className="mb-1.5 font-semibold">生成纪要</div>
                  <p className="m-0 text-xs text-slate-500">
                    {meeting.entries.length} 条字幕 · {providerSummary(settings)}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <Button variant="primary" disabled={busy} onClick={() => actions.summarizeMeeting(meeting.id)}>
                      {busy ? "生成中…" : meeting.error ? "重试生成" : "生成纪要"}
                    </Button>
                    <Button variant="ghost" sm onClick={() => actions.deleteMeeting(meeting)}>
                      丢弃本场
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className={stackClass}>
          <div className="toolbar flex flex-wrap gap-1.5">
            <Button
              sm
              onClick={() =>
                onCopy(
                  meeting.transcriptText ||
                    formatTranscriptEntries(meeting.entries || [], { origin: meeting.startedAt })
                )
              }
            >
              复制转写
            </Button>
            <Button sm onClick={() => downloadMeeting(meeting, "transcript")}>
              下载 .md
            </Button>
          </div>
          <div className="transcript full max-h-[55vh] overflow-y-auto rounded-[10px] border border-slate-200 bg-white px-2.5 py-2 text-[12.5px]">
            {meeting.entries.length ? (
              meeting.entries.map((entry, i) => (
                <TranscriptLine key={i} entry={entry} origin={meeting.startedAt} />
              ))
            ) : (
              <div className="py-3 text-center text-slate-500">没有转写内容</div>
            )}
          </div>
        </div>
      )}

      {context === "record" && (
        <div className="flex justify-end">
          <Button variant="ghost" sm onClick={() => actions.clearLive()}>
            关闭本场
          </Button>
        </div>
      )}
    </div>
  );
}
