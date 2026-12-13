// Dekódování vlastních formátů Petra: SPR (sprajty) a MAP (plochy).
// Podle zdrojáků Petra 2.50 (Compress.cpp, BufSprt.cpp, BufMap.h).

export interface RgbaImage {
  w: number;
  h: number;
  data: Uint8ClampedArray; // RGBA, řádky shora dolů
}

const SUBSTLEN = 22;

/** Dekomprese dat Petra (bitový proud s opakováním bajtu / předešlé linky). */
export function decompress(src: Uint8Array, srcOff: number, size: number, width: number): Uint8Array {
  const dst = new Uint8Array(size + 64);
  let d = 0;
  let s = srcOff;
  if (width > size || width <= 1) width = size;
  const back = -width;
  let stat = 0;
  const bit = (): number => {
    let b = stat & 1;
    stat >>>= 1;
    if (stat === 0) {
      stat = src[s] | (src[s + 1] << 8);
      s += 2;
      b = stat & 1;
      stat = (stat >>> 1) | 0x8000;
    }
    return b;
  };
  let left = size;
  while (left > 0) {
    if (!bit()) {
      dst[d++] = src[s++];
      left--;
    } else if (!bit()) {
      // opakování předešlého bajtu
      if (!bit()) {
        dst[d] = dst[d - 1];
        d++;
        left--;
      } else {
        let n = bit() | (bit() << 1) | (bit() << 2);
        if (n === 1) {
          dst[d] = dst[d - 2];
          d++;
          left--;
        } else {
          if (n === 0) n = SUBSTLEN;
          left -= n;
          const v = dst[d - 1];
          while (n-- > 0) dst[d++] = v;
        }
      }
    } else {
      // opakování předešlé linky
      if (!bit()) {
        dst[d] = dst[d + back];
        d++;
        left--;
      } else {
        let n = bit() | (bit() << 1) | (bit() << 2);
        if (n === 1) {
          dst[d] = dst[d + 1 + back];
          d++;
          left--;
        } else {
          if (n === 0) n = SUBSTLEN;
          left -= n;
          while (n-- > 0) {
            dst[d] = dst[d + back];
            d++;
          }
        }
      }
    }
  }
  return dst.subarray(0, size);
}

function readPalette(dv: DataView, off: number, n: number): number[][] {
  const pal: number[][] = [];
  for (let i = 0; i < n; i++) {
    // RGBQUAD = B, G, R, 0
    pal.push([dv.getUint8(off + i * 4 + 2), dv.getUint8(off + i * 4 + 1), dv.getUint8(off + i * 4)]);
  }
  return pal;
}

/** Převod 8bitového obrázku Petra (řádky zdola nahoru) na RGBA. Index 0 = průhledná, 1 = stín. */
export function indexedToRgba(px: Uint8Array, off: number, w: number, h: number, pal: number[][]): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = off + (h - 1 - y) * w;
    for (let x = 0; x < w; x++) {
      const c = px[row + x];
      const o = (y * w + x) * 4;
      if (c === 0) continue;
      if (c === 1) {
        data[o + 3] = 80;
        continue;
      }
      const p = pal[c] ?? [255, 0, 255];
      data[o] = p[0];
      data[o + 1] = p[1];
      data[o + 2] = p[2];
      data[o + 3] = 255;
    }
  }
  return { w, h, data };
}

export interface SpriteData {
  faze: number; // počet fází celkem
  smer: number; // počet směrů
  klid: number; // z toho klidových fází
  w: number;
  h: number;
  delay: number; // ms mezi fázemi
  level: number;
  kroku: number; // fází na jedno políčko
  frames: RgbaImage[]; // index = faze + smer * faze
}

export function decodeSpr(buf: ArrayBuffer): SpriteData {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const ident = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  if (ident !== 'PSPR') throw new Error('Soubor není sprajt Petra');
  const faze = dv.getInt32(4, true);
  const smer = dv.getInt32(8, true);
  const klid = dv.getInt32(12, true);
  const w = dv.getUint16(16, true);
  const h = dv.getUint16(18, true);
  const delay = dv.getInt32(20, true);
  const level = dv.getInt32(24, true);
  const kroku = dv.getFloat64(28, true);
  const pals = dv.getInt16(36, true);
  const format = dv.getInt16(38, true);
  const pal = readPalette(dv, 40, pals);
  let off = 40 + pals * 4;
  const total = faze * smer * w * h;
  let px: Uint8Array;
  if (format === 1) {
    px = decompress(u8, off + 4, total, w);
    off = 0;
  } else {
    px = u8;
  }
  const frames: RgbaImage[] = [];
  for (let i = 0; i < faze * smer; i++) frames.push(indexedToRgba(px, off + i * w * h, w, h, pal));
  return { faze, smer, klid, w, h, delay, level, kroku, frames };
}

export interface MapIconDef {
  name: string;
  img: RgbaImage;
}

export interface MapData {
  w: number;
  h: number;
  icons: MapIconDef[];
  cells: { icon: number; param: number }[]; // řádky zdola nahoru (y = 0 je dole)
}

