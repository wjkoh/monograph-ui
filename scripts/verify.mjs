#!/usr/bin/env node
// Six-layer standards, WCAG 2.1 AA contrast, print, and headless Chromium QA verifier for Monograph UI.
// Uses only Node.js built-in modules with optional (or CI-required) Biome and W3C vnu validation.

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildBundlesContent, computeChecksums } from "./build.mjs";
import { packStandaloneSlides } from "./pack_slides.mjs";
import { comparePNGs } from "./visual_diff.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const writeScreenshots = process.argv.includes("--write-screenshots");
const skipBrowser = process.argv.includes("--skip-browser");
const requireExternalValidators = process.env.MONOGRAPH_UI_REQUIRE_VALIDATORS === "1";
const isSameBaselineOS = process.platform === "darwin";
const maxBlockDiffPct = Number(process.env.MONOGRAPH_UI_MAX_BLOCK_DIFF_PCT ?? (isSameBaselineOS ? "0.5" : "8.5"));
const maxPixelDiffPct = Number(process.env.MONOGRAPH_UI_MAX_PIXEL_DIFF_PCT ?? (isSameBaselineOS ? "0.5" : "6.5"));

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`VERIFY FAILED: ${msg}`);
  }
}

function findBinary(names) {
  for (const name of names) {
    if (!name) continue;
    if (path.isAbsolute(name) && fs.existsSync(name)) return name;
    try {
      const p = execFileSync("which", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (p) return p;
    } catch {}
  }
  return "";
}

function stripCSSComments(content) {
  return content.replace(/\/\*[\s\S]*?\*\//g, "");
}

function checkBalancedBraces(filePath, content) {
  const clean = stripCSSComments(content);
  let depth = 0;
  for (let i = 0; i < clean.length; i++) {
    if (clean[i] === "{") depth++;
    if (clean[i] === "}") depth--;
    assert(depth >= 0, `${filePath}: unexpected closing brace at offset ${i}`);
  }
  assert(depth === 0, `${filePath}: unclosed braces remaining (depth=${depth})`);
}

function runStaticAudits() {
  // Layer 1: Bundle and SHA-256 cryptographic integrity.
  const expectedBundles = buildBundlesContent();
  for (const [name, expected] of Object.entries(expectedBundles)) {
    const actualPath = path.join(ROOT, "dist", name);
    assert(fs.existsSync(actualPath), `missing dist/${name} (run node scripts/build.mjs)`);
    assert(fs.readFileSync(actualPath, "utf8") === expected, `dist/${name} is stale (run node scripts/build.mjs)`);
  }
  const sumsPath = path.join(ROOT, "SHA256SUMS");
  assert(fs.existsSync(sumsPath), "missing SHA256SUMS (run node scripts/build.mjs)");
  assert(fs.readFileSync(sumsPath, "utf8") === computeChecksums(), "SHA256SUMS is stale (run node scripts/build.mjs)");

  // Layer 2: CSS standards, custom-property integrity, and script syntax checks.
  const cssFiles = fs.readdirSync(path.join(ROOT, "css")).filter((f) => f.endsWith(".css")).sort();
  assert(cssFiles.length >= 4, "expected at least 4 source CSS files");

  const declaredTokens = new Set();
  const tokensRaw = fs.readFileSync(path.join(ROOT, "css", "tokens.css"), "utf8");
  for (const match of stripCSSComments(tokensRaw).matchAll(/(--[a-z0-9-]+)\s*:/gi)) {
    declaredTokens.add(match[1]);
  }
  assert(declaredTokens.size >= 30, `expected >= 30 declared design tokens, got ${declaredTokens.size}`);

  for (const file of cssFiles) {
    const raw = fs.readFileSync(path.join(ROOT, "css", file), "utf8");
    const clean = stripCSSComments(raw);
    checkBalancedBraces(`css/${file}`, raw);
    assert(!/url\(\s*['"]?https?:/i.test(clean), `css/${file} must not reference external http(s) URLs`);

    // Verify every var(--token) resolves to a token declared in tokens.css or this file.
    const fileTokens = new Set(declaredTokens);
    for (const match of clean.matchAll(/(--[a-z0-9-]+)\s*:/gi)) {
      fileTokens.add(match[1]);
    }
    for (const match of clean.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
      assert(fileTokens.has(match[1]), `css/${file} references undeclared token ${match[1]}`);
    }

    // Disallow !important outside @layer print.
    const withoutPrint = clean.replace(/@layer\s+print\s*\{[\s\S]*$/m, "");
    assert(!/!important\b/i.test(withoutPrint), `css/${file} must not use !important outside @layer print`);
  }

  assert(tokensRaw.includes("@layer reset, tokens, base, layout, components, print;"), "tokens.css missing @layer declaration");
  assert(tokensRaw.includes(':root[data-theme="dark"]'), "tokens.css missing dark theme tokens");
  assert(tokensRaw.includes(':root[data-theme="auto"]'), "tokens.css missing system-auto dark theme tokens");
  assert(tokensRaw.includes("html.text-scale-lg"), "tokens.css missing large-text readability scale");
  assert(tokensRaw.includes("prefers-reduced-motion"), "tokens.css missing prefers-reduced-motion guard");
  assert(tokensRaw.includes("@media print") && tokensRaw.includes("#000000"), "tokens.css missing pure #000000 print rules");

  const consoleRaw = fs.readFileSync(path.join(ROOT, "css", "console.css"), "utf8");
  assert(consoleRaw.includes("forced-colors: active"), "console.css missing forced-colors high-contrast support");
  assert(consoleRaw.includes("pointer: coarse"), "console.css missing coarse-pointer >= 44px touch ergonomics");

  const slidesRaw = fs.readFileSync(path.join(ROOT, "css", "slides.css"), "utf8");
  assert(slidesRaw.includes("@page monograph-slide"), "slides.css missing named @page monograph-slide print rule");
  assert(slidesRaw.includes("13.333in 7.5in"), "slides.css missing 16:9 widescreen PDF size");
  assert(slidesRaw.includes("container-type: inline-size"), "slides.css missing container-query cqi scaling");
  assert(slidesRaw.includes(":lang(ko)"), "slides.css missing Korean bilingual heading typography rules");

  // Node syntax validation on repo scripts and progressive JS.
  for (const script of [
    "js/slides.js",
    "dist/monograph-slides.js",
    "scripts/build.mjs",
    "scripts/pack_slides.mjs",
    "scripts/verify.mjs",
    "scripts/visual_diff.mjs",
  ]) {
    execFileSync(process.execPath, ["--check", path.join(ROOT, script)], { stdio: "pipe" });
  }

  // Layer 3: HTML5 semantic, ARIA, and strict CSP audits.
  const demoFiles = fs.readdirSync(path.join(ROOT, "demo")).filter((f) => f.endsWith(".html")).sort();
  assert(demoFiles.length >= 7, "expected at least 7 demo HTML files");

  for (const file of demoFiles) {
    const html = fs.readFileSync(path.join(ROOT, "demo", file), "utf8");
    assert(html.startsWith("<!doctype html>"), `demo/${file} missing <!doctype html>`);
    assert(/<html\s+lang="en"/.test(html), `demo/${file} missing lang="en"`);
    assert(html.includes('name="viewport"'), `demo/${file} missing viewport meta`);
    assert(/<title>[^<]+<\/title>/.test(html), `demo/${file} missing title`);
    assert(!/\sstyle\s*=/i.test(html), `demo/${file} contains forbidden inline style attribute`);
    const scriptTags = Array.from(html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi));
    if (file === "slides.html") {
      assert(scriptTags.length <= 1, `demo/${file} should load at most one progressive script`);
      for (const [, attrs, body] of scriptTags) {
        assert(/\bsrc="\.\.\/dist\/monograph-slides\.js"/.test(attrs), `demo/${file} script must load local ../dist/monograph-slides.js`);
        assert(body.trim() === "", `demo/${file} must not contain inline script body`);
      }
    } else {
      assert(scriptTags.length === 0, `demo/${file} contains forbidden <script> tag`);
    }
    assert(!/<(link|img|script)\b[^>]+https?:\/\//i.test(html), `demo/${file} references external CDN asset`);

    // Semantic landmarks and ARIA invariants.
    const mainMatches = html.match(/<main\b/gi) || [];
    assert(mainMatches.length === 1, `demo/${file} must have exactly one <main> landmark (got ${mainMatches.length})`);
    assert(html.includes('id="main-content"'), `demo/${file} missing id="main-content" target`);
    assert(html.includes('class="skip-link" href="#main-content"'), `demo/${file} missing skip-to-content link`);
    assert(html.includes('aria-current="page"'), `demo/${file} missing aria-current="page" on active nav tab`);

    // Zero duplicate element IDs.
    const seenIDs = new Set();
    for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
      assert(!seenIDs.has(m[1]), `demo/${file} has duplicate id="${m[1]}"`);
      seenIDs.add(m[1]);
    }

    // Every input/textarea/select with an id must have a matching <label for="...">.
    const labelTargets = new Set(Array.from(html.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g), (m) => m[1]));
    for (const m of html.matchAll(/<(?:input|textarea|select)\b[^>]*\bid="([^"]+)"/g)) {
      assert(labelTargets.has(m[1]), `demo/${file} form control id="${m[1]}" missing matching <label for="${m[1]}">`);
    }
  }

  return { cssFiles: cssFiles.length, demoFiles: demoFiles.length, declaredTokens: declaredTokens.size };
}

function runExternalStandardValidators() {
  const ran = { biome: false, vnu: false };

  // Biome CSS and JS lint check.
  const biomeBin = findBinary([process.env.BIOME_BIN, "biome"]);
  if (biomeBin) {
    execFileSync(biomeBin, ["lint", "css", "js", "scripts"], { cwd: ROOT, stdio: "pipe" });
    ran.biome = true;
  } else if (requireExternalValidators) {
    throw new Error("VERIFY FAILED: biome binary is required when MONOGRAPH_UI_REQUIRE_VALIDATORS=1");
  }

  // W3C Nu HTML5 Checker (vnu).
  const vnuBin = findBinary([process.env.VNU_BIN, "vnu"]);
  const vnuJar = process.env.VNU_JAR && fs.existsSync(process.env.VNU_JAR) ? process.env.VNU_JAR : "";
  const demoPaths = fs
    .readdirSync(path.join(ROOT, "demo"))
    .filter((f) => f.endsWith(".html"))
    .sort()
    .map((f) => path.join(ROOT, "demo", f));

  if (vnuBin) {
    execFileSync(vnuBin, ["--Werror", "--skip-non-html", ...demoPaths], { cwd: ROOT, stdio: "pipe" });
    ran.vnu = true;
  } else if (vnuJar) {
    execFileSync("java", ["-jar", vnuJar, "--Werror", "--skip-non-html", ...demoPaths], { cwd: ROOT, stdio: "pipe" });
    ran.vnu = true;
  } else if (requireExternalValidators) {
    throw new Error("VERIFY FAILED: vnu (W3C Nu HTML Checker) is required when MONOGRAPH_UI_REQUIRE_VALIDATORS=1");
  }

  return ran;
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        this.consoleErrors.push(JSON.stringify(msg.params));
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const res = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails));
    return res.result?.value;
  }
  async screenshotBuffer() {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    return Buffer.from(data, "base64");
  }
  async screenshot(filePath) {
    fs.writeFileSync(filePath, await this.screenshotBuffer());
  }
}

