// Thursday 26 November 2026 - the world's news in one image.
//
// A program that draws a full-colour newspaper front page (1024x768 PNG)
// from the day's real news, using only the Node 22 standard library.
// No network, no randomness, no clock: the same run always writes the
// same bytes, so two runs are byte-identical.
//
// The picture is drawn entirely in code: a masthead, a strip of big
// numbers, colour-coded region bands, one illustrated panel per main
// story (ship, refinery, rocket, flames, maps, charts, satellite and
// more) — three big leads and ten featured cards in two rows of five —
// and a list of 37 more stories. All 50 stories were first reported on
// Thursday 26 November 2026.
//
// Run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------
// PNG encoder: colour type 2 (RGB), 8 bit, filter 0, zlib level 9.
// ---------------------------------------------------------------------------

const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}

function encodePNG(width: number, height: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 3)] = 0; // filter: none
    Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (1 + width * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type 2: RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Canvas: a 1024x768 RGB buffer and small raster helpers.
// ---------------------------------------------------------------------------

const W = 1024;
const H = 768;
const img = new Uint8Array(W * H * 3);

// Clipping rectangle. Drawing helpers honour it; art is clipped to its panel.
let clipX0 = 0;
let clipY0 = 0;
let clipX1 = W;
let clipY1 = H;

function setClip(x0: number, y0: number, x1: number, y1: number): void {
  clipX0 = Math.max(0, Math.floor(x0));
  clipY0 = Math.max(0, Math.floor(y0));
  clipX1 = Math.min(W, Math.ceil(x1));
  clipY1 = Math.min(H, Math.ceil(y1));
}

function resetClip(): void {
  clipX0 = 0;
  clipY0 = 0;
  clipX1 = W;
  clipY1 = H;
}

type RGB = [number, number, number];

function setPx(x: number, y: number, c: RGB): void {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < clipX0 || y < clipY0 || x >= clipX1 || y >= clipY1) return;
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  img[i] = c[0];
  img[i + 1] = c[1];
  img[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(clipX0, Math.floor(x));
  const y0 = Math.max(clipY0, Math.floor(y));
  const x1 = Math.min(clipX1, Math.ceil(x + w));
  const y1 = Math.min(clipY1, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    let i = (yy * W + x0) * 3;
    for (let xx = x0; xx < x1; xx++) {
      img[i] = c[0];
      img[i + 1] = c[1];
      img[i + 2] = c[2];
      i += 3;
    }
  }
}

function hLine(x0: number, x1: number, y: number, c: RGB): void {
  if (x1 < x0) [x0, x1] = [x1, x0];
  for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) setPx(x, y, c);
}

function vLine(x: number, y0: number, y1: number, c: RGB): void {
  if (y1 < y0) [y0, y1] = [y1, y0];
  for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) setPx(x, y, c);
}

// Bresenham line. Coordinates are rounded first so the loop always ends.
function line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    setPx(x, y, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

function thickLine(x0: number, y0: number, x1: number, y1: number, t: number, c: RGB): void {
  const r = Math.floor(t / 2);
  for (let a = -r; a <= r; a++) {
    for (let b = -r; b <= r; b++) line(x0 + a, y0 + b, x1 + a, y1 + b, c);
  }
}

function disc(cx: number, cy: number, r: number, c: RGB): void {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) setPx(x, y, c);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) setPx(x, y, c);
    }
  }
}

function tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minX = Math.floor(Math.min(x0, x1, x2));
  const maxX = Math.ceil(Math.max(x0, x1, x2));
  const minY = Math.floor(Math.min(y0, y1, y2));
  const maxY = Math.ceil(Math.max(y0, y1, y2));
  const d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (d === 0) return;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const a = ((x1 - x) * (y2 - y) - (y1 - y) * (x2 - x)) / d;
      const b = ((x2 - x) * (y0 - y) - (y2 - y) * (x0 - x)) / d;
      const cc = 1 - a - b;
      if (a >= 0 && b >= 0 && cc >= 0) setPx(x, y, c);
    }
  }
}

// Scanline polygon fill.
function poly(pts: Array<[number, number]>, c: RGB): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % pts.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
        xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      hLine(Math.ceil(xs[k]), Math.floor(xs[k + 1]), y, c);
    }
  }
}

// Outline of a rectangle, 1px.
function frame(x: number, y: number, w: number, h: number, c: RGB): void {
  hLine(x, x + w - 1, y, c);
  hLine(x, x + w - 1, y + h - 1, c);
  vLine(x, y, y + h - 1, c);
  vLine(x + w - 1, y, y + h - 1, c);
}

// ---------------------------------------------------------------------------
// Bitmap font: 5x7, drawn fresh here. '#' is ink, '.' is empty.
// ---------------------------------------------------------------------------

