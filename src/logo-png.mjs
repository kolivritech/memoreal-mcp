import { deflateSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    if (c & 1) {
      c = 0xedb88320 ^ (c >>> 1);
    } else {
      c = c >>> 1;
    }
  }
  CRC_TABLE[n] = c >>> 0;
}

export function crc32(buffer, offset = 0, length = buffer.length - offset) {
  let crc = 0xffffffff;
  const end = offset + length;
  for (let i = offset; i < end; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(typeStr, dataBuf) {
  const typeBuf = Buffer.from(typeStr, 'ascii');
  const len = dataBuf ? dataBuf.length : 0;
  const chunk = Buffer.alloc(4 + 4 + len + 4);
  chunk.writeUInt32BE(len, 0);
  typeBuf.copy(chunk, 4);
  if (len > 0) {
    dataBuf.copy(chunk, 8);
  }
  const crcVal = crc32(chunk, 4, 4 + len);
  chunk.writeUInt32BE(crcVal, 8 + len);
  return chunk;
}

function clamp(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

function mix(c1, c2, t) {
  return [
    Math.round(c1[0] * (1 - t) + c2[0] * t),
    Math.round(c1[1] * (1 - t) + c2[1] * t),
    Math.round(c1[2] * (1 - t) + c2[2] * t),
  ];
}

function sdRoundedBox(px, py, cx, cy, hx, hy, r) {
  const dx = Math.abs(px - cx) - (hx - r);
  const dy = Math.abs(py - cy) - (hy - r);
  const ax = Math.max(dx, 0);
  const ay = Math.max(dy, 0);
  const outsideDist = Math.hypot(ax, ay);
  const insideDist = Math.min(Math.max(dx, dy), 0);
  return outsideDist + insideDist - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  const dx = pax - bax * h;
  const dy = pay - bay * h;
  return Math.hypot(dx, dy);
}

export function createLogo400PngBuffer() {
  const width = 400;
  const height = 400;

  // Colors
  const COLOR_BG = [11, 15, 23];         // #0b0f17
  const COLOR_PANEL = [20, 34, 50];      // #142232
  const COLOR_MINT = [60, 224, 192];     // #3ce0c0

  // 5 Nodes for M Mark centered around (200, 200)
  const nodes = [
    { x: 112, y: 276 }, // Node 0: bottom-left
    { x: 112, y: 132 }, // Node 1: top-left
    { x: 200, y: 216 }, // Node 2: center dip
    { x: 288, y: 132 }, // Node 3: top-right
    { x: 288, y: 276 }, // Node 4: bottom-right
  ];

  const strokeSegments = [
    [nodes[0], nodes[1]],
    [nodes[1], nodes[2]],
    [nodes[2], nodes[3]],
    [nodes[3], nodes[4]],
  ];

  const strokeRadius = 7.5;
  const nodeOuterRadius = 16.5;
  const nodeInnerRadius = 8.0;
  const nodeCenterRadius = 2.5;

  const rowStride = 1 + width * 3;
  const rawData = Buffer.alloc(height * rowStride);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowStride;
    rawData[rowOffset] = 0; // Filter: 0 (None)

    for (let x = 0; x < width; x++) {
      let pixelColor = COLOR_BG;

      // Outer Badge background & rounded panel
      const dBadge = sdRoundedBox(x, y, 200, 200, 168, 168, 54);
      const borderWidth = 3.5;
      const dInner = dBadge + borderWidth;

      if (dBadge < 1.5) {
        const badgeAlpha = clamp(0.5 - dBadge, 0, 1);
        const panelAlpha = clamp(0.5 - dInner, 0, 1);
        const borderAlpha = badgeAlpha * (1 - panelAlpha);

        // Center subtle radial brightening on inner panel
        const distCenter = Math.hypot(x - 200, y - 200);
        const centerBrighten = clamp(1 - distCenter / 240, 0, 1) * 0.12;
        const panelShaded = mix(COLOR_PANEL, [26, 44, 64], centerBrighten);

        pixelColor = mix(pixelColor, panelShaded, panelAlpha * badgeAlpha);
        pixelColor = mix(pixelColor, COLOR_MINT, borderAlpha);
      }

      // M Node-Graph Mark
      let minEdgeDist = 999;
      for (const [a, b] of strokeSegments) {
        const d = sdSegment(x, y, a.x, a.y, b.x, b.y) - strokeRadius;
        if (d < minEdgeDist) minEdgeDist = d;
      }

      let minNodeDist = 999;
      for (const node of nodes) {
        const d = Math.hypot(x - node.x, y - node.y);
        if (d < minNodeDist) minNodeDist = d;
      }

      const dNodeOuter = minNodeDist - nodeOuterRadius;
      const dMarkOuter = Math.min(minEdgeDist, dNodeOuter);

      // Subtle glow around M mark inside the panel
      if (dMarkOuter > 0 && dMarkOuter < 18) {
        const glowFactor = Math.exp(-dMarkOuter / 4.5) * 0.28;
        pixelColor = mix(pixelColor, COLOR_MINT, glowFactor);
      }

      // Solid Mint strokes and outer node body
      if (dMarkOuter < 1.5) {
        const markAlpha = clamp(0.5 - dMarkOuter, 0, 1);
        pixelColor = mix(pixelColor, COLOR_MINT, markAlpha);
      }

      // Dark inner ring of nodes (network vertex look)
      const dNodeInner = minNodeDist - nodeInnerRadius;
      if (dNodeInner < 1.5) {
        const coreAlpha = clamp(0.5 - dNodeInner, 0, 1);
        pixelColor = mix(pixelColor, COLOR_BG, coreAlpha);
      }

      // Tiny mint center dot inside each node
      const dNodeDot = minNodeDist - nodeCenterRadius;
      if (dNodeDot < 1.5) {
        const dotAlpha = clamp(0.5 - dNodeDot, 0, 1);
        pixelColor = mix(pixelColor, COLOR_MINT, dotAlpha);
      }

      const pxOffset = rowOffset + 1 + x * 3;
      rawData[pxOffset] = pixelColor[0];
      rawData[pxOffset + 1] = pixelColor[1];
      rawData[pxOffset + 2] = pixelColor[2];
    }
  }

  // PNG Signature
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  // IHDR Data
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData.writeUInt8(8, 8); // 8-bit depth
  ihdrData.writeUInt8(2, 9); // Color type 2: RGB
  ihdrData.writeUInt8(0, 10); // Compression method 0 (deflate)
  ihdrData.writeUInt8(0, 11); // Filter method 0
  ihdrData.writeUInt8(0, 12); // Interlace method 0 (none)

  const ihdrChunk = makeChunk('IHDR', ihdrData);

  // IDAT Chunk
  const compressed = deflateSync(rawData, { level: 9 });
  const idatChunk = makeChunk('IDAT', compressed);

  // IEND Chunk
  const iendChunk = makeChunk('IEND', null);

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

export function writeLogo400PngFile({ outPath = 'assets/logo-400.png' } = {}) {
  const buf = createLogo400PngBuffer();
  const dir = path.dirname(outPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(outPath, buf);
  return { outPath, bytes: buf.length };
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const result = writeLogo400PngFile();
  process.stdout.write(`Generated ${result.outPath} (${result.bytes} bytes)\n`);
}
