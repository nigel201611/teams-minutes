// 把 public/icons/icon.svg 渲染成 16/32/48/128 的透明背景 PNG（用 Playwright Chromium 光栅化）。
// 运行：node scripts/make_icons.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser, loadPlaywright } from "./playwright-helper.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ICONS_DIR = path.join(ROOT, "public", "icons");
const SVG_PATH = path.join(ICONS_DIR, "icon.svg");
const SIZES = [16, 32, 48, 128];

async function main() {
  const svg = fs.readFileSync(SVG_PATH, "utf8");
  const { chromium } = await loadPlaywright();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tm-ext-icons-"));
  const context = await launchBrowser(chromium, userDataDir);
  try {
    const page = await context.newPage();
    for (const size of SIZES) {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(
        `<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style></head><body>${svg}</body></html>`
      );
      const out = path.join(ICONS_DIR, `icon${size}.png`);
      await page.screenshot({ path: out, omitBackground: true });
      console.log("wrote", path.relative(ROOT, out));
    }
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`[icons] 失败：${err?.stack || err}`);
  process.exit(1);
});
