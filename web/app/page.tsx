"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import RecordCard from "@/components/RecordCard";
import UploadCard from "@/components/UploadCard";
import {
  formatDate,
  formatDuration,
  getHealth,
  getMeetings,
  STATUS_LABELS,
  type Health,
  type MeetingMeta,
} from "@/lib/api";

export default function HomePage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [meetings, setMeetings] = useState<MeetingMeta[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadMeetings = useCallback(async (q: string) => {
    try {
      const items = await getMeetings(q);
      setMeetings(items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const refresh = useCallback(() => {
    void loadMeetings(query);
  }, [loadMeetings, query]);

  useEffect(() => {
    getHealth()
      .then(setHealth)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMeetings(query);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, loadMeetings]);

  return (
    <>
      <section className="hero">
        <h1>Teams 会议纪要</h1>
        <p className="subtitle">本地转写 · 大模型纪要 · 行动项提取</p>
        <div className="chips">
          {health ? <span className="chip">数据目录 {health.data_dir}</span> : null}
          {health && !health.ffmpeg ? (
            <span className="chip warning">ffmpeg 未安装（音频输入需要）</span>
          ) : null}
          {health && health.asr_backends.length === 0 ? (
            <span className="chip">ASR 未安装（.vtt / .docx 输入可用）</span>
          ) : null}
          {health && health.asr_backends.length > 0 ? (
            <span className="chip">ASR：{health.asr_backends.join(" / ")}</span>
          ) : null}
        </div>
      </section>

      <div className="grid-2">
        <UploadCard onDone={refresh} />
        <RecordCard recordAvailable={health?.record_available ?? false} onDone={refresh} />
      </div>

      <section className="list-section">
        <div className="list-head">
          <h2>历史会议</h2>
          <input
            className="input search"
            placeholder="搜索标题或纪要内容…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {error ? <div className="banner error">{error}</div> : null}
        {meetings.length === 0 ? (
          <div className="empty">还没有会议记录。上传一个文件或开始录音。</div>
        ) : (
          <div className="meeting-list">
            {meetings.map((meeting) => (
              <Link
                key={meeting.id}
                className="meeting-row"
                href={`/meeting/?id=${encodeURIComponent(meeting.id)}`}
              >
                <div className="meeting-main">
                  <div className="meeting-title">{meeting.title}</div>
                  <div className="meeting-meta">
                    <span>{formatDate(meeting.created_at)}</span>
                    <span>{formatDuration(meeting.duration_s)}</span>
                    <span>
                      {meeting.provider}/{meeting.model || "default"}
                    </span>
                    <span>{meeting.transcript_chars || 0} 字</span>
                  </div>
                </div>
                <span className={`pill ${meeting.status}`}>
                  {STATUS_LABELS[meeting.status] ?? meeting.status}
                </span>
                <span className="chevron">›</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
