#!/usr/bin/env node
// Next.js emits several asset groups that a pure App Router static export
// never loads:
//   - Pages Router runtime chunks: framework-*.js, main-*.js,
//     pages/_app-*.js, pages/_error-*.js, _buildManifest.js, _ssgManifest.js
//   - the legacy polyfill bundle (polyfills-*.js), referenced only through a
//     nomodule <script> tag. Browsers that honor nomodule do not support ES
//     modules and cannot run an App Router app anyway, so the bundle is dead
//     weight for every supported browser.
//
// This script strips the nomodule polyfill <script> tags from exported HTML and
// then removes every candidate asset that no remaining file references. The
// reference check covers the file name, the extension-less name and the content
// hash, so a future Next.js version that starts loading these chunks keeps them
// in place. Set KEEP_LEGACY_POLYFILLS=1 to leave the bundle and its tags alone.
//
// Usage: node scripts/prune-next-export.mjs <export-dir>
import { readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

const root = process.argv[2] ?? "src/teams_minutes/web_dist";
const KEEP_LEGACY_POLYFILLS = process.env.KEEP_LEGACY_POLYFILLS === "1";
const TEXT_EXT = new Set([".html", ".txt", ".js", ".css", ".json", ".map", ".xml"]);
const LEGACY_POLYFILL_TAG = /<script\b(?=[^>]*\bnoModule\b)(?=[^>]*\/polyfills-[^"]*\.js)[^>]*><\/script>/gi;

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(path));
    } else {
      files.push(path);
    }
  }
  return files;
}

function isCandidate(file) {
  const name = basename(file);
  const path = relative(root, file).split("\\").join("/");
  if (/^(?:framework|main|polyfills)-[0-9a-f]+\.js$/.test(name)) return true;
  if (name === "_buildManifest.js" || name === "_ssgManifest.js") return true;
  return /(?:^|\/)chunks\/pages\/_(?:app|error)-[0-9a-f]+\.js$/.test(path);
}

function readText(file) {
  const dot = file.lastIndexOf(".");
  const ext = dot === -1 ? "" : file.slice(dot);
  return TEXT_EXT.has(ext) ? readFileSync(file, "utf8") : "";
}

function isReferenced(file, corpus) {
  const base = basename(file);
  const hash = base.match(/-([0-9a-f]{8,})\.js$/)?.[1];
  return (
    corpus.includes(base) ||
    corpus.includes(base.replace(/\.js$/, "")) ||
    (hash !== undefined && corpus.includes(hash))
  );
}

const files = walk(root);

// 1. Drop the nomodule polyfill <script> tags so the bundle becomes
//    unreferenced and the generic pruning below removes it.
let strippedTags = 0;
if (!KEEP_LEGACY_POLYFILLS) {
  for (const file of files) {
    if (!file.endsWith(".html")) continue;
    const html = readFileSync(file, "utf8");
    const next = html.replace(LEGACY_POLYFILL_TAG, () => {
      strippedTags += 1;
      return "";
    });
    if (next !== html) writeFileSync(file, next);
  }
}

// 2. Start from every non-candidate file as live and repeatedly mark
//    candidates reachable from live content. This keeps candidates that are
//    still wired into the app (including ones only referenced by another live
//    candidate) and avoids deleting a file some kept manifest still loads.
const candidates = files.filter(isCandidate);
const pending = new Set(candidates);
let liveCorpus = files
  .filter((file) => !pending.has(file))
  .map(readText)
  .filter(Boolean)
  .join("\n");

let changed = true;
while (changed) {
  changed = false;
  for (const file of [...pending]) {
    if (!isReferenced(file, liveCorpus)) continue;
    pending.delete(file);
    liveCorpus += "\n" + readText(file);
    changed = true;
  }
}

let removed = 0;
let removedBytes = 0;
for (const file of candidates) {
  const size = statSync(file).size;
  if (!pending.has(file)) {
    console.log(`kept ${relative(root, file)} (still referenced)`);
    continue;
  }
  unlinkSync(file);
  removed += 1;
  removedBytes += size;
  console.log(`pruned ${relative(root, file)} (${(size / 1024).toFixed(1)} KiB)`);
}

if (KEEP_LEGACY_POLYFILLS) {
  console.log("prune-next-export: KEEP_LEGACY_POLYFILLS=1, legacy polyfill kept");
} else {
  console.log(`prune-next-export: stripped ${strippedTags} nomodule polyfill tag(s)`);
}
console.log(
  `prune-next-export: removed ${removed} unreferenced chunk(s), ${(removedBytes / 1024).toFixed(1)} KiB total`,
);
