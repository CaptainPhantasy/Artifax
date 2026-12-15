// Objective design metrics for a rendered page — the measurable half of the
// vision critique, for when the reviewing model cannot see images.
//
//   node design-metrics.mjs <url> [project-dir]
//
// Playwright is resolved from the SITE PROJECT, not from this platform script.
// A bare `import "playwright"` searches the ancestors of this file, so a
// Playwright installed by `npm i -D playwright` in the generated site is never
// found (and running from the site directory does not help: ESM resolution is
// relative to the importing module). Same approach as critique.mjs.
import { createRequire } from "node:module";
import { resolve } from "node:path";

const [, , urlArg, projectArg] = process.argv;
const url = urlArg ?? "http://127.0.0.1:8101/";
const projectDir = resolve(projectArg ?? process.env.SITES_PROJECT_DIR ?? process.cwd());

const require = createRequire(resolve(projectDir, "package.json"));

function loadPlaywright() {
  for (const name of ["playwright", "playwright-core", "@playwright/test"]) {
    try {
      return require(name);
    } catch {}
  }
  return null;
}

const playwright = loadPlaywright();
if (!playwright) {
  console.error(
    [
      `Playwright is not installed in ${projectDir}.`,
      "Enable the measurable critique pass with:",
      "  npm i -D playwright && npx playwright install chromium",
      "Then re-run:  node skills/sites-critique/scripts/design-metrics.mjs " + url + " " + projectDir,
    ].join("\n"),
  );
  process.exit(0);
}

const chromium = playwright.chromium;

const viewports = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};

const browser = await chromium.launch();

