// 侧边栏小工具：复制、下载。

import { formatTranscriptEntries } from "../../lib/transcript";
import type { Meeting } from "../../lib/types";

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(String(text || ""));
    return true;
  } catch {
    return false;
  }
}

export function downloadMeeting(meeting: Meeting, kind: "minutes" | "transcript"): void {
  const content =
    kind === "transcript"
      ? meeting.transcriptText || formatTranscriptEntries(meeting.entries || [], { origin: meeting.startedAt })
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
