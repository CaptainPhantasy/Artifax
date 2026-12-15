#!/usr/bin/env node
// Render a built Sites worker into a plain static bundle.
//
//   static-export.mjs PROJECT_DIR OUT_DIR [ROUTE ...]
//
// A Sites build emits a Cloudflare Worker (`dist/server/index.js`) plus client
// assets (`dist/client/`). Some hosts — a static file server, a simple shared
// folder, Tailscale serve/funnel — can only hand out files. This script asks
// the built worker for each route's HTML, rewrites the absolute asset URLs the
// worker emits into depth-correct relative ones, and writes a self-contained
// directory that any file server can publish as-is.
//
// Only the finished site is exported: the rendered routes plus the built client
// assets. Sources, drafts, and discarded options are never included.

import { cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
};

const contentType = (path) => {
  const dot = path.lastIndexOf(".");
  return (dot >= 0 && TYPES[path.slice(dot).toLowerCase()]) || "application/octet-stream";
};

const SKIP_FROM_EXPORT = new Set([".assetsignore"]);

function usage() {
  process.stderr.write("usage: static-export.mjs PROJECT_DIR OUT_DIR [ROUTE ...]\n");
  process.exit(2);
}

const [projectArg, outArg, ...routeArgs] = process.argv.slice(2);
if (!projectArg || !outArg) usage();

const project = resolve(projectArg);
const out = resolve(outArg);
const routes = routeArgs.length > 0 ? routeArgs : ["/"];

const buildDir = join(project, "dist");
const workerFile = join(buildDir, "server", "index.js");
const clientDir = join(buildDir, "client");

for (const [label, path] of [
  ["dist/server/index.js", workerFile],
  ["dist/client/", clientDir],
]) {
  if (!existsSync(path)) {
    process.stderr.write(`Missing ${label} — run \`npm run build\` first.\n`);
    process.exit(2);
  }
}

// A minimal static file handler, so the worker can resolve the asset requests
// the real host would answer from the same directory.
const assets = {
  async fetch(request) {
    const url = new URL(request.url);
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith("/")) path += "index.html";
    const file = resolve(join(clientDir, path));
    if (!file.startsWith(clientDir + sep) || !existsSync(file)) {
      return new Response("Not found", { status: 404 });
    }
    const info = await stat(file);
    if (!info.isFile()) return new Response("Not found", { status: 404 });
    return new Response(await readFile(file), {
      headers: { "content-type": contentType(file) },
    });
  },
};

const workerUrl = pathToFileURL(workerFile);
workerUrl.searchParams.set("export", `${process.pid}-${Date.now()}`);
const { default: worker } = await import(workerUrl.href);
if (typeof worker?.fetch !== "function") {
  process.stderr.write("dist/server/index.js does not export a fetch handler.\n");
  process.exit(2);
}

const context = {
  waitUntil() {},
  passThroughOnException() {},
  props: {},
};

// Asset and link URLs in the rendered HTML are root-absolute ("/assets/x.css").
// A published bundle usually lives below the host root ("/apps/name/"), so each
// URL is rewritten to be relative to the page's own depth.
//
// Three shapes carry a URL and only the first is a plain attribute:
//   - single-URL attributes: src, href, poster, data-src, data-rsc-css-href
//   - `srcset`, whose value is a comma-separated "URL [descriptor]" list, so it
//     needs per-candidate rewriting rather than one swap of the whole value
//   - `url(...)` inside a <style> block, which the worker may inline
// CSS files copied afterwards go through rewriteCssRootUrls below.
function rewriteRootUrls(html, depth) {
  const at = (value) => {
    if (value.startsWith("//") || !value.startsWith("/")) return value;
    return depthPrefix(depth) + value.slice(1);
  };
  let out = html.replace(
    /(\s(?:src|href|poster|data-src|data-rsc-css-href)\s*=\s*)(["'])(\/[^"']*)\2/gi,
    (_match, lead, quote, value) => lead + quote + at(value) + quote,
  );
  // srcset / imagesrcset: each candidate is "URL descriptor", comma separated.
  out = out.replace(
    /(\s(?:srcset|imagesrcset)\s*=\s*)(["'])([^"']*)\2/gi,
    (_match, lead, quote, value) =>
      lead +
      quote +
      value
        .split(",")
        .map((candidate) => {
          const [, pad, url, rest] = candidate.match(/^(\s*)(\S+)([\s\S]*)$/) ?? [];
          return pad === undefined ? candidate : `${pad}${at(url)}${rest}`;
        })
        .join(",") +
      quote,
  );
  // <style> blocks the worker inlined: url(...) resolves against the page.
  return out.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, open, css, close) =>
    open + rewriteCssRootUrls(css, depth) + close,
  );
}

function depthPrefix(depth) {
  return depth === 0 ? "./" : "../".repeat(depth);
}

// Rewrite root-absolute url(...) references inside CSS text. `depth` is the
// distance from the bundle root to whatever the CSS is resolved against: the
// page for an inlined <style> block, the stylesheet's own directory for a .css
// file. Protocol-relative (//host/x) references are left alone.
function rewriteCssRootUrls(css, depth) {
  const prefix = depthPrefix(depth);
  return css.replace(
    /(url\(\s*)(["']?)(\/[^"')]*)\2(\s*\))/gi,
    (_match, lead, quote, value, tail) =>
      lead + quote + (value.startsWith("//") ? value : prefix + value.slice(1)) + quote + tail,
  );
}

const routeToFile = (route) => {
  const clean = route.split("?")[0].split("#")[0];
  if (clean === "/" || clean === "") return { file: "index.html", depth: 0 };
  const segments = clean.split("/").filter(Boolean);
  return { file: join(...segments, "index.html"), depth: segments.length };
};

const written = [];
for (const route of routes) {
  const { file, depth } = routeToFile(route);
  const response = await worker.fetch(
    new Request(`http://localhost${route}`, { headers: { accept: "text/html" } }),
    { ASSETS: assets },
    context,
  );
  if (!response.ok) {
    process.stderr.write(`Route ${route} returned ${response.status} — not exported.\n`);
    process.exit(1);
  }
  const html = rewriteRootUrls(await response.text(), depth);
  const target = join(out, file);
  await mkdir(join(target, ".."), { recursive: true });
  await writeFile(target, html);
  written.push({ route, file, bytes: Buffer.byteLength(html) });
}

// Copy the built client assets beside the pages. Stylesheets are rewritten on
// the way out: their root-absolute url(...) references would otherwise keep
// pointing at the host root once the bundle is served from /apps/<slug>/.
// A stylesheet in a subdirectory is rewritten relative to its own location.
async function copyClientEntry(src, dest, depth = 0) {
  const info = await stat(src);
  if (info.isDirectory()) {
    await mkdir(dest, { recursive: true });
    for (const child of await readdir(src)) {
      await copyClientEntry(join(src, child), join(dest, child), depth + 1);
    }
    return;
  }
  if (src.endsWith(".css")) {
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, rewriteCssRootUrls(await readFile(src, "utf8"), depth));
    return;
  }
  await cp(src, dest, { recursive: true });
}

for (const entry of await readdir(clientDir)) {
  if (SKIP_FROM_EXPORT.has(entry)) continue;
  await copyClientEntry(join(clientDir, entry), join(out, entry));
}

const summary = {
  project,
  out,
  pages: written,
};
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
