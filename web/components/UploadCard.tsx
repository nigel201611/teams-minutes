"use client";

import { DragEvent, useRef, useState } from "react";
import { uploadMeeting } from "@/lib/api";
import JobProgress from "./JobProgress";

const ACCEPT =
  ".mp4,.m4a,.mp3,.wav,.aac,.flac,.ogg,.webm,.mov,.mkv,.vtt,.docx,.txt,.md";

interface Props {
  onDone: () => void;
}

export default function UploadCard({ onDone }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file || uploading) {
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const result = await uploadMeeting(file, title);
      setJobId(result.job_id);
      setTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void handleFile(event.dataTransfer.files?.[0]);
  }

  return (
    <section className="card">
      <h2>上传会议文件</h2>
      <p className="note">
        支持 Teams 录制（mp4）、音频文件，或 Teams 导出的 .vtt / .docx 转写。
      </p>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={ACCEPT}
        onChange={(event) => {
          void handleFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <div
        className={`dropzone${dragging ? " drag" : ""}`}
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            inputRef.current?.click();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        {uploading ? (
          <div className="dropzone-title">上传中…</div>
        ) : (
          <>
            <div className="dropzone-title">拖拽文件到这里，或点击选择</div>
            <div className="note" style={{ margin: 0 }}>
              音频需要 ffmpeg；.vtt / .docx 无需转写依赖
            </div>
          </>
        )}
      </div>
      <div className="upload-title-row">
        <input
          className="input"
          placeholder="会议标题（可选，默认取文件名）"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          disabled={uploading}
        />
      </div>
      {error ? <div className="banner error">{error}</div> : null}
      {jobId ? <JobProgress jobId={jobId} onDone={onDone} /> : null}
    </section>
  );
}
