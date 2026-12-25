// 打包可发布的扩展 zip（只含运行文件，不含 tests/scripts/README 等）。
// 产物：release/teams-minutes-<version>.zip —— 可直接上传 Chrome Web Store，或挂到 GitHub Release。
// 运行：node scripts/pack.mjs

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const outDir = path.join(ROOT, "release");
fs.mkdirSync(outDir, { recursive: true });
const zipName = `teams-minutes-${manifest.version}.zip`;
const zipPath = path.join(outDir, zipName);
if (fs.existsSync(zipPath)) fs.rmSync(zipPath);

const include = [
  "manifest.json",
  "background.js",
  "sidepanel.html",
  "sidepanel.css",
  "sidepanel.js",
  "content",
  "lib",
  "icons",
];
execFileSync("zip", ["-r", "-q", zipPath, ...include, "-x", "*.DS_Store"], { cwd: ROOT, stdio: "inherit" });

const sizeKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
console.log(`已生成 ${path.relative(ROOT, zipPath)}（${sizeKb} KB）`);
