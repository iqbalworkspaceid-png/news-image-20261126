// THE WORLD IN ONE DAY - Thursday 26 November 2026.
//
// A modern, colourful magazine cover of the day's world news: 50 stories
// first reported on Thursday 26 November 2026, drawn as one 1024x768 PNG
// with only the Node standard library. No network, no clock, no random
// numbers, so every run writes exactly the same bytes.
//
// The look is a bright magazine, not a broadsheet: a white page, a
// rainbow bar of the nine region colours, a big two-tone masthead, a
// cover story with a huge headline, two feature stories, a strip of
// big numbers, ten colour-topped cards, and the 37 remaining stories
// as a numbered list. Every section carries its own accent colour.
//
// Run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------
// Minimal PNG writer: RGB, 8 bit, no filtering, zlib level 9.
// ---------------------------------------------------------------------------

function u32be(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
}

const CRC: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function checksum(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(kind: string, payload: Buffer): Buffer {
  const head = Buffer.from(kind, 'ascii');
  const out = Buffer.alloc(12 + payload.length);
  u32be(payload.length).copy(out, 0);
  head.copy(out, 4);
  payload.copy(out, 8);
  u32be(checksum(Buffer.concat([head, payload]))).copy(out, 8 + payload.length);
  return out;
}

function encodePng(width: number, height: number, rgb: Uint8Array): Buffer {
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * stride + 1);
  }
  const ihdr = Buffer.alloc(13);
  u32be(width).copy(ihdr, 0);
  u32be(height).copy(ihdr, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Drawing surface: a 1024x768 RGB buffer with a small clip rectangle.
// ---------------------------------------------------------------------------

const W = 1024;
const H = 768;
const canvas = new Uint8Array(W * H * 3);

type Colour = [number, number, number];

let clip = { x0: 0, y0: 0, x1: W, y1: H };

function clipTo(x0: number, y0: number, x1: number, y1: number): void {
  clip = {
    x0: Math.max(0, Math.floor(x0)),
    y0: Math.max(0, Math.floor(y0)),
    x1: Math.min(W, Math.ceil(x1)),
    y1: Math.min(H, Math.ceil(y1)),
  };
}

function clipReset(): void {
  clip = { x0: 0, y0: 0, x1: W, y1: H };
}

function setPx(x: number, y: number, c: Colour): void {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < clip.x0 || y < clip.y0 || x >= clip.x1 || y >= clip.y1) return;
  const i = (y * W + x) * 3;
  canvas[i] = c[0];
  canvas[i + 1] = c[1];
  canvas[i + 2] = c[2];
}

function fillBox(x: number, y: number, w: number, h: number, c: Colour): void {
  const x0 = Math.max(clip.x0, Math.floor(x));
  const y0 = Math.max(clip.y0, Math.floor(y));
  const x1 = Math.min(clip.x1, Math.ceil(x + w));
  const y1 = Math.min(clip.y1, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    let i = (yy * W + x0) * 3;
    for (let xx = x0; xx < x1; xx++) {
      canvas[i] = c[0];
      canvas[i + 1] = c[1];
      canvas[i + 2] = c[2];
      i += 3;
    }
  }
}

function hSeg(x0: number, x1: number, y: number, c: Colour): void {
  if (x1 < x0) [x0, x1] = [x1, x0];
  for (let x = Math.max(clip.x0, Math.floor(x0)); x <= Math.min(clip.x1 - 1, Math.ceil(x1)); x++) {
    setPx(x, y, c);
  }
}

function vSeg(x: number, y0: number, y1: number, c: Colour): void {
  if (y1 < y0) [y0, y1] = [y1, y0];
  for (let y = Math.max(clip.y0, Math.floor(y0)); y <= Math.min(clip.y1 - 1, Math.ceil(y1)); y++) {
    setPx(x, y, c);
  }
}

// Bresenham segment between rounded endpoints.
function seg(x0: number, y0: number, x1: number, y1: number, c: Colour): void {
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

function thickSeg(x0: number, y0: number, x1: number, y1: number, t: number, c: Colour): void {
  const r = Math.floor(t / 2);
  for (let a = -r; a <= r; a++) {
    for (let b = -r; b <= r; b++) seg(x0 + a, y0 + b, x1 + a, y1 + b, c);
  }
}

function fillCirc(cx: number, cy: number, r: number, c: Colour): void {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) setPx(x, y, c);
    }
  }
}

function fillEll(cx: number, cy: number, rx: number, ry: number, c: Colour): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) setPx(x, y, c);
    }
  }
}

function fillTri(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, c: Colour): void {
  const minX = Math.floor(Math.min(ax, bx, cx));
  const maxX = Math.ceil(Math.max(ax, bx, cx));
  const minY = Math.floor(Math.min(ay, by, cy));
  const maxY = Math.ceil(Math.max(ay, by, cy));
  const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (d === 0) return;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const a = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / d;
      const b = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / d;
      if (a >= 0 && b >= 0 && 1 - a - b >= 0) setPx(x, y, c);
    }
  }
}

// Scanline fill for a simple polygon.
function fillPoly(points: Array<[number, number]>, c: Colour): void {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [, y] of points) {
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  for (let y = Math.floor(lo); y <= Math.ceil(hi); y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) hSeg(Math.ceil(xs[k]), Math.floor(xs[k + 1]), y, c);
  }
}

// 1px outline.
function frame(x: number, y: number, w: number, h: number, c: Colour): void {
  hSeg(x, x + w - 1, y, c);
  hSeg(x, x + w - 1, y + h - 1, c);
  vSeg(x, y, y + h - 1, c);
  vSeg(x + w - 1, y, y + h - 1, c);
}

