// Playwright 辅助（smoke.mjs 与 screenshots.mjs 共用）：
// 加载 playwright（找不到时扫描 ~/.npm/_npx 里的 playwright-mcp 安装）、
// 带扩展启动 Chromium（Playwright 与已装 Chromium 版本不匹配时回退到缓存里的可执行文件）。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

export async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch {
    /* 继续尝试本地缓存 */
  }
  const candidates = [];
  if (process.env.PLAYWRIGHT_PKG) candidates.push(process.env.PLAYWRIGHT_PKG);
  const npxRoot = path.join(os.homedir(), ".npm", "_npx");
  if (fs.existsSync(npxRoot)) {
    for (const dir of fs.readdirSync(npxRoot)) {
      candidates.push(path.join(npxRoot, dir, "node_modules", "playwright", "index.js"));
    }
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return createRequire(candidate)("playwright");
    }
  }
  throw new Error("未找到 playwright：请先安装 playwright，或设置 PLAYWRIGHT_PKG=/path/to/playwright/index.js");
}

export function findChromiumExe() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXE) return process.env.PLAYWRIGHT_CHROMIUM_EXE;
  const cacheRoots = [
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright"),
  ];
  for (const root of cacheRoots) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs
      .readdirSync(root)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort()
      .reverse();
    for (const dir of dirs) {
      for (const rel of [
        ["chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
        ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
        ["chrome-linux", "chrome"],
      ]) {
        const candidate = path.join(root, dir, ...rel);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

async function launchWithFallback(chromium, userDataDir, opts, log = console.log) {
  try {
    return await chromium.launchPersistentContext(userDataDir, opts);
  } catch (err) {
    // Playwright 版本与已安装的 Chromium 不匹配时，回退到缓存里现有的 Chromium 可执行文件
    const exe = findChromiumExe();
    if (!exe || !/Executable doesn't exist/i.test(String(err?.message))) throw err;
    log(`默认 Chromium 不匹配，改用：${exe}`);
    return await chromium.launchPersistentContext(userDataDir, { ...opts, executablePath: exe });
  }
}

/** 加载扩展启动 Chromium（extDir 为构建产物目录，如 .output/chrome-mv3） */
export async function launchContext(chromium, userDataDir, extDir, log = console.log) {
  return launchWithFallback(
    chromium,
    userDataDir,
    {
      channel: "chromium",
      headless: true,
      args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
    },
    log
  );
}

/** 不带扩展启动 Chromium（画图标等场景用） */
export async function launchBrowser(chromium, userDataDir, log = console.log) {
  return launchWithFallback(chromium, userDataDir, { channel: "chromium", headless: true }, log);
}

export async function getExtensionId(context) {
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 20000 });
  return new URL(sw.url()).host;
}
