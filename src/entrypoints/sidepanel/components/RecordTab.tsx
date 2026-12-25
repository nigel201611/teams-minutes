import { useEffect, useRef, useState } from "react";
import { formatClock } from "../../../lib/transcript";
import type { Diag, LiveSession, Meeting, Settings } from "../../../lib/types";
import type { AppActions, ProgressState } from "../App";
import { sendMessage } from "../api";
import { Button, cardClass, cx, stackClass } from "../ui";
import MeetingView from "./MeetingView";
import TranscriptLine from "./TranscriptLine";

interface Props {
  live: LiveSession | null;
  meetings: Meeting[];
  settings: Settings;
  diag: Diag | null;
  progress: ProgressState | null;
  actions: AppActions;
}

interface CheckResult {
  ok: boolean;
  text: string;
}

export default function RecordTab({ live, meetings, settings, diag, progress, actions }: Props) {
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);

  const checkCaptions = async () => {
    setCheckResult({ ok: true, text: "正在检查…" });
    const res = await sendMessage<{ diag?: Diag }>({ type: "check-captions" });
    if (!res.ok) {
      setCheckResult({ ok: false, text: res.error || "检查失败" });
      return;
    }
    const d = res.diag || ({} as Diag);
    if (d.captionsPresent && ((d.textElCount || 0) > 0 || (d.itemCount || 0) > 0)) {
      setCheckResult({
        ok: true,
        text: `已检测到实时字幕：当前屏幕上 ${d.textElCount} 条字幕文本（会议：${d.title || "未知"}）。`,
      });
    } else if (d.captionsPresent) {
      setCheckResult({ ok: true, text: "已检测到字幕面板，但还没有字幕内容——等待有人说话即可。" });
    } else {
      setCheckResult({ ok: false, text: "未检测到实时字幕。请在 Teams 会议中开启「实时字幕」(CC) 后再试。" });
    }
  };

  const start = async () => {
    setCheckResult(null);
    await actions.startCapture();
  };

  if (live?.capturing) {
    return <CapturingView live={live} diag={diag} actions={actions} />;
  }

  if (live?.meetingId) {
    const meeting = meetings.find((m) => m.id === live.meetingId);
    if (meeting) {
      return (
        <MeetingView
          key={meeting.id}
          meeting={meeting}
          context="record"
          settings={settings}
          progress={progress}
          actions={actions}
        />
      );
    }
  }

  if (live && !live.capturing) {
    return (
      <div className={stackClass}>
        <div className={cardClass}>
          <div className="mb-1.5 font-semibold">没有捕获到字幕</div>
          <p className="m-0 mb-2 text-slate-500">请确认会议中已开启「实时字幕」(CC)，且 Teams 标签页在前台。</p>
          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={start}>
              重新开始
            </Button>
            <Button variant="ghost" onClick={() => actions.clearLive()}>
              关闭
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={stackClass}>
      <div className={cardClass}>
        <div className="mb-1.5 font-semibold">开始转录</div>
        <ol className="steps mb-2 list-decimal pl-[18px]">
          <li className="my-0.5">在 Teams 网页版会议中打开「实时字幕」(CC)</li>
          <li className="my-0.5">点击「开始转录」，字幕会实时出现在这里</li>
        </ol>
        <Button variant="primary" block onClick={start}>
          开始转录
        </Button>
        <Button variant="ghost" subtle block onClick={checkCaptions}>
          检查字幕是否可用
        </Button>
        {checkResult && (
          <div
            className={cx(
              "notice mt-2 rounded-lg px-2.5 py-2 text-xs",
              checkResult.ok ? "ok bg-emerald-50 text-emerald-700" : "warn bg-amber-50 text-amber-700"
            )}
          >
            {checkResult.text}
          </div>
        )}
        <p className="mt-2 text-xs text-slate-500">转录时保持 Teams 标签页在前台。</p>
      </div>
    </div>
  );
}

function isCaptionsDetected(live: LiveSession, diag: Diag | null): boolean {
  if ((live.entries || []).length) return true;
  const d = live.diag || diag;
  return !!d?.captionsPresent;
}

function CapturingView({ live, diag, actions }: { live: LiveSession; diag: Diag | null; actions: AppActions }) {
  const entries = live.entries || [];
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const listRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  useEffect(() => {
    const box = listRef.current;
    if (box && followRef.current) box.scrollTop = box.scrollHeight;
  }, [entries]);

  const elapsed = formatClock((now - live.startedAt) / 1000);
  const detected = isCaptionsDetected(live, diag);

  return (
    <div className={stackClass}>
      <div className={cx(cardClass, "flex flex-col gap-1")}>
        <div className="flex items-center gap-2">
          <span className="dot recording inline-block h-2 w-2 animate-pulse rounded-full bg-red-600" />
          <strong>正在转录</strong>
          <span id="elapsed" className="elapsed font-semibold tabular-nums">
            {elapsed}
          </span>
          <span id="live-count" className="text-xs text-slate-500">
            {entries.length} 条字幕
          </span>
          <Button variant="danger" sm className="ml-auto" onClick={() => actions.stopCapture()}>
            停止转录
          </Button>
        </div>
        <div className="text-xs text-slate-500">会议：{live.title || "Teams 会议"}</div>
      </div>
      <div
        id="live-notice"
        className={cx(
          "notice warn rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-700",
          detected && "hidden"
        )}
      >
        还没检测到字幕：请在会议中开启「实时字幕」(CC)。
      </div>
      <div
        id="live-transcript"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          followRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 28;
        }}
        className="transcript live-transcript max-h-[60vh] min-h-[200px] flex-1 overflow-y-auto rounded-[10px] border border-slate-200 bg-white px-2.5 py-2 text-[12.5px]"
      >
        {entries.length ? (
          entries.map((entry, i) => <TranscriptLine key={i} entry={entry} origin={live.startedAt} />)
        ) : (
          <div className="py-3 text-center text-slate-500">等待字幕…</div>
        )}
      </div>
    </div>
  );
}