// Vertical gradient in exact bands, no gaps.
function gradV(x: number, y: number, w: number, h: number, top: Colour, bottom: Colour, steps = 8): void {
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0 : i / (steps - 1);
    const c: Colour = [
      Math.round(top[0] + (bottom[0] - top[0]) * t),
      Math.round(top[1] + (bottom[1] - top[1]) * t),
      Math.round(top[2] + (bottom[2] - top[2]) * t),
    ];
    const y0 = y + Math.floor((i * h) / steps);
    const y1 = y + Math.floor(((i + 1) * h) / steps);
    fillBox(x, y0, w, y1 - y0, c);
  }
}

// A row of equal colour blocks across the page width, one per region.
function colourBar(y: number, h: number, colours: Colour[]): void {
  for (let i = 0; i < colours.length; i++) {
    const x0 = Math.floor((i * W) / colours.length);
    const x1 = Math.floor(((i + 1) * W) / colours.length);
    fillBox(x0, y, x1 - x0, h, colours[i]);
  }
}

// ---------------------------------------------------------------------------
// Bitmap type: a 5x7 glyph per character, stored as one 35-character
// string per glyph ('#' = ink, '.' = empty), row by row.
// ---------------------------------------------------------------------------

const GLYPHS: Record<string, string> = {
  '0': '.###.#...##..###.#.###..##...#.###.',
  '1': '..#...##....#....#....#....#...###.',
  '2': '.###.#...#....#...#...#...#...#####',
  '3': '####.....#....#.###.....#....#####.',
  '4': '...#...##..#.#.#..#.#####...#....#.',
  '5': '######....####.....#....##...#.###.',
  '6': '.###.#....#....####.#...##...#.###.',
  '7': '#####....#...#....#...#....#....#..',
  '8': '.###.#...##...#.###.#...##...#.###.',
  '9': '.###.#...##...#.####....#....#.###.',
  'A': '.###.#...##...#######...##...##...#',
  'B': '####.#...##...#####.#...##...#####.',
  'C': '.#####....#....#....#....#.....####',
  'D': '####.#...##...##...##...##...#####.',
  'E': '######....#....####.#....#....#####',
  'F': '######....#....####.#....#....#....',
  'G': '.#####....#....#.####...##...#.###.',
  'H': '#...##...##...#######...##...##...#',
  'I': '#####..#....#....#....#....#..#####',
  'J': '..###...#....#....#....#.#..#..##..',
  'K': '#...##..#.#.#..##...#.#..#..#.#...#',
  'L': '#....#....#....#....#....#....#####',
  'M': '#...###.###.#.##.#.##...##...##...#',
  'N': '#...###..###..##.#.##..###..###...#',
  'O': '.###.#...##...##...##...##...#.###.',
  'P': '####.#...##...#####.#....#....#....',
  'Q': '.###.#...##...##...##.#.##..#..##.#',
  'R': '####.#...##...#####.#.#..#..#.#...#',
  'S': '.#####....#.....###.....#....#####.',
  'T': '#####..#....#....#....#....#....#..',
  'U': '#...##...##...##...##...##...#.###.',
  'V': '#...##...##...##...##...#.#.#...#..',
  'W': '#...##...##...##.#.##.#.###.###...#',
  'X': '#...##...#.#.#...#...#.#.#...##...#',
  'Y': '#...##...#.#.#...#....#....#....#..',
  'Z': '#####....#...#...#...#...#....#####',
  'a': '...........###.....#.#####...#.####',
  'b': '#....#....####.#...##...##...#####.',
  'c': '...........#####....#....#.....####',
  'd': '....#....#.#####...##...##...#.####',
  'e': '...........###.#...#######.....###.',
  'f': '..##..#..#.#...###...#....#....#...',
  'g': '...........#####...##...#.####....#',
  'h': '#....#....####.#...##...##...##...#',
  'i': '..#........##....#....#....#...###.',
  'j': '...#........##....#....#....#.##...',
  'k': '#....#....#..#.#.#..##...#.#..#..#.',
  'l': '.##....#....#....#....#....#...###.',
  'm': '..........##.#.#.#.##.#.##.#.##.#.#',
  'n': '..........####.#...##...##...##...#',
  'o': '...........###.#...##...##...#.###.',
  'p': '..........####.#...##...#####.#....',
  'q': '...........#####...##...#.####....#',
  'r': '..........#.##.##..##....#....#....',
  's': '...........#####.....###.....#####.',
  't': '.#....#...###...#....#....#.....##.',
  'u': '..........#...##...##...##..##.##.#',
  'v': '..........#...##...##...#.#.#...#..',
  'w': '..........#...##.#.##.#.##.#.#.#.#.',
  'x': '..........#...#.#.#...#...#.#.#...#',
  'y': '..........#...##...#.####....#.###.',
  'z': '..........#####...#...#...#...#####',
  ' ': '...................................',
  '.': '...............................##..',
  ',': '...........................##...#..',
  ':': '......##...##........##...##.......',
  ';': '......##...##........##...##...#...',
  '!': '..#....#....#....#....#.........#..',
  '?': '.###.#...#....#...#...#.........#..',
  '\'': '..#....#....#......................',
  '"': '.#.#..#.#..#.#.....................',
  '-': '................###................',
  '(': '...#...#...#....#....#.....#.....#.',
  ')': '.#.....#.....#....#....#...#...#...',
  '/': '....#....#...#...#...#...#....#....',
  '%': '##..###.#....#...#...#...#.##.#..##',
  '+': '.......#....#...###...#....#.......',
  '&': '.##..#..#.#..#..#...#.#.##..#..##.#',
  '$': '..#...#####.#...###...#.#####...#..',
  '#': '.#.#..#.#.#####.#.#.#####.#.#..#.#.',
  '@': '.###.#...##.####.#.##.####.....###.',
  '*': '......#.#..###.#####.###..#.#......',
  '=': '...........###.......###...........',
  '_': '..............................#####',
};

function glyphWidth(scale: number, tracking: number): number {
  return 6 * scale + tracking;
}