for (const [name, viewport] of Object.entries(viewports)) {
  const page = await browser.newPage({ viewport });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    // force lazy images in
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise((r) => setTimeout(r, 600));
    window.scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 200));
  });

  const report = await page.evaluate((vh) => {
    const lum = ([r, g, b]) => {
      const f = (c) => {
        c /= 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const parse = (s) => {
      if (!s) return null;
      const nums = s.match(/[\d.]+/g);
      if (!nums) return null;
      const [r, g, b, a = 1] = nums.map(Number);
      if (s.startsWith("rgb")) return { rgb: [r, g, b], a };
      return null;
    };
    const ratio = (fg, bg) => {
      const l1 = lum(fg);
      const l2 = lum(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const bgOf = (el) => {
      let node = el;
      while (node && node !== document.documentElement) {
        const c = parse(getComputedStyle(node).backgroundColor);
        if (c && c.a > 0.85) return c.rgb;
        node = node.parentElement;
      }
      const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
      return bodyBg?.rgb ?? [255, 255, 255];
    };

    const out = {};

    // 1. horizontal overflow
    out.overflow = [];
    if (document.documentElement.scrollWidth > vh.width + 1) {
      out.scrollWidth = document.documentElement.scrollWidth;
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect();
        if (r.right > vh.width + 1 || r.left < -1) {
          out.overflow.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.className || "").toString().slice(0, 60),
            left: Math.round(r.left),
            right: Math.round(r.right),
            w: Math.round(r.width),
          });
        }
        if (out.overflow.length > 8) break;
      }
    }

    // 2. contrast + type size census over text-bearing elements
    const textEls = [];
    for (const el of document.querySelectorAll(
      "h1,h2,h3,h4,p,a,li,dt,dd,span,figcaption,button,strong",
    )) {
      const direct = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent.trim().length > 1,
      );
      if (!direct) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none") continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      textEls.push({ el, cs, r });
    }

    const contrastFails = [];
    const sizes = new Map();
    for (const { el, cs, r } of textEls) {
      const fg = parse(cs.color)?.rgb;
      if (fg) {
        const bg = bgOf(el);
        const size = parseFloat(cs.fontSize);
        const bold = (parseInt(cs.fontWeight, 10) || 400) >= 700;
        const large = size >= 24 || (bold && size >= 18.66);
        const need = large ? 3 : 4.5;
        const got = ratio(fg, bg);
        if (got < need) {
          contrastFails.push({
            tag: el.tagName.toLowerCase(),
            text: el.textContent.trim().slice(0, 46),
            fg: cs.color,
            bg: `rgb(${bg.join(" ")})`,
            size: Math.round(size),
            ratio: +got.toFixed(2),
            need,
          });
        }
      }
      if (r.top < vh.height && r.bottom > 0) {
        const size = Math.round(parseFloat(cs.fontSize) * 10) / 10;
        sizes.set(size, (sizes.get(size) ?? 0) + 1);
      }
    }
    out.contrastFails = contrastFails;
    out.fontSizesFirstScreen = [...sizes.entries()].sort((a, b) => b[0] - a[0]);

    // 3. line length, measured on real line boxes
    const lineLengths = [];
    for (const p of document.querySelectorAll("p, li, figcaption, dd")) {
      if (!p.textContent.trim()) continue;
      const cs = getComputedStyle(p);
      const size = parseFloat(cs.fontSize);
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      const perLine = new Map();
      let node;
      while ((node = walker.nextNode())) {
        const text = node.textContent;
        for (const m of text.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const rect = range.getBoundingClientRect();
          if (!rect.width) continue;
          const key = Math.round(rect.top);
          perLine.set(key, (perLine.get(key) ?? 0) + m[0].length + 1);
        }
      }
      if (perLine.size < 2) continue;
      const worst = Math.max(...perLine.values());
      // ch width ~ 0.5em for the latin sans in use; report both raw chars and ch
      lineLengths.push({
        chars: worst,
        ch: Math.round(worst),
        px: Math.round(p.getBoundingClientRect().width),
        size: Math.round(size),
        snippet: p.textContent.trim().slice(0, 40),
      });
    }
    out.longestLines = lineLengths.sort((a, b) => b.ch - a.ch).slice(0, 5);

    // 4. tap targets
    out.smallTargets = [];
    for (const el of document.querySelectorAll("a,button,[role='button'],summary")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.width < 24 || r.height < 24) {
        out.smallTargets.push({
          tag: el.tagName.toLowerCase(),
          text: (el.textContent || "").trim().slice(0, 30),
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    }

    // 5. visual weight order — what actually takes up the first screen
    const boxes = [];
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.top > vh.height || r.bottom < 0) continue;
      const area = Math.min(r.width * r.height, vh.width * vh.height);
      if (area < 12000) continue;
      el.querySelector;
      boxes.push({
        tag: el.tagName.toLowerCase(),
        area: Math.round(area / 1000),
        y: Math.round(r.top),
        text: (el.textContent || "").trim().slice(0, 34),
      });
    }
    out.firstScreenByArea = boxes
      .sort((a, b) => b.area - a.area)
      .slice(0, 6);

    // 6. colour census
    const colours = new Map();
    for (const el of document.querySelectorAll("body *")) {
      const cs = getComputedStyle(el);
      for (const c of [cs.color, cs.backgroundColor, cs.borderTopColor]) {
        const p = parse(c);
        if (!p || (c === cs.backgroundColor && p.a === 0)) continue;
        colours.set(c, (colours.get(c) ?? 0) + 1);
      }
    }
    out.topColours = [...colours.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([c, n]) => `${c} x${n}`);

    out.counts = {
      textEls: textEls.length,
      h1: document.querySelectorAll("h1").length,
      h2: document.querySelectorAll("h2").length,
      images: document.querySelectorAll("img").length,
      brokenImages: [...document.querySelectorAll("img")].filter(
        (i) => !i.complete || i.naturalWidth === 0,
      ).length,
      pageHeight: document.documentElement.scrollHeight,
    };

    return out;
  }, viewport);

  console.log(`\n===== ${name} (${viewport.width}x${viewport.height}) =====`);
  console.log(JSON.stringify(report, null, 1));

  await page.close();
}

await browser.close();
