"use client";

import { useEffect, useRef, useState } from "react";
import { API_BASE, type JobState } from "@/lib/api";

interface Props {
  jobId: string;
  onDone?: () => void;
}

export default function JobProgress({ jobId, onDone }: Props) {
  const [job, setJob] = useState<JobState | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const onDoneRef = useRef(onDone);
  const notifiedRef = useRef(false);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    notifiedRef.current = false;
    setJob(null);
    setConnectionError(null);

    const notifyDone = () => {
      if (!notifiedRef.current) {
        notifiedRef.current = true;
        onDoneRef.current?.();
      }
    };

    const source = new EventSource(`${API_BASE}/api/jobs/${jobId}/events`);
    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as Partial<JobState> & {
          error?: string;
        };
        if (data.error && !data.stage) {
          setJob({
            id: jobId,
            meeting_id: null,
            stage: "失败",
            progress: 0,
            message: "",
            done: true,
            error: data.error,
          });
          source.close();
          notifyDone();
          return;
        }
        const state = data as JobState;
        setJob(state);
        if (state.done) {
          source.close();
          notifyDone();
        }
      } catch {
        /* ignore malformed frames */
      }
    };
    source.onerror = () => {
      setConnectionError("进度连接中断（本地服务是否仍在运行？）");
      source.close();
    };
    return () => source.close();
  }, [jobId]);

  if (!job) {
    return (
      <div className="job">
        <div className="note" style={{ margin: 0 }}>
          {connectionError ?? "正在连接任务…"}
        </div>
      </div>
    );
  }

  const percent = Math.round((job.progress ?? 0) * 100);
  return (
    <div className="job">
      <div className="job-head">
        <span className="job-stage">
          {job.stage}
          {job.message ? ` · ${job.message}` : ""}
        </span>
        <span className="job-percent">{percent}%</span>
      </div>
      <div className="bar">
        <div
          className="bar-fill"
          style={{ width: `${Math.max(percent, 2)}%` }}
        />
      </div>
      {job.error ? <div className="banner error">{job.error}</div> : null}
      {job.done && !job.error ? (
        <div className="banner success">处理完成，纪要已写入会议目录。</div>
      ) : null}
      {connectionError && !job.done ? (
        <div className="banner error">{connectionError}</div>
      ) : null}
    </div>
  );
}
