import fs from 'node:fs';
import path from 'node:path';

export interface ImageDimensions {
  width: number;
  height: number;
  format: 'jpeg' | 'png' | 'webp' | 'svg';
}

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3,
  0xc5, 0xc6, 0xc7,
  0xc9, 0xca, 0xcb,
  0xcd, 0xce, 0xcf,
]);

function parsePngDimensions(buf: Buffer): ImageDimensions | null {
  if (
    buf.length < 24 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a ||
    buf.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    return null;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width <= 0 || height <= 0) return null;
  return { width, height, format: 'png' };
}

function parseJpegDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset < buf.length) {
    if (buf[offset] !== 0xff) {
      return null;
    }
    while (offset < buf.length && buf[offset] === 0xff) {
      offset++;
    }
    if (offset >= buf.length) {
      return null;
    }
    const marker = buf[offset++];
    // Standalone markers without length field (TEM, RST0..RST7, SOI, EOI)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue;
    }
    // EOI or SOS (start of entropy-coded scan)
    if (marker === 0xd9 || marker === 0xda) {
      break;
    }
    if (offset + 2 > buf.length) {
      return null;
    }
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) {
      return null;
    }
    if (JPEG_SOF_MARKERS.has(marker)) {
      if (segLen < 7) return null;
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      if (width <= 0 || height <= 0) return null;
      return { width, height, format: 'jpeg' };
    }
    offset += segLen;
  }
  return null;
}

function parseWebpDimensions(buf: Buffer): ImageDimensions | null {
  if (
    buf.length < 21 ||
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return null;
  }
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    if (buf.length < 30) return null;
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return width > 0 && height > 0 ? { width, height, format: 'webp' } : null;
  }
  if (chunk === 'VP8 ') {
    if (buf.length < 30 || buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) {
      return null;
    }
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height, format: 'webp' } : null;
  }
  if (chunk === 'VP8L') {
    if (buf.length < 25 || buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height, format: 'webp' } : null;
  }
  return null;
}

function parseSvgNumericAttr(attrs: string, name: 'width' | 'height'): number | null {
  const match = attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i'));
  if (!match) return null;
  const raw = match[1].trim();
  if (raw.endsWith('%')) return null;
  const numMatch = raw.match(/^([0-9]+(?:\.[0-9]+)?)(?:px)?$/i);
  if (!numMatch) return null;
  const val = Number(numMatch[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function parseSvgDimensions(text: string): ImageDimensions | null {
  const svgMatch = text.match(/<svg\b([^>]*)>/i);
  if (!svgMatch) return null;
  const attrs = svgMatch[1];
  const vbMatch = attrs.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  if (vbMatch) {
    const parts = vbMatch[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3], format: 'svg' };
    }
  }
  const width = parseSvgNumericAttr(attrs, 'width');
  const height = parseSvgNumericAttr(attrs, 'height');
  if (width !== null && height !== null) {
    return { width, height, format: 'svg' };
  }
  return null;
}

/**
 * Reads image dimensions from JPEG, PNG, WebP, or SVG files without external dependencies.
 * Returns null if the file cannot be read or its header/dimensions are invalid.
 */
export function readImageDimensions(filePath: string): ImageDimensions | null {
  let buf: Buffer;
  try {
    buf = fs.readFileSync(filePath);
  } catch {
    return null;
  }
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.svg') {
    return parseSvgDimensions(buf.toString('utf8'));
  }
  if (ext === '.png') {
    return parsePngDimensions(buf);
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return parseJpegDimensions(buf);
  }
  if (ext === '.webp') {
    return parseWebpDimensions(buf);
  }
  return (
    parsePngDimensions(buf) ??
    parseJpegDimensions(buf) ??
    parseWebpDimensions(buf) ??
    parseSvgDimensions(buf.toString('utf8'))
  );
}
