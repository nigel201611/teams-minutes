export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

export type MeetingStatus = "processing" | "done" | "error" | "transcribed";

export interface MeetingMeta {
  id: string;
  title: string;
  date: string;
  created_at: string;
  status: MeetingStatus;
  error?: string | null;
  duration_s: number;
  source_name: string;
  source_kind: string;
  provider: string;
  model: string;
  transcript_chars: number;
  speakers?: string[];
}

export interface JobState {
  id: string;
  meeting_id: string | null;
  stage: string;
  progress: number;
  message: string;
  done: boolean;
  error: string | null;
}

export interface Health {
  ok: boolean;
  version: string;
  data_dir: string;
  web_built: boolean;
  ffmpeg: boolean;
  asr_backends: string[];
  record_available: boolean;
}

export interface DeviceInfo {
  index: number;
  name: string;
  channels: number;
}

export interface DevicesResponse {
  available: boolean;
  devices: DeviceInfo[];
  error?: string;
}

export interface ProviderConfig {
  model: string;
  base_url: string;
  api_key_env: string;
  has_key: boolean;
}

export interface AppConfig {
  llm: {
    provider: string;
    model: string;
    minutes_language: string;
    timeout: number;
  };
  providers: Record<string, ProviderConfig>;
  asr: {
    backend: string;
    model: string;
    language: string;
    initial_prompt?: string;
  };
  paths: { data_dir: string };
}

export interface MeetingDetail {
  meta: MeetingMeta;
  minutes: string;
  transcript: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isForm = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const headers: Record<string, string> = isForm
    ? {}
    : { "Content-Type": "application/json" };
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try {
      const data = (await response.json()) as { detail?: unknown };
      if (typeof data.detail === "string") {
        message = data.detail;
      } else if (data.detail) {
        message = JSON.stringify(data.detail);
      }
    } catch {
      /* keep default message */
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export const getHealth = () => request<Health>("/api/health");
export const getConfig = () => request<AppConfig>("/api/config");
export const putConfig = (payload: unknown) =>
  request<AppConfig>("/api/config", { method: "PUT", body: JSON.stringify(payload) });
export const getMeetings = (q = "") =>
  request<MeetingMeta[]>(`/api/meetings${q ? `?q=${encodeURIComponent(q)}` : ""}`);
export const getMeeting = (id: string) =>
  request<MeetingDetail>(`/api/meetings/${encodeURIComponent(id)}`);
export const saveMinutes = (id: string, content: string) =>
  request<{ ok: boolean }>(`/api/meetings/${encodeURIComponent(id)}/minutes`, {
    method: "PUT",
    body: JSON.stringify({ content }),
  });
export const deleteMeeting = (id: string) =>
  request<{ ok: boolean }>(`/api/meetings/${encodeURIComponent(id)}`, { method: "DELETE" });
export const getDevices = () => request<DevicesResponse>("/api/devices");
export const startRecording = (device: number | null) =>
  request<{ ok: boolean }>("/api/record/start", {
    method: "POST",
    body: JSON.stringify({ device }),
  });
export const stopRecording = () =>
  request<{ job_id: string; meeting_id: string }>("/api/record/stop", { method: "POST" });
export const getRecordStatus = () =>
  request<{ recording: boolean; elapsed_s: number; device?: string | null }>(
    "/api/record/status",
  );

export async function uploadMeeting(
  file: File,
  title: string,
): Promise<{ meeting_id: string; job_id: string }> {
  const form = new FormData();
  form.append("file", file);
  if (title.trim()) {
    form.append("title", title.trim());
  }
  return request<{ meeting_id: string; job_id: string }>("/api/upload", {
    method: "POST",
    body: form,
  });
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours) {
    return `${hours} 小时 ${minutes} 分钟`;
  }
  if (minutes) {
    return `${minutes} 分钟`;
  }
  return `${Math.max(1, total)} 秒`;
}

export function formatDate(iso: string): string {
  return iso ? iso.slice(0, 16).replace("T", " ") : "";
}

export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds || 0));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const STATUS_LABELS: Record<string, string> = {
  done: "已生成",
  processing: "处理中",
  error: "失败",
  transcribed: "仅转写",
};
