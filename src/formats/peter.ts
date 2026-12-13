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
