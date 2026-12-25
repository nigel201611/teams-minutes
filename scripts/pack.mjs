// 打包可发布的扩展 zip：把 WXT 构建产物（.output/chrome-mv3）整体压缩。
// 产物：release/teams-minutes-<version>.zip —— 可直接上传 Chrome Web Store，或挂到 GitHub Release。
// 运行：npm run build && node scripts/pack.mjs

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST_DIR = path.join(ROOT, ".output", "chrome-mv3");
if (!fs.existsSync(path.join(DIST_DIR, "manifest.json"))) {
  console.error("未找到构建产物 .output/chrome-mv3，请先运行 npm run build");
  process.exit(1);
}
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const outDir = path.join(ROOT, "release");
fs.mkdirSync(outDir, { recursive: true });
const zipName = `teams-minutes-${pkg.version}.zip`;
const zipPath = path.join(outDir, zipName);
if (fs.existsSync(zipPath)) fs.rmSync(zipPath);

execFileSync("zip", ["-r", "-q", zipPath, ".", "-x", "*.DS_Store"], { cwd: DIST_DIR, stdio: "inherit" });

const sizeKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
console.log(`已生成 ${path.relative(ROOT, zipPath)}（${sizeKb} KB）`);