async function waitForCDP(port) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (r.ok) {
        const list = await r.json();
        const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for Chrome DevTools Protocol");
}

// Browser-side WCAG 2.1 AA contrast evaluator (compositing semi-transparent backgrounds accurately).
const WCAG_CONTRAST_AUDIT_EXPR = `(() => {
  function parseRGBA(str) {
    const m = str && str.match(/rgba?\\(\\s*(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)(?:\\s*[,/]\\s*(\\d+(?:\\.\\d+)?))?\\s*\\)/i);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  }
  function composite(fg, bg) {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1,
    ];
  }
  function effectiveBg(el) {
    const layers = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const c = parseRGBA(getComputedStyle(cur).backgroundColor);
      if (c && c[3] > 0) layers.push(c);
      cur = cur.parentElement;
    }
    let acc = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) {
      acc = composite(layers[i], acc);
    }
    return acc;
  }
  function relLum(rgb) {
    const c = rgb.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(fg, bg) {
    const l1 = relLum(fg);
    const l2 = relLum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  const selectors = "h1,h2,h3,p,a,td,th,button,label,.pill,.kpi-label,.kpi-value,.kpi-meta,.row-sub,.editorial-byline,.editorial-caption";
  const failures = [];
  let checked = 0;
  let minRatio = 21;
  for (const el of document.querySelectorAll(selectors)) {
    if (el.classList.contains("skip-link")) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const text = (el.textContent || "").trim();
    if (!text) continue;
    const style = getComputedStyle(el);
    const fg = parseRGBA(style.color);
    if (!fg) continue;
    const bg = effectiveBg(el);
    const blendedFg = composite(fg, bg);
    const ratio = contrast(blendedFg, bg);
    const sizePx = parseFloat(style.fontSize) || 14;
    const weight = parseInt(style.fontWeight, 10) || 400;
    const isLarge = sizePx >= 24 || (sizePx >= 18.66 && weight >= 700);
    const threshold = isLarge ? 3.0 : 4.5;
    checked++;
    if (ratio < minRatio) minRatio = ratio;
    if (ratio < threshold) {
      failures.push({
        tag: el.tagName.toLowerCase(),
        cls: el.className,
        text: text.slice(0, 40),
        ratio: Number(ratio.toFixed(2)),
        threshold,
      });
    }
  }
  return { checked, minRatio: Number(minRatio.toFixed(2)), failures };
})()`;