export function decodeMap(buf: ArrayBuffer): MapData {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const ident = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  if (ident !== 'PMAP') throw new Error('Soubor není plocha Petra');
  const verze = dv.getInt8(4);
  const jazyku = dv.getInt8(5);
  const w = dv.getInt32(8, true);
  const h = dv.getInt32(12, true);
  const colors = dv.getInt32(16, true);
  const pal = readPalette(dv, 20, colors);
  let off = 20 + colors * 4;
  const n = dv.getInt32(off, true);
  off += 4;
  const icons: MapIconDef[] = [];
  const cp1250 = new TextDecoder('windows-1250');
  for (let i = 0; i < n; i++) {
    let name = '';
    if (verze === 0) {
      const len = dv.getInt32(off, true);
      off += 4;
      name = String.fromCharCode(...new Uint16Array(buf.slice(off, off + len * 2)));
      off += len * 2;
    } else {
      for (let j = 0; j < jazyku; j++) {
        const lang = dv.getInt32(off, true);
        const cp = dv.getInt32(off + 4, true);
        const len = dv.getInt32(off + 8, true);
        off += 12;
        let t: string;
        if (cp === 0) {
          t = String.fromCharCode(...new Uint16Array(buf.slice(off, off + len * 2)));
          off += len * 2;
        } else {
          t = cp1250.decode(u8.subarray(off, off + len));
          off += len;
        }
        if (lang === 5 || (!name && (lang === 0 || lang === 9))) name = t;
      }
    }
    icons.push({ name, img: indexedToRgba(u8, off, 32, 32, pal) });
    off += 1024;
  }
  const cells: { icon: number; param: number }[] = [];
  for (let i = 0; i < w * h; i++) {
    cells.push({ icon: dv.getInt32(off, true), param: dv.getUint32(off + 4, true) });
    off += 8;
  }
  return { w, h, icons, cells };
}

/** Délka sprajtu SPR v souboru od daného místa (0 = neplatný sprajt), podle CSprite::LoadFile. */
export function sprLength(u8: Uint8Array, off: number): number {
  if (off + 40 > u8.length) return 0;
  const dv = new DataView(u8.buffer, u8.byteOffset + off);
  if (String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]) !== 'PSPR') return 0;
  const faze = dv.getInt32(4, true), smer = dv.getInt32(8, true), klid = dv.getInt32(12, true);
  const w = dv.getUint16(16, true), h = dv.getUint16(18, true);
  const pals = dv.getInt16(36, true), format = dv.getInt16(38, true);
  if (faze < 1 || smer < 1 || klid < 1 || klid > faze || w < 1 || h < 1 || pals < 10 || pals > 256 || format > 1 || format < 0) return 0;
  let len = 40 + pals * 4;
  if (format === 1) {
    if (off + len + 4 > u8.length) return 0;
    len += 4 + dv.getInt32(len, true);
  } else len += faze * smer * w * h;
  return off + len <= u8.length ? len : 0;
}

/** Převod barvy na index palety Petra (0 = průhledná, 1 = stín, jinak nejbližší barva). */
export function paletteIndexer(pal: number[][]): (r: number, g: number, b: number, a: number) => number {
  const cache = new Map<number, number>();
  return (r, g, b, a) => {
    if (a < 40) return 0;
    if (a < 200) return 1;
    const k = (r << 16) | (g << 8) | b;
    let best = cache.get(k);
    if (best !== undefined) return best;
    let bd = Infinity;
    best = 2;
    for (let i = 2; i < pal.length; i++) {
      const p = pal[i];
      const d = (p[0] - r) ** 2 * 3 + (p[1] - g) ** 2 * 4 + (p[2] - b) ** 2 * 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    cache.set(k, best);
    return best;
  };
}

/** Zápis sprajtu do formátu SPR (nekomprimovaná data, formát 0 – Petr ho načte stejně). */
export function encodeSpr(s: SpriteData, pal: number[][]): Uint8Array {
  const n = s.faze * s.smer;
  const pals = pal.length;
  const head = 40 + pals * 4;
  const out = new Uint8Array(head + n * s.w * s.h);
  const dv = new DataView(out.buffer);
  out.set([0x50, 0x53, 0x50, 0x52]); // PSPR
  dv.setInt32(4, s.faze, true);
  dv.setInt32(8, s.smer, true);
  dv.setInt32(12, s.klid, true);
  dv.setUint16(16, s.w, true);
  dv.setUint16(18, s.h, true);
  dv.setInt32(20, s.delay, true);
  dv.setInt32(24, s.level, true);
  dv.setFloat64(28, s.kroku, true);
  dv.setInt16(36, pals, true);
  dv.setInt16(38, 0, true);
  for (let i = 0; i < pals; i++) {
    out[40 + i * 4] = pal[i][2];
    out[41 + i * 4] = pal[i][1];
    out[42 + i * 4] = pal[i][0];
  }
  const idx = paletteIndexer(pal);
  for (let f = 0; f < n; f++) {
    const img = s.frames[f];
    const base = head + f * s.w * s.h;
    for (let y = 0; y < s.h; y++)
      for (let x = 0; x < s.w; x++) {
        const o = (y * img.w + x) * 4;
        const d = img && x < img.w && y < img.h ? img.data : null;
        out[base + (s.h - 1 - y) * s.w + x] = d ? idx(d[o], d[o + 1], d[o + 2], d[o + 3]) : 0;
      }
  }
  return out;
}