const FONT: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '##..#', '#.#.#', '#..##', '#..##', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  a: ['.....', '.....', '.###.', '....#', '.####', '#...#', '.####'],
  b: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '####.'],
  c: ['.....', '.....', '.####', '#....', '#....', '#....', '.####'],
  d: ['....#', '....#', '.####', '#...#', '#...#', '#...#', '.####'],
  e: ['.....', '.....', '.###.', '#...#', '#####', '#....', '.###.'],
  f: ['..##.', '.#..#', '.#...', '###..', '.#...', '.#...', '.#...'],
  g: ['.....', '.....', '.####', '#...#', '#...#', '.####', '....#'],
  h: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '#...#'],
  i: ['..#..', '.....', '.##..', '..#..', '..#..', '..#..', '.###.'],
  j: ['...#.', '.....', '..##.', '...#.', '...#.', '...#.', '##...'],
  k: ['#....', '#....', '#..#.', '#.#..', '##...', '#.#..', '#..#.'],
  l: ['.##..', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  m: ['.....', '.....', '##.#.', '#.#.#', '#.#.#', '#.#.#', '#.#.#'],
  n: ['.....', '.....', '####.', '#...#', '#...#', '#...#', '#...#'],
  o: ['.....', '.....', '.###.', '#...#', '#...#', '#...#', '.###.'],
  p: ['.....', '.....', '####.', '#...#', '#...#', '####.', '#....'],
  q: ['.....', '.....', '.####', '#...#', '#...#', '.####', '....#'],
  r: ['.....', '.....', '#.##.', '##..#', '#....', '#....', '#....'],
  s: ['.....', '.....', '.####', '#....', '.###.', '....#', '####.'],
  t: ['.#...', '.#...', '###..', '.#...', '.#...', '.#...', '..##.'],
  u: ['.....', '.....', '#...#', '#...#', '#...#', '#..##', '.##.#'],
  v: ['.....', '.....', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  w: ['.....', '.....', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  x: ['.....', '.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  y: ['.....', '.....', '#...#', '#...#', '.####', '....#', '.###.'],
  z: ['.....', '.....', '#####', '...#.', '..#..', '.#...', '#####'],
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '...#.', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.....', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.....', '..##.', '..#..'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  ';': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.#...'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  "'": ['..#..', '..#..', '..#..', '.....', '.....', '.....', '.....'],
  '"': ['.#.#.', '.#.#.', '.#.#.', '.....', '.....', '.....', '.....'],
  '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
  '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
  ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '%': ['##..#', '##.#.', '...#.', '..#..', '.#...', '#.##.', '#..##'],
  '+': ['.....', '..#..', '..#..', '.###.', '..#..', '..#..', '.....'],
  '&': ['.##..', '#..#.', '#..#.', '.#...', '#.#.#', '#..#.', '.##.#'],
  $: ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],
  '#': ['.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.'],
  '@': ['.###.', '#...#', '#.###', '#.#.#', '#.###', '#....', '.###.'],
  '*': ['.....', '.#.#.', '.###.', '#####', '.###.', '.#.#.', '.....'],
  '=': ['.....', '.....', '.###.', '.....', '.###.', '.....', '.....'],
  _: ['.....', '.....', '.....', '.....', '.....', '.....', '#####'],
};

// ---------------------------------------------------------------------------
// Text: draw, measure, align, wrap.
// ---------------------------------------------------------------------------

function charWidth(scale: number, tracking: number): number {
  return 6 * scale + tracking;
}

function textWidth(s: string, scale: number, tracking = 0): number {
  if (s.length === 0) return 0;
  return s.length * charWidth(scale, tracking) - tracking;
}

function drawChar(ch: string, x: number, y: number, scale: number, c: RGB, bold = false): void {
  const g = FONT[ch] ?? FONT[' '];
  const off = bold ? Math.max(1, Math.floor(scale / 3)) : 0;
  for (let r = 0; r < 7; r++) {
    const row = g[r];
    for (let col = 0; col < 5; col++) {
      if (row[col] === '#') {
        fillRect(x + col * scale, y + r * scale, scale + off, scale, c);
      }
    }
  }
}

type Align = 'left' | 'center' | 'right';

function drawText(
  s: string,
  x: number,
  y: number,
  scale: number,
  c: RGB,
  opts: { align?: Align; bold?: boolean; tracking?: number } = {},
): void {
  const tracking = opts.tracking ?? 0;
  const bold = opts.bold ?? false;
  let x0 = x;
  const w = textWidth(s, scale, tracking);
  if (opts.align === 'center') x0 = Math.round(x - w / 2);
  if (opts.align === 'right') x0 = Math.round(x - w);
  for (let i = 0; i < s.length; i++) {
    drawChar(s[i], x0 + i * charWidth(scale, tracking), y, scale, c, bold);
  }
}

// Greedy word wrap to a pixel width. Returns lines.
function wrapText(s: string, scale: number, maxW: number, tracking = 0): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const trial = cur === '' ? w : cur + ' ' + w;
    if (textWidth(trial, scale, tracking) <= maxW || cur === '') {
      cur = trial;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}

function drawLines(
  lines: string[],
  x: number,
  y: number,
  scale: number,
  c: RGB,
  leading: number,
  opts: { align?: Align; bold?: boolean; tracking?: number } = {},
): number {
  let yy = y;
  for (const ln of lines) {
    drawText(ln, x, yy, scale, c, opts);
    yy += 7 * scale + leading;
  }
  return yy;
}

// ---------------------------------------------------------------------------
// Palette.
// ---------------------------------------------------------------------------

const PAPER: RGB = [246, 241, 227];
const PAPER_DARK: RGB = [236, 230, 212];
const INK: RGB = [26, 26, 26];
const INK_SOFT: RGB = [74, 74, 66];
const GREY: RGB = [120, 116, 106];
const NAVY: RGB = [18, 33, 61];
const NAVY2: RGB = [27, 45, 78];
const SKY_DARK: RGB = [13, 27, 46];
const RED: RGB = [192, 57, 43];
const RED_BRIGHT: RGB = [231, 76, 60];
const TEAL: RGB = [15, 118, 110];
const GREEN: RGB = [34, 139, 34];
const ORANGE: RGB = [234, 88, 12];
const GOLD: RGB = [202, 138, 4];
const BLUE: RGB = [37, 99, 235];
const PURPLE: RGB = [124, 58, 237];
const PINK: RGB = [190, 24, 93];
const CYAN: RGB = [8, 145, 178];
const SLATE: RGB = [100, 116, 139];
const WHITE: RGB = [255, 255, 255];
const CREAM: RGB = [255, 251, 235];
const SEA: RGB = [203, 220, 232];
const LAND: RGB = [226, 214, 182];
const YELLOW: RGB = [250, 204, 21];

// Region colours, one per region.
const REGION_COLORS: Record<string, RGB> = {
  'N. AMERICA': PURPLE,
  EUROPE: BLUE,
  AFRICA: GREEN,
  'MIDDLE EAST': PINK,
  'EAST ASIA': RED,
  'S & SE ASIA': ORANGE,
  OCEANIA: GOLD,
  'LATIN AMERICA': CYAN,
  'WORLD & SPACE': SLATE,
};

// ---------------------------------------------------------------------------
// The news. All 50 stories were first reported on Thursday 26 November 2026.
// Main stories carry: number, city, topic, region, headline, body, source,
// status tag (OFFICIAL / CONFIRMED / REPORTED / CLAIM) and illustration.
// ---------------------------------------------------------------------------

type Status = 'OFFICIAL' | 'CONFIRMED' | 'REPORTED' | 'CLAIM';

interface MainStory {
  n: number;
  city: string;
  topic: string;
  region: string;
  headline: string;
  body: string;
  source: string;
  status: Status;
  art: string;
}

const MAIN: MainStory[] = [
  {
    n: 1, city: 'WASHINGTON', topic: 'TRADE', region: 'N. AMERICA',
    headline: 'US tariff plan hits 14 economies',
    body: 'USTR: India faces 25%, cut to 17% with a deal. China 20%, Vietnam 35%.',
    source: 'USTR - AP', status: 'OFFICIAL', art: 'ship',
  },
  {
    n: 2, city: 'RIYADH', topic: 'ENERGY', region: 'MIDDLE EAST',
    headline: 'Houthis strike Saudi oil ports',
    body: 'Houthis claim Saudi oil port strikes. Brent jumps.',
    source: 'SPA - REUTERS', status: 'REPORTED', art: 'refinery',
  },
  {
    n: 3, city: 'TIANGONG', topic: 'SPACE', region: 'WORLD & SPACE',
    headline: 'Pakistani docks at Tiangong',
    body: 'Zeeshan Ali, 40, reaches Tiangong on Shenzhou-24, the first foreigner.',
    source: 'CMSA - XINHUA', status: 'OFFICIAL', art: 'rocket',
  },
  {
    n: 4, city: 'CAIRO', topic: 'DISASTER', region: 'AFRICA',
    headline: 'Tanker fire kills 31',
    body: 'Fuel tanker fire kills 31.',
    source: 'EGYPT HEALTH MINISTRY', status: 'OFFICIAL', art: 'fire',
  },
  {
    n: 5, city: 'GAZA CITY', topic: 'WAR', region: 'MIDDLE EAST',
    headline: 'Israel kills Hamas chief',
    body: 'Hamas security chief killed.',
    source: 'REUTERS - IDF', status: 'REPORTED', art: 'gaza',
  },
  {
    n: 6, city: 'KYIV', topic: 'WAR', region: 'EUROPE',
    headline: 'Ukraine hits airbase',
    body: 'Five jets hit at airbase.',
    source: 'KYIV INDEPENDENT', status: 'CONFIRMED', art: 'jet',
  },
  {
    n: 7, city: 'NEW YORK', topic: 'MARKETS', region: 'N. AMERICA',
    headline: 'Nasdaq nears bear market',
    body: 'Nasdaq nears a bear market.',
    source: 'AP', status: 'REPORTED', art: 'chart',
  },
  {
    n: 8, city: 'TEHRAN', topic: 'DIPLOMACY', region: 'MIDDLE EAST',
    headline: 'Leave Iran, US tells citizens',
    body: 'Washington: leave Iran now.',
    source: 'US STATE DEPT', status: 'OFFICIAL', art: 'plane',
  },
  {
    n: 9, city: 'PYONGYANG', topic: 'DEFENCE', region: 'EAST ASIA',
    headline: 'Kim vows more nuclear arms',
    body: 'Kim: more nuclear weapons.',
    source: 'KCNA', status: 'REPORTED', art: 'missile',
  },
  {
    n: 10, city: 'WASHINGTON', topic: 'TECH', region: 'WORLD & SPACE',
    headline: 'FCC: 1m SpaceX satellites',
    body: 'FCC clears 1m-satellite plan.',
    source: 'FCC - SPACEX', status: 'OFFICIAL', art: 'satellite',
  },
  {
    n: 11, city: 'MOSCOW', topic: 'DEFENCE', region: 'EUROPE',
    headline: 'Record Russian war budget',
    body: 'Record war budget approved.',
    source: 'DUMA - REUTERS', status: 'REPORTED', art: 'bars',
  },
  {
    n: 12, city: 'HONIARA', topic: 'DIPLOMACY', region: 'OCEANIA',
    headline: 'Solomons pick Australia',
    body: 'A$740m pact with Australia.',
    source: 'PM - ABC', status: 'OFFICIAL', art: 'islands',
  },
  {
    n: 13, city: 'NEW YORK', topic: 'CULTURE', region: 'N. AMERICA',
    headline: "100th Macy's parade moves",
    body: 'Parade moves to Saturday.',
    source: 'MAYOR - AP', status: 'OFFICIAL', art: 'balloon',
  },
];

// The 37 more stories, numbered 14-50, each with a region.
interface AlsoStory { n: number; city: string; region: string; text: string; }

const ALSO: AlsoStory[] = [
  { n: 14, city: 'BRUSSELS', region: 'EUROPE', text: 'EU leaders open budget talks' },
  { n: 15, city: 'SHANGHAI', region: 'EAST ASIA', text: 'China probes party chief Chen Jining' },
  { n: 16, city: 'KHARTOUM', region: 'AFRICA', text: 'Sudan emergency deepens' },
  { n: 17, city: 'KINSHASA', region: 'AFRICA', text: 'Congo emergency strains relief' },
  { n: 18, city: 'SEOUL', region: 'EAST ASIA', text: 'Bank of Korea raises rate to 3.25%' },
  { n: 19, city: 'LONDON', region: 'MIDDLE EAST', text: 'Brent oil up 0.61% to $91.19' },
  { n: 20, city: 'SANTA CLARA', region: 'N. AMERICA', text: 'Jensen Huang returns as Nvidia CEO' },
  { n: 21, city: 'SEOUL', region: 'EAST ASIA', text: 'Chip shortage triples some RAM prices' },
  { n: 22, city: 'MADRID', region: 'EUROPE', text: 'Spain votes Sunday, right favoured' },
  { n: 23, city: 'JERUSALEM', region: 'MIDDLE EAST', text: 'Judges suggest dropping Netanyahu case' },
  { n: 24, city: 'TEL AVIV', region: 'MIDDLE EAST', text: 'Eisenkot secures coalition agreement' },
  { n: 25, city: 'LONDON', region: 'EUROPE', text: 'UK acts on drone threat to airbases' },
  { n: 26, city: 'LONDON', region: 'EUROPE', text: 'UK contacts ex-military in call-up' },
  { n: 27, city: 'BERLIN', region: 'EUROPE', text: 'Merz warns Russian aims go beyond Ukraine' },
  { n: 28, city: 'MOSCOW', region: 'EUROPE', text: 'Leaks: Russia lost near 500,000 troops' },
  { n: 29, city: 'CANARIES', region: 'EUROPE', text: 'Near 2,000 migrants arrive in a day' },
  { n: 30, city: 'BRUGES', region: 'EUROPE', text: 'Liverpool beat Club Brugge 3-0' },
  { n: 31, city: 'CARTAGENA', region: 'LATIN AMERICA', text: 'Police free 76 supermarket hostages' },
  { n: 32, city: 'MIAMI', region: 'N. AMERICA', text: 'FedEx MD-11 overruns runway' },
  { n: 33, city: 'NEW YORK', region: 'N. AMERICA', text: 'AI chatbots barred from posing as human' },
  { n: 34, city: 'WASHINGTON', region: 'N. AMERICA', text: '40+ AGs challenge Character.AI sale' },
  { n: 35, city: 'REDMOND', region: 'N. AMERICA', text: 'Microsoft: Salt Typhoon uses ARTEX' },
  { n: 36, city: 'BRUSSELS', region: 'EUROPE', text: 'EU Academy breach: data theft confirmed' },
  { n: 37, city: 'WASHINGTON', region: 'MIDDLE EAST', text: 'Kushner urges Israel to drop war mindset' },
  { n: 38, city: 'MUMBAI', region: 'S & SE ASIA', text: '26/11 attacks remembered, 18 years on' },
  { n: 39, city: 'WASHINGTON', region: 'N. AMERICA', text: 'Rep. Meng condemns new tariff plan' },
  { n: 40, city: 'NEW YORK', region: 'N. AMERICA', text: "100th Macy's parade moved to Saturday" },
  { n: 41, city: 'NEW YORK', region: 'N. AMERICA', text: 'Black Friday hit by chip shortage' },
  { n: 42, city: 'NEW YORK', region: 'N. AMERICA', text: 'NFL serves five-game Thanksgiving slate' },
  { n: 43, city: 'GAZA CITY', region: 'MIDDLE EAST', text: 'Nine killed overnight in strikes' },
  { n: 44, city: 'ODESA', region: 'EUROPE', text: 'Russia strikes grain ships near port' },
  { n: 45, city: 'KYIV', region: 'EUROPE', text: 'Ukraine hits Crimean Bridge in strikes' },
  { n: 46, city: 'TRIPOLI', region: 'AFRICA', text: 'Russian warship hit off Libyan coast' },
  { n: 47, city: 'BEIJING', region: 'EAST ASIA', text: 'China works Interpol from the inside' },
  { n: 48, city: 'WASHINGTON', region: 'N. AMERICA', text: 'US squeezes Criminal Court' },
  { n: 49, city: 'TBILISI', region: 'EUROPE', text: 'Georgia marks 2 years of pro-EU protests' },
  { n: 50, city: 'KABUL', region: 'S & SE ASIA', text: 'Taliban faces armed challengers' },
];

// Big numbers across the top.
const STATS: Array<{ value: string; caption: string; color: RGB; scale: number }> = [
  { value: '25%', caption: 'top US tariff - India', color: RED, scale: 5 },
  { value: '31', caption: 'killed in Cairo fire', color: INK, scale: 5 },
  { value: '1M', caption: 'satellites in SpaceX plan', color: BLUE, scale: 5 },
  { value: '500K', caption: 'Russian troops lost', color: INK, scale: 5 },
  { value: '76', caption: 'hostages freed', color: TEAL, scale: 5 },
  { value: '2,000', caption: 'migrants reach Canaries', color: GREEN, scale: 5 },
];

// Region counts, summing to 50 stories.
const REGIONS: Array<{ name: string; count: number }> = [
  { name: 'EUROPE', count: 14 },
  { name: 'N. AMERICA', count: 13 },
  { name: 'MIDDLE EAST', count: 8 },
  { name: 'EAST ASIA', count: 5 },
  { name: 'AFRICA', count: 4 },
  { name: 'S & SE ASIA', count: 2 },
  { name: 'WORLD & SPACE', count: 2 },
  { name: 'OCEANIA', count: 1 },
  { name: 'LATIN AMERICA', count: 1 },
];


const DATE_CHECK =
  "DATE CHECK - Left out as other days' news: Huawei's Brooklyn verdict (Tue 24 Nov) - Shenzhou-24 lifts off (Wed 25 Nov) - First Macy's parade (1924)";

// ---------------------------------------------------------------------------
// Illustrations. Each draws inside the rectangle (x, y, w, h) it is given.
// All positions are fixed constants, so the output is deterministic.
// ---------------------------------------------------------------------------

// Fixed star spots for dark panels, as fractions of the panel.
const STARS: Array<[number, number]> = [
  [0.06, 0.12], [0.18, 0.06], [0.3, 0.16], [0.44, 0.08], [0.58, 0.14],
  [0.72, 0.06], [0.86, 0.12], [0.94, 0.2], [0.1, 0.3], [0.26, 0.26],
  [0.5, 0.24], [0.66, 0.3], [0.82, 0.26], [0.36, 0.34], [0.94, 0.38],
  [0.14, 0.46], [0.62, 0.44], [0.78, 0.42], [0.22, 0.52], [0.9, 0.54],
];

function starField(x: number, y: number, w: number, h: number): void {
  for (const [fx, fy] of STARS) {
    const sx = x + Math.floor(fx * w);
    const sy = y + Math.floor(fy * h);
    setPx(sx, sy, WHITE);
    if ((sx + sy) % 3 === 0) setPx(sx + 1, sy, WHITE);
  }
}

// Vertical gradient in exact horizontal bands: no gaps, no overlap.
function vGrad(x: number, y: number, w: number, h: number, top: RGB, bot: RGB, steps = 8): void {
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0 : i / (steps - 1);
    const c: RGB = [
      Math.round(top[0] + (bot[0] - top[0]) * t),
      Math.round(top[1] + (bot[1] - top[1]) * t),
      Math.round(top[2] + (bot[2] - top[2]) * t),
    ];
    const y0 = y + Math.floor((i * h) / steps);
    const y1 = y + Math.floor(((i + 1) * h) / steps);
    fillRect(x, y0, w, y1 - y0, c);
  }
}

// Small dark tag with white text, bottom-left of a panel.
function tag(x: number, y: number, text: string, bg: RGB = NAVY): void {
  const w = textWidth(text, 1) + 10;
  fillRect(x, y, w, 13, bg);
  drawText(text, x + 5, y + 3, 1, WHITE, { bold: true });
}

function drawShip(x: number, y: number, w: number, h: number): void {
  // Daylight harbour: pale sky, bright sun, turquoise sea, big container ship.
  vGrad(x, y, w, Math.floor(h * 0.55), [196, 224, 240], [250, 240, 205]);
  fillRect(x, y + Math.floor(h * 0.55), w, h - Math.floor(h * 0.55), [38, 128, 168]);
  // sun with rays, top right, clear of the tariff chips
  disc(x + w * 0.94, y + h * 0.12, h * 0.09, [255, 214, 90]);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    line(
      x + w * 0.94 + Math.cos(a) * h * 0.13, y + h * 0.12 + Math.sin(a) * h * 0.13,
      x + w * 0.94 + Math.cos(a) * h * 0.19, y + h * 0.12 + Math.sin(a) * h * 0.19,
      [255, 214, 90],
    );
  }
  // clouds
  ellipse(x + w * 0.16, y + h * 0.24, w * 0.09, h * 0.05, WHITE);
  ellipse(x + w * 0.62, y + h * 0.3, w * 0.07, h * 0.04, WHITE);
  // tariff chips across the top, starting clear of the story badge
  // in the top-left corner so CHINA 20% reads in full
  const chips: Array<[string, RGB]> = [
    ['CHINA 20%', RED], ['INDIA 25%', ORANGE], ['EU 15%', BLUE], ['VIETNAM 35%', PURPLE],
  ];
  let cx = x + 34;
  for (const [t, c] of chips) {
    const cw = textWidth(t, 1) + 8;
    fillRect(cx, y + 6, cw, 13, c);
    drawText(t, cx + 4, y + 9, 1, WHITE, { bold: true });
    cx += cw + 5;
  }
  // sea sparkle
  for (let i = 0; i < 6; i++) {
    const wx = x + 10 + i * 52;
    hLine(wx, wx + 26, y + h - 14 - (i % 2) * 10, [190, 225, 240]);
  }
  // hull
  poly(
    [
      [x + w * 0.04, y + h * 0.62],
      [x + w * 0.96, y + h * 0.62],
      [x + w * 0.88, y + h * 0.86],
      [x + w * 0.12, y + h * 0.86],
    ],
    [20, 42, 74],
  );
  fillRect(x + w * 0.04, y + h * 0.62, w * 0.92, 4, WHITE);
  // containers, three rows of coloured boxes
  const cols: RGB[] = [RED, TEAL, GREEN, GOLD, BLUE, ORANGE];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      const bx = x + w * 0.12 + c * w * 0.125;
      const by = y + h * 0.62 - (r + 1) * h * 0.11;
      fillRect(bx + 1, by + 1, w * 0.115, h * 0.1, cols[(r * 6 + c) % 6]);
    }
  }
  // bridge + funnel + mast flag
  fillRect(x + w * 0.84, y + h * 0.32, w * 0.05, h * 0.3, WHITE);
  fillRect(x + w * 0.84, y + h * 0.32, w * 0.05, h * 0.05, RED);
  vLine(x + w * 0.9, y + h * 0.2, y + h * 0.32, INK);
  tri(x + w * 0.9, y + h * 0.2, x + w * 0.9, y + h * 0.28, x + w * 0.97, y + h * 0.24, RED);
  tag(x + 8, y + h - 20, '14 ECONOMIES');
}

