#!/usr/bin/env node
// Zero-dependency static audit, integrity check, and headless Chromium Visual QA for Monograph UI.

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildBundlesContent, computeChecksums } from "./build.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const writeScreenshots = process.argv.includes("--write-screenshots");
const skipBrowser = process.argv.includes("--skip-browser");

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`VERIFY FAILED: ${msg}`);
  }
}

function checkBalancedBraces(filePath, content) {
  let depth = 0;
  let inComment = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];
    if (!inComment && ch === "/" && next === "*") {
      inComment = true;
      i++;
      continue;
    }
    if (inComment && ch === "*" && next === "/") {
      inComment = false;
      i++;
      continue;
    }
    if (inComment) continue;
    if (ch === "{") depth++;
    if (ch === "}") depth--;
    assert(depth >= 0, `${filePath}: unexpected closing brace at offset ${i}`);
  }
  assert(depth === 0, `${filePath}: unclosed braces remaining (depth=${depth})`);
}

function runStaticAudits() {
  // 1. Verify dist/ bundles match css/ sources with zero drift.
  const expectedBundles = buildBundlesContent();
  for (const [name, expected] of Object.entries(expectedBundles)) {
    const actualPath = path.join(ROOT, "dist", name);
    assert(fs.existsSync(actualPath), `missing dist/${name} (run node scripts/build.mjs)`);
    const actual = fs.readFileSync(actualPath, "utf8");
    assert(actual === expected, `dist/${name} is out of sync with css/ (run node scripts/build.mjs)`);
  }

  // 2. Verify SHA256SUMS matches disk.
  const sumsPath = path.join(ROOT, "SHA256SUMS");
  assert(fs.existsSync(sumsPath), "missing SHA256SUMS (run node scripts/build.mjs)");
  const expectedSums = computeChecksums();
  const actualSums = fs.readFileSync(sumsPath, "utf8");
  assert(actualSums === expectedSums, "SHA256SUMS is stale (run node scripts/build.mjs)");

  // 3. Audit CSS files for syntax, layers, dark mode, print standard, and zero external URLs.
  const cssFiles = fs.readdirSync(path.join(ROOT, "css")).filter((f) => f.endsWith(".css")).sort();
  assert(cssFiles.length >= 3, "expected at least 3 source CSS files");
  for (const file of cssFiles) {
    const content = fs.readFileSync(path.join(ROOT, "css", file), "utf8");
    checkBalancedBraces(`css/${file}`, content);
    assert(!/url\(\s*['"]?https?:/i.test(content), `css/${file} must not reference external http(s) URLs`);
  }
  const tokensCSS = fs.readFileSync(path.join(ROOT, "css", "tokens.css"), "utf8");
  assert(tokensCSS.includes("@layer reset, tokens, base, layout, components, print;"), "tokens.css missing @layer declaration");
  assert(tokensCSS.includes(':root[data-theme="dark"]'), "tokens.css missing dark theme tokens");
  assert(tokensCSS.includes("html.text-scale-lg"), "tokens.css missing large-text readability scale");
  assert(tokensCSS.includes("@media print") && tokensCSS.includes("#000000"), "tokens.css missing pure #000000 print rules");

  // 4. Audit demo HTML pages for strict CSP hygiene (zero inline styles, scripts, or external CDNs).
  const demoFiles = fs.readdirSync(path.join(ROOT, "demo")).filter((f) => f.endsWith(".html")).sort();
  assert(demoFiles.length >= 5, "expected at least 5 demo HTML files");
  for (const file of demoFiles) {
    const html = fs.readFileSync(path.join(ROOT, "demo", file), "utf8");
    assert(html.startsWith("<!doctype html>"), `demo/${file} missing <!doctype html>`);
    assert(/<html\s+lang="en"/.test(html), `demo/${file} missing lang="en"`);
    assert(html.includes('name="viewport"'), `demo/${file} missing viewport meta`);
    assert(/<title>[^<]+<\/title>/.test(html), `demo/${file} missing title`);
    assert(!/\sstyle\s*=/i.test(html), `demo/${file} contains forbidden inline style attribute`);
    assert(!/<script\b/i.test(html), `demo/${file} contains forbidden <script> tag`);
    assert(!/<(link|img)\b[^>]+https?:\/\//i.test(html), `demo/${file} references external CDN asset`);
  }

  return { cssFiles: cssFiles.length, demoFiles: demoFiles.length };
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  for (const bin of ["chromium", "google-chrome", "chromium-browser"]) {
    try {
      const p = execFileSync("which", [bin], { encoding: "utf8" }).trim();
      if (p) return p;
    } catch {}
  }
  return "";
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
  async screenshot(filePath) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(filePath, Buffer.from(data, "base64"));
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

async function runBrowserQA() {
  const chromeBin = findChromeBinary();
  assert(chromeBin !== "", "headless Chrome/Chromium binary not found (set CHROME_BIN)");

  const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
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
    { url: "/demo/ghostteam-inbox.html", width: 1440, height: 920, mobile: false, out: "desktop-ops-inbox.png" },
    { url: "/demo/quant-ops.html", width: 1440, height: 900, mobile: false, out: "desktop-quant-telemetry.png" },
    { url: "/demo/quant-ops-dark.html", width: 1440, height: 900, mobile: false, out: "desktop-quant-dark.png" },
    { url: "/demo/pilot-deal-copilot.html", width: 1440, height: 900, mobile: false, out: "desktop-deal-a2ui.png" },
    { url: "/demo/ghostbook-chapter.html", width: 1440, height: 960, mobile: false, out: "desktop-editorial-chapter.png" },
    { url: "/demo/index.html", width: 1440, height: 900, mobile: false, out: null },
    { url: "/demo/quant-ops.html", width: 390, height: 980, mobile: true, out: "mobile-quant-telemetry.png" },
    { url: "/demo/ghostteam-inbox.html", width: 390, height: 844, mobile: true, out: null },
    { url: "/demo/pilot-deal-copilot.html", width: 390, height: 844, mobile: true, out: null },
    { url: "/demo/ghostbook-chapter.html", width: 390, height: 844, mobile: true, out: null },
    { url: "/demo/index.html", width: 390, height: 844, mobile: true, out: null },
  ];

  let chrome;
  try {
    chrome = spawn(chromeBin, [
      "--headless=new",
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
    for (const c of checks) {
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
      if (writeScreenshots && c.out) {
        await cdp.screenshot(path.join(outDir, c.out));
      }
      results.push({ url: c.url, viewport: `${c.width}x${c.height}`, ...metrics });
    }
    assert(cdp.consoleErrors.length === 0, `unexpected browser exceptions: ${cdp.consoleErrors.join("; ")}`);
    ws.close();
    return results;
  } finally {
    if (chrome) chrome.kill("SIGTERM");
    server.close();
    await new Promise((r) => setTimeout(r, 300));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

const staticSummary = runStaticAudits();
const browserResults = skipBrowser ? [] : await runBrowserQA();
console.log(JSON.stringify({ ok: true, staticSummary, browserChecks: browserResults.length, screenshotsWritten: writeScreenshots }, null, 2));
