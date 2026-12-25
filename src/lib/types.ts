// 共享类型定义。

export interface Settings {
  provider: string;
  model: string;
  baseUrl: string;
  apiKey: string;
  language: string;
  selectors: string;
}

/** 一条字幕（对外/持久化的形态） */
export interface CaptionEntry {
  /** 首次出现的时间戳（epoch ms） */
  t: number;
  speaker: string;
  text: string;
}

/** content script 一次扫描得到的字幕元素 */
export interface ScanItem {
  key: string;
  speaker: string;
  text: string;
}

/** content script 内维护的条目（带 DOM 元素身份与更新时间） */
export interface WorkingEntry extends CaptionEntry {
  key: string;
  updatedAt: number;
}

export interface CaptionSelectors {
  item: string;
  author: string;
  text: string;
  wrapper: string;
}

export interface Diag {
  url?: string;
  captionsPresent: boolean;
  itemCount: number;
  textElCount: number;
  entryCount: number;
  capturing: boolean;
  title: string;
  sample: { speaker: string; text: string }[];
}

export interface LiveSession {
  id: string;
  title: string;
  startedAt: number;
  endedAt: number | null;
  capturing: boolean;
  tabId: number;
  entries: CaptionEntry[];
  diag?: Diag | null;
  meetingId?: string;
}

export interface Meeting {
  id: string;
  title: string;
  date: string;
  dateTime: string;
  startedAt: number;
  endedAt: number;
  durationS: number;
  speakers: string[];
  entries: CaptionEntry[];
  transcriptText: string;
  minutes: string | null;
  provider: string | null;
  model: string | null;
  status: "transcribed" | "done";
  error: string | null;
}

/** 纪要头部所需的最小会议信息 */
export type MeetingMeta = Pick<Meeting, "title" | "date" | "durationS" | "speakers" | "entries">;

export type FetchLike = typeof fetch;

export interface ProviderPreset {
  label: string;
  baseUrl: string;
  model: string;
}