function drawRefinery(x: number, y: number, w: number, h: number): void {
  // Sunset over the port: purple-to-ember gradient sky, black silhouettes.
  vGrad(x, y, w, Math.floor(h * 0.68), [58, 22, 68], [248, 150, 52]);
  // low sun on the horizon, half-hidden behind a tower
  disc(x + w * 0.3, y + h * 0.62, h * 0.12, [255, 196, 90]);
  // ground with sun reflection streaks
  fillRect(x, y + Math.floor(h * 0.68), w, h - Math.floor(h * 0.68), [26, 18, 22]);
  for (let i = 0; i < 4; i++) {
    hLine(x + w * 0.24, x + w * 0.36, y + h * (0.72 + i * 0.06), [248, 170, 70]);
  }
  // flare stack with flame and glow
  disc(x + w * 0.8, y + h * 0.16, h * 0.1, [255, 120, 40]);
  fillRect(x + w * 0.78, y + h * 0.18, 6, h * 0.6, [16, 12, 14]);
  tri(x + w * 0.78 - 6, y + h * 0.2, x + w * 0.78 + 12, y + h * 0.2, x + w * 0.78 + 3, y + h * 0.02, ORANGE);
  tri(x + w * 0.78 - 2, y + h * 0.2, x + w * 0.78 + 8, y + h * 0.2, x + w * 0.78 + 3, y + h * 0.1, YELLOW);
  // distillation towers, black silhouettes with lit windows
  for (let i = 0; i < 3; i++) {
    const tx = x + w * (0.12 + i * 0.15);
    fillRect(tx, y + h * (0.3 - i * 0.03), w * 0.07, h * 0.5, [16, 12, 14]);
    for (let r = 0; r < 3; r++) {
      setPx(tx + 4, y + h * (0.38 + r * 0.12), [255, 200, 90]);
      setPx(tx + w * 0.07 - 5, y + h * (0.44 + r * 0.12), [255, 200, 90]);
    }
  }
  // spherical tank, silhouette with ember rim light
  disc(x + w * 0.58, y + h * 0.6, h * 0.15, [16, 12, 14]);
  for (let a = 200; a <= 290; a += 10) {
    const rad = (a * Math.PI) / 180;
    setPx(
      Math.round(x + w * 0.58 + Math.cos(rad) * h * 0.15),
      Math.round(y + h * 0.6 + Math.sin(rad) * h * 0.15),
      [255, 160, 70],
    );
  }
  fillRect(x + w * 0.53, y + h * 0.73, w * 0.1, 4, [16, 12, 14]);
  // pipes along the ground
  hLine(x + w * 0.08, x + w * 0.85, y + h * 0.8, [90, 70, 70]);
  tag(x + 8, y + h - 20, 'RAS TANURA');
}

