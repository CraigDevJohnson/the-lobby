"use strict";

// Minimal Baseline DCT JPEG encoder (ITU-T T.81, 4:4:4) for stand-in portraits.
// Each 8x8 block holds one flat RGB color, so all 63 AC coefficients are zero
// and quantization value 8 maps each channel to DC = value - 128 without loss.
// Produces valid 384x384 JPEGs with no metadata, under 10 KB each.

const SIZE = 384;
const BLOCKS = SIZE / 8; // 48x48 flat blocks

// ITU-T T.81 Table K.3 luminance DC Huffman code table (categories 0..11).
const DC_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const DC_CODES = [
  [0x00, 2],
  [0x02, 3],
  [0x03, 3],
  [0x04, 3],
  [0x05, 3],
  [0x06, 3],
  [0x0e, 4],
  [0x1e, 5],
  [0x3e, 6],
  [0x7e, 7],
  [0xfe, 8],
  [0x1fe, 9],
];

// Minimal valid AC Huffman table: 0 -> EOB (0x00), 10 -> 0x01, 11 reserved.
const AC_BITS = [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const AC_VALS = [0x00, 0x01];

const clamp = (n) => (n < 0 ? 0 : n > 255 ? 255 : n);

function rgbToYCbCr([r, g, b]) {
  return [
    clamp(Math.round(0.299 * r + 0.587 * g + 0.114 * b)),
    clamp(Math.round(128 - 0.168736 * r - 0.331264 * g + 0.5 * b)),
    clamp(Math.round(128 + 0.5 * r - 0.418688 * g - 0.081312 * b)),
  ];
}

function encodeBlockGrid(grid) {
  const out = [];
  const push = (...bytes) => out.push(...bytes);
  const push16 = (n) => push((n >> 8) & 0xff, n & 0xff);

  // SOI
  push(0xff, 0xd8);

  // DQT (table 0, 8-bit, all entries 8 so DC = value - 128)
  push(0xff, 0xdb, 0x00, 0x43, 0x00);
  for (let i = 0; i < 64; i++) push(8);

  // SOF0 (Baseline DCT, 8-bit, 384x384, 3 components 4:4:4)
  push(0xff, 0xc0, 0x00, 0x11, 0x08);
  push16(SIZE);
  push16(SIZE);
  push(3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0);

  // DHT: DC table 0
  push(0xff, 0xc4);
  push16(2 + 1 + 16 + DC_VALS.length);
  push(0x00, ...DC_BITS, ...DC_VALS);

  // DHT: AC table 0
  push(0xff, 0xc4);
  push16(2 + 1 + 16 + AC_VALS.length);
  push(0x10, ...AC_BITS, ...AC_VALS);

  // SOS
  push(0xff, 0xda, 0x00, 0x0c, 3, 1, 0x00, 2, 0x00, 3, 0x00, 0x00, 0x3f, 0x00);

  let buf = 0;
  let bits = 0;
  function writeBits(code, len) {
    buf = (buf << len) | code;
    bits += len;
    while (bits >= 8) {
      bits -= 8;
      const byte = (buf >> bits) & 0xff;
      push(byte);
      if (byte === 0xff) push(0x00);
    }
  }

  const prev = [0, 0, 0];
  for (let by = 0; by < BLOCKS; by++) {
    for (let bx = 0; bx < BLOCKS; bx++) {
      const ycc = rgbToYCbCr(grid(bx, by));
      for (let c = 0; c < 3; c++) {
        const dc = ycc[c] - 128;
        const diff = dc - prev[c];
        prev[c] = dc;
        const abs = diff < 0 ? -diff : diff;
        const cat = abs === 0 ? 0 : 32 - Math.clz32(abs);
        const [code, len] = DC_CODES[cat];
        writeBits(code, len);
        if (cat > 0) writeBits(diff < 0 ? diff + (1 << cat) - 1 : diff, cat);
        // AC EOB (0x00 -> 1-bit code 0)
        writeBits(0, 1);
      }
    }
  }
  if (bits > 0) writeBits((1 << (8 - bits)) - 1, 8 - bits);

  // EOI
  push(0xff, 0xd9);
  return Buffer.from(out);
}

// Local Co-op palette RGB colors for invented portraits.
const PALETTE = {
  seafoam: [116, 206, 191],
  light: [226, 246, 241],
  card: [220, 244, 238],
  limb: [185, 231, 222],
  leafSoft: [95, 188, 171],
  leafMid: [79, 174, 157],
  leafDeep: [58, 152, 135],
  navy: [35, 53, 82],
  custard: [255, 217, 131],
  coral: [255, 132, 92],
};

function circle(x, y, cx, cy, r) {
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

// Draws distinct invented 384x384 portraits in the Lobby's palette.
const PORTRAITS = new Map();

function portraitJpeg(kind) {
  if (PORTRAITS.has(kind)) return PORTRAITS.get(kind);
  const draw = {
    cleric(x, y) {
      // Dwarf cleric: seafoam field, custard halo, navy helm, pale face, deep cloak.
      const bg = circle(x, y, 24, 24, 20) ? PALETTE.light : PALETTE.limb;
      if (y >= 32 && circle(x, y, 24, 42, 16)) {
        if (Math.abs(x - 24) <= 2 && y >= 34 && y <= 44) return PALETTE.custard;
        return circle(x, y, 24, 42, 14) ? PALETTE.leafDeep : PALETTE.navy;
      }
      if (circle(x, y, 24, 20, 10)) {
        if (y <= 17) return circle(x, y, 24, 20, 8.5) ? PALETTE.custard : PALETTE.navy;
        if (y >= 24 && Math.abs(x - 24) <= 7) return PALETTE.navy;
        if ((x === 21 || x === 27) && y === 20) return PALETTE.navy;
        return circle(x, y, 24, 20, 8.5) ? PALETTE.card : PALETTE.navy;
      }
      return bg;
    },
    bard(x, y) {
      // Halfling bard: soft seafoam ground, coral feathered cap, navy collar.
      const bg = circle(x, y, 24, 24, 20) ? PALETTE.card : PALETTE.seafoam;
      if (y >= 33 && circle(x, y, 24, 43, 15)) {
        return circle(x, y, 24, 43, 13) ? PALETTE.coral : PALETTE.navy;
      }
      if (x >= 30 && x <= 38 && y >= 6 && y <= 16 && Math.abs((x - 30) - (16 - y)) <= 2) return PALETTE.custard;
      if (y >= 10 && y <= 17 && x >= 15 && x <= 33) return y === 17 ? PALETTE.navy : PALETTE.leafMid;
      if (circle(x, y, 24, 22, 9)) {
        if ((x === 21 || x === 27) && y === 22) return PALETTE.navy;
        return circle(x, y, 24, 22, 7.5) ? PALETTE.light : PALETTE.navy;
      }
      return bg;
    },
    wizard(x, y) {
      // Gnome wizard: pointed navy hat with custard star, pale robe.
      const bg = circle(x, y, 24, 24, 20) ? PALETTE.light : PALETTE.leafSoft;
      if (y >= 33 && circle(x, y, 24, 43, 15)) {
        return circle(x, y, 24, 43, 13) ? PALETTE.leafMid : PALETTE.navy;
      }
      if (y >= 5 && y <= 18 && Math.abs(x - 24) <= (y - 4) * 0.75) {
        if (Math.abs(x - 24) <= 1 && Math.abs(y - 12) <= 1) return PALETTE.custard;
        return PALETTE.navy;
      }
      if (y === 19 && x >= 12 && x <= 36) return PALETTE.navy;
      if (circle(x, y, 24, 25, 8.5)) {
        if ((x === 21 || x === 27) && y === 25) return PALETTE.navy;
        return circle(x, y, 24, 25, 7) ? PALETTE.card : PALETTE.navy;
      }
      return bg;
    },
    companion(x, y) {
      // Pebble: friendly round stone companion in seafoam-light and navy.
      const bg = PALETTE.limb;
      if (circle(x, y, 24, 26, 13)) {
        if (!circle(x, y, 24, 26, 11)) return PALETTE.navy;
        if ((Math.abs(x - 20) <= 1 || Math.abs(x - 28) <= 1) && Math.abs(y - 24) <= 1) return PALETTE.navy;
        if (Math.abs(x - 24) <= 2 && y === 29) return PALETTE.coral;
        return PALETTE.light;
      }
      return bg;
    },
  }[kind] || (() => PALETTE.seafoam);

  const bytes = encodeBlockGrid(draw);
  PORTRAITS.set(kind, bytes);
  return bytes;
}

module.exports = { portraitJpeg, SIZE };
