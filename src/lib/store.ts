// chrome.storage.local 读写封装。background、side panel 共用。

import { DEFAULT_SETTINGS, STORAGE_KEYS } from "./constants";
import type { LiveSession, Meeting, Settings } from "./types";

const K = STORAGE_KEYS;

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function getSettings(): Promise<Settings> {
  const data = await chrome.storage.local.get(K.settings);
  return { ...DEFAULT_SETTINGS, ...(data[K.settings] || {}) };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [K.settings]: settings });
}

export async function getLive(): Promise<LiveSession | null> {
  const data = await chrome.storage.local.get(K.live);
  return (data[K.live] as LiveSession) || null;
}

export async function saveLive(live: LiveSession | null): Promise<void> {
  await chrome.storage.local.set({ [K.live]: live });
}

export async function getMeetings(): Promise<Meeting[]> {
  const data = await chrome.storage.local.get(K.meetings);
  return (data[K.meetings] as Meeting[]) || [];
}

export async function saveMeetings(meetings: Meeting[]): Promise<void> {
  await chrome.storage.local.set({ [K.meetings]: meetings });
}