function drawRocket(x: number, y: number, w: number, h: number): void {
  // Deep violet space, Earth rising bottom-left, station top-left.
  vGrad(x, y, w, h, [26, 14, 56], [76, 34, 112]);
  starField(x, y, w, h);
  // Earth arc along the bottom-left
  disc(x + w * 0.08, y + h * 1.32, h * 0.6, [20, 70, 140]);
  disc(x + w * 0.08, y + h * 1.32, h * 0.56, [46, 120, 195]);
  ellipse(x + w * 0.02, y + h * 0.98, w * 0.08, h * 0.05, [60, 160, 90]);
  ellipse(x + w * 0.2, y + h * 1.04, w * 0.06, h * 0.04, [60, 160, 90]);
  // Tiangong station, top left
  const sx = x + w * 0.2;
  const sy = y + h * 0.16;
  fillRect(sx - 16, sy - 3, 32, 6, WHITE);
  fillRect(sx - 3, sy - 14, 6, 28, WHITE);
  fillRect(sx - 10, sy - 8, 20, 4, [150, 190, 235]);
  drawText('TIANGONG', sx - 24, sy + 18, 1, WHITE, { bold: true });
  // rocket body, right side
  const rx = x + w * 0.62;
  const ry = y + h * 0.28;
  const rw = w * 0.1;
  const rh = h * 0.42;
  tri(rx, ry, rx + rw, ry, rx + rw / 2, ry - h * 0.12, RED);
  fillRect(rx, ry, rw, rh, WHITE);
  fillRect(rx, ry + rh * 0.45, rw, 3, RED);
  disc(rx + rw / 2, ry + rh * 0.25, rw * 0.22, [120, 180, 230]);
  tri(rx - 4, ry + rh, rx, ry + rh * 0.7, rx, ry + rh, RED);
  tri(rx + rw + 4, ry + rh, rx + rw, ry + rh * 0.7, rx + rw, ry + rh, RED);
  // flame
  tri(rx + 2, ry + rh, rx + rw - 2, ry + rh, rx + rw / 2, ry + rh + h * 0.14, ORANGE);
  tri(rx + rw * 0.3, ry + rh, rx + rw * 0.7, ry + rh, rx + rw / 2, ry + rh + h * 0.08, YELLOW);
  // smoke trail curving down-left
  disc(rx - w * 0.02, ry + rh + h * 0.2, 6, [200, 200, 210]);
  disc(rx - w * 0.06, ry + rh + h * 0.26, 8, [180, 180, 195]);
  disc(rx - w * 0.11, ry + rh + h * 0.3, 10, [160, 160, 175]);
  tag(x + 8, y + h - 20, 'FIRST FOREIGN GUEST');
}