function measure(s: string, scale: number, tracking = 0): number {
  if (s.length === 0) return 0;
  return s.length * glyphWidth(scale, tracking) - tracking;
}

function drawGlyph(ch: string, x: number, y: number, scale: number, c: Colour, bold = false): void {
  const g = GLYPHS[ch] ?? GLYPHS[' '];
  const extra = bold ? 1 : 0;
  for (let r = 0; r < 7; r++) {
    for (let col = 0; col < 5; col++) {
      if (g[r * 5 + col] === '#') fillBox(x + col * scale, y + r * scale, scale + extra, scale, c);
    }
  }
}

type Align = 'left' | 'center' | 'right';

function drawText(
  s: string,
  x: number,
  y: number,
  scale: number,
  c: Colour,
  opts: { align?: Align; bold?: boolean; tracking?: number } = {},
): void {
  const tracking = opts.tracking ?? 0;
  const bold = opts.bold ?? false;
  let x0 = x;
  const w = measure(s, scale, tracking);
  if (opts.align === 'center') x0 = Math.round(x - w / 2);
  if (opts.align === 'right') x0 = Math.round(x - w);
  for (let i = 0; i < s.length; i++) drawGlyph(s[i], x0 + i * glyphWidth(scale, tracking), y, scale, c, bold);
}