async function runBrowserQA() {
  const chromeBin = findBinary([
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "chromium",
    "google-chrome",
    "chromium-browser",
  ]);
  assert(chromeBin !== "", "headless Chrome/Chromium binary not found (set CHROME_BIN)");

  const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
  };
  const server = http.createServer((req, res) => {
    const cleanPath = (req.url || "/").split("?")[0];
    const fullPath = path.join(ROOT, cleanPath);
    if (!fullPath.startsWith(ROOT) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": mimeTypes[path.extname(fullPath)] || "application/octet-stream" });
    fs.createReadStream(fullPath).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const debugPort = 29000 + Math.floor(Math.random() * 5000);
  const tmpDir = fs.mkdtempSync("/tmp/monograph-ui-verify-");
  const outDir = path.join(ROOT, "docs", "screenshots");
  if (writeScreenshots) fs.mkdirSync(outDir, { recursive: true });

  const checks = [
    { url: "/demo/ghostteam-inbox.html", width: 1440, height: 980, mobile: false, out: "desktop-ops-inbox.png", contrast: true },
    { url: "/demo/quant-ops.html", width: 1440, height: 900, mobile: false, out: "desktop-quant-telemetry.png", printOut: "print-quant-telemetry.png", contrast: true, checkPrint: true, checkScale: true },
    { url: "/demo/quant-ops-dark.html", width: 1440, height: 900, mobile: false, out: "desktop-quant-dark.png", contrast: true, checkPrint: true },
    { url: "/demo/pilot-deal-copilot.html", width: 1440, height: 900, mobile: false, out: "desktop-deal-a2ui.png", contrast: true },
    { url: "/demo/ghostbook-chapter.html", width: 1440, height: 960, mobile: false, out: "desktop-editorial-chapter.png", contrast: true },
    { url: "/demo/slides.html", width: 1440, height: 900, mobile: false, out: "desktop-slides-overview.png", printOut: "print-slides.png", printViewport: { width: 1280, height: 720 }, contrast: true, checkPrint: true, checkScale: true, checkSlides: true },
    { url: "/demo/index.html", width: 1440, height: 900, mobile: false, out: null, contrast: true },
    { url: "/demo/quant-ops.html", width: 390, height: 980, mobile: true, out: "mobile-quant-telemetry.png", checkScale: true },
    { url: "/demo/slides.html", width: 390, height: 900, mobile: true, out: "mobile-slides.png", checkScale: true },
    { url: "/demo/ghostteam-inbox.html", width: 390, height: 844, mobile: true, out: null },
    { url: "/demo/pilot-deal-copilot.html", width: 390, height: 844, mobile: true, out: null },
    { url: "/demo/ghostbook-chapter.html", width: 390, height: 844, mobile: true, out: null },
    { url: "/demo/index.html", width: 390, height: 844, mobile: true, out: null },
  ];

  let chrome;
  try {
    chrome = spawn(chromeBin, [
      "--headless=new",
      "--hide-scrollbars",
      "--force-color-profile=srgb",
      "--font-render-hinting=none",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${tmpDir}`,
      "about:blank",
    ], { stdio: ["ignore", "pipe", "pipe"] });

    const wsURL = await waitForCDP(debugPort);
    const ws = new WebSocket(wsURL);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    const cdp = new CDPClient(ws);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    const results = [];
    const visualDiffs = [];
    let minContrastOverall = 21;
    let printChecks = 0;
    let scaleChecks = 0;

    const verifyOrWriteShot = async (filename) => {
      const shotPath = path.join(outDir, filename);
      const actualBuf = await cdp.screenshotBuffer();
      if (writeScreenshots) {
        fs.writeFileSync(shotPath, actualBuf);
        return;
      }
      assert(fs.existsSync(shotPath), `missing baseline screenshot docs/screenshots/${filename}`);
      const baselineBuf = fs.readFileSync(shotPath);
      const diff = comparePNGs(baselineBuf, actualBuf);
      visualDiffs.push({ file: filename, ...diff });
      assert(diff.widthMatch, `visual regression in ${filename}: size changed (${diff.baseSize} -> ${diff.currSize})`);
      assert(
        diff.blockDiffPct <= maxBlockDiffPct,
        `visual regression in ${filename}: blockDiffPct=${diff.blockDiffPct}% > ${maxBlockDiffPct}% (pixelDiffPct=${diff.pixelDiffPct}%)`
      );
      assert(
        diff.pixelDiffPct <= maxPixelDiffPct,
        `visual regression in ${filename}: pixelDiffPct=${diff.pixelDiffPct}% > ${maxPixelDiffPct}% (blockDiffPct=${diff.blockDiffPct}%)`
      );
    };

    for (const c of checks) {
      await cdp.send("Emulation.setEmulatedMedia", { media: "screen" });
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: c.width,
        height: c.height,
        deviceScaleFactor: 2,
        mobile: c.mobile,
      });
      await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}${c.url}` });
      await new Promise((r) => setTimeout(r, 250));

      const metrics = await cdp.eval(`(async () => {
        await document.fonts.ready;
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          fontsLoaded: Array.from(document.fonts).filter((f) => f.status === 'loaded').length
        };
      })()`);
      assert(
        metrics.scrollWidth <= metrics.clientWidth,
        `${c.url} at ${c.width}x${c.height} overflowed horizontally (${metrics.scrollWidth} > ${metrics.clientWidth})`
      );
      assert(metrics.fontsLoaded > 0, `${c.url}: expected self-hosted fonts to load`);

      // Layer 4: Computed WCAG 2.1 AA contrast audit.
      if (c.contrast) {
        const audit = await cdp.eval(WCAG_CONTRAST_AUDIT_EXPR);
        assert(
          audit.failures.length === 0,
          `${c.url} failed WCAG 2.1 AA contrast: ${JSON.stringify(audit.failures.slice(0, 5))}`
        );
        if (audit.minRatio < minContrastOverall) minContrastOverall = audit.minRatio;
      }

      if (c.out) {
        await verifyOrWriteShot(c.out);
      }

      // Layer 5c: Slide deck layout clipping, Present mode, Dark contrast, and 16:9 PDF geometry.
      if (c.checkSlides) {
        const clipAudit = await cdp.eval(`(() => {
          return Array.from(document.querySelectorAll(".slide-frame")).map((el, i) => ({
            slide: i + 1,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
          }));
        })()`);
        assert(clipAudit.length === 8, `expected 8 slides in demo/slides.html, got ${clipAudit.length}`);
        for (const s of clipAudit) {
          assert(
            s.scrollHeight <= s.clientHeight + 2 && s.scrollWidth <= s.clientWidth + 2,
            `demo/slides.html slide ${s.slide} clipped (${s.scrollWidth}x${s.scrollHeight} > ${s.clientWidth}x${s.clientHeight})`
          );
        }

        // Toggle Present mode, navigate to slide 2, capture screenshot, then exit.
        await cdp.eval(`(() => {
          document.querySelector("[data-slide-present]").click();
          document.querySelector("[data-slide-next]").click();
        })()`);
        await new Promise((r) => setTimeout(r, 150));
        const presentState = await cdp.eval(`(() => ({
          presenting: document.querySelector(".slides-deck").classList.contains("is-presenting"),
          counter: document.querySelector("[data-slide-counter]").textContent.trim(),
          slide2Active: document.getElementById("slide-2").classList.contains("is-active"),
        }))()`);
        assert(presentState.presenting, "Present mode failed to activate on demo/slides.html");
        assert(presentState.counter === "2 / 8" && presentState.slide2Active, `Expected slide 2 active in Present mode, got ${JSON.stringify(presentState)}`);
        await verifyOrWriteShot("desktop-slides-present.png");

        // Exit Present mode and return to slide 1, then verify Dark mode WCAG 2.1 AA contrast.
        await cdp.eval(`(() => {
          document.querySelector("[data-slide-present]").click();
          document.querySelector("[data-slide-prev]").click();
          document.querySelector("[data-slide-theme]").click();
        })()`);
        await new Promise((r) => setTimeout(r, 120));
        const darkAudit = await cdp.eval(WCAG_CONTRAST_AUDIT_EXPR);
        assert(
          darkAudit.failures.length === 0,
          `demo/slides.html dark mode failed WCAG 2.1 AA contrast: ${JSON.stringify(darkAudit.failures.slice(0, 5))}`
        );
        if (darkAudit.minRatio < minContrastOverall) minContrastOverall = darkAudit.minRatio;

        // Restore Light mode before print/scale checks.
        await cdp.eval(`(() => {
          document.querySelector("[data-slide-theme]").click();
          document.querySelector("[data-slide-theme]").click();
          window.scrollTo(0, 0);
        })()`);
        await new Promise((r) => setTimeout(r, 120));

        // Verify 16:9 named @page monograph-slide print CSS and PDF export (13.333in x 7.5in = 960 x 540 pt).
        await cdp.send("Emulation.setEmulatedMedia", { media: "print" });
        const slidePrintLayout = await cdp.eval(`(() => {
          const split = document.querySelector(".slide-split");
          const grid2x2 = document.querySelector(".slide-grid-2x2");
          const stmtH2 = document.querySelector(".slide-statement h2");
          const panel = document.querySelector(".slide-panel-ink");
          return {
            splitCols: split ? getComputedStyle(split).gridTemplateColumns.trim().split(/\\s+/).length : 0,
            grid2x2Cols: grid2x2 ? getComputedStyle(grid2x2).gridTemplateColumns.trim().split(/\\s+/).length : 0,
            stmtFontPx: stmtH2 ? parseFloat(getComputedStyle(stmtH2).fontSize) : 0,
            panelBg: panel ? getComputedStyle(panel).backgroundColor : "",
            panelColor: panel ? getComputedStyle(panel).color : "",
          };
        })()`);
        assert(
          slidePrintLayout.splitCols === 2 &&
            slidePrintLayout.grid2x2Cols === 2 &&
            slidePrintLayout.stmtFontPx >= 28 &&
            slidePrintLayout.panelBg === "rgb(255, 255, 255)" &&
            slidePrintLayout.panelColor === "rgb(0, 0, 0)",
          `demo/slides.html print layout regression: ${JSON.stringify(slidePrintLayout)}`
        );
        const pdfRes = await cdp.send("Page.printToPDF", { preferCSSPageSize: true, printBackground: true });
        await cdp.send("Emulation.setEmulatedMedia", { media: "screen" });
        const pdfStr = Buffer.from(pdfRes.data, "base64").toString("latin1");
        const mediaBoxes = Array.from(pdfStr.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([0-9.]+)\s+([0-9.]+)\s*\]/g));
        assert(mediaBoxes.length === 8, `expected 8 PDF pages from demo/slides.html, got ${mediaBoxes.length}`);
        for (const mb of mediaBoxes) {
          const wPt = Number(mb[1]);
          const hPt = Number(mb[2]);
          assert(
            Math.abs(wPt - 960) <= 2 && Math.abs(hPt - 540) <= 2,
            `expected 16:9 960x540 pt PDF page, got ${wPt}x${hPt} pt`
          );
        }
      }

      // Layer 5a: Print media pure #000000 ink verification (both light and dark themes).
      if (c.checkPrint) {
        if (c.printViewport) {
          await cdp.send("Emulation.setDeviceMetricsOverride", {
            width: c.printViewport.width,
            height: c.printViewport.height,
            deviceScaleFactor: 2,
            mobile: false,
          });
        }
        await cdp.send("Emulation.setEmulatedMedia", { media: "print" });
        const printState = await cdp.eval(`(() => {
          const b = getComputedStyle(document.body);
          const h = document.querySelector("h1");
          const topbar = document.querySelector(".topbar");
          const toolbar = document.querySelector(".slides-toolbar");
          const pill = document.querySelector(".pill");
          return {
            bodyBg: b.backgroundColor,
            bodyColor: b.color,
            h1Color: h ? getComputedStyle(h).color : b.color,
            topbarDisplay: topbar ? getComputedStyle(topbar).display : "none",
            toolbarDisplay: toolbar ? getComputedStyle(toolbar).display : "none",
            pillBg: pill ? getComputedStyle(pill).backgroundColor : "rgb(255, 255, 255)",
            pillColor: pill ? getComputedStyle(pill).color : "rgb(0, 0, 0)",
          };
        })()`);
        if (c.printOut) {
          await verifyOrWriteShot(c.printOut);
        }
        await cdp.send("Emulation.setEmulatedMedia", { media: "screen" });
        if (c.printViewport) {
          await cdp.send("Emulation.setDeviceMetricsOverride", {
            width: c.width,
            height: c.height,
            deviceScaleFactor: 2,
            mobile: c.mobile,
          });
        }
        assert(printState.bodyBg === "rgb(255, 255, 255)", `${c.url} print bg must be pure white, got ${printState.bodyBg}`);
        assert(printState.bodyColor === "rgb(0, 0, 0)", `${c.url} print body ink must be pure black #000, got ${printState.bodyColor}`);
        assert(printState.h1Color === "rgb(0, 0, 0)", `${c.url} print h1 ink must be pure black #000, got ${printState.h1Color}`);
        assert(printState.topbarDisplay === "none", `${c.url} print must hide .topbar chrome, got ${printState.topbarDisplay}`);
        assert(printState.toolbarDisplay === "none", `${c.url} print must hide .slides-toolbar chrome, got ${printState.toolbarDisplay}`);
        assert(printState.pillBg === "rgb(255, 255, 255)" && printState.pillColor === "rgb(0, 0, 0)", `${c.url} print pills must be pure #000 on #fff, got ${printState.pillColor} on ${printState.pillBg}`);
        printChecks++;
      }

      // Layer 5b: Large readability scale (html.text-scale-lg) with zero horizontal overflow.
      if (c.checkScale) {
        const scaleState = await cdp.eval(`(() => {
          const before = parseFloat(getComputedStyle(document.documentElement).fontSize);
          document.documentElement.classList.add("text-scale-lg");
          const after = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
          document.documentElement.classList.remove("text-scale-lg");
          return { before, after, overflow };
        })()`);
        assert(scaleState.after > scaleState.before * 1.1, `${c.url} html.text-scale-lg did not scale root font-size`);
        assert(!scaleState.overflow, `${c.url} at ${c.width}x${c.height} overflowed horizontally under text-scale-lg`);
        scaleChecks++;
      }

      results.push({ url: c.url, viewport: `${c.width}x${c.height}`, ...metrics });
    }

    // Layer 5d: Offline single-file file:// standalone HTML slide deck verification.
    const packedHtml = packStandaloneSlides(fs.readFileSync(path.join(ROOT, "demo", "slides.html"), "utf8"));
    assert(!/<link\b[^>]*rel=["']stylesheet["']/i.test(packedHtml), "packed offline slides must not retain external stylesheet links");
    assert(!/<script\b[^>]*\bsrc=/i.test(packedHtml), "packed offline slides must not retain external script src attributes");
    assert(!/https?:\/\//i.test(packedHtml), "packed offline slides must not reference external http(s) URLs");
    assert(packedHtml.includes("data:font/woff2;base64,"), "packed offline slides must inline base64 WOFF2 fonts");

    const packedPath = path.join(tmpDir, "standalone-slides.html");
    fs.writeFileSync(packedPath, packedHtml, "utf8");
    await cdp.send("Emulation.setEmulatedMedia", { media: "screen" });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
    await cdp.send("Page.navigate", { url: `file://${packedPath}` });
    await new Promise((r) => setTimeout(r, 250));
    const offlineState = await cdp.eval(`(async () => {
      await document.fonts.ready;
      document.querySelector("[data-slide-present]").click();
      document.querySelector("[data-slide-next]").click();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        fontsLoaded: Array.from(document.fonts).filter((f) => f.status === "loaded").length,
        presenting: document.querySelector(".slides-deck").classList.contains("is-presenting"),
        counter: document.querySelector("[data-slide-counter]").textContent.trim(),
        topbarCount: document.querySelectorAll(".topbar").length,
      };
    })()`);
    assert(offlineState.scrollWidth <= offlineState.clientWidth, `offline file:// slides overflowed (${offlineState.scrollWidth} > ${offlineState.clientWidth})`);
    assert(offlineState.fontsLoaded > 0, "offline file:// slides failed to load embedded base64 WOFF2 fonts");
    assert(offlineState.presenting && offlineState.counter === "2 / 8", `offline file:// Present navigation failed: ${JSON.stringify(offlineState)}`);
    assert(offlineState.topbarCount === 0, "offline file:// packed slides should strip gallery .topbar");

    // Layer 5e: Full-font (--all-fonts) Korean offline file:// reproducibility verification.
    const koSample = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>한국어 슬라이드 테스트</title><link rel="stylesheet" href="../dist/monograph-slides-ko.css"></head><body><main id="main-content"><div class="slides-deck" data-slides-deck="true"><div class="slide-frame slide-cover is-active"><div class="slide-cover-top"><div class="slide-kicker">기술 브리핑</div><h1 class="slide-title">결정론적 한국어 폰트 재현성 검증</h1><p class="slide-subtitle">오프라인 환경에서도 동일한 한글 타이포그래피를 유지합니다.</p></div></div></div></main><script src="../dist/monograph-slides.js" defer></script></body></html>`;
    const packedKoHtml = packStandaloneSlides(koSample, { allFonts: true });
    assert(packedKoHtml.includes('font-family: "Pretendard"'), "packed --all-fonts slides missing Pretendard @font-face");
    const packedKoPath = path.join(tmpDir, "standalone-slides-ko.html");
    fs.writeFileSync(packedKoPath, packedKoHtml, "utf8");
    await cdp.send("Page.navigate", { url: `file://${packedKoPath}` });
    await new Promise((r) => setTimeout(r, 250));
    const koState = await cdp.eval(`(async () => {
      await document.fonts.ready;
      return {
        pretendardLoaded: Array.from(document.fonts).some((f) => f.family.includes("Pretendard") && f.status === "loaded"),
        wordBreak: getComputedStyle(document.querySelector(".slides-deck")).wordBreak,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    })()`);
    assert(koState.pretendardLoaded, "offline file:// Korean slides failed to load vendored Pretendard font");
    assert(koState.wordBreak === "keep-all", `offline Korean slides expected word-break: keep-all, got ${koState.wordBreak}`);
    assert(!koState.overflow, "offline Korean slides overflowed horizontally");

    assert(cdp.consoleErrors.length === 0, `unexpected browser exceptions: ${cdp.consoleErrors.join("; ")}`);
    ws.close();
    return { checks: results.length, minContrastRatio: minContrastOverall, printChecks, scaleChecks, offlineFileVerified: true, koreanFontVerified: true, visualDiffs };
  } finally {
    if (chrome) chrome.kill("SIGTERM");
    server.close();
    await new Promise((r) => setTimeout(r, 300));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

const staticSummary = runStaticAudits();
const externalValidators = runExternalStandardValidators();
const browserSummary = skipBrowser ? null : await runBrowserQA();
console.log(JSON.stringify({ ok: true, staticSummary, externalValidators, browserSummary, screenshotsWritten: writeScreenshots }, null, 2));