function drawFire(x: number, y: number, w: number, h: number): void {
  // Full-height blaze: smoke on top, flame gradient, black tanker silhouette.
  vGrad(x, y, w, h, [70, 40, 20], [255, 190, 60]);
  // smoke puffs along the top
  disc(x + w * 0.22, y + h * 0.08, h * 0.16, [52, 48, 44]);
  disc(x + w * 0.5, y + h * 0.04, h * 0.2, [44, 40, 38]);
  disc(x + w * 0.74, y + h * 0.1, h * 0.14, [52, 48, 44]);
  // flame tongues rising through the smoke
  tri(x + w * 0.3, y + h * 0.62, x + w * 0.44, y + h * 0.62, x + w * 0.37, y + h * 0.06, ORANGE);
  tri(x + w * 0.18, y + h * 0.62, x + w * 0.3, y + h * 0.62, x + w * 0.24, y + h * 0.1, [255, 220, 90]);
  tri(x + w * 0.42, y + h * 0.62, x + w * 0.56, y + h * 0.62, x + w * 0.49, y + h * 0.02, [255, 240, 140]);
  tri(x + w * 0.66, y + h * 0.62, x + w * 0.78, y + h * 0.62, x + w * 0.72, y + h * 0.16, [255, 220, 90]);
  // road
  fillRect(x, y + Math.floor(h * 0.78), w, h - Math.floor(h * 0.78), [26, 22, 20]);
  for (let i = 0; i < 6; i++) {
    fillRect(x + 8 + i * Math.floor(w / 6), y + Math.floor(h * 0.88), 14, 2, [220, 200, 80]);
  }
  // tanker, rust-red so it reads against the flames, with a hot top edge
  fillRect(x + w * 0.12, y + h * 0.5, w * 0.52, h * 0.26, [165, 55, 25]);
  hLine(x + w * 0.12, x + w * 0.64, y + h * 0.5, [255, 190, 110]);
  fillRect(x + w * 0.64, y + h * 0.54, w * 0.16, h * 0.22, [140, 45, 22]);
  disc(x + w * 0.22, y + h * 0.76, 4, [20, 14, 12]);
  disc(x + w * 0.54, y + h * 0.76, 4, [20, 14, 12]);
  tag(x + 8, y + h - 20, 'RING ROAD');
}

