// Ikony ICO v souborech programu (FILE_ICON) podle CIcon::LoadFile / SaveFile v Petrovi.
import { paletteIndexer, type RgbaImage } from './peter';

/** Načtení ikony od daného místa souboru: vybere 32×32 (jinak 16×16 zvětšenou), vrací obrázek a délku. */
export function decodeIcoAt(u8: Uint8Array, off: number): { img: RgbaImage; len: number } | null {
  if (off + 6 > u8.length) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset);
  const count = dv.getUint16(off + 4, true);
  if (dv.getUint16(off, true) !== 0 || dv.getUint16(off + 2, true) !== 1 || count <= 0 || count > 255) return null;
  if (off + 6 + count * 16 > u8.length) return null;
  let pick = -1, width = 0, end = 6 + count * 16;
  for (const want of [32, 16]) {
    for (let i = 0; i < count; i++) {
      const e = off + 6 + i * 16;
      const w = u8[e], h = u8[e + 1], colors = u8[e + 2];
      const size = dv.getUint32(e + 8, true), o = dv.getUint32(e + 12, true);
      end = Math.max(end, o + size);
      if (pick >= 0 && width !== want) continue;
      if (w === want && h === want && (colors === 0 || (colors === 16 && pick < 0))) {
        pick = off + o;
        width = want;
      }
    }
    if (pick >= 0) break;
  }
  if (pick < 0 || pick + 40 > u8.length) return null;
  const bits = dv.getUint16(pick + 14, true);
  const hsize = dv.getUint32(pick, true);
  const ncol = bits <= 8 ? dv.getUint32(pick + 32, true) || 1 << bits : 0;
  const palOff = pick + hsize;
  const pix = palOff + ncol * 4;
  const w = width;
  const row = (((w * bits + 31) >> 5) << 2);
  const mrow = (((w + 31) >> 5) << 2);
  const mask = pix + row * w;
  if (mask + mrow * w > u8.length) return null;
  const small = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++) {
    const r = pix + (w - 1 - y) * row;
    const m = mask + (w - 1 - y) * mrow;
    for (let x = 0; x < w; x++) {
      let R = 0, G = 0, B = 0, A = 255;
      if (bits <= 8) {
        const bit = x * bits;
        const v = (u8[r + (bit >> 3)] >> (8 - bits - (bit & 7))) & ((1 << bits) - 1);
        const p = palOff + v * 4;
        B = u8[p];
        G = u8[p + 1];
        R = u8[p + 2];
      } else {
        const p = r + x * (bits >> 3);
        B = u8[p];
        G = u8[p + 1];
        R = u8[p + 2];
        if (bits === 32) A = u8[p + 3];
      }
      if ((u8[m + (x >> 3)] >> (7 - (x & 7))) & 1) A = 0;
      const o = (y * w + x) * 4;
      small[o] = R;
      small[o + 1] = G;
      small[o + 2] = B;
      small[o + 3] = A;
    }
  }
  if (w === 32) return { img: { w: 32, h: 32, data: small }, len: end };
  const data = new Uint8ClampedArray(32 * 32 * 4);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const s = ((y >> 1) * 16 + (x >> 1)) * 4, d = (y * 32 + x) * 4;
      for (let k = 0; k < 4; k++) data[d + k] = small[s + k];
    }
  return { img: { w: 32, h: 32, data }, len: end };
}

/** Zápis ikony 32×32 jako ICO s 256 barvami Petra a maskou průhlednosti. */
export function encodeIco(img: RgbaImage, pal: number[][]): Uint8Array {
  const S = 32 * 32;
  const size = 6 + 16 + 40 + 256 * 4 + S + S / 8;
  const b = new Uint8Array(size);
  const dv = new DataView(b.buffer);
  dv.setUint16(2, 1, true);
  dv.setUint16(4, 1, true);
  b[6] = 32;
  b[7] = 32;
  dv.setUint32(6 + 8, size - 22, true);
  dv.setUint32(6 + 12, 22, true);
  const h = 22;
  dv.setUint32(h, 40, true);
  dv.setInt32(h + 4, 32, true);
  dv.setInt32(h + 8, 64, true);
  dv.setUint16(h + 12, 1, true);
  dv.setUint16(h + 14, 8, true);
  dv.setUint32(h + 20, S, true);
  for (let i = 1; i < 256 && i < pal.length; i++) {
    b[h + 40 + i * 4] = pal[i][2];
    b[h + 41 + i * 4] = pal[i][1];
    b[h + 42 + i * 4] = pal[i][0];
  }
  const idx = paletteIndexer(pal);
  const px = h + 40 + 1024;
  const mk = px + S;
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const o = (y * img.w + x) * 4;
      const d = img.data;
      const i = x < img.w && y < img.h ? idx(d[o], d[o + 1], d[o + 2], d[o + 3]) : 0;
      const row = 31 - y;
      b[px + row * 32 + x] = i;
      if (i === 0) b[mk + row * 4 + (x >> 3)] |= 0x80 >> (x & 7);
    }
  return b;
}
