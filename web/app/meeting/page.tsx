"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  deleteMeeting,
  formatDate,
  formatDuration,
  getMeeting,
  saveMinutes,
  STATUS_LABELS,
  type MeetingDetail,
} from "@/lib/api";

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function emptyMinutesText(status: string): string {
  if (status === "processing") {
    return "纪要生成中，请稍后刷新页面查看。";
  }
  if (status === "error") {
    return "处理失败，未能生成纪要。";
  }
  if (status === "transcribed") {
    return "该会议仅完成转写，未生成纪要。可在「完整转写」中查看内容。";
  }
  return "暂无纪要内容。";
}

function MeetingDetailView() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const meetingId = searchParams.get("id") ?? "";

  const [detail, setDetail] = useState<MeetingDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"minutes" | "transcript">("minutes");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!meetingId) {
      setError("缺少会议 ID。");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getMeeting(meetingId)
      .then((data) => {
        if (cancelled) {
          return;
        }
        setDetail(data);
        setDraft(data.minutes);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [meetingId]);

  async function handleSave() {
    if (!detail) {
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await saveMinutes(detail.meta.id, draft);
      setDetail({ ...detail, minutes: draft });
      setEditing(false);
      setNotice("纪要已保存。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!detail) {
      return;
    }
    if (!window.confirm(`确定删除「${detail.meta.title}」？此操作不可恢复。`)) {
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await deleteMeeting(detail.meta.id);
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  }

  if (loading) {
    return <div className="page loading">加载中…</div>;
  }

  if (!detail) {
    return (
      <div className="page">
        <Link href="/" className="back-link">
          ← 返回会议列表
        </Link>
        <div className="banner error">{error ?? "会议不存在。"}</div>
      </div>
    );
  }

  const meta = detail.meta;
  const statusLabel = STATUS_LABELS[meta.status] ?? meta.status;
  const activeContent = tab === "minutes" ? detail.minutes : detail.transcript;

  return (
    <div className="page">
      <Link href="/" className="back-link">
        ← 返回会议列表
      </Link>

      <div className="detail-head">
        <div>
          <h1 className="detail-title">{meta.title}</h1>
          <div className="meeting-meta">
            <span>{formatDate(meta.created_at)}</span>
            <span>{formatDuration(meta.duration_s)}</span>
            <span>
              {meta.provider}/{meta.model || "default"}
            </span>
            <span>{meta.transcript_chars || 0} 字</span>
            {meta.speakers && meta.speakers.length > 0 ? (
              <span>参会人：{meta.speakers.join("、")}</span>
            ) : null}
            <span className={`pill ${meta.status}`}>{statusLabel}</span>
          </div>
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn secondary"
            disabled={!activeContent}
            onClick={() =>
              downloadMarkdown(
                tab === "minutes" ? `${meta.id}-minutes.md` : `${meta.id}-transcript.md`,
                activeContent,
              )
            }
          >
            下载 Markdown
          </button>
          {!editing ? (
            <button
              type="button"
              className="btn secondary"
              onClick={() => {
                setDraft(detail.minutes);
                setEditing(true);
                setNotice(null);
              }}
            >
              编辑纪要
            </button>
          ) : null}
          <button
            type="button"
            className="btn ghost danger-text"
            onClick={() => void handleDelete()}
            disabled={deleting}
          >
            {deleting ? "删除中…" : "删除会议"}
          </button>
        </div>
      </div>

      {meta.status === "error" && meta.error ? (
        <div className="banner error">{meta.error}</div>
      ) : null}
      {notice ? <div className="banner success">{notice}</div> : null}
      {error ? <div className="banner error">{error}</div> : null}

      <div className="tabs">
        <button
          type="button"
          className={`tab${tab === "minutes" ? " active" : ""}`}
          onClick={() => setTab("minutes")}
        >
          会议纪要
        </button>
        <button
          type="button"
          className={`tab${tab === "transcript" ? " active" : ""}`}
          onClick={() => setTab("transcript")}
        >
          完整转写
        </button>
      </div>

      {tab === "minutes" ? (
        editing ? (
          <>
            <textarea
              className="input editor"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="btn-row" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn"
                onClick={() => void handleSave()}
                disabled={saving}
              >
                {saving ? "保存中…" : "保存"}
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  setEditing(false);
                  setDraft(detail.minutes);
                }}
                disabled={saving}
              >
                取消
              </button>
            </div>
          </>
        ) : detail.minutes ? (
          <article className="prose">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{detail.minutes}</ReactMarkdown>
          </article>
        ) : (
          <div className="empty">{emptyMinutesText(meta.status)}</div>
        )
      ) : detail.transcript ? (
        <pre className="transcript-pre">{detail.transcript}</pre>
      ) : (
        <div className="empty">暂无转写内容。</div>
      )}
    </div>
  );
}

export default function MeetingPage() {
  return (
    <Suspense fallback={<div className="page loading">加载中…</div>}>
      <MeetingDetailView />
    </Suspense>
  );
}
