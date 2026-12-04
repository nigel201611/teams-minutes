#!/usr/bin/env node
// Next.js always emits the Pages Router runtime chunks (`framework-*.js`,
// `main-*.js`) even for a pure App Router static export. In this project no
// page references them, so they are dead weight in web_dist and the wheel.
//
// This script removes only those chunks after verifying that neither the file
// name nor its content hash appears anywhere else in the exported web bundle.
// If a future Next.js version starts loading them, the reference check keeps
// them in place.
//
// Usage: node scripts/prune-next-export.mjs <export-dir>
import { readFileSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2] ?? "src/teams_minutes/web_dist";
const CANDIDATE = /^(framework|main)-[0-9a-f]+\.js$/;
const TEXT_EXT = new Set([".html", ".txt", ".js", ".css", ".json", ".map", ".xml"]);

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

const files = walk(root);
const candidates = files.filter((file) => CANDIDATE.test(file.split("/").pop()));

// Concatenate every non-candidate text file so a chunk only survives when some
// shipped file actually references it (statically or via a runtime loader map).
let referenced = "";
for (const file of files) {
  if (candidates.includes(file)) {
    continue;
  }
  const dot = file.lastIndexOf(".");
  const ext = dot === -1 ? "" : file.slice(dot);
  if (!TEXT_EXT.has(ext)) {
    continue;
  }
  referenced += readFileSync(file, "utf8");
}

let removed = 0;
let removedBytes = 0;
for (const file of candidates) {
  const base = file.split("/").pop();
  const hash = base.match(/-([0-9a-f]+)\.js$/)[1];
  if (referenced.includes(base) || referenced.includes(base.slice(0, -3)) || referenced.includes(hash)) {
    console.log(`kept ${relative(root, file)} (still referenced)`);
    continue;
  }
  const size = statSync(file).size;
  unlinkSync(file);
  removed += 1;
  removedBytes += size;
  console.log(`pruned ${relative(root, file)} (${(size / 1024).toFixed(1)} KiB)`);
}

console.log(
  `prune-next-export: removed ${removed} unreferenced chunk(s), ${(removedBytes / 1024).toFixed(1)} KiB total`,
);
