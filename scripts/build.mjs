#!/usr/bin/env node
// Zero-dependency deterministic bundle builder and SHA-256 manifest generator for Monograph UI.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSS_DIR = path.join(ROOT, "css");
const JS_DIR = path.join(ROOT, "js");
const DIST_DIR = path.join(ROOT, "dist");

function readCSS(name) {
  return fs.readFileSync(path.join(CSS_DIR, name), "utf8").trimEnd();
}

function readJS(name) {
  return fs.readFileSync(path.join(JS_DIR, name), "utf8").trimEnd();
}

export function buildBundlesContent() {
  const header = (title, parts) =>
    `/* Monograph UI (${title}) — generated from ${parts.join(" + ")}. Do not edit dist/ directly. */\n`;

  const tokens = readCSS("tokens.css");
  const fontsKoCSS = readCSS("fonts-ko.css");
  const consoleCSS = readCSS("console.css");
  const editorialCSS = readCSS("editorial.css");
  const slidesCSS = readCSS("slides.css");
  const slidesJS = readJS("slides.js");

  return {
    "monograph-ui.css": `${header("Full Bundle", ["css/tokens.css", "css/console.css", "css/editorial.css", "css/slides.css"])}\n${tokens}\n\n${consoleCSS}\n\n${editorialCSS}\n\n${slidesCSS}\n`,
    "monograph-console.css": `${header("Console Bundle", ["css/tokens.css", "css/console.css"])}\n${tokens}\n\n${consoleCSS}\n`,
    "monograph-editorial.css": `${header("Editorial Bundle", ["css/tokens.css", "css/editorial.css"])}\n${tokens}\n\n${editorialCSS}\n`,
    "monograph-slides.css": `${header("Slides Bundle", ["css/tokens.css", "css/editorial.css", "css/slides.css"])}\n${tokens}\n\n${editorialCSS}\n\n${slidesCSS}\n`,
    "monograph-slides-ko.css": `${header("Slides + Korean Font Bundle", ["css/tokens.css", "css/fonts-ko.css", "css/editorial.css", "css/slides.css"])}\n${tokens}\n\n${fontsKoCSS}\n\n${editorialCSS}\n\n${slidesCSS}\n`,
    "monograph-fonts-ko.css": `${header("Opt-In Korean Font Layer", ["css/fonts-ko.css"])}\n${fontsKoCSS}\n`,
    "monograph-slides.js": `${header("Slides Progressive Controller", ["js/slides.js"])}\n${slidesJS}\n`,
  };
}

export function computeChecksums() {
  const relFiles = [];
  for (const dir of ["css", "js", "dist", "fonts"]) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const entry of fs.readdirSync(abs).sort()) {
      const full = path.join(abs, entry);
      if (fs.statSync(full).isFile()) {
        relFiles.push(`${dir}/${entry}`);
      }
    }
  }
  relFiles.sort();
  return (
    `${relFiles
      .map((rel) => {
        const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, rel))).digest("hex");
        return `${hash}  ${rel}`;
      })
      .join("\n")}\n`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const bundles = buildBundlesContent();
  for (const [name, content] of Object.entries(bundles)) {
    fs.writeFileSync(path.join(DIST_DIR, name), content, "utf8");
  }
  const sums = computeChecksums();
  fs.writeFileSync(path.join(ROOT, "SHA256SUMS"), sums, "utf8");
  console.log(`Built ${Object.keys(bundles).length} bundles in dist/ and updated SHA256SUMS.`);
}
