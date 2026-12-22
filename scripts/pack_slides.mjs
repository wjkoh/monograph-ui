#!/usr/bin/env node
// Zero-dependency single-file offline HTML slide deck packer for Monograph UI.
// Inlines dist/monograph-slides.css (or monograph-slides-ko.css when Korean is detected
// or --all-fonts / --ko-font is passed), base64 WOFF2 fonts, and dist/monograph-slides.js
// so the output .html file opens directly over file:// with zero server or network access.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function inlineFontsInCSS(cssText, fontsDir) {
  return cssText.replace(
    /url\(\s*["']?\.\.\/fonts\/([^)"']+\.woff2)["']?\s*\)/g,
    (_match, filename) => {
      const fontPath = path.join(fontsDir, filename);
      if (!fs.existsSync(fontPath)) {
        throw new Error(`Missing font asset referenced by CSS: ${fontPath}`);
      }
      const b64 = fs.readFileSync(fontPath).toString("base64");
      return `url("data:font/woff2;base64,${b64}")`;
    }
  );
}

export function packStandaloneSlides(inputHtml, opts = {}) {
  const rootDir = opts.rootDir || ROOT;
  const hasKorean = /\blang=["']ko["']/i.test(inputHtml) || /[\uAC00-\uD7AF]/.test(inputHtml);
  const useKoFont = opts.latinOnly ? false : Boolean(opts.allFonts || opts.koFont || hasKorean);
  const cssFile = useKoFont ? "monograph-slides-ko.css" : "monograph-slides.css";
  const cssPath = path.join(rootDir, "dist", cssFile);
  const jsPath = path.join(rootDir, "dist", "monograph-slides.js");
  const fontsDir = path.join(rootDir, "fonts");

  if (!fs.existsSync(cssPath) || !fs.existsSync(jsPath)) {
    throw new Error(`Missing dist/${cssFile} or dist/monograph-slides.js. Run node scripts/build.mjs first.`);
  }

  const inlinedCSS = inlineFontsInCSS(fs.readFileSync(cssPath, "utf8"), fontsDir);
  const inlinedJS = fs.readFileSync(jsPath, "utf8").replace(/<\/script>/gi, "<\\/script>");

  let html = inputHtml;

  // Strip local stylesheet links to monograph CSS layers and bundles.
  html = html.replace(
    /\s*<link\b[^>]*rel=["']stylesheet["'][^>]*href=["'](?:\.\.\/)?(?:css|dist)\/[^"']+\.css["'][^>]*>\s*/gi,
    "\n"
  );

  // Strip local script tags referencing monograph-slides.js or js/slides.js.
  html = html.replace(
    /\s*<script\b[^>]*src=["'](?:\.\.\/)?(?:js|dist)\/(?:monograph-)?slides\.js["'][^>]*>\s*<\/script>\s*/gi,
    "\n"
  );

  // Strip optional gallery navigation chrome marked with data-pack-strip.
  html = html.replace(
    /\s*<(header|nav|a)\b[^>]*\bdata-pack-strip\b[^>]*>[\s\S]*?<\/\1>\s*/gi,
    "\n"
  );

  // Inject self-contained <style> before </head>.
  if (!/<\/head>/i.test(html)) {
    throw new Error("Input HTML must contain a </head> closing tag.");
  }
  html = html.replace(/<\/head>/i, `  <style>\n${inlinedCSS}\n  </style>\n</head>`);

  // Inject optional progressive controller before </body> unless disabled.
  if (opts.includeJS !== false) {
    if (!/<\/body>/i.test(html)) {
      throw new Error("Input HTML must contain a </body> closing tag.");
    }
    html = html.replace(/<\/body>/i, `  <script>\n${inlinedJS}\n  </script>\n</body>`);
  }

  return html;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const noJS = args.includes("--no-js");
  const allFonts = args.includes("--all-fonts");
  const koFont = args.includes("--ko-font");
  const latinOnly = args.includes("--latin-only");
  const positional = args.filter((a) => !a.startsWith("--"));
  const inputPath = positional[0] ? path.resolve(positional[0]) : path.join(ROOT, "demo", "slides.html");
  const outputPath = positional[1]
    ? path.resolve(positional[1])
    : path.join(ROOT, "dist", "standalone-slides-demo.html");

  const inputHtml = fs.readFileSync(inputPath, "utf8");
  const packed = packStandaloneSlides(inputHtml, {
    includeJS: !noJS,
    allFonts,
    koFont,
    latinOnly,
  });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, packed, "utf8");
  const kb = (Buffer.byteLength(packed, "utf8") / 1024).toFixed(1);
  console.log(`Packed standalone offline slides to ${outputPath} (${kb} KB).`);
}
