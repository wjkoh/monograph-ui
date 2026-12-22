#!/usr/bin/env node
// Zero-dependency PNG decoder and visual regression differ for Monograph UI.
// Supports 8-bit RGB/RGBA non-interlaced PNGs (matching Chrome CDP Page.captureScreenshot output)
// and computes both strict per-pixel diff and cross-OS 8x8 perceptual block diff.

import zlib from "node:zlib";

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePNG(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error("Invalid PNG signature");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) {
      throw new Error(`Truncated PNG chunk: ${type}`);
    }
    if (type === "IHDR") {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
      const interlace = buf[dataStart + 12];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
        throw new Error(`Unsupported PNG format (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace})`);
      }
    } else if (type === "IDAT") {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0 || idatChunks.length === 0) {
    throw new Error("PNG missing IHDR or IDAT chunks");
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const expectedLen = (stride + 1) * height;
  if (raw.length < expectedLen) {
    throw new Error(`Inflated PNG too short (${raw.length} < ${expectedLen})`);
  }

  const pixels = new Uint8Array(width * height * 4);
  const prevRow = new Uint8Array(stride);
  const curRow = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + 1 + x];
      const left = x >= bpp ? curRow[x - bpp] : 0;
      const up = prevRow[x];
      const upLeft = x >= bpp ? prevRow[x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + left) & 0xff;
      else if (filter === 2) recon = (val + up) & 0xff;
      else if (filter === 3) recon = (val + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paethPredictor(left, up, upLeft)) & 0xff;
      else if (filter !== 0) throw new Error(`Unsupported PNG filter type ${filter}`);
      curRow[x] = recon;
    }

    const outRow = y * width * 4;
    if (bpp === 4) {
      pixels.set(curRow, outRow);
    } else {
      for (let x = 0; x < width; x++) {
        const s = x * 3;
        const d = outRow + x * 4;
        pixels[d] = curRow[s];
        pixels[d + 1] = curRow[s + 1];
        pixels[d + 2] = curRow[s + 2];
        pixels[d + 3] = 255;
      }
    }
    prevRow.set(curRow);
  }

  return { width, height, pixels };
}

export function comparePNGs(baselineBuf, actualBuf, opts = {}) {
  const pixelTolerance = opts.pixelTolerance ?? 24;
  const blockSize = opts.blockSize ?? 8;
  const blockTolerance = opts.blockTolerance ?? 16;

  const base = decodePNG(baselineBuf);
  const curr = decodePNG(actualBuf);
  if (base.width !== curr.width || base.height !== curr.height) {
    return {
      widthMatch: false,
      baseSize: `${base.width}x${base.height}`,
      currSize: `${curr.width}x${curr.height}`,
      pixelDiffPct: 100,
      blockDiffPct: 100,
    };
  }

  const totalPixels = base.width * base.height;
  let diffPixels = 0;
  for (let i = 0; i < base.pixels.length; i += 4) {
    const dr = Math.abs(base.pixels[i] - curr.pixels[i]);
    const dg = Math.abs(base.pixels[i + 1] - curr.pixels[i + 1]);
    const db = Math.abs(base.pixels[i + 2] - curr.pixels[i + 2]);
    const da = Math.abs(base.pixels[i + 3] - curr.pixels[i + 3]);
    if (Math.max(dr, dg, db, da) > pixelTolerance) {
      diffPixels++;
    }
  }

  // 8x8 block-averaged perceptual comparison absorbs cross-OS subpixel font rasterization
  // while catching layout shifts, missing elements, color regressions, and theme errors.
  const bxCount = Math.ceil(base.width / blockSize);
  const byCount = Math.ceil(base.height / blockSize);
  const totalBlocks = bxCount * byCount;
  let diffBlocks = 0;

  for (let by = 0; by < byCount; by++) {
    const y0 = by * blockSize;
    const y1 = Math.min(y0 + blockSize, base.height);
    for (let bx = 0; bx < bxCount; bx++) {
      const x0 = bx * blockSize;
      const x1 = Math.min(x0 + blockSize, base.width);
      let br = 0, bg = 0, bb = 0;
      let cr = 0, cg = 0, cb = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = (y * base.width + x) * 4;
          br += base.pixels[idx];
          bg += base.pixels[idx + 1];
          bb += base.pixels[idx + 2];
          cr += curr.pixels[idx];
          cg += curr.pixels[idx + 1];
          cb += curr.pixels[idx + 2];
          n++;
        }
      }
      const maxMeanDiff = Math.max(
        Math.abs(br - cr) / n,
        Math.abs(bg - cg) / n,
        Math.abs(bb - cb) / n
      );
      if (maxMeanDiff > blockTolerance) {
        diffBlocks++;
      }
    }
  }

  return {
    widthMatch: true,
    baseSize: `${base.width}x${base.height}`,
    currSize: `${curr.width}x${curr.height}`,
    pixelDiffPct: Number(((diffPixels / totalPixels) * 100).toFixed(3)),
    blockDiffPct: Number(((diffBlocks / totalBlocks) * 100).toFixed(3)),
  };
}