function drawGaza(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, PAPER_DARK);
  // sea on the left, with wave dashes
  fillRect(x, y, Math.floor(w * 0.3), h, SEA);
  for (let i = 0; i < 4; i++) {
    hLine(x + 6, x + 30, y + h * (0.2 + i * 0.18), [120, 160, 190]);
    hLine(x + 14, x + 38, y + h * (0.28 + i * 0.18), [120, 160, 190]);
  }
  // coastline
  poly(
    [
      [x + w * 0.3, y],
      [x + w * 0.42, y + h * 0.2],
      [x + w * 0.38, y + h * 0.5],
      [x + w * 0.46, y + h * 0.8],
      [x + w * 0.4, y + h],
      [x + w, y + h],
      [x + w, y],
    ],
    LAND,
  );
  // Gaza strip: thin strip along the coast
  poly(
    [
      [x + w * 0.34, y + h * 0.18],
      [x + w * 0.44, y + h * 0.22],
      [x + w * 0.4, y + h * 0.52],
      [x + w * 0.46, y + h * 0.78],
      [x + w * 0.38, y + h * 0.8],
      [x + w * 0.34, y + h * 0.5],
    ],
    [214, 158, 110],
  );
  // town dots on the land
  disc(x + w * 0.55, y + h * 0.35, 2, INK_SOFT);
  disc(x + w * 0.6, y + h * 0.6, 2, INK_SOFT);
  disc(x + w * 0.52, y + h * 0.78, 2, INK_SOFT);
  // strike markers: white ring + red core
  const strikes: Array<[number, number]> = [[0.42, 0.3], [0.46, 0.55], [0.4, 0.72]];
  for (const [fx, fy] of strikes) {
    disc(x + w * fx, y + h * fy, 7, WHITE);
    disc(x + w * fx, y + h * fy, 5, RED);
  }
  // compass rose, top right (arrow only, no letter: the strip is 40px tall)
  disc(x + w * 0.9, y + h * 0.3, 8, WHITE);
  tri(x + w * 0.9, y + h * 0.3 - 7, x + w * 0.9 - 3, y + h * 0.3 + 4, x + w * 0.9 + 3, y + h * 0.3 + 4, RED);
  // No place labels: at card size they collide with the badge and the tag.
  tag(x + 8, y + h - 20, 'STRIKES');
}

function drawJet(x: number, y: number, w: number, h: number): void {
  // Dawn over the airbase: warm horizon, low sun, blast flash on the runway.
  vGrad(x, y, w, h, [168, 208, 232], [255, 196, 130]);
  // low sun, top left, clear of the tag below
  disc(x + w * 0.12, y + h * 0.2, h * 0.1, [255, 190, 90]);
  // clouds
  ellipse(x + w * 0.3, y + h * 0.18, w * 0.1, h * 0.05, WHITE);
  ellipse(x + w * 0.78, y + h * 0.12, w * 0.12, h * 0.06, WHITE);
  // runway
  fillRect(x, y + Math.floor(h * 0.78), w, h - Math.floor(h * 0.78), [52, 52, 56]);
  for (let i = 0; i < 5; i++) fillRect(x + 10 + i * Math.floor(w / 5), y + Math.floor(h * 0.87), 16, 3, WHITE);
  // blast flash on the runway, right side, with smoke above it
  disc(x + w * 0.74, y + h * 0.74, h * 0.16, [255, 170, 60]);
  tri(x + w * 0.74, y + h * 0.74 - h * 0.26, x + w * 0.74 - h * 0.08, y + h * 0.74 + h * 0.04, x + w * 0.74 + h * 0.08, y + h * 0.74 + h * 0.04, [255, 220, 110]);
  disc(x + w * 0.72, y + h * 0.42, h * 0.1, [90, 86, 82]);
  disc(x + w * 0.75, y + h * 0.3, h * 0.08, [110, 106, 102]);
  // big jet silhouette, climbing steeply right, tail clear of the tag
  const jx = x + w * 0.26;
  const jy = y + h * 0.55;
  line(jx - 40, jy + 10, jx, jy + 4, WHITE);
  poly(
    [
      [jx, jy],
      [jx + w * 0.55, jy - h * 0.28],
      [jx + w * 0.64, jy - h * 0.26],
      [jx + w * 0.6, jy - h * 0.14],
      [jx + w * 0.22, jy + h * 0.12],
      [jx + w * 0.1, jy + h * 0.18],
    ],
    [30, 34, 40],
  );
  tri(jx + w * 0.32, jy - h * 0.04, jx + w * 0.38, jy - h * 0.38, jx + w * 0.46, jy - h * 0.04, [30, 34, 40]);
  tri(jx + w * 0.08, jy + h * 0.08, jx + w * 0.14, jy - h * 0.12, jx + w * 0.2, jy + h * 0.08, [30, 34, 40]);
  tag(x + 8, y + h - 20, '5 JETS HIT');
}

function drawChart(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKY_DARK);
  // grid
  for (let i = 1; i < 4; i++) {
    hLine(x + 6, x + w - 6, y + Math.floor((h * i) / 4), [40, 56, 80]);
  }
  drawText('NASDAQ', x + 30, y + 6, 1, WHITE, { bold: true });
  drawText('AI STOCKS', x + w - 8, y + 6, 1, [150, 170, 200], { align: 'right', bold: true });
  // falling line, jagged
  const pts: Array<[number, number]> = [
    [0.06, 0.3], [0.16, 0.36], [0.24, 0.32], [0.34, 0.44], [0.42, 0.4],
    [0.52, 0.52], [0.6, 0.48], [0.7, 0.6], [0.78, 0.56], [0.88, 0.68], [0.95, 0.72],
  ];
  for (let i = 0; i + 1 < pts.length; i++) {
    thickLine(
      x + Math.floor(pts[i][0] * w), y + Math.floor(pts[i][1] * h),
      x + Math.floor(pts[i + 1][0] * w), y + Math.floor(pts[i + 1][1] * h),
      3, RED_BRIGHT,
    );
  }
  disc(x + Math.floor(pts[pts.length - 1][0] * w), y + Math.floor(pts[pts.length - 1][1] * h), 4, RED_BRIGHT);
  tag(x + 8, y + h - 20, 'NEAR BEAR MARKET');
}

function drawPlane(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [186, 212, 230]);
  ellipse(x + w * 0.24, y + h * 0.18, w * 0.13, h * 0.06, WHITE);
  ellipse(x + w * 0.74, y + h * 0.3, w * 0.15, h * 0.07, WHITE);
  // contrail
  line(x + w * 0.06, y + h * 0.62, x + w * 0.5, y + h * 0.48, WHITE);
  line(x + w * 0.06, y + h * 0.66, x + w * 0.5, y + h * 0.52, [220, 230, 238]);
  // plane silhouette, climbing right
  const px0 = x + w * 0.52;
  const py0 = y + h * 0.5;
  poly(
    [
      [px0, py0],
      [px0 + w * 0.32, py0 - h * 0.1],
      [px0 + w * 0.38, py0 - h * 0.08],
      [px0 + w * 0.34, py0 - h * 0.02],
      [px0 + w * 0.12, py0 + h * 0.06],
      [px0 + w * 0.06, py0 + h * 0.08],
    ],
    WHITE,
  );
  tri(px0 + w * 0.2, py0 - h * 0.01, px0 + w * 0.24, py0 - h * 0.16, px0 + w * 0.28, py0 - h * 0.01, WHITE);
  tri(px0 + w * 0.05, py0 + h * 0.04, px0 + w * 0.09, py0 - h * 0.06, px0 + w * 0.12, py0 + h * 0.04, WHITE);
  tag(x + 8, y + h - 20, 'LEAVE NOW', RED);
}

