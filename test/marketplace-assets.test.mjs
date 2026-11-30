import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { createLogo400PngBuffer, writeLogo400PngFile, crc32 } from '../src/logo-png.mjs';

function parsePngChunks(pngBuffer) {
  const PNG_SIG = '89504e470d0a1a0a';
  const sig = pngBuffer.subarray(0, 8).toString('hex');
  assert.equal(sig, PNG_SIG, 'PNG signature mismatch');

  const chunks = [];
  let offset = 8;

  while (offset < pngBuffer.length) {
    assert.ok(offset + 8 <= pngBuffer.length, 'Premature end of PNG file');
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    assert.ok(dataEnd + 4 <= pngBuffer.length, `Chunk ${type} overflows file boundary`);
    const data = pngBuffer.subarray(dataStart, dataEnd);
    const crc = pngBuffer.readUInt32BE(dataEnd);

    // Verify CRC over type + data
    const computedCrc = crc32(pngBuffer, offset + 4, 4 + length);
    assert.equal(crc, computedCrc, `CRC32 mismatch for chunk ${type}`);

    chunks.push({ type, length, data, crc });
    offset = dataEnd + 4;
  }

  return chunks;
}

test('createLogo400PngBuffer produces a valid 400x400 RGB PNG buffer', () => {
  const buf = createLogo400PngBuffer();
  assert.ok(Buffer.isBuffer(buf), 'Must return a Buffer');
  assert.ok(buf.length > 1000, 'PNG buffer should be substantial');

  const chunks = parsePngChunks(buf);
  assert.ok(chunks.length >= 3, 'Must have at least IHDR, IDAT, and IEND chunks');

  // Verify IHDR
  const ihdr = chunks[0];
  assert.equal(ihdr.type, 'IHDR');
  assert.equal(ihdr.length, 13);
  const width = ihdr.data.readUInt32BE(0);
  const height = ihdr.data.readUInt32BE(4);
  const bitDepth = ihdr.data.readUInt8(8);
  const colorType = ihdr.data.readUInt8(9);
  const compression = ihdr.data.readUInt8(10);
  const filter = ihdr.data.readUInt8(11);
  const interlace = ihdr.data.readUInt8(12);

  assert.equal(width, 400, 'Width must be 400');
  assert.equal(height, 400, 'Height must be 400');
  assert.equal(bitDepth, 8, 'Bit depth must be 8');
  assert.equal(colorType, 2, 'Color type must be 2 (RGB)');
  assert.equal(compression, 0, 'Compression must be 0 (deflate)');
  assert.equal(filter, 0, 'Filter method must be 0');
  assert.equal(interlace, 0, 'Interlace must be 0');

  // Verify IDAT and decompression
  const idatChunks = chunks.filter(c => c.type === 'IDAT');
  assert.ok(idatChunks.length >= 1, 'Must have at least one IDAT chunk');
  const combinedIdatData = Buffer.concat(idatChunks.map(c => c.data));
  const decompressed = inflateSync(combinedIdatData);

  const expectedRawLength = 400 * (1 + 400 * 3); // 480,400 bytes
  assert.equal(decompressed.length, expectedRawLength, 'Decompressed scanlines length mismatch');

  // Verify IEND
  const iend = chunks[chunks.length - 1];
  assert.equal(iend.type, 'IEND');
  assert.equal(iend.length, 0);
  assert.equal(iend.crc, 0xae426082, 'IEND CRC32 mismatch');
});

test('assets/logo-400.png on disk is a valid 400x400 PNG file', () => {
  const filePath = path.resolve('assets/logo-400.png');
  assert.ok(fs.existsSync(filePath), 'assets/logo-400.png must exist on disk');

  const fileBuf = fs.readFileSync(filePath);
  assert.equal(fileBuf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature mismatch');

  const chunks = parsePngChunks(fileBuf);
  const ihdr = chunks.find(c => c.type === 'IHDR');
  assert.ok(ihdr, 'IHDR chunk missing');
  assert.equal(ihdr.data.readUInt32BE(0), 400, 'Width must be 400');
  assert.equal(ihdr.data.readUInt32BE(4), 400, 'Height must be 400');

  const idatChunks = chunks.filter(c => c.type === 'IDAT');
  const idatData = Buffer.concat(idatChunks.map(c => c.data));
  const decompressed = inflateSync(idatData);
  assert.equal(decompressed.length, 400 * (1 + 400 * 3), 'Decompressed size must be 400 * (1 + 400 * 3)');

  const iend = chunks.find(c => c.type === 'IEND');
  assert.ok(iend, 'IEND chunk missing');
});

test('writeLogo400PngFile writes to custom destination path', () => {
  const tmpDir = path.resolve('test/.tmp-marketplace');
  const tmpFile = path.join(tmpDir, 'test-logo.png');
  try {
    const res = writeLogo400PngFile({ outPath: tmpFile });
    assert.equal(res.outPath, tmpFile);
    assert.ok(res.bytes > 1000);
    assert.ok(fs.existsSync(tmpFile));
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    if (fs.existsSync(tmpDir)) fs.rmdirSync(tmpDir);
  }
});

test('llms-install.md exists and satisfies specification and privacy constraints', () => {
  const installPath = path.resolve('llms-install.md');
  assert.ok(fs.existsSync(installPath), 'llms-install.md must exist at repo root');

  const content = fs.readFileSync(installPath, 'utf8');

  // Required terms and references
  assert.ok(content.includes('@kolivri/memoreal-mcp'), 'Must document @kolivri/memoreal-mcp');
  assert.ok(content.includes('cline_mcp_settings.json'), 'Must document cline_mcp_settings.json');
  assert.ok(content.includes('.roo/mcp.json'), 'Must document .roo/mcp.json');
  assert.ok(content.includes('mcpServers'), 'Must document mcpServers config key');
  assert.ok(content.includes('connect_account'), 'Must document connect_account in-chat tool');
  assert.ok(content.includes('health'), 'Must document health verification tool');
  assert.ok(content.includes('bootstrap_project'), 'Must document bootstrap_project tool');
  assert.ok(content.includes('1,000 free') || content.includes('1000 free') || content.includes('1,000'), 'Must document free quota');
  assert.ok(content.includes('https://memoreal.kolivri.com'), 'Must reference official portal URL');

  // Multi-client support
  const clients = ['Cline', 'Roo Code', 'Goose', 'Continue', 'Cursor', 'Claude Code'];
  for (const client of clients) {
    assert.ok(content.includes(client), `Must document ${client} configuration`);
  }

  // Privacy and security invariants
  const kolivriEmailRegex = /[a-zA-Z0-9._%+-]+@kolivri\.com/gi;
  const emailMatches = content.match(kolivriEmailRegex);
  assert.equal(emailMatches, null, `llms-install.md must not contain @kolivri.com email addresses: ${JSON.stringify(emailMatches)}`);

  const generalEmailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
  const anyEmailMatches = content.match(generalEmailRegex);
  assert.equal(anyEmailMatches, null, `llms-install.md must not contain personal email addresses: ${JSON.stringify(anyEmailMatches)}`);

  // Phone number privacy check (e.g. +972 or Israeli phone numbers)
  const phoneRegex = /(\+972|05\d-?\d{7})/g;
  assert.equal(content.match(phoneRegex), null, 'llms-install.md must not contain phone numbers');
});
