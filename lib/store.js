// chrome.storage.local 读写封装。background、side panel 共用。

import { DEFAULT_SETTINGS, STORAGE_KEYS } from "./constants.js";

const K = STORAGE_KEYS;

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function getSettings() {
  const data = await chrome.storage.local.get(K.settings);
  return { ...DEFAULT_SETTINGS, ...(data[K.settings] || {}) };
}

export async function saveSettings(settings) {
  await chrome.storage.local.set({ [K.settings]: settings });
}

export async function getLive() {
  const data = await chrome.storage.local.get(K.live);
  return data[K.live] || null;
}

export async function saveLive(live) {
  await chrome.storage.local.set({ [K.live]: live });
}

export async function getMeetings() {
  const data = await chrome.storage.local.get(K.meetings);
  return data[K.meetings] || [];
}

export async function saveMeetings(meetings) {
  await chrome.storage.local.set({ [K.meetings]: meetings });
}