function drawMissile(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKY_DARK);
  starField(x, y, w, h);
  // ground
  fillRect(x, y + Math.floor(h * 0.8), w, h - Math.floor(h * 0.8), [22, 26, 20]);
  // launcher rail
  thickLine(x + w * 0.3, y + h * 0.8, x + w * 0.55, y + h * 0.34, 4, [120, 124, 130]);
  // missile body, angled up-right
  const bx = x + w * 0.52;
  const by = y + h * 0.36;
  thickLine(bx, by + h * 0.22, bx + w * 0.1, by - h * 0.05, 7, [210, 214, 220]);
  tri(bx + w * 0.1, by - h * 0.05, bx + w * 0.16, by + h * 0.02, bx + w * 0.06, by + h * 0.02, RED);
  tri(bx - w * 0.02, by + h * 0.2, bx + w * 0.02, by + h * 0.12, bx + w * 0.05, by + h * 0.22, [150, 154, 160]);
  // flame at base
  tri(bx - 2, by + h * 0.24, bx + w * 0.04, by + h * 0.24, bx + w * 0.01, by + h * 0.38, ORANGE);
  tag(x + 8, y + h - 20, 'TACTICAL NUKES');
}

function drawSatellite(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKY_DARK);
  starField(x, y, w, h);
  // orbit ring
  const cx = x + w * 0.5;
  const cy = y + h * 0.55;
  for (let a = 0; a < 360; a += 4) {
    const rad = (a * Math.PI) / 180;
    setPx(Math.round(cx + Math.cos(rad) * w * 0.44), Math.round(cy + Math.sin(rad) * h * 0.3), [90, 120, 160]);
  }
  // small satellites on the ring
  disc(x + w * 0.14, y + h * 0.42, 3, WHITE);
  disc(x + w * 0.86, y + h * 0.72, 3, WHITE);
  disc(x + w * 0.7, y + h * 0.3, 3, WHITE);
  // main satellite
  fillRect(cx - 26, cy - 8, 52, 16, [200, 205, 215]);
  fillRect(cx - 8, cy - 8, 16, 16, [140, 150, 165]);
  fillRect(cx - 62, cy - 5, 34, 10, BLUE);
  fillRect(cx + 28, cy - 5, 34, 10, BLUE);
  for (let i = 0; i < 3; i++) {
    vLine(cx - 54 + i * 10, cy - 5, cy + 5, [120, 160, 220]);
    vLine(cx + 36 + i * 10, cy - 5, cy + 5, [120, 160, 220]);
  }
  disc(cx + 40, cy - 14, 5, GOLD);
  tag(x + 8, y + h - 20, '1M SATELLITES');
}

function drawBars(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, PAPER_DARK);
  drawText('DEFENCE SPENDING', x + 30, y + 6, 1, INK_SOFT, { bold: true });
  const vals = [0.42, 0.55, 0.68, 0.92];
  const labels = ['2023', '2024', '2025', '2026'];
  const bw = Math.floor(w / 4);
  for (let i = 0; i < 4; i++) {
    const bh = Math.floor(vals[i] * (h - 34));
    const bx = x + i * bw + 10;
    fillRect(bx, y + h - 20 - bh, bw - 20, bh, i === 3 ? RED : [150, 60, 55]);
    drawText(labels[i], bx + (bw - 20) / 2, y + h - 16, 1, INK, { align: 'center', bold: true });
  }
  tag(x + w - 56, y + 6, 'RECORD');
}

function drawIslands(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SEA);
  // island chain, top-left to bottom-right
  const blobs: Array<[number, number, number, number]> = [
    [0.2, 0.22, 0.09, 0.06], [0.34, 0.3, 0.07, 0.05], [0.44, 0.4, 0.11, 0.07],
    [0.56, 0.52, 0.08, 0.05], [0.66, 0.62, 0.1, 0.06], [0.76, 0.72, 0.07, 0.05],
  ];
  for (const [fx, fy, frx, fry] of blobs) {
    ellipse(x + fx * w, y + fy * h, frx * w, fry * h, LAND);
  }
  // Australia, bottom right corner
  ellipse(x + w * 0.82, y + h * 0.86, w * 0.12, h * 0.07, LAND);
  // marker on the middle island
  disc(x + w * 0.44, y + h * 0.4, 6, RED);
  drawText('SOLOMONS', x + w * 0.5, y + h * 0.12, 1, NAVY, { bold: true });
  drawText('AUSTRALIA', x + w * 0.68, y + h * 0.82, 1, NAVY, { bold: true });
  tag(x + 8, y + h - 20, 'A$740M');
}

function drawBalloon(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [186, 212, 230]);
  // confetti
  const conf: Array<[number, number, RGB]> = [
    [0.1, 0.2, RED], [0.88, 0.16, GOLD], [0.14, 0.62, TEAL], [0.9, 0.58, PURPLE],
    [0.06, 0.42, ORANGE], [0.94, 0.4, BLUE], [0.2, 0.82, PINK], [0.82, 0.84, GREEN],
  ];
  for (const [fx, fy, c] of conf) fillRect(x + fx * w, y + fy * h, 5, 3, c);
  // balloon: big striped ellipse
  const bx = x + w * 0.5;
  const by = y + h * 0.4;
  ellipse(bx, by, w * 0.26, h * 0.26, RED);
  ellipse(bx, by, w * 0.13, h * 0.26, [255, 220, 90]);
  ellipse(bx, by, w * 0.05, h * 0.26, RED);
  disc(bx - w * 0.08, by - h * 0.08, 5, WHITE);
  // strings + basket
  line(bx - 8, by + h * 0.24, bx - 4, by + h * 0.36, INK);
  line(bx + 8, by + h * 0.24, bx + 4, by + h * 0.36, INK);
  fillRect(bx - 7, by + h * 0.36, 14, 8, [120, 80, 40]);
  tag(x + 8, y + h - 20, '100TH PARADE');
}

// (The world map was removed in revision: the space went to the bigger
// lead and medium stories. Region colour-coding lives on in the band
// above and the numbered list below.)

// ---------------------------------------------------------------------------
// Layout.
// ---------------------------------------------------------------------------

const STATUS_COLORS: Record<Status, RGB> = {
  OFFICIAL: GREEN,
  CONFIRMED: BLUE,
  REPORTED: ORANGE,
  CLAIM: RED,
};

function drawArt(kind: string, x: number, y: number, w: number, h: number): void {
  switch (kind) {
    case 'ship': drawShip(x, y, w, h); break;
    case 'refinery': drawRefinery(x, y, w, h); break;
    case 'rocket': drawRocket(x, y, w, h); break;
    case 'fire': drawFire(x, y, w, h); break;
    case 'gaza': drawGaza(x, y, w, h); break;
    case 'jet': drawJet(x, y, w, h); break;
    case 'chart': drawChart(x, y, w, h); break;
    case 'plane': drawPlane(x, y, w, h); break;
    case 'missile': drawMissile(x, y, w, h); break;
    case 'satellite': drawSatellite(x, y, w, h); break;
    case 'bars': drawBars(x, y, w, h); break;
    case 'islands': drawIslands(x, y, w, h); break;
    case 'balloon': drawBalloon(x, y, w, h); break;
  }
}