// Greedy word wrap to a pixel width.
function wrap(s: string, scale: number, maxW: number, tracking = 0): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const trial = cur === '' ? word : cur + ' ' + word;
    if (measure(trial, scale, tracking) <= maxW || cur === '') cur = trial;
    else {
      lines.push(cur);
      cur = word;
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
  c: Colour,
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
// Magazine palette: bright white page, ink text, one vivid accent per
// region, plus soft tints for cards.
// ---------------------------------------------------------------------------

const WHITE: Colour = [255, 255, 255];
const INK: Colour = [22, 22, 22];
const INK_SOFT: Colour = [96, 96, 96];
const LINE_GREY: Colour = [224, 224, 224];
const CARD_GREY: Colour = [245, 245, 244];
const RED: Colour = [226, 35, 35];
const PINK: Colour = [219, 39, 119];
const ORANGE: Colour = [234, 88, 12];
const AMBER: Colour = [217, 119, 6];
const GREEN: Colour = [22, 163, 74];
const TEAL: Colour = [13, 148, 136];
const BLUE: Colour = [37, 99, 235];
const PURPLE: Colour = [124, 58, 237];
const CYAN: Colour = [8, 145, 178];
const SLATE: Colour = [71, 85, 105];
const NAVY: Colour = [18, 33, 61];
const SKY: Colour = [186, 212, 230];
const SEA: Colour = [38, 128, 168];
const YELLOW: Colour = [250, 204, 21];

// One accent colour per region; the same colour follows a region through
// the masthead bar, the story kickers, the card tops and the list numbers.
const REGION_COLOURS: Record<string, Colour> = {
  'N. AMERICA': PURPLE,
  EUROPE: BLUE,
  AFRICA: GREEN,
  'MIDDLE EAST': PINK,
  'EAST ASIA': RED,
  'S & SE ASIA': ORANGE,
  OCEANIA: AMBER,
  'LATIN AMERICA': CYAN,
  'WORLD & SPACE': SLATE,
};

const REGION_ORDER = [
  'EUROPE',
  'N. AMERICA',
  'MIDDLE EAST',
  'EAST ASIA',
  'AFRICA',
  'S & SE ASIA',
  'WORLD & SPACE',
  'OCEANIA',
  'LATIN AMERICA',
];

// ---------------------------------------------------------------------------
// The news. All 50 stories were first reported on Thursday 26 November 2026.
// Main stories: number, city, topic, region, headline, body, source,
// status (OFFICIAL / CONFIRMED / REPORTED / CLAIM) and illustration.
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
  { n: 1, city: 'WASHINGTON', topic: 'TRADE', region: 'N. AMERICA', headline: 'US tariff plan hits 14 economies', body: 'USTR: India faces 25%, cut to 17% with a deal. China 20%, Vietnam 35%.', source: 'USTR - AP', status: 'OFFICIAL', art: 'ship' },
  { n: 2, city: 'RIYADH', topic: 'ENERGY', region: 'MIDDLE EAST', headline: 'Houthis strike Saudi oil ports', body: 'Houthis claim Saudi oil port strikes. Brent jumps.', source: 'SPA - REUTERS', status: 'REPORTED', art: 'refinery' },
  { n: 3, city: 'TIANGONG', topic: 'SPACE', region: 'WORLD & SPACE', headline: 'Pakistani docks at Tiangong', body: 'Zeeshan Ali, 40, reaches Tiangong on Shenzhou-24, the first foreigner.', source: 'CMSA - XINHUA', status: 'OFFICIAL', art: 'rocket' },
  { n: 4, city: 'CAIRO', topic: 'DISASTER', region: 'AFRICA', headline: 'Tanker fire kills 31', body: 'Fuel tanker fire kills 31.', source: 'EGYPT HEALTH MINISTRY', status: 'OFFICIAL', art: 'fire' },
  { n: 5, city: 'GAZA CITY', topic: 'WAR', region: 'MIDDLE EAST', headline: 'Israel kills Hamas chief', body: 'Hamas security chief killed.', source: 'REUTERS - IDF', status: 'REPORTED', art: 'gaza' },
  { n: 6, city: 'KYIV', topic: 'WAR', region: 'EUROPE', headline: 'Ukraine hits airbase', body: 'Five jets hit at airbase.', source: 'KYIV INDEPENDENT', status: 'CONFIRMED', art: 'jet' },
  { n: 7, city: 'NEW YORK', topic: 'MARKETS', region: 'N. AMERICA', headline: 'Nasdaq nears bear market', body: 'Nasdaq nears a bear market.', source: 'AP', status: 'REPORTED', art: 'chart' },
  { n: 8, city: 'TEHRAN', topic: 'DIPLOMACY', region: 'MIDDLE EAST', headline: 'Leave Iran, US tells citizens', body: 'Washington: leave Iran now.', source: 'US STATE DEPT', status: 'OFFICIAL', art: 'plane' },
  { n: 9, city: 'PYONGYANG', topic: 'DEFENCE', region: 'EAST ASIA', headline: 'Kim vows more nuclear arms', body: 'Kim: more nuclear weapons.', source: 'KCNA', status: 'REPORTED', art: 'missile' },
  { n: 10, city: 'WASHINGTON', topic: 'TECH', region: 'WORLD & SPACE', headline: 'FCC: 1m SpaceX satellites', body: 'FCC clears 1m-satellite plan.', source: 'FCC - SPACEX', status: 'OFFICIAL', art: 'satellite' },
  { n: 11, city: 'MOSCOW', topic: 'DEFENCE', region: 'EUROPE', headline: 'Record Russian war budget', body: 'Record war budget approved.', source: 'DUMA - REUTERS', status: 'REPORTED', art: 'bars' },
  { n: 12, city: 'HONIARA', topic: 'DIPLOMACY', region: 'OCEANIA', headline: 'Solomons pick Australia', body: 'A$740m pact with Australia.', source: 'PM - ABC', status: 'OFFICIAL', art: 'islands' },
  { n: 13, city: 'NEW YORK', topic: 'CULTURE', region: 'N. AMERICA', headline: "100th Macy's parade moves", body: 'Parade moves to Saturday.', source: 'MAYOR - AP', status: 'OFFICIAL', art: 'balloon' },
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

// The day's big numbers.
const STATS: Array<{ value: string; caption: string; colour: Colour }> = [
  { value: '25%', caption: 'top US tariff - India', colour: RED },
  { value: '31', caption: 'killed in Cairo fire', colour: INK },
  { value: '1M', caption: 'satellites in SpaceX plan', colour: BLUE },
  { value: '500K', caption: 'Russian troops lost', colour: INK },
  { value: '76', caption: 'hostages freed', colour: TEAL },
  { value: '2,000', caption: 'migrants reach Canaries', colour: GREEN },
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
// Illustrations. Flat, bold magazine graphics: each one draws inside the
// rectangle (x, y, w, h) it is given, with fixed positions only.
// ---------------------------------------------------------------------------

const STAR_SPOTS: Array<[number, number]> = [
  [0.06, 0.14], [0.2, 0.08], [0.34, 0.18], [0.48, 0.1], [0.62, 0.16],
  [0.76, 0.08], [0.9, 0.14], [0.12, 0.32], [0.3, 0.3], [0.56, 0.3],
  [0.82, 0.3], [0.44, 0.38], [0.68, 0.4], [0.94, 0.36],
];

function sprinkleStars(x: number, y: number, w: number, h: number): void {
  for (const [fx, fy] of STAR_SPOTS) setPx(x + Math.floor(fx * w), y + Math.floor(fy * h), WHITE);
}

function artShip(x: number, y: number, w: number, h: number): void {
  // Bright harbour: pale sky, big sun, turquoise sea, container ship.
  gradV(x, y, w, Math.floor(h * 0.55), [196, 224, 240], [250, 240, 205]);
  fillBox(x, y + Math.floor(h * 0.55), w, h - Math.floor(h * 0.55), SEA);
  fillCirc(x + w * 0.88, y + h * 0.14, h * 0.1, [255, 214, 90]);
  fillEll(x + w * 0.16, y + h * 0.22, w * 0.09, h * 0.05, WHITE);
  fillEll(x + w * 0.6, y + h * 0.3, w * 0.07, h * 0.04, WHITE);
  // sea sparkle
  for (let i = 0; i < 5; i++) hSeg(x + 12 + i * 68, x + 38 + i * 68, y + h - 12 - (i % 2) * 12, [190, 225, 240]);
  // hull
  fillPoly(
    [
      [x + w * 0.06, y + h * 0.62],
      [x + w * 0.94, y + h * 0.62],
      [x + w * 0.86, y + h * 0.88],
      [x + w * 0.14, y + h * 0.88],
    ],
    NAVY,
  );
  hSeg(x + w * 0.06, x + w * 0.94, y + h * 0.62, WHITE);
  // containers in three rows
  const cols: Colour[] = [RED, TEAL, GREEN, AMBER, BLUE, ORANGE];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      const bx = x + w * 0.12 + c * w * 0.125;
      const by = y + h * 0.62 - (r + 1) * h * 0.11;
      fillBox(bx + 1, by + 1, w * 0.115, h * 0.1, cols[(r * 6 + c) % 6]);
    }
  }
  // bridge and funnel
  fillBox(x + w * 0.84, y + h * 0.34, w * 0.05, h * 0.28, WHITE);
  fillBox(x + w * 0.84, y + h * 0.34, w * 0.05, h * 0.05, RED);
  fillBox(x + w * 0.78, y + h * 0.42, w * 0.04, h * 0.2, RED);
  // tariff chips along the bottom
  const chips: Array<[string, Colour]> = [
    ['CHINA 20%', RED],
    ['INDIA 25%', ORANGE],
    ['EU 15%', BLUE],
    ['VIETNAM 35%', PURPLE],
  ];
  let cx = x + 8;
  for (const [t, c] of chips) {
    const cw = measure(t, 1) + 8;
    fillBox(cx, y + h - 24, cw, 13, c);
    drawText(t, cx + 4, y + h - 21, 1, WHITE, { bold: true });
    cx += cw + 5;
  }
}

