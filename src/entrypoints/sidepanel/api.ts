// 与 background service worker 通信。

export interface ApiResult {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

export async function sendMessage<T extends object = {}>(message: unknown): Promise<ApiResult & T> {
  try {
    const res = await chrome.runtime.sendMessage(message);
    return (res || { ok: false, error: "后台没有响应，请重试。" }) as ApiResult & T;
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || String(err) } as ApiResult & T;
  }
}