function badge(x: number, y: number, n: number, color: RGB, r = 11, numScale = 1): void {
  disc(x, y, r, color);
  drawText(String(n), x, y - 3 * numScale, numScale, WHITE, { align: 'center', bold: true });
}

function statusPill(xRight: number, y: number, status: Status): void {
  const c = STATUS_COLORS[status];
  const w = textWidth(status, 1) + 10;
  fillRect(xRight - w, y, w, 13, c);
  drawText(status, xRight - w + 5, y + 3, 1, WHITE, { bold: true });
}

// One story panel. artH is the illustration height.
function storyPanel(s: MainStory, x: number, y: number, w: number, h: number, artH: number, headScale: number, bodyScale: number, maxBodyLines: number, bodyLeading = 2, showSource = true): void {
  frame(x, y, w, h, INK);
  const color = REGION_COLORS[s.region];
  setClip(x + 1, y + 1, x + w - 1, y + 1 + artH);
  drawArt(s.art, x + 1, y + 1, w - 2, artH);
  resetClip();
  if (headScale >= 4) badge(x + 17, y + 17, s.n, color, 13, 2);
  else badge(x + 16, y + 16, s.n, color, 11, 1);
  const tx = x + 8;
  const tw = w - 16;
  const kickerY = y + artH + 8;
  drawText(`${s.city} - ${s.topic}`, tx, kickerY, 1, color, { bold: true });
  statusPill(x + w - 8, kickerY - 2, s.status);
  const headLines = wrapText(s.headline, headScale, tw);
  let yy = drawLines(headLines, tx, kickerY + 12, headScale, INK, 1, { bold: true });
  const bodyLines = wrapText(s.body, bodyScale, tw).slice(0, maxBodyLines);
  yy = drawLines(bodyLines, tx, yy + 2, bodyScale, INK_SOFT, bodyLeading);
  if (showSource) drawText(s.source, tx, y + h - 11, 1, GREY);
}

function drawTopStrip(): void {
  fillRect(0, 0, W, 24, NAVY);
  drawText('THE WORLD IN ONE DAY', 16, 5, 2, WHITE, { bold: true });
  drawText('50 STORIES | 9 REGIONS | FIRST REPORTED THU 26 NOV 2026', W - 16, 8, 1, WHITE, { align: 'right' });
}

function drawMasthead(): void {
  drawText('Thursday 26 November 2026', W / 2, 26, 6, INK, { align: 'center', bold: true });
  drawText('US tariffs on 14 economies | Houthi strikes on Saudi oil | Cairo fire kills 31', W / 2, 70, 2, INK_SOFT, { align: 'center' });
  hLine(16, W - 16, 86, INK);
}

function drawStats(): void {
  const colW = 992 / 6;
  for (let i = 0; i < STATS.length; i++) {
    const st = STATS[i];
    const cx = 16 + colW * i + colW / 2;
    drawText(st.value, cx, 92, st.scale, st.color, { align: 'center', bold: true });
    drawText(st.caption, cx, 128, 1, INK_SOFT, { align: 'center', bold: true });
    if (i > 0) vLine(Math.round(16 + colW * i), 92, 136, [200, 194, 178]);
  }
  hLine(16, W - 16, 138, INK);
}

function drawRegionBand(): void {
  const total = REGIONS.reduce((a, r) => a + r.count, 0);
  let x = 16;
  for (const r of REGIONS) {
    const w = Math.round((r.count / total) * 992);
    const c = REGION_COLORS[r.name];
    fillRect(x, 138, w, 16, c);
    const label = `${r.name} ${r.count}`;
    if (textWidth(label, 1) + 6 <= w) {
      drawText(label, x + w / 2, 142, 1, WHITE, { align: 'center', bold: true });
    } else {
      drawText(String(r.count), x + w / 2, 142, 1, WHITE, { align: 'center', bold: true });
    }
    x += w;
  }
}

function drawBottom(): void {
  // Also list panel, full width, three columns.
  const lx = 16;
  const ly = 616;
  const lw = 992;
  const lh = 118;
  frame(lx, ly, lw, lh, INK);
  drawText('ALSO ON THURSDAY - 37 MORE STORIES, NUMBERED AND COLOUR-MATCHED BY REGION', lx + 8, ly + 6, 1, INK, { bold: true });
  const colW = 322;
  const perCol = Math.ceil(ALSO.length / 3);
  for (let i = 0; i < ALSO.length; i++) {
    const item = ALSO[i];
    const col = Math.floor(i / perCol);
    const row = i % perCol;
    const ix = lx + 8 + col * (colW + 10);
    const iy = ly + 14 + row * 8;
    const num = String(item.n);
    drawText(num, ix, iy, 1, REGION_COLORS[item.region], { bold: true });
    drawText(`${item.city}: ${item.text}`, ix + textWidth(num, 1) + 4, iy, 1, INK);
  }
}

function drawFooter(): void {
  hLine(16, W - 16, 736, INK);
  drawText(DATE_CHECK, 16, 739, 1, INK_SOFT);
  hLine(16, W - 16, 747, INK);
  drawText('HOW SURE: OFFICIAL an authority\u0027s own word - CONFIRMED two or more major outlets - REPORTED one outlet reporting - CLAIM one side\u0027s account, unverified', 16, 750, 1, INK_SOFT);
  drawText('Sources: Reuters, AP, AFP, Xinhua, KCNA, Kyiv Independent, SPA, USTR, FCC. Drawings original, made for this page.', 16, 759, 1, GREY);
}

function drawPage(): void {
  fillRect(0, 0, W, H, PAPER);
  drawTopStrip();
  drawMasthead();
  drawStats();
  drawRegionBand();
  // Landscape 1024x768: 13 featured stories — three big leads on top,
  // then ten featured cards in two rows of five (stories 4-13), then
  // the 37-item list. The timeline strip was dropped to fit the height.
  // Row 1: three big lead stories.
  const row1 = [MAIN[0], MAIN[1], MAIN[2]];
  const x1 = [16, 349, 682];
  for (let i = 0; i < 3; i++) storyPanel(row1[i], x1[i], 154, 326, 236, 84, 4, 2, 2, 1);
  // Rows 2-3: ten featured cards, five per row, no source line.
  const cardX = [16, 215, 414, 613, 812];
  for (let i = 0; i < 5; i++) storyPanel(MAIN[3 + i], cardX[i], 396, 193, 104, 44, 2, 1, 1, 1, false);
  for (let i = 0; i < 5; i++) storyPanel(MAIN[8 + i], cardX[i], 506, 193, 104, 44, 2, 1, 1, 1, false);
  drawBottom();
  drawFooter();
}

// ---------------------------------------------------------------------------
// Entry point.
// ---------------------------------------------------------------------------

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
drawPage();
const png = encodePNG(W, H, img);
writeFileSync(join(outDir, 'entry.png'), png);
console.log(`wrote ${join(outDir, 'entry.png')} (${png.length} bytes)`);
