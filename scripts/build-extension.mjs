#!/usr/bin/env node
// Build the Jobhuntz Chrome extension with esbuild.
// Outputs to extension/dist/ — load that folder as an unpacked extension.
//
// Usage:
//   node scripts/build-extension.mjs          # production (minified)
//   node scripts/build-extension.mjs --watch  # dev watch mode
//   node scripts/build-extension.mjs --dev    # development (source maps)

import { build, context } from "esbuild";
import JSZip from "jszip";
import { writeFileSync, cpSync, mkdirSync, readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const src = join(root, "extension", "src");
const dist = join(root, "extension", "dist");
const isWatch = process.argv.includes("--watch");
const isDev = process.argv.includes("--dev") || isWatch;

mkdirSync(dist, { recursive: true });
mkdirSync(join(dist, "icons"), { recursive: true });

// Copy static assets
cpSync(join(root, "extension", "manifest.json"), join(dist, "manifest.json"));
cpSync(join(src, "popup.html"), join(dist, "popup.html"));
cpSync(join(src, "panel.html"), join(dist, "panel.html"));
for (const size of ["16", "48", "128"]) {
  cpSync(join(root, "extension", "icons", `icon-${size}.png`), join(dist, "icons", `icon-${size}.png`));
}

/** @type {import('esbuild').BuildOptions} */
const sharedOptions = {
  bundle: true,
  platform: "browser",
  target: "chrome120",
  format: "esm",
  sourcemap: isDev ? "inline" : false,
  minify: !isDev,
  // Extension scripts can't use dynamic require
  define: {
    "process.env.NODE_ENV": isDev ? '"development"' : '"production"',
  },
  // External: chrome.* APIs are provided by the browser
  external: [],
};

const entryPoints = [
  { in: join(src, "panel.ts"), out: join(dist, "panel") },
  { in: join(src, "background.ts"), out: join(dist, "background") },
  { in: join(src, "content-site.ts"), out: join(dist, "content-site") },
  { in: join(src, "content-board.ts"), out: join(dist, "content-board") },
  { in: join(src, "popup.ts"), out: join(dist, "popup") },
];

if (isWatch) {
  // Run all entries in watch mode concurrently
  for (const { in: entryIn, out: entryOut } of entryPoints) {
    const ctx = await context({
      ...sharedOptions,
      entryPoints: [entryIn],
      outfile: entryOut + ".js",
    });
    await ctx.watch();
  }
  console.log("[build-extension] watching for changes…");
} else {
  for (const { in: entryIn, out: entryOut } of entryPoints) {
    await build({
      ...sharedOptions,
      entryPoints: [entryIn],
      outfile: entryOut + ".js",
    });
  }
  if (!isDev) {
    const zip = new JSZip();
    const names = [
      "manifest.json",
      "popup.html",
      "popup.js",
      "panel.html",
      "panel.js",
      "background.js",
      "content-board.js",
      "content-site.js",
      "icons/icon-16.png",
      "icons/icon-48.png",
      "icons/icon-128.png",
    ];
    for (const name of names) zip.file(name, readFileSync(join(dist, name)));
    mkdirSync(join(root, "public"), { recursive: true });
    writeFileSync(
      join(root, "public", "jobhuntz-extension.zip"),
      await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }),
    );
  }
  console.log(`[build-extension] built to ${dist}`);
}