function artRefinery(x: number, y: number, w: number, h: number): void {
  // Sunset over the port: ember sky, bright low sun, black towers.
  gradV(x, y, w, h, [120, 50, 90], [252, 170, 70]);
  fillCirc(x + w * 0.28, y + h * 0.5, h * 0.22, [255, 210, 110]);
  fillBox(x, y + Math.floor(h * 0.74), w, h - Math.floor(h * 0.74), [26, 18, 22]);
  for (let i = 0; i < 3; i++) {
    const tx = x + w * (0.12 + i * 0.16);
    fillBox(tx, y + h * (0.42 - i * 0.04), w * 0.06, h * 0.4, [16, 12, 14]);
  }
  // flare stack with flame
  fillBox(x + w * 0.8, y + h * 0.24, 5, h * 0.56, [16, 12, 14]);
  fillTri(x + w * 0.8 - 5, y + h * 0.26, x + w * 0.8 + 10, y + h * 0.26, x + w * 0.8 + 2, y + h * 0.06, ORANGE);
  fillTri(x + w * 0.8 - 1, y + h * 0.26, x + w * 0.8 + 6, y + h * 0.26, x + w * 0.8 + 2, y + h * 0.16, YELLOW);
}

function artRocket(x: number, y: number, w: number, h: number): void {
  // Violet space, Earth rising, rocket climbing on the right.
  gradV(x, y, w, h, [26, 14, 56], [76, 34, 112]);
  sprinkleStars(x, y, w, h);
  fillCirc(x + w * 0.08, y + h * 1.12, h * 0.6, [46, 120, 195]);
  fillEll(x + w * 0.04, y + h * 0.82, w * 0.08, h * 0.06, [60, 160, 90]);
  // station, top left
  fillBox(x + w * 0.18 - 14, y + h * 0.3 - 2, 28, 4, WHITE);
  fillBox(x + w * 0.18 - 2, y + h * 0.3 - 10, 4, 20, WHITE);
  // rocket body
  const rx = x + w * 0.72;
  const ry = y + h * 0.16;
  fillTri(rx, ry, rx + 16, ry, rx + 8, ry - 10, RED);
  fillBox(rx, ry, 16, h * 0.42, WHITE);
  fillBox(rx, ry + h * 0.2, 16, 3, RED);
  fillTri(rx + 2, ry + h * 0.42, rx + 14, ry + h * 0.42, rx + 8, ry + h * 0.42 + 12, ORANGE);
  fillTri(rx + 5, ry + h * 0.42, rx + 11, ry + h * 0.42, rx + 8, ry + h * 0.42 + 7, YELLOW);
}

function artFire(x: number, y: number, w: number, h: number): void {
  // Blaze: smoke, flame tongues, rust-red tanker on a dark road.
  gradV(x, y, w, h, [70, 40, 20], [255, 190, 60]);
  fillCirc(x + w * 0.24, y + h * 0.1, h * 0.18, [52, 48, 44]);
  fillCirc(x + w * 0.6, y + h * 0.06, h * 0.2, [44, 40, 38]);
  fillTri(x + w * 0.3, y + h * 0.6, x + w * 0.44, y + h * 0.6, x + w * 0.37, y + h * 0.08, ORANGE);
  fillTri(x + w * 0.18, y + h * 0.6, x + w * 0.3, y + h * 0.6, x + w * 0.24, y + h * 0.14, [255, 220, 90]);
  fillTri(x + w * 0.56, y + h * 0.6, x + w * 0.7, y + h * 0.6, x + w * 0.63, y + h * 0.16, [255, 220, 90]);
  fillBox(x, y + Math.floor(h * 0.78), w, h - Math.floor(h * 0.78), [26, 22, 20]);
  fillBox(x + w * 0.12, y + h * 0.5, w * 0.5, h * 0.26, [165, 55, 25]);
  fillBox(x + w * 0.62, y + h * 0.54, w * 0.15, h * 0.22, [140, 45, 22]);
  fillCirc(x + w * 0.22, y + h * 0.76, 3, [20, 14, 12]);
  fillCirc(x + w * 0.52, y + h * 0.76, 3, [20, 14, 12]);
}

function artGaza(x: number, y: number, w: number, h: number): void {
  // Map panel: sea on the left, land, thin coastal strip, strike markers.
  fillBox(x, y, w, h, [226, 214, 182]);
  fillBox(x, y, Math.floor(w * 0.3), h, [203, 220, 232]);
  for (let i = 0; i < 3; i++) hSeg(x + 6, x + 30, y + h * (0.25 + i * 0.22), [120, 160, 190]);
  fillPoly(
    [
      [x + w * 0.34, y + h * 0.14],
      [x + w * 0.44, y + h * 0.2],
      [x + w * 0.4, y + h * 0.5],
      [x + w * 0.46, y + h * 0.8],
      [x + w * 0.38, y + h * 0.82],
      [x + w * 0.34, y + h * 0.5],
    ],
    [214, 158, 110],
  );
  const strikes: Array<[number, number]> = [[0.42, 0.3], [0.46, 0.55], [0.4, 0.72]];
  for (const [fx, fy] of strikes) {
    fillCirc(x + w * fx, y + h * fy, 5, WHITE);
    fillCirc(x + w * fx, y + h * fy, 3, RED);
  }
}

function artJet(x: number, y: number, w: number, h: number): void {
  // Dawn over the airbase: warm horizon, low sun, jet climbing, blast.
  gradV(x, y, w, h, [168, 208, 232], [255, 196, 130]);
  fillCirc(x + w * 0.12, y + h * 0.22, h * 0.12, [255, 190, 90]);
  fillEll(x + w * 0.34, y + h * 0.2, w * 0.1, h * 0.06, WHITE);
  fillBox(x, y + Math.floor(h * 0.78), w, h - Math.floor(h * 0.78), [52, 52, 56]);
  for (let i = 0; i < 4; i++) fillBox(x + 8 + i * Math.floor(w / 4), y + Math.floor(h * 0.88), 12, 2, WHITE);
  fillCirc(x + w * 0.76, y + h * 0.74, h * 0.16, [255, 170, 60]);
  fillTri(x + w * 0.76, y + h * 0.74 - h * 0.24, x + w * 0.76 - h * 0.08, y + h * 0.74, x + w * 0.76 + h * 0.08, y + h * 0.74, [255, 220, 110]);
  const jx = x + w * 0.24;
  const jy = y + h * 0.55;
  fillPoly(
    [
      [jx, jy],
      [jx + w * 0.5, jy - h * 0.3],
      [jx + w * 0.58, jy - h * 0.28],
      [jx + w * 0.54, jy - h * 0.16],
      [jx + w * 0.2, jy + h * 0.1],
      [jx + w * 0.08, jy + h * 0.16],
    ],
    [30, 34, 40],
  );
}

function artChart(x: number, y: number, w: number, h: number): void {
  // Dark market panel: grid, a falling red line, Nasdaq label.
  fillBox(x, y, w, h, [13, 27, 46]);
  hSeg(x + 6, x + w - 6, y + Math.floor(h * 0.33), [40, 56, 80]);
  hSeg(x + 6, x + w - 6, y + Math.floor(h * 0.66), [40, 56, 80]);
  drawText('NASDAQ', x + 6, y + 4, 1, WHITE, { bold: true });
  const pts: Array<[number, number]> = [
    [0.06, 0.3], [0.2, 0.36], [0.34, 0.34], [0.48, 0.48], [0.62, 0.46],
    [0.76, 0.6], [0.9, 0.58], [0.95, 0.68],
  ];
  for (let i = 0; i + 1 < pts.length; i++) {
    thickSeg(
      x + Math.floor(pts[i][0] * w), y + Math.floor(pts[i][1] * h),
      x + Math.floor(pts[i + 1][0] * w), y + Math.floor(pts[i + 1][1] * h),
      3, [231, 76, 60],
    );
  }
  fillCirc(x + Math.floor(pts[pts.length - 1][0] * w), y + Math.floor(pts[pts.length - 1][1] * h), 4, [231, 76, 60]);
}

function artPlane(x: number, y: number, w: number, h: number): void {
  // Pale sky, clouds, contrails, a white jet climbing right.
  fillBox(x, y, w, h, SKY);
  fillEll(x + w * 0.22, y + h * 0.2, w * 0.12, h * 0.07, WHITE);
  fillEll(x + w * 0.72, y + h * 0.32, w * 0.14, h * 0.07, WHITE);
  seg(x + w * 0.06, y + h * 0.62, x + w * 0.48, y + h * 0.48, WHITE);
  seg(x + w * 0.06, y + h * 0.66, x + w * 0.48, y + h * 0.52, [220, 230, 238]);
  const px0 = x + w * 0.5;
  const py0 = y + h * 0.5;
  fillPoly(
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
  fillTri(px0 + w * 0.2, py0 - h * 0.01, px0 + w * 0.24, py0 - h * 0.16, px0 + w * 0.28, py0 - h * 0.01, WHITE);
}

function artMissile(x: number, y: number, w: number, h: number): void {
  // Night launch: stars, dark ground, angled launcher and missile.
  fillBox(x, y, w, h, [13, 27, 46]);
  sprinkleStars(x, y, w, h);
  fillBox(x, y + Math.floor(h * 0.8), w, h - Math.floor(h * 0.8), [22, 26, 20]);
  thickSeg(x + w * 0.3, y + h * 0.8, x + w * 0.55, y + h * 0.34, 4, [120, 124, 130]);
  const bx = x + w * 0.52;
  const by = y + h * 0.36;
  thickSeg(bx, by + h * 0.22, bx + w * 0.1, by - h * 0.05, 7, [210, 214, 220]);
  fillTri(bx + w * 0.1, by - h * 0.05, bx + w * 0.16, by + h * 0.02, bx + w * 0.06, by + h * 0.02, RED);
  fillTri(bx - 2, by + h * 0.24, bx + w * 0.04, by + h * 0.24, bx + w * 0.01, by + h * 0.38, ORANGE);
}

function artSatellite(x: number, y: number, w: number, h: number): void {
  // Night orbit: stars, a dotted ring, a satellite with blue panels.
  fillBox(x, y, w, h, [13, 27, 46]);
  sprinkleStars(x, y, w, h);
  const cx = x + w * 0.5;
  const cy = y + h * 0.55;
  for (let a = 0; a < 360; a += 5) {
    const rad = (a * Math.PI) / 180;
    setPx(Math.round(cx + Math.cos(rad) * w * 0.44), Math.round(cy + Math.sin(rad) * h * 0.3), [90, 120, 160]);
  }
  fillCirc(x + w * 0.14, y + h * 0.42, 3, WHITE);
  fillCirc(x + w * 0.86, y + h * 0.72, 3, WHITE);
  fillBox(cx - 22, cy - 6, 44, 12, [200, 205, 215]);
  fillBox(cx - 52, cy - 4, 28, 8, BLUE);
  fillBox(cx + 24, cy - 4, 28, 8, BLUE);
  fillCirc(cx + 34, cy - 11, 4, AMBER);
}

function artBars(x: number, y: number, w: number, h: number): void {
  // Defence spending bars, rising year by year, the last one red.
  fillBox(x, y, w, h, CARD_GREY);
  drawText('DEFENCE SPENDING', x + 6, y + 4, 1, INK_SOFT, { bold: true });
  const vals = [0.35, 0.48, 0.62, 0.88];
  const bw = Math.floor(w / 4);
  for (let i = 0; i < 4; i++) {
    const bh = Math.floor(vals[i] * (h - 18));
    const bx = x + i * bw + 8;
    fillBox(bx, y + h - 8 - bh, bw - 16, bh, i === 3 ? RED : [150, 60, 55]);
  }
}

function artIslands(x: number, y: number, w: number, h: number): void {
  // Pacific map: sea, an island chain, a red marker on the Solomons.
  fillBox(x, y, w, h, [203, 220, 232]);
  const blobs: Array<[number, number, number, number]> = [
    [0.2, 0.22, 0.09, 0.08], [0.36, 0.32, 0.07, 0.06], [0.48, 0.44, 0.11, 0.08],
    [0.62, 0.58, 0.08, 0.06], [0.74, 0.72, 0.09, 0.07],
  ];
  for (const [fx, fy, frx, fry] of blobs) fillEll(x + fx * w, y + fy * h, frx * w, fry * h, [226, 214, 182]);
  fillEll(x + w * 0.86, y + h * 0.86, w * 0.1, h * 0.08, [226, 214, 182]);
  fillCirc(x + w * 0.48, y + h * 0.44, 5, WHITE);
  fillCirc(x + w * 0.48, y + h * 0.44, 3, RED);
}

function artBalloon(x: number, y: number, w: number, h: number): void {
  // Parade sky: confetti, a big striped balloon, strings and a basket.
  fillBox(x, y, w, h, SKY);
  const conf: Array<[number, number, Colour]> = [
    [0.08, 0.2, RED], [0.9, 0.16, AMBER], [0.12, 0.66, TEAL], [0.92, 0.6, PURPLE],
    [0.06, 0.44, ORANGE], [0.94, 0.4, BLUE],
  ];
  for (const [fx, fy, c] of conf) fillBox(x + fx * w, y + fy * h, 5, 3, c);
  const bx = x + w * 0.5;
  const by = y + h * 0.42;
  fillEll(bx, by, w * 0.24, h * 0.26, RED);
  fillEll(bx, by, w * 0.12, h * 0.26, YELLOW);
  fillEll(bx, by, w * 0.04, h * 0.26, RED);
  fillCirc(bx - w * 0.08, by - h * 0.08, 4, WHITE);
  seg(bx - 7, by + h * 0.24, bx - 3, by + h * 0.34, INK);
  seg(bx + 7, by + h * 0.24, bx + 3, by + h * 0.34, INK);
  fillBox(bx - 6, by + h * 0.34, 12, 7, [120, 80, 40]);
}

function drawArt(kind: string, x: number, y: number, w: number, h: number): void {
  switch (kind) {
    case 'ship': artShip(x, y, w, h); break;
    case 'refinery': artRefinery(x, y, w, h); break;
    case 'rocket': artRocket(x, y, w, h); break;
    case 'fire': artFire(x, y, w, h); break;
    case 'gaza': artGaza(x, y, w, h); break;
    case 'jet': artJet(x, y, w, h); break;
    case 'chart': artChart(x, y, w, h); break;
    case 'plane': artPlane(x, y, w, h); break;
    case 'missile': artMissile(x, y, w, h); break;
    case 'satellite': artSatellite(x, y, w, h); break;
    case 'bars': artBars(x, y, w, h); break;
    case 'islands': artIslands(x, y, w, h); break;
    case 'balloon': artBalloon(x, y, w, h); break;
  }
}

// ---------------------------------------------------------------------------
// Small shared pieces: number badge, status pill.
// ---------------------------------------------------------------------------

function numBadge(cx: number, cy: number, n: number, colour: Colour, r: number, numScale: number): void {
  fillCirc(cx, cy, r, colour);
  drawText(String(n), cx, cy - 3 * numScale, numScale, WHITE, { align: 'center', bold: true });
}

const STATUS_COLOURS: Record<Status, Colour> = {
  OFFICIAL: GREEN,
  CONFIRMED: BLUE,
  REPORTED: ORANGE,
  CLAIM: RED,
};

function statusPill(xRight: number, y: number, status: Status): void {
  const c = STATUS_COLOURS[status];
  const w = measure(status, 1) + 10;
  fillBox(xRight - w, y, w, 13, c);
  drawText(status, xRight - w + 5, y + 3, 1, WHITE, { bold: true });
}

// ---------------------------------------------------------------------------
// Layout: a bright magazine page, 1024x768.
//   rainbow bar 0-8 | masthead 8-80 | cover story 84-252
//   two features 256-372 | big numbers 376-420
//   cards 424-520 and 524-620 | also list 624-750 | footer 750-768
// ---------------------------------------------------------------------------

function segmentBar(x: number, y: number, w: number, h: number, colours: Colour[]): void {
  for (let i = 0; i < colours.length; i++) {
    const x0 = x + Math.floor((i * w) / colours.length);
    const x1 = x + Math.floor(((i + 1) * w) / colours.length);
    fillBox(x0, y, x1 - x0, h, colours[i]);
  }
}

function thickFrame(x: number, y: number, w: number, h: number, t: number, c: Colour): void {
  fillBox(x, y, w, t, c);
  fillBox(x, y + h - t, w, t, c);
  fillBox(x, y, t, h, c);
  fillBox(x + w - t, y, t, h, c);
}

function drawMasthead(): void {
  drawText('THE WORLD', 20, 14, 6, INK, { bold: true });
  drawText(' IN ONE DAY', 20 + measure('THE WORLD', 6), 14, 6, RED, { bold: true });
  drawText('THURSDAY', 1004, 14, 2, INK, { align: 'right', bold: true });
  drawText('26 NOVEMBER 2026', 1004, 30, 2, INK, { align: 'right', bold: true });
  const pillText = '50 STORIES | 9 REGIONS';
  const pw = measure(pillText, 1) + 12;
  fillBox(1004 - pw, 48, pw, 14, RED);
  drawText(pillText, 1004 - pw + 6, 51, 1, WHITE, { bold: true });
  drawText('US tariffs on 14 economies  |  Houthi strikes on Saudi oil  |  Cairo fire kills 31', 20, 62, 1, INK_SOFT);
  segmentBar(16, 72, 992, 3, REGION_ORDER.map((r) => REGION_COLOURS[r]));
}

function drawHero(): void {
  const s = MAIN[0];
  const colour = REGION_COLOURS[s.region];
  const ax = 16;
  const ay = 84;
  const aw = 368;
  const ah = 168;
  clipTo(ax, ay, ax + aw, ay + ah);
  drawArt(s.art, ax, ay, aw, ah);
  clipReset();
  thickFrame(ax, ay, aw, ah, 3, colour);
  numBadge(ax + 22, ay + 22, s.n, colour, 14, 2);
  fillBox(392, 92, 6, 152, colour);
  const tx = 408;
  drawText(`${s.city} - ${s.topic}`, tx, 92, 2, colour, { bold: true });
  statusPill(1008, 90, s.status);
  const headLines = wrap(s.headline, 5, 600);
  const afterHead = drawLines(headLines, tx, 116, 5, INK, 2, { bold: true });
  const bodyLines = wrap(s.body, 2, 600).slice(0, 2);
  drawLines(bodyLines, tx, afterHead + 6, 2, INK_SOFT, 2);
  drawText(s.source, tx, 240, 1, [150, 150, 150]);
}

function drawDuo(): void {
  const panels: Array<[MainStory, number]> = [
    [MAIN[1], 16],
    [MAIN[2], 520],
  ];
  for (const [s, px] of panels) {
    const colour = REGION_COLOURS[s.region];
    fillBox(px, 256, 488, 4, colour);
    clipTo(px, 260, px + 488, 300);
    drawArt(s.art, px, 260, 488, 40);
    clipReset();
    numBadge(px + 18, 280, s.n, colour, 11, 1);
    drawText(`${s.city} - ${s.topic}`, px + 8, 306, 1, colour, { bold: true });
    statusPill(px + 488 - 8, 304, s.status);
    const headLines = wrap(s.headline, 3, 472).slice(0, 2);
    drawLines(headLines, px + 8, 316, 3, INK, 1, { bold: true });
    const bodyLines = wrap(s.body, 1, 472).slice(0, 1);
    drawLines(bodyLines, px + 8, 362, 1, INK_SOFT, 1);
  }
}

function drawStats(): void {
  for (let i = 0; i < STATS.length; i++) {
    const st = STATS[i];
    const x = 16 + i * 166;
    fillBox(x, 376, 158, 44, CARD_GREY);
    fillBox(x, 376, 158, 3, st.colour);
    drawText(st.value, x + 79, 384, 4, st.colour, { align: 'center', bold: true });
    drawText(st.caption, x + 79, 413, 1, INK_SOFT, { align: 'center' });
  }
}

function drawCard(s: MainStory, x: number, y: number): void {
  const w = 193;
  const colour = REGION_COLOURS[s.region];
  fillBox(x, y, w, 96, WHITE);
  frame(x, y, w, 96, LINE_GREY);
  fillBox(x, y, w, 4, colour);
  clipTo(x + 1, y + 5, x + w - 1, y + 41);
  drawArt(s.art, x + 1, y + 5, w - 2, 36);
  clipReset();
  statusPill(x + w - 8, y + 8, s.status);
  const num = String(s.n);
  drawText(num, x + 8, y + 45, 1, colour, { bold: true });
  drawText(`${s.city} - ${s.topic}`, x + 8 + measure(num, 1) + 6, y + 45, 1, colour, { bold: true });
  const headLines = wrap(s.headline, 2, 177).slice(0, 2);
  drawLines(headLines, x + 8, y + 54, 2, INK, 1, { bold: true });
  const bodyLines = wrap(s.body, 1, 177).slice(0, 1);
  drawLines(bodyLines, x + 8, y + 86, 1, INK_SOFT, 1);
}

function drawCardRow(stories: MainStory[], y: number): void {
  const xs = [16, 215, 414, 613, 812];
  for (let i = 0; i < stories.length; i++) drawCard(stories[i], xs[i], y);
}

function drawAlso(): void {
  drawText('ALSO ON THURSDAY', 16, 626, 2, INK, { bold: true });
  drawText('37 MORE STORIES', 1008, 630, 1, PINK, { align: 'right', bold: true });
  segmentBar(16, 642, 992, 3, REGION_ORDER.map((r) => REGION_COLOURS[r]));
  const perCol = Math.ceil(ALSO.length / 3);
  for (let i = 0; i < ALSO.length; i++) {
    const item = ALSO[i];
    const col = Math.floor(i / perCol);
    const row = i % perCol;
    const ix = 16 + col * 332;
    const iy = 647 + row * 8;
    const num = String(item.n);
    drawText(num, ix, iy, 1, REGION_COLOURS[item.region], { bold: true });
    drawText(`${item.city}: ${item.text}`, ix + measure(num, 1) + 4, iy, 1, INK);
  }
}

function drawFooter(): void {
  hSeg(16, 1008, 752, INK);
  drawText(DATE_CHECK, 16, 754, 1, INK_SOFT);
  drawText('Sources: Reuters, AP, AFP, Xinhua, KCNA, Kyiv Independent, SPA, USTR, FCC. Drawings original, made for this page.', 16, 761, 1, [150, 150, 150]);
}

function drawPage(): void {
  fillBox(0, 0, W, H, WHITE);
  colourBar(0, 8, REGION_ORDER.map((r) => REGION_COLOURS[r]));
  drawMasthead();
  drawHero();
  drawDuo();
  drawStats();
  drawCardRow([MAIN[3], MAIN[4], MAIN[5], MAIN[6], MAIN[7]], 424);
  drawCardRow([MAIN[8], MAIN[9], MAIN[10], MAIN[11], MAIN[12]], 524);
  drawAlso();
  drawFooter();
}

// ---------------------------------------------------------------------------
// Entry point.
// ---------------------------------------------------------------------------

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
drawPage();
const png = encodePng(W, H, canvas);
writeFileSync(join(outDir, 'entry.png'), png);
console.log(`wrote ${join(outDir, 'entry.png')} (${png.length} bytes)`);
