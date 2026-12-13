// Obsluha prvků 3D grafiky (DIRECT3D_*), paměťových bloků (MEMORY_*), konfigurace (INI_*)
// a síťových her (GAME_*, jen náhrada bez sítě). Převod ExecCom/ExecNum/ExecLog/ExecTxt.cpp.
import {
  CMP_ALWAYS, D3D, MAXDW, MS_FRAME, MS_OBJECT, MS_PARENT, RENDNORM, RENDPIC, RENDTRANS, STAGES, T_LIGHT, T_PICTURE,
  L_POINT, L_SPOT, L_DIRECTIONAL, type Frame as F3, type Tex,
} from './d3d';
import { D3DRenderer } from './d3dgl';
import { PI2 } from './d3dmath';
import { decodeCp1250, encodeCp1250, normPath, vfs } from './vfs';
import type { Interp } from './interp';
import type { PNode } from '../model';
import palette from '../data/peter-palette.json';

type Frame = Map<string, any>;
type Cmd = (this: Interp, n: PNode, f: Frame) => Promise<void> | void;
type Exp = (this: Interp, n: PNode, f: Frame) => Promise<any> | any;

export interface D3DHelpers {
  cmd(keys: string | string[], h: Cmd): void;
  exp(keys: string | string[], h: Exp): void;
  part(keys: string[]): void;
  pic(c: HTMLCanvasElement): { key: string; canvas: HTMLCanvasElement };
  picParam(this: Interp, n: PNode, sub: string | null, f: Frame): Promise<HTMLCanvasElement | null>;
  fileState(it: Interp): { cwd: string; read: string; readOff: number; write: string; writeOff: number };
  readData(this: Interp): Promise<Uint8Array | null>;
  writeBytes(this: Interp, bytes: ArrayLike<number>): void;
  hooks: { render: ((it: Interp) => boolean) | null; stop: ((it: Interp) => void) | null };
}

const ICON = 32;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const nextFrame = () => new Promise<void>((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)));

/** Stav 3D grafiky jednoho běžícího programu. */
interface State {
  d: D3D;
  r: D3DRenderer | null;
  on: boolean; // okno 3D je zapnuté (D3D)
  lastTime: number;
  validTime: number;
  avgTime: number;
  avgFreqI: number;
  avgRound: number;
  elapsed: number;
}
const ST = new WeakMap<Interp, State>();

function st(it: Interp): State {
  let s = ST.get(it);
  if (!s) {
    const d = new D3D();
    s = { d, r: null, on: false, lastTime: performance.now() / 1000, validTime: 4, avgTime: 0, avgFreqI: 0, avgRound: 0, elapsed: 0 };
    d.onTexFree = (t) => s!.r?.freeTex(t);
    ST.set(it, s);
  }
  return s;
}

/** Úhel normalizovaný do 0 až 2π (FAngle). */
function angle(v: number): number {
  if (!isFinite(v)) return 0;
  if (v >= PI2 || v < 0) {
    v %= PI2;
    if (v < 0) v += PI2;
    if (v >= PI2) v = 0;
  }
  return v;
}
const dw = (v: number) => (isFinite(v) ? Math.round(v) >>> 0 : 0);
const ri = (v: number) => (isFinite(v) ? Math.round(v) : 0);

// ------------------------------------------------------------------ okno 3D

/** Přepočet okna 3D (RecalcD3D) a velikosti plátna; vrací true, je-li okno zapnuté. */
function layout(it: Interp, s: State): boolean {
  const d = s.d;
  const stage = it.stage;
  const cw = stage.clientW, ch = stage.clientH;
  const W2 = stage.W, H2 = stage.H;
  const left = Math.round((cw - W2) / 2), top = Math.round((ch - H2) / 2);
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const L = clamp(d.viewX0 + left, 0, cw);
  const TB = clamp(d.viewY0 + (ch - top - H2), 0, ch);
  let w = Math.max(0, d.viewW0);
  if (L + w > cw) w = cw - L;
  let h = Math.max(0, d.viewH0);
  if (TB + h > ch) h = ch - TB;
  const T = ch - TB - h;
  const on = w > 0 && h > 0;
  if (!on) {
    if (s.r) s.r.canvas.style.display = 'none';
    d.width = d.height = 0;
    return false;
  }
  if (!s.r) {
    s.r = new D3DRenderer();
    stage.attach3D(s.r.canvas);
  }
  const c = s.r.canvas;
  c.style.display = '';
  c.style.left = L + 'px';
  c.style.top = T + 'px';
  c.style.width = w + 'px';
  c.style.height = h + 'px';
  const k = Math.max(1, Math.min(3, Math.round(stage.fitScale * (window.devicePixelRatio || 1))));
  s.r.setSize(w, h, k);
  d.width = w;
  d.height = h;
  return true;
}

/** Vyrenderování scény (D3Render); disp = zobrazení a měření času. */
function render(it: Interp, disp: boolean): boolean {
  const s = ST.get(it);
  if (!s || !s.on) return false;
  if (!layout(it, s)) return false;
  s.r!.render(s.d);
  if (disp) {
    const now = performance.now() / 1000;
    let elapsed = now - s.lastTime;
    s.lastTime = now;
    if (elapsed < 0) elapsed = 0;
    s.elapsed = Math.min(elapsed, 0.25);
    if (elapsed > 1.25) elapsed = 1.25;
    if (s.avgTime !== 0) {
      if (s.validTime > 0) {
        s.validTime--;
        elapsed = (s.avgTime + elapsed) / 2;
      } else {
        const dif = elapsed < s.avgTime ? elapsed / s.avgTime : s.avgTime / elapsed;
        let freq = s.avgFreqI;
        switch (Math.round(dif * 8)) {
          case 0: freq = Math.trunc(freq / 16); break;
          case 1: freq = Math.trunc(freq / 4); break;
          case 2: break;
          case 3: freq *= 2; break;
          case 4: freq *= 4; break;
          case 5: freq *= 8; break;
          case 6: freq *= 16; break;
          case 7: freq *= 32; break;
          case 8: freq *= 64; break;
        }
        if (freq === 0) freq++;
        elapsed = (s.avgTime * (freq - 1) + elapsed) / freq;
      }
    }
    s.avgTime = elapsed;
    const avgFreq = elapsed === 0 ? 0 : 1 / elapsed;
    s.avgFreqI = Math.round(avgFreq + s.avgRound);
    s.avgRound = s.avgFreqI > avgFreq ? 0.4 : -0.4;
  }
  return true;
}

// ------------------------------------------------------------------ obrázky ze souborů

const BG = palette[0] as number[], SH = palette[1] as number[];

/** Délka obrázku BMP nebo JPEG v datech od offsetu (0 = neznámý formát). */
function imageLen(d: Uint8Array, off: number): number {
  if (d[off] === 0x42 && d[off + 1] === 0x4d) {
    const size = d[off + 2] | (d[off + 3] << 8) | (d[off + 4] << 16) | (d[off + 5] << 24);
    return size > 30 ? Math.min(size, d.length - off) : 0;
  }
  if (d[off] === 0xff && d[off + 1] === 0xd8) {
    let p = off + 2;
    while (p + 4 <= d.length) {
      if (d[p] !== 0xff) {
        p++;
        continue;
      }
      const m = d[p + 1];
      if (m === 0xd9) return p + 2 - off;
      if (m === 0xff || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        p += m === 0xff ? 1 : 2;
        continue;
      }
      const len = (d[p + 2] << 8) | d[p + 3];
      p += 2 + len;
      if (m === 0xda) {
        // entropicky kódovaná data až po další značku
        while (p + 1 < d.length && !(d[p] === 0xff && d[p + 1] !== 0 && !(d[p + 1] >= 0xd0 && d[p + 1] <= 0xd7))) p++;
      }
    }
    return d.length - off;
  }
  return 0;
}

/** Dekódování obrázku (BMP, JPEG). tex = textura ve skutečných barvách (jinak pozadí a stín jako Petr). */
async function decodeImage(bytes: Uint8Array, tex: boolean): Promise<HTMLCanvasElement | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(bmp, 0, 0);
    bmp.close?.();
    if (tex) {
      (c as any).__trueTex = true;
      return c;
    }
    const im = x.getImageData(0, 0, c.width, c.height);
    const p = im.data;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i] === BG[0] && p[i + 1] === BG[1] && p[i + 2] === BG[2]) p[i] = p[i + 1] = p[i + 2] = p[i + 3] = 0;
      else if (p[i] === SH[0] && p[i + 1] === SH[1] && p[i + 2] === SH[2]) {
        p[i] = p[i + 1] = p[i + 2] = 0;
        p[i + 3] = 80;
      }
    }
    x.putImageData(im, 0, 0);
    return c;
  } catch {
    return null;
  }
}

/** Obrázek ze čteného souboru od aktuálního offsetu (CPicture::LoadFile). */
async function loadPicFile(this: Interp, H: D3DHelpers, tex: boolean): Promise<HTMLCanvasElement | null> {
  const data = await H.readData.call(this);
  const fs = H.fileState(this);
  if (!data) return null;
  const off = fs.readOff;
  const len = imageLen(data, off);
  if (!len) {
    this.fileError = true;
    return null;
  }
  const c = await decodeImage(data.subarray(off, off + len), tex);
  if (!c) {
    this.fileError = true;
    return null;
  }
  fs.readOff = off + len;
  return c;
}

/** Zápis obrázku do souboru jako BMP 24 bitů (pozadí a stín v barvách Petra). */
function bmpBytes(c: HTMLCanvasElement): Uint8Array {
  const w = c.width, h = c.height;
  const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const row = (w * 3 + 3) & ~3;
  const size = 54 + row * h;
  const b = new Uint8Array(size);
  const dv = new DataView(b.buffer);
  b[0] = 0x42;
  b[1] = 0x4d;
  dv.setUint32(2, size, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, w, true);
  dv.setInt32(22, h, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, row * h, true);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = ((h - 1 - y) * w + x) * 4;
      const o = 54 + y * row + x * 3;
      let r = px[s], g = px[s + 1], bl = px[s + 2];
      const a = px[s + 3];
      if (a === 0) [r, g, bl] = BG;
      else if (a < 255 && r === 0 && g === 0 && bl === 0) [r, g, bl] = SH;
      b[o] = bl;
      b[o + 1] = g;
      b[o + 2] = r;
    }
  return b;
}

// ------------------------------------------------------------------ paměťové bloky

/** Paměť pro bloky MEMORY_* (adresy jsou čísla jako ukazatele v Petrovi). */
class Heap {
  buf = new Uint8Array(1 << 16);
  dv = new DataView(this.buf.buffer);
  top = 16;
  sizes = new Map<number, number>();
  free: [number, number][] = [];
  read = 0;
  write = 0;
  textNLen = 10;

  private ensure(end: number) {
    if (end <= this.buf.length) return;
    let n = this.buf.length;
    while (n < end) n *= 2;
    if (n > 1 << 30) throw new Error('Nedostatek paměti pro paměťové bloky');
    const nb = new Uint8Array(n);
    nb.set(this.buf);
    this.buf = nb;
    this.dv = new DataView(nb.buffer);
  }
  alloc(size: number): number {
    size = Math.max(0, Math.round(size));
    const need = Math.max(8, (size + 7) & ~7);
    const fi = this.free.findIndex(([, s]) => s >= need);
    let a: number;
    if (fi >= 0) {
      a = this.free[fi][0];
      this.free.splice(fi, 1);
    } else {
      a = this.top;
      this.top += need;
      this.ensure(this.top);
    }
    this.buf.fill(0, a, a + need);
    this.sizes.set(a, need);
    return a;
  }
  release(a: number) {
    const s = this.sizes.get(a);
    if (s === undefined) return;
    this.sizes.delete(a);
    this.free.push([a, s]);
  }
  resize(a: number, size: number): number {
    const old = this.sizes.get(a);
    if (old === undefined) return this.alloc(size);
    if (size <= 0) {
      this.release(a);
      return 0;
    }
    const na = this.alloc(size);
    this.buf.copyWithin(na, a, a + Math.min(old, size));
    this.release(a);
    return na;
  }
  ok(a: number, n: number) {
    if (a <= 0) return false;
    this.ensure(a + n);
    return true;
  }
  get(a: number, n: number, f: (dv: DataView, a: number) => number): number {
    return this.ok(a, n) ? f(this.dv, a) : 0;
  }
  set(a: number, n: number, f: (dv: DataView, a: number) => void) {
    if (this.ok(a, n)) f(this.dv, a);
  }
  floats(a: number, n: number): Float32Array {
    const r = new Float32Array(n);
    if (a > 0 && this.ok(a, n * 4)) for (let i = 0; i < n; i++) r[i] = this.dv.getFloat32(a + i * 4, true);
    return r;
  }
  ints(a: number, n: number): Int32Array {
    const r = new Int32Array(n);
    if (a > 0 && this.ok(a, n * 4)) for (let i = 0; i < n; i++) r[i] = this.dv.getInt32(a + i * 4, true);
    return r;
  }
  putFloats(src: ArrayLike<number>): number {
    const a = this.alloc(src.length * 4);
    for (let i = 0; i < src.length; i++) this.dv.setFloat32(a + i * 4, src[i], true);
    return a;
  }
  putInts(src: ArrayLike<number>): number {
    const a = this.alloc(src.length * 4);
    for (let i = 0; i < src.length; i++) this.dv.setInt32(a + i * 4, src[i], true);
    return a;
  }
  cstr(a: number): [string, number] {
    if (a <= 0) return ['', 0];
    let e = a;
    while (e < this.buf.length && this.buf[e] !== 0) e++;
    return [decodeCp1250(this.buf.subarray(a, e)), e - a];
  }
}
const HEAPS = new WeakMap<Interp, Heap>();
function heap(it: Interp): Heap {
  let h = HEAPS.get(it);
  if (!h) HEAPS.set(it, (h = new Heap()));
  return h;
}

// ------------------------------------------------------------------ konfigurační soubory INI

interface IniState {
  file: string;
  section: string;
  key: string;
}
const INIS = new WeakMap<Interp, IniState>();

function iniOf(it: Interp, H: D3DHelpers): IniState {
  let s = INIS.get(it);
  if (!s) {
    const cwd = H.fileState(it).cwd;
    const name = (it.env.prog.name || 'program') + '.ini';
    s = { file: cwd ? cwd.replace(/\\?$/, '\\') + name : name, section: 'Main', key: 'Config' };
    INIS.set(it, s);
  }
  return s;
}

function iniLines(it: Interp, H: D3DHelpers, s: IniState): { path: string; lines: string[] } {
  const path = normPath(s.file, H.fileState(it).cwd);
  const fl = vfs.get(path);
  const txt = fl && !fl.dir ? decodeCp1250(fl.data) : '';
  return { path, lines: txt ? txt.split(/\r\n|\n|\r/) : [] };
}

function iniGet(it: Interp, H: D3DHelpers, dflt: string): string {
  const s = iniOf(it, H);
  const { lines } = iniLines(it, H, s);
  dflt = dflt.trim();
  const sec = s.section.trim().toLowerCase();
  const key = s.key.trim().toLowerCase();
  let inSec = false;
  const keys: string[] = [];
  const secs: string[] = [];
  for (const l of lines) {
    const t = l.trim();
    const m = t.match(/^\[(.*)\]$/);
    if (m) {
      secs.push(m[1].trim());
      inSec = m[1].trim().toLowerCase() === sec;
      continue;
    }
    if (!inSec) continue;
    const eq = t.indexOf('=');
    if (eq < 0) continue;
    const k = t.slice(0, eq).trim();
    if (!s.section) continue;
    if (!s.key) {
      keys.push(k);
      continue;
    }
    if (k.toLowerCase() === key) {
      let v = t.slice(eq + 1).trim();
      if (v.length >= 2 && ((v[0] === '"' && v.endsWith('"')) || (v[0] === "'" && v.endsWith("'")))) v = v.slice(1, -1);
      return v;
    }
  }
  if (!s.section) return secs.map((x) => x + '\r\n').join('');
  if (!s.key) return keys.map((x) => x + '\r\n').join('');
  return dflt;
}

function iniSet(it: Interp, H: D3DHelpers, value: string | null) {
  const s = iniOf(it, H);
  if (!s.section) return;
  const { path, lines } = iniLines(it, H, s);
  const sec = s.section.trim().toLowerCase();
  const key = s.key.trim().toLowerCase();
  let start = -1, end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].trim().match(/^\[(.*)\]$/);
    if (!m) continue;
    if (start >= 0) {
      end = i;
      break;
    }
    if (m[1].trim().toLowerCase() === sec) start = i;
  }
  if (start < 0) {
    if (value === null || !s.key) return;
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.push(`[${s.section}]`, `${s.key}=${value}`);
  } else if (!s.key) {
    if (value === null) lines.splice(start, end - start);
  } else {
    let found = -1;
    for (let i = start + 1; i < end; i++) {
      const t = lines[i].trim();
      const eq = t.indexOf('=');
      if (eq > 0 && t.slice(0, eq).trim().toLowerCase() === key) {
        found = i;
        break;
      }
    }
    if (found >= 0) {
      if (value === null) lines.splice(found, 1);
      else lines[found] = `${s.key}=${value}`;
    } else if (value !== null) {
      let at = end;
      while (at > start + 1 && lines[at - 1].trim() === '') at--;
      lines.splice(at, 0, `${s.key}=${value}`);
    }
  }
  const out = lines.join('\r\n') + '\r\n';
  const fl = vfs.get(path);
  const data = encodeCp1250(out);
  if (fl && !fl.dir) {
    fl.data = data;
    vfs.touch(path);
  } else vfs.put(path, s.file, data);
}

// ------------------------------------------------------------------ registrace prvků

export function registerD3D(H: D3DHelpers) {
  const { cmd, exp, part } = H;
  registerMixer(H);
  H.hooks.render = (it) => render(it, true);
  H.hooks.stop = (it) => {
    const s = ST.get(it);
    if (s?.r) s.r.destroy();
    ST.delete(it);
    HEAPS.delete(it);
  };

  const D = (it: Interp) => st(it).d;
  const cur = (it: Interp): F3 | null => D(it).cur();
  /** Nastavení vlastnosti aktivního objektu (hodnota se čte vždy, i když objekt není). */
  const setNum = (key: string, h: (it: Interp, d: D3D, v: number) => void) =>
    cmd(key, async function (n, f) {
      h(this, D(this), await this.argNum(n, f));
    });
  const setBool = (key: string, h: (it: Interp, d: D3D, v: boolean) => void) =>
    cmd(key, async function (n, f) {
      const a = this.arg(n);
      h(this, D(this), a ? await this.bool(a, f) : false);
    });
  const getter = (key: string, h: (it: Interp, d: D3D) => any) =>
    exp(key, function () {
      return h(this, D(this));
    });

  part(['DIRECT3D_GROUP', 'DIRECT3D_SETTING_GROUP', 'DIRECT3D_OBJECTS_GROUP', 'DIRECT3D_TRANS_GROUP', 'DIRECT3D_MAT_GROUP', 'DIRECT3D_LIGHT_GROUP',
    'DIRECT3D_SCENE_GROUP', 'DIRECT3D_NEW_GROUP', 'DIRECT3D_TEXT_GROUP', 'DIRECT3D_VIEW_X', 'DIRECT3D_VIEW_Y', 'DIRECT3D_VIEW_W', 'DIRECT3D_VIEW_H',
    'DIRECT3D_TEXTMAP_TYPE', 'DIRECT3D_TEXTMAP_OX', 'DIRECT3D_TEXTMAP_OY', 'DIRECT3D_TEXTMAP_OZ', 'DIRECT3D_TEXTMAP_RX', 'DIRECT3D_TEXTMAP_RY',
    'DIRECT3D_TEXTMAP_RZ', 'DIRECT3D_TEXTMAP_METHOD', 'DIRECT3D_TEXTMAP_OU', 'DIRECT3D_TEXTMAP_OV', 'DIRECT3D_TEXTMAP_SU', 'DIRECT3D_TEXTMAP_SV',
    'DIRECT3D_PICK_X', 'DIRECT3D_PICK_Y', 'DIRECT3D_LEVEL_X', 'DIRECT3D_LEVEL_Y']);

  // ---------------------------------------------------------- okno, ovladač, videomód
  cmd('DIRECT3D_VIEW', async function (n, f) {
    const s = st(this);
    const d = s.d;
    d.viewX0 = Math.round((await this.pnum(n, 'DIRECT3D_VIEW_X', f)) * ICON);
    d.viewY0 = Math.round((await this.pnum(n, 'DIRECT3D_VIEW_Y', f)) * ICON);
    d.viewW0 = Math.round((await this.pnum(n, 'DIRECT3D_VIEW_W', f)) * ICON);
    d.viewH0 = Math.round((await this.pnum(n, 'DIRECT3D_VIEW_H', f)) * ICON);
    s.on = layout(this, s);
    if (s.on) {
      s.lastTime = performance.now() / 1000;
      s.validTime = 4;
    }
  });
  getter('DIRECT3D_MODE_LIST', () => '');
  cmd('DIRECT3D_MODE_LIST', async function (n, f) {
    const a = this.arg(n);
    if (a) await this.text(a, f);
  });
  // skutečný ovladač a rozhraní jsou známé až po zapnutí okna 3D (jako D3DDevAkt / D3DIntAkt)
  getter('DIRECT3D_DRIVER', (it, d) => (st(it).on ? d.driverUser || 2 : 0));
  setNum('DIRECT3D_DRIVER', (_it, d, v) => {
    v = ri(v);
    d.driverUser = v >= 0 && v < 7 ? v : 0;
  });
  getter('DIRECT3D_INTERFACE', (it) => (st(it).on ? 8 : 0));
  setNum('DIRECT3D_INTERFACE', (_it, d, v) => {
    v = ri(v);
    d.interfaceUser = v >= 0 && v < 9 ? v : 0;
  });

  // ---------------------------------------------------------- globální přepínače
  const glob: [string, keyof D3D][] = [
    ['DIRECT3D_WIREFRAME', 'wireGlobal'], ['DIRECT3D_LIGHTON', 'lightGlobal'], ['DIRECT3D_SHADES', 'shadesGlobal'],
    ['DIRECT3D_MINFILTER', 'minGlobal'], ['DIRECT3D_MAGFILTER', 'magGlobal'], ['DIRECT3D_MIPFILTER', 'mipGlobal'],
    ['DIRECT3D_UPPER', 'upper'], ['DIRECT3D_LOWER', 'lower'],
  ];
  for (const [k, p] of glob) {
    getter(k, (_it, d) => d[p]);
    setBool(k, (_it, d, v) => ((d as any)[p] = v));
  }
  // přepínače objektu
  const objFlag: [string, string, keyof D3D, boolean][] = [
    ['DIRECT3D_OWIREFRAME', 'wire', 'wireGlobal', false], ['DIRECT3D_OLIGHTON', 'lighton', 'lightGlobal', false], ['DIRECT3D_OSHADES', 'shades', 'shadesGlobal', false],
    ['DIRECT3D_OMINFILTER', 'min', 'minGlobal', true], ['DIRECT3D_OMAGFILTER', 'mag', 'magGlobal', true], ['DIRECT3D_OMIPFILTER', 'mip', 'mipGlobal', true],
  ];
  for (const [k, p, g, staged] of objFlag) {
    getter(k, (it, d) => {
      const o = cur(it);
      if (!o) return d[g];
      return staged ? (o as any)[p][d.aktStage] : (o as any)[p];
    });
    setBool(k, (it, d, v) => {
      const o = cur(it);
      if (!o) return;
      if (staged) (o as any)[p][d.aktStage] = v;
      else (o as any)[p] = v;
    });
  }
  getter('DIRECT3D_OCULLING', (it) => cur(it)?.culling ?? 1);
  setNum('DIRECT3D_OCULLING', (it, _d, v) => {
    v = ri(v);
    if (v < 0 || v > 2) v = 0;
    const o = cur(it);
    if (o) o.culling = v;
  });

  // ---------------------------------------------------------- vytváření objektů
  const create = (key: string, h: (this: Interp, d: D3D, n: PNode, f: Frame) => Promise<number> | number) =>
    exp(key, async function (n, f) {
      const d = D(this);
      const id = await h.call(this, d, n, f);
      d.id = id;
      return id;
    });
  create('DIRECT3D_WALL', (d) => d.wall());
  create('DIRECT3D_CUBE', (d) => d.cube());
  create('DIRECT3D_SPHERE', (d) => d.sphere());
  create('DIRECT3D_HEMISPHERE', (d) => d.hemisphere());
  create('DIRECT3D_CYLINDER', (d) => d.cylinder());
  create('DIRECT3D_CONE', (d) => d.cone());
  create('DIRECT3D_CIRCLE', (d) => d.circle());
  create('DIRECT3D_TRIANGLE', (d) => d.triangle());
  create('DIRECT3D_LIGHT', (d) => d.light());
  create('DIRECT3D_EMPTY', (d) => d.empty());
  create('DIRECT3D_TORUS', async function (d, n, f) {
    return d.torus(await this.argNum(n, f));
  });
  create('DIRECT3D_CONE2', async function (d, n, f) {
    return d.cone2(await this.argNum(n, f));
  });
  create('DIRECT3D_ROTARY', async function (d, n, f) {
    const a = this.arg(n);
    return d.rotary(a ? await this.text(a, f) : '');
  });
  create('DIRECT3D_CLONE', async function (d, n, f) {
    const id = d.copy(ri(await this.argNum(n, f)));
    if (d.F(id).isTerrain) d.terenID = id;
    return id;
  });
  create('DIRECT3D_2DOBJECT', async function (d, n, f) {
    return d.picture2D(await H.picParam.call(this, n, null, f), 3);
  });
  create('DIRECT3D_2DSTATIC', async function (d, n, f) {
    return d.static2D(await H.picParam.call(this, n, null, f));
  });
  create('DIRECT3D_PICTURE', async function (d, n, f) {
    return d.picture2D(await H.picParam.call(this, n, null, f), T_PICTURE);
  });
  create('DIRECT3D_LENSFLARE', async function (d, n, f) {
    return d.picture2D(await H.picParam.call(this, n, null, f), 7);
  });
  create('DIRECT3D_TERRAIN', async function (d, n, f) {
    return d.terrainPic(await H.picParam.call(this, n, null, f));
  });
  create('DIRECT3D_TERRAIN_MAP', async function (d, n, f) {
    const a = this.arg(n);
    const m = a ? await this.ev(a, f) : null;
    if (!m || !m.cells) return d.empty();
    const icons = (m.cells as { canvas: HTMLCanvasElement }[]).map((c) => (c ?? this.env.emptyIcon).canvas);
    return d.terrainMap(m.w, m.h, icons, m.params);
  });
  const picLoader = (it: Interp) => async (name: string): Promise<HTMLCanvasElement | null> => {
    const fl = vfs.get(normPath(name, H.fileState(it).cwd));
    if (!fl || fl.dir) return null;
    return decodeImage(fl.data, true);
  };
  create('DIRECT3D_FILE', async function (d, n, f) {
    const a = this.arg(n);
    let name = a ? (await this.text(a, f)).trim() : '';
    if (!name) {
      this.fileError = true;
      return d.empty();
    }
    const fs = H.fileState(this);
    const p = normPath(name, fs.cwd);
    let fl = vfs.get(p);
    if (!fl) {
      // soubor zatím není na virtuálním disku: zeptat se uživatele (jako u čtení souborů)
      const old = fs.read, oldOff = fs.readOff;
      fs.read = name;
      await H.readData.call(this);
      fs.read = old;
      fs.readOff = oldOff;
      fl = vfs.get(p);
    }
    if (!fl || fl.dir || fl.data.length <= 10) {
      this.fileError = true;
      return d.empty();
    }
    const i = name.lastIndexOf('\\');
    name = i >= 0 ? name.slice(0, i) : '';
    return d.readMesh(fl.data, name, picLoader(this));
  });
  create('DIRECT3D_TEXT', async function (d, n, f) {
    const a = this.arg(n);
    const t = a ? await this.text(a, f) : '';
    return d.readMesh(encodeCp1250(t), '', picLoader(this));
  });
  create('MEMORY_3D', async function (d, n, f) {
    const h = heap(this);
    const p = (k: string) => this.pnum(n, k, f).then(ri);
    const vn = Math.max(0, await p('MEMORY_3D_VN'));
    const vert = await p('MEMORY_3D_VERT');
    const norm = await p('MEMORY_3D_NORM');
    const text = await p('MEMORY_3D_TEXT');
    const col = await p('MEMORY_3D_COL');
    const fn = Math.max(0, await p('MEMORY_3D_FN'));
    const face = await p('MEMORY_3D_FACE');
    const fc = h.ints(face, fn * 3);
    const fu = new Uint32Array(fn * 3);
    for (let i = 0; i < fc.length; i++) fu[i] = fc[i] < 0 || fc[i] >= vn ? 0 : fc[i];
    return d.memory3D(vn, h.floats(vert, vn * 3), norm ? h.floats(norm, vn * 3) : null, text ? h.floats(text, vn * 2) : null, col ? h.floats(col, vn * 4) : null, fn, fu);
  });
  part(['MEMORY_3D_VN', 'MEMORY_3D_VERT', 'MEMORY_3D_NORM', 'MEMORY_3D_TEXT', 'MEMORY_3D_COL', 'MEMORY_3D_FN', 'MEMORY_3D_FACE']);

  exp('DIRECT3D_MEMORY', async function (n, f) {
    const d = D(this);
    const inx = ri(await this.argNum(n, f));
    if (!d.valid(inx)) return 0;
    const it = d.F(inx);
    const g = it.geo;
    const h = heap(this);
    const vn = g?.vn ?? 0, fn = g?.fn ?? 0;
    const mem = h.alloc(32);
    const v = h.putFloats(g ? g.v.subarray(0, vn * 3) : []);
    const nn = h.putFloats(g ? g.n.subarray(0, vn * 3) : []);
    const t = g?.uv[0] ? h.putFloats(g.uv[0].subarray(0, vn * 2)) : 0;
    const c = g?.col ? h.putFloats(g.col.subarray(0, vn * 4)) : 0;
    const fc = h.putInts(g ? g.f.subarray(0, fn * 3) : []);
    [0, vn, v, nn, t, c, fn, fc].forEach((x, i) => h.dv.setInt32(mem + i * 4, x, true));
    return mem;
  });

  // ---------------------------------------------------------- aktivní objekt, mazání, připojení
  getter('DIRECT3D_OBJECT_ID', (_it, d) => d.id);
  setNum('DIRECT3D_OBJECT_ID', (_it, d, v) => {
    const i = ri(v);
    if (d.valid(i)) {
      if (d.F(i).isTerrain) d.terenID = i;
      d.id = i;
    } else d.id = -1;
  });
  cmd('DIRECT3D_OBJECT_DELETE', async function (n, f) {
    const d = D(this);
    for (const v of await this.argsNum(n, f)) {
      const i = ri(v);
      if (i > 1) d.del(i);
    }
  });
  cmd('DIRECT3D_LINK', async function (n, f) {
    const d = D(this);
    const id = d.id;
    for (const v of await this.argsNum(n, f)) {
      const i = ri(v);
      if (d.valid(id) && d.F(id).type !== T_PICTURE && d.valid(i) && d.F(i).type !== T_PICTURE) d.link(id, i);
    }
  });
  cmd('DIRECT3D_SAVE', async function (n, f) {
    const a = this.arg(n);
    if (a) await this.text(a, f);
  });
  getter('DIRECT3D_VISIBLE', (it) => cur(it)?.visible ?? false);
  setBool('DIRECT3D_VISIBLE', (it, d, v) => {
    const o = cur(it);
    if (d.id > 1 && o && o.visible !== v) {
      o.visible = v;
      if (o.type === T_LIGHT && o.light) o.light.enable = v;
    }
  });
  exp('DIRECT3D_CHILD', async function (n, f) {
    const d = D(this);
    const a = this.arg(n);
    const inx = a ? ri(await this.num(a, f)) : -1;
    const o = d.cur();
    if (inx === -1) return o ? o.child : -1;
    if (inx === -2) return o ? o.parent : -1;
    return d.valid(inx) ? d.F(inx).next : -1;
  });
  exp('DIRECT3D_PICK', function () {
    return -1;
  });

  // ---------------------------------------------------------- transformace
  getter('DIRECT3D_ORDER', (it) => cur(it)?.order ?? 0);
  setNum('DIRECT3D_ORDER', (it, _d, v) => {
    let o = ri(v);
    if (o < 0 || o > 5) o = 0;
    const fr = cur(it);
    if (fr && fr.order !== o) {
      fr.order = o;
      fr.aktOwn = true;
    }
  });
  const scale = (key: string, p: 'sx' | 'sy' | 'sz') => {
    getter(key, (it) => cur(it)?.[p] ?? 1);
    setNum(key, (it, _d, v) => {
      const fr = cur(it);
      if (fr && fr[p] !== v) {
        fr[p] = v;
        fr.aktOwn = true;
      }
    });
  };
  scale('DIRECT3D_SCALEX', 'sx');
  scale('DIRECT3D_SCALEY', 'sy');
  scale('DIRECT3D_SCALEZ', 'sz');
  const rot = (key: string, p: 'rx' | 'ry' | 'rz') => {
    getter(key, (it) => cur(it)?.[p] ?? 0);
    setNum(key, (it, _d, v) => {
      v = angle(v);
      const fr = cur(it);
      if (fr && fr[p] !== v) {
        fr[p] = v;
        fr.aktOwn = true;
      }
    });
  };
  rot('DIRECT3D_ROTATEX', 'rx');
  rot('DIRECT3D_ROTATEY', 'ry');
  rot('DIRECT3D_ROTATEZ', 'rz');
  const trans = (key: string, p: 'tx' | 'ty' | 'tz') => {
    getter(key, (it) => cur(it)?.[p] ?? 0);
    setNum(key, (it, d, v) => {
      let fr = cur(it);
      if (!fr) return;
      while (fr.lodPrev >= 0 && d.valid(fr.lodPrev)) fr = d.F(fr.lodPrev);
      for (;;) {
        if (fr[p] !== v) {
          fr[p] = v;
          fr.aktOwn = true;
        }
        if (fr.lodNext < 0 || !d.valid(fr.lodNext)) break;
        fr = d.F(fr.lodNext);
      }
    });
  };
  trans('DIRECT3D_TRANSX', 'tx');
  trans('DIRECT3D_TRANSY', 'ty');
  trans('DIRECT3D_TRANSZ', 'tz');

  // ---------------------------------------------------------- povrch
  getter('DIRECT3D_TRANSPARENT', (it) => cur(it)?.srcDst ?? 1);
  setNum('DIRECT3D_TRANSPARENT', (it, d, v) => {
    const o = cur(it);
    if (!o) return;
    let m = ri(v);
    if (m < 0 || m > 99) m = 1;
    if (m !== o.srcDst) d.setBlend(o, m);
    o.rendGroup = o.type === T_PICTURE ? RENDPIC : o.blendRend ? RENDTRANS : RENDNORM;
  });
  getter('DIRECT3D_ALPHAREF', (it) => cur(it)?.alphaRef ?? 0);
  setNum('DIRECT3D_ALPHAREF', (it, _d, v) => {
    const o = cur(it);
    if (!o) return;
    v = Math.max(0, Math.min(1, v));
    o.alphaRef = v;
    o.alphaRef2 = Math.round(v * 255);
  });
  getter('DIRECT3D_COLOR', (it) => {
    const o = cur(it);
    if (!o) return -1;
    return o.matSource === MS_PARENT ? -2 : o.matSource === MS_OBJECT ? -1 : o.diffuse;
  });
  setNum('DIRECT3D_COLOR', (it, d, v) => {
    const o = cur(it);
    if (!o) return;
    d.modi(o);
    const c = Math.round(v);
    if (c === -2) {
      if (o.type !== T_PICTURE) o.matSource = MS_PARENT;
    } else if (c === -1) {
      if (o.type !== T_PICTURE) o.matSource = MS_OBJECT;
    } else {
      o.matSource = MS_FRAME;
      const c2 = c >>> 0;
      if (c2 !== o.diffuse) {
        o.diffuse = c2;
        d.setMaterial(o);
      }
    }
  });
  getter('DIRECT3D_AMBIREF', (it) => {
    const o = cur(it);
    return !o || o.ambient === MAXDW ? -1 : o.ambient;
  });
  const matProp = (key: string, p: 'ambient' | 'emissive' | 'specular') =>
    setNum(key, (it, d, v) => {
      const o = cur(it);
      if (!o) return;
      o.matSource = MS_FRAME;
      const c = dw(v);
      if (c !== o[p]) {
        o[p] = c;
        d.setMaterial(o);
      }
    });
  matProp('DIRECT3D_AMBIREF', 'ambient');
  matProp('DIRECT3D_EMISSIVE', 'emissive');
  matProp('DIRECT3D_SPECULAR', 'specular');
  getter('DIRECT3D_EMISSIVE', (it) => cur(it)?.emissive ?? 0);
  getter('DIRECT3D_SPECULAR', (it) => cur(it)?.specular ?? 0);
  getter('DIRECT3D_POWER', (it) => cur(it)?.power ?? 0);
  setNum('DIRECT3D_POWER', (it, d, v) => {
    const o = cur(it);
    if (!o) return;
    v = Math.max(0, Math.min(128, v));
    o.matSource = MS_FRAME;
    if (v !== o.power) {
      o.power = v;
      d.setMaterial(o);
    }
  });

  // ---------------------------------------------------------- textury
  const texPic = (t: Tex | null) => (t ? ((t as any).pv ?? ((t as any).pv = H.pic(t.canvas))) : null);
  const setTex = (d: D3D, o: F3, stage: number, c: HTMLCanvasElement | null, pv?: any) => {
    const old = o.texture[stage];
    if (old) {
      if (c && old.canvas === c) return;
      d.texDel(old);
      o.texture[stage] = null;
    }
    if (!c) return;
    const t = d.texAdd(c);
    if (pv && !(t as any).pv) (t as any).pv = pv;
    o.texture[stage] = t;
  };
  getter('DIRECT3D_TEXTURE', (it, d) => texPic(cur(it)?.texture[d.aktStage] ?? null));
  cmd('DIRECT3D_TEXTURE', async function (n, f) {
    const d = D(this);
    const a = this.arg(n);
    const v = a ? await this.ev(a, f) : null;
    const o = d.cur();
    if (o) setTex(d, o, d.aktStage, v?.canvas ?? null, v);
  });
  cmd('DIRECT3D_TEXTURE_FILE', async function () {
    const d = D(this);
    const c = await loadPicFile.call(this, H, true);
    const o = d.cur();
    if (o) setTex(d, o, d.aktStage, c);
  });
  getter('DIRECT3D_SCENE_TEXTURE', (_it, d) => texPic(d.backText));
  cmd('DIRECT3D_SCENE_TEXTURE', async function (n, f) {
    const d = D(this);
    const a = this.arg(n);
    const v = a ? await this.ev(a, f) : null;
    const c: HTMLCanvasElement | null = v?.canvas ?? null;
    if (d.backText) {
      if (c && d.backText.canvas === c) return;
      d.texDel(d.backText);
      d.backText = null;
    }
    if (!c) return;
    d.backText = d.texAdd(c);
    (d.backText as any).pv ??= v;
  });
  cmd('DIRECT3D_TEXTMAP', async function (n, f) {
    const d = D(this);
    const p = (k: string) => this.pnum(n, 'DIRECT3D_TEXTMAP_' + k, f);
    d.textMap({
      method: ri(await p('METHOD')),
      type: ri(await p('TYPE')),
      ox: await p('OX'),
      oy: await p('OY'),
      oz: await p('OZ'),
      rz: await p('RZ'),
      rx: await p('RX'),
      ry: await p('RY'),
      ou: await p('OU'),
      ov: await p('OV'),
      su: await p('SU'),
      sv: await p('SV'),
    });
  });
  getter('DIRECT3D_STAGE', (_it, d) => d.aktStage);
  setNum('DIRECT3D_STAGE', (_it, d, v) => {
    const s = ri(v);
    if (s >= 0 && s < STAGES) d.aktStage = s;
  });
  const stageProp = (key: string, p: 'colorOp' | 'colorArg1' | 'colorArg2' | 'alphaOp' | 'alphaArg1' | 'alphaArg2', isOp: boolean, dflt: number) => {
    getter(key, (it, d) => cur(it)?.[p][d.aktStage] ?? dflt);
    setNum(key, (it, d, v) => {
      const x = ri(v);
      if (isOp && (x <= 0 || x >= 32)) return;
      const o = cur(it);
      if (!o) return;
      o[p][d.aktStage] = x;
      d.korStages(o);
    });
  };
  stageProp('DIRECT3D_COLOROP', 'colorOp', true, 1);
  stageProp('DIRECT3D_COLORARG1', 'colorArg1', false, 2);
  stageProp('DIRECT3D_COLORARG2', 'colorArg2', false, 1);
  stageProp('DIRECT3D_ALPHAOP', 'alphaOp', true, 1);
  stageProp('DIRECT3D_ALPHAARG1', 'alphaArg1', false, 2);
  stageProp('DIRECT3D_ALPHAARG2', 'alphaArg2', false, 1);
  for (const [key, p] of [['DIRECT3D_ADDRESSU', 'addrU'], ['DIRECT3D_ADDRESSV', 'addrV']] as const) {
    getter(key, (it, d) => cur(it)?.[p][d.aktStage] ?? 1);
    setNum(key, (it, d, v) => {
      const x = ri(v);
      const o = cur(it);
      if (x > 0 && x < 8 && o) o[p][d.aktStage] = x;
    });
  }
  getter('DIRECT3D_BIAS', (it, d) => cur(it)?.bias[d.aktStage] ?? 0);
  setNum('DIRECT3D_BIAS', (it, d, v) => {
    const o = cur(it);
    if (o) o.bias[d.aktStage] = Math.fround(v);
  });
  getter('DIRECT3D_TFACTOR', (it) => cur(it)?.tfactor ?? 0xffffff);
  setNum('DIRECT3D_TFACTOR', (it, _d, v) => {
    const o = cur(it);
    if (o) o.tfactor = dw(v);
  });
  getter('DIRECT3D_MIPMAPS', (it, d) => cur(it)?.texture[d.aktStage]?.mipMaps ?? 0);
  setNum('DIRECT3D_MIPMAPS', (it, d, v) => {
    const t = cur(it)?.texture[d.aktStage];
    if (t) t.mipMaps = Math.max(0, ri(v));
  });
  getter('DIRECT3D_ZGROUP', (it) => cur(it)?.rendGroup ?? 0);
  setNum('DIRECT3D_ZGROUP', (it, _d, v) => {
    const o = cur(it);
    if (o) o.rendGroup = Math.max(0, Math.min(15, ri(v)));
  });
  getter('DIRECT3D_ZSORT', (it, d) => {
    const o = cur(it);
    return o ? d.rendSort[o.rendGroup] : false;
  });
  setBool('DIRECT3D_ZSORT', (it, d, v) => {
    const o = cur(it);
    if (o) d.rendSort[o.rendGroup] = v;
  });
  getter('DIRECT3D_ZWRITE', (it) => cur(it)?.zwrite ?? true);
  setBool('DIRECT3D_ZWRITE', (it, _d, v) => {
    const o = cur(it);
    if (o) o.zwrite = v;
  });
  getter('DIRECT3D_ZTEST', (it) => cur(it)?.ztest ?? 0);
  setNum('DIRECT3D_ZTEST', (it, _d, v) => {
    const x = ri(v);
    const o = cur(it);
    if (o && x >= 1 && x <= 8) o.ztest = x;
  });
  void CMP_ALWAYS;
  getter('SHADOW_RANGE', (it) => cur(it)?.shadowRange ?? 0);
  setNum('SHADOW_RANGE', (it, d, v) => {
    const o = cur(it);
    if (!o) return;
    v = Math.max(0, v);
    const rec = (fr: F3, sub: boolean) => {
      fr.shadowRange = v;
      fr.shadowParent = sub;
      for (let c = fr.child; c >= 0; c = d.F(c).next) rec(d.F(c), true);
    };
    rec(o, false);
  });

  // ---------------------------------------------------------- světla
  const light = (it: Interp) => {
    const o = cur(it);
    return o && o.type === T_LIGHT && o.light ? o.light : null;
  };
  getter('DIRECT3D_LIGHT_COLOR', (it) => light(it)?.diffuse ?? 0);
  setNum('DIRECT3D_LIGHT_COLOR', (it, _d, v) => {
    const l = light(it);
    if (l) l.diffuse = dw(v);
  });
  getter('DIRECT3D_LIGHT_TYPE', (it) => light(it)?.type ?? 0);
  setNum('DIRECT3D_LIGHT_TYPE', (it, _d, v) => {
    const l = light(it);
    const t = ri(v);
    if (l && (t === L_POINT || t === L_SPOT || t === L_DIRECTIONAL)) l.type = t;
  });
  const lnum = (key: string, p: 'theta' | 'phi' | 'range' | 'intens' | 'att1' | 'att2', lo: number | null, hi: number | null) => {
    getter(key, (it) => light(it)?.[p] ?? 0);
    setNum(key, (it, _d, v) => {
      const l = light(it);
      if (!l) return;
      if (lo !== null && v < lo) v = lo;
      if (hi !== null && v > hi) v = hi;
      l[p] = v;
    });
  };
  lnum('DIRECT3D_LIGHT_UMBRA', 'theta', 0, Math.PI);
  lnum('DIRECT3D_LIGHT_PENUMBRA', 'phi', 0, Math.PI);
  lnum('DIRECT3D_LIGHT_RANGE', 'range', 0, null);
  lnum('DIRECT3D_LIGHT_CATTEN', 'intens', null, null);
  lnum('DIRECT3D_LIGHT_LATTEN', 'att1', 0, null);
  lnum('DIRECT3D_LIGHT_QATTEN', 'att2', 0, null);

  // ---------------------------------------------------------- scéna, projekce, mlha
  getter('DIRECT3D_PROJECTION', (_it, d) => d.projection);
  setNum('DIRECT3D_PROJECTION', (_it, d, v) => {
    const n = ri(v);
    if (n >= 0 && n < 4) {
      d.projection = n;
      d.rightHand = n >= 2;
    }
  });
  getter('DIRECT3D_SCENE_COLOR', (_it, d) => (d.backCol === MAXDW ? -1 : d.backCol === MAXDW - 1 ? -2 : d.backCol));
  setNum('DIRECT3D_SCENE_COLOR', (_it, d, v) => {
    if (d.backText) {
      d.texDel(d.backText);
      d.backText = null;
    }
    d.backCol = dw(v);
  });
  getter('DIRECT3D_AMBIENT', (_it, d) => d.ambient);
  setNum('DIRECT3D_AMBIENT', (_it, d, v) => (d.ambient = dw(v)));
  const fogOn = (d: D3D) => {
    if (d.fogColor === MAXDW) d.fogColor = d.backCol === MAXDW ? 0 : d.backCol;
  };
  getter('DIRECT3D_FOG_COLOR', (_it, d) => (d.fogColor === MAXDW ? -1 : d.fogColor));
  setNum('DIRECT3D_FOG_COLOR', (_it, d, v) => (d.fogColor = dw(v)));
  getter('DIRECT3D_FOG_MODE', (_it, d) => d.fogType + (d.fogKorig ? 4 : 0));
  setNum('DIRECT3D_FOG_MODE', (_it, d, v) => {
    let n = ri(v);
    let korig = (n & 4) !== 0;
    n &= ~4;
    if (n < 0 || n > 2) {
      n = 1;
      korig = false;
    }
    d.fogType = n;
    d.fogKorig = korig;
    fogOn(d);
  });
  for (const [key, p] of [['DIRECT3D_FOG_START', 'fogStart'], ['DIRECT3D_FOG_END', 'fogEnd'], ['DIRECT3D_FOG_DENSITY', 'fogDens']] as const) {
    getter(key, (_it, d) => d[p]);
    setNum(key, (_it, d, v) => {
      d[p] = v;
      fogOn(d);
    });
  }
  getter('DIRECT3D_VIEW_FRONT', (_it, d) => d.front);
  setNum('DIRECT3D_VIEW_FRONT', (_it, d, v) => (d.front = v));
  getter('DIRECT3D_VIEW_BACK', (_it, d) => d.back);
  setNum('DIRECT3D_VIEW_BACK', (_it, d, v) => (d.back = v));
  getter('DIRECT3D_SPLITS', (_it, d) => d.level);
  setNum('DIRECT3D_SPLITS', (_it, d, v) => (d.level = Math.max(2, Math.min(200, ri(v)))));
  getter('DIRECT3D_SMOOTH', (_it, d) => d.smooth);
  setNum('DIRECT3D_SMOOTH', (_it, d, v) => (d.smooth = Math.max(1, Math.min(1000, v))));

  // ---------------------------------------------------------- úpravy objektu
  cmd('DIRECT3D_INVERT', function () {
    D(this).invert();
  });
  cmd('DIRECT3D_NORM', function () {
    D(this).norm();
  });
  cmd('DIRECT3D_NORMALS', async function (n, f) {
    const d = D(this);
    const a = this.arg(n);
    d.autoNormals(d.id, a ? await this.num(a, f) : 0.5);
  });
  exp('DIRECT3D_LEVEL', async function (n, f) {
    const d = D(this);
    return d.levelAt(await this.pnum(n, 'DIRECT3D_LEVEL_X', f), await this.pnum(n, 'DIRECT3D_LEVEL_Y', f));
  });
  cmd('DIRECT3D_RENDER', function () {
    render(this, false);
  });
  exp('DIRECT3D_ELAPSED', async function (n, f) {
    const s = st(this);
    const a = this.arg(n);
    return a ? s.elapsed * (await this.num(a, f)) : s.elapsed;
  });
  getter('DIRECT3D_SPEED', (it) => st(it).avgFreqI);
  getter('DIRECT3D_FREE', () => 256 * 1024 * 1024);

  // úroveň detailů
  getter('DIRECT3D_LOD_OBJECT', (it) => cur(it)?.lodNext ?? -1);
  setNum('DIRECT3D_LOD_OBJECT', (it, d, v) => {
    const o = cur(it);
    let n = ri(v);
    if (!o || d.id <= 1) return;
    if (n <= 1 || !d.valid(n)) n = -1;
    if (n === o.lodNext) return;
    d.del(o.lodNext);
    o.lodNext = n;
    if (n < 0) return;
    const it2 = d.F(n);
    if (it2.lodPrev >= 0 && d.valid(it2.lodPrev)) d.F(it2.lodPrev).lodNext = -1;
    it2.lodPrev = -1;
    d.link(o.parent, n);
    it2.lodPrev = d.id;
    it2.lodMin2 = o.lodMax2;
    while (n >= 0 && d.valid(n)) {
      const x = d.F(n);
      x.tx = o.tx;
      x.ty = o.ty;
      x.tz = o.tz;
      x.aktOwn = true;
      n = x.lodNext;
    }
  });
  getter('DIRECT3D_LOD_DISTANCE', (it) => cur(it)?.lodMax ?? 1e15);
  setNum('DIRECT3D_LOD_DISTANCE', (it, d, v) => {
    const o = cur(it);
    if (!o) return;
    v = Math.max(0, Math.min(1e15, v));
    o.lodMax = v;
    const n2 = Math.fround(v * v);
    o.lodMax2 = n2;
    if (d.valid(o.lodNext)) d.F(o.lodNext).lodMin2 = n2;
  });

  // morfování
  getter('DIRECT3D_MORPH_MODEL', (it) => cur(it)?.morph?.max ?? 0);
  setNum('DIRECT3D_MORPH_MODEL', (it, d, v) => {
    const o = cur(it);
    const n = ri(v);
    if (!o) return;
    if (d.valid(n) && n > 1) {
      d.modi(o);
      const g = o.geo;
      if (!g) return;
      const vn = g.vn;
      if (!o.morph) o.morph = { max: 1, stage: 0, vert: [g.v.slice(0, vn * 3)], norm: [g.n.slice(0, vn * 3)], uv: [g.uv.map((u) => (u ? u.slice(0, vn * 2) : null))] };
      const m = o.morph;
      const i = m.max++;
      m.vert.push(m.vert[i - 1].slice());
      m.norm.push(m.norm[i - 1].slice());
      m.uv.push(m.uv[i - 1].map((u) => (u ? u.slice() : null)));
      const g2 = d.F(n).geo;
      if (g2) {
        const v2 = Math.min(vn, g2.vn);
        m.vert[i].set(g2.v.subarray(0, v2 * 3));
        m.norm[i].set(g2.n.subarray(0, v2 * 3));
        for (let j = 0; j < STAGES; j++) if (m.uv[i][j] && g2.uv[j]) m.uv[i][j]!.set(g2.uv[j]!.subarray(0, v2 * 2));
      }
    } else if (n < 0) o.morph = null;
  });
  getter('DIRECT3D_MORPH_LEVEL', (it) => cur(it)?.morph?.stage ?? 0);
  setNum('DIRECT3D_MORPH_LEVEL', (it, d, v) => {
    const o = cur(it);
    const m = o?.morph;
    if (!o || !m || !m.max) return;
    if (v > 100000 || v < -100000) v = 0;
    while (v < 0) v += m.max;
    while (v >= m.max) v -= m.max;
    if (v === m.stage) return;
    m.stage = v;
    d.modi(o);
    const g = o.geo;
    if (!g) return;
    const s = Math.floor(v);
    const t = v - s;
    let s2 = s + 1;
    if (s2 >= m.max) s2 = 0;
    const mix = (dst: Float32Array, a: Float32Array, b: Float32Array) => {
      const n = Math.min(dst.length, a.length, b.length);
      if (t === 0) dst.set(a.subarray(0, n));
      else for (let i = 0; i < n; i++) dst[i] = Math.fround(a[i] + (b[i] - a[i]) * t);
    };
    mix(g.v, m.vert[s], m.vert[s2]);
    mix(g.n, m.norm[s], m.norm[s2]);
    for (let j = 0; j < STAGES; j++) {
      const u = g.uv[j], a = m.uv[s][j], b = m.uv[s2][j];
      if (u && a && b) mix(u, a, b);
    }
    g.touch();
    d.mapBound(o);
  });

  // ---------------------------------------------------------- obrázek ze souboru
  exp('FILE_PICTURE', async function () {
    const c = await loadPicFile.call(this, H, false);
    return c ? H.pic(c) : null;
  });
  cmd('FILE_PICTURE', async function (n, f) {
    const c = await H.picParam.call(this, n, null, f);
    if (c) H.writeBytes.call(this, bmpBytes(c));
  });

  // ---------------------------------------------------------- paměťové bloky
  exp('MEMORY_NEW', async function (n, f) {
    return heap(this).alloc(await this.argNum(n, f));
  });
  cmd('MEMORY_FREE', async function (n, f) {
    heap(this).release(ri(await this.argNum(n, f)));
  });
  exp('MEMORY_RESIZE', async function (n, f) {
    return heap(this).resize(ri(await this.pnum(n, 'MEMORY_RESIZE_ADR', f)), ri(await this.pnum(n, 'MEMORY_RESIZE_NEW', f)));
  });
  part(['MEMORY_RESIZE_ADR', 'MEMORY_RESIZE_NEW']);
  exp('MEMORY_READ', function () {
    return heap(this).read;
  });
  cmd('MEMORY_READ', async function (n, f) {
    heap(this).read = ri(await this.argNum(n, f));
  });
  exp('MEMORY_WRITE', function () {
    return heap(this).write;
  });
  cmd('MEMORY_WRITE', async function (n, f) {
    heap(this).write = ri(await this.argNum(n, f));
  });
  cmd('MEMORY_COPY', async function (n, f) {
    const h = heap(this);
    const len = ri(await this.argNum(n, f));
    if (len > 0 && h.ok(h.read, len) && h.ok(h.write, len)) h.buf.copyWithin(h.write, h.read, h.read + len);
    h.read += Math.max(0, len);
    h.write += Math.max(0, len);
  });
  exp('MEMORY_COMPARE', async function (n, f) {
    const h = heap(this);
    let len = ri(await this.argNum(n, f));
    if (len > 0 && h.ok(h.read, len) && h.ok(h.write, len))
      while (len > 0 && h.buf[h.read] === h.buf[h.write]) {
        h.read++;
        h.write++;
        len--;
      }
    return len;
  });
  const memNum = (key: string, size: number, rd: (dv: DataView, a: number) => number, wr: (dv: DataView, a: number, v: number) => void, conv: (v: number) => number = ri) => {
    exp(key, function () {
      const h = heap(this);
      const v = h.get(h.read, size, rd);
      h.read += size;
      return v;
    });
    cmd(key, async function (n, f) {
      const h = heap(this);
      const v = conv(await this.argNum(n, f));
      h.set(h.write, size, (dv, a) => wr(dv, a, v));
      h.write += size;
    });
  };
  memNum('MEMORY_BYTES', 1, (dv, a) => dv.getInt8(a), (dv, a, v) => dv.setInt8(a, v));
  memNum('MEMORY_BYTEU', 1, (dv, a) => dv.getUint8(a), (dv, a, v) => dv.setUint8(a, v));
  memNum('MEMORY_WORDS', 2, (dv, a) => dv.getInt16(a, true), (dv, a, v) => dv.setInt16(a, v, true));
  memNum('MEMORY_WORDU', 2, (dv, a) => dv.getUint16(a, true), (dv, a, v) => dv.setUint16(a, v, true));
  memNum('MEMORY_3BYTES', 3, (dv, a) => ((dv.getUint16(a, true) | (dv.getUint8(a + 2) << 16)) << 8) >> 8, (dv, a, v) => (dv.setUint16(a, v & 0xffff, true), dv.setUint8(a + 2, (v >> 16) & 0xff)));
  memNum('MEMORY_3BYTEU', 3, (dv, a) => dv.getUint16(a, true) | (dv.getUint8(a + 2) << 16), (dv, a, v) => (dv.setUint16(a, v & 0xffff, true), dv.setUint8(a + 2, (v >> 16) & 0xff)));
  memNum('MEMORY_DWORDS', 4, (dv, a) => dv.getInt32(a, true), (dv, a, v) => dv.setInt32(a, v | 0, true));
  memNum('MEMORY_DWORDU', 4, (dv, a) => dv.getUint32(a, true), (dv, a, v) => dv.setUint32(a, v >>> 0, true), dw);
  memNum('MEMORY_FLOAT', 4, (dv, a) => dv.getFloat32(a, true), (dv, a, v) => dv.setFloat32(a, v, true), (v) => v);
  memNum('MEMORY_DOUBLE', 8, (dv, a) => dv.getFloat64(a, true), (dv, a, v) => dv.setFloat64(a, v, true), (v) => v);
  exp('MEMORY_BOOL', function () {
    const h = heap(this);
    const v = h.get(h.read, 4, (dv, a) => dv.getInt32(a, true));
    h.read += 4;
    return v !== 0;
  });
  cmd('MEMORY_BOOL', async function (n, f) {
    const h = heap(this);
    const a = this.arg(n);
    const v = a ? await this.bool(a, f) : false;
    h.set(h.write, 4, (dv, ad) => dv.setInt32(ad, v ? 1 : 0, true));
    h.write += 4;
  });
  exp('MEMORY_TEXT0', function () {
    const h = heap(this);
    const [s, len] = h.cstr(h.read);
    h.read += len + 1;
    return s;
  });
  cmd('MEMORY_TEXT0', async function (n, f) {
    const h = heap(this);
    const a = this.arg(n);
    const b = encodeCp1250(a ? await this.text(a, f) : '');
    if (h.ok(h.write, b.length + 1)) {
      h.buf.set(b, h.write);
      h.buf[h.write + b.length] = 0;
    }
    h.write += b.length + 1;
  });
  exp('MEMORY_TEXT0P', function () {
    const h = heap(this);
    const p = h.get(h.read, 4, (dv, a) => dv.getInt32(a, true));
    h.read += 4;
    return h.cstr(p)[0];
  });
  cmd('MEMORY_TEXT0P', async function (n, f) {
    const h = heap(this);
    const a = this.arg(n);
    const b = encodeCp1250(a ? await this.text(a, f) : '');
    const p = h.alloc(b.length + 1);
    h.buf.set(b, p);
    h.set(h.write, 4, (dv, ad) => dv.setInt32(ad, p, true));
    h.write += 4;
  });
  exp('MEMORY_TEXTN', function () {
    const h = heap(this);
    const n = h.textNLen;
    const s = n > 0 && h.ok(h.read, n) ? decodeCp1250(h.buf.subarray(h.read, h.read + n)) : '';
    h.read += n;
    return s.replace(/\0+$/, '');
  });
  cmd('MEMORY_TEXTN', async function (n, f) {
    const h = heap(this);
    const a = this.arg(n);
    let b = encodeCp1250(a ? await this.text(a, f) : '');
    const N = h.textNLen;
    if (b.length > N) b = b.subarray(0, N);
    if (N > 0 && h.ok(h.write, N)) {
      h.buf.set(b, h.write);
      h.buf.fill(0x20, h.write + b.length, h.write + N);
    }
    h.write += N;
  });
  exp('MEMORY_TEXTN_LEN', function () {
    return heap(this).textNLen;
  });
  cmd('MEMORY_TEXTN_LEN', async function (n, f) {
    heap(this).textNLen = Math.max(0, ri(await this.argNum(n, f)));
  });
  cmd('MEMORY_LOAD', async function (n, f) {
    const h = heap(this);
    const len = ri(await this.argNum(n, f));
    if (len <= 0) return;
    const data = await H.readData.call(this);
    const fs = H.fileState(this);
    if (h.ok(h.write, len))
      for (let i = 0; i < len; i++) {
        const o = fs.readOff + i;
        if (!data || o >= data.length) {
          this.fileError = true;
          h.buf[h.write + i] = 0;
        } else h.buf[h.write + i] = data[o];
      }
    fs.readOff += len;
    h.write += len;
  });
  cmd('MEMORY_SAVE', async function (n, f) {
    const h = heap(this);
    const len = ri(await this.argNum(n, f));
    if (len <= 0) return;
    const b = h.ok(h.read, len) ? h.buf.slice(h.read, h.read + len) : new Uint8Array(len);
    H.writeBytes.call(this, b);
    h.read += len;
  });

  // ---------------------------------------------------------- konfigurace INI
  part(['INI_GROUP']);
  for (const [key, p] of [['INI_FILE', 'file'], ['INI_SECTION', 'section'], ['INI_VALUE', 'key']] as const) {
    exp(key, function () {
      return iniOf(this, H)[p];
    });
    cmd(key, async function (n, f) {
      const a = this.arg(n);
      iniOf(this, H)[p] = a ? await this.text(a, f) : '';
    });
  }
  exp('INI_STRING', async function (n, f) {
    const a = this.arg(n);
    return iniGet(this, H, a ? await this.text(a, f) : '');
  });
  cmd('INI_STRING', async function (n, f) {
    const a = this.arg(n);
    iniSet(this, H, a ? await this.text(a, f) : '');
  });
  exp('INI_NUM', async function (n, f) {
    const a = this.arg(n);
    const t = iniGet(this, H, a ? String(ri(await this.num(a, f))) : '0');
    const m = t.trim().match(/^[+-]?\d+/);
    return m ? parseInt(m[0], 10) : 0;
  });
  cmd('INI_NUM', async function (n, f) {
    iniSet(this, H, String(ri(await this.argNum(n, f))));
  });

  // ---------------------------------------------------------- síťové hry (bez sítě)
  part(['GAME_GROUP', 'GAME_DATA_GROUP']);
  const NET = new WeakMap<Interp, { n: number[]; l: boolean[]; max: number }>();
  const net = (it: Interp) => {
    let s = NET.get(it);
    if (!s) NET.set(it, (s = { n: new Array(8).fill(0), l: new Array(8).fill(false), max: 0 }));
    return s;
  };
  for (const k of ['CONNECT_LIST', 'GAME_LIST', 'PLAYER_LIST']) exp(k, () => '');
  for (const k of ['CONNECT_ACT', 'GAME_ACT', 'PLAYER_ACT', 'GAME_DATAT']) {
    exp(k, () => '');
    cmd(k, async function (n, f) {
      const a = this.arg(n);
      if (a) await this.text(a, f);
    });
  }
  for (let i = 1; i <= 8; i++) {
    exp('GAME_N' + i, function () {
      return net(this).n[i - 1];
    });
    cmd('GAME_N' + i, async function (n, f) {
      net(this).n[i - 1] = Math.max(-16384, Math.min(16383, ri(await this.argNum(n, f))));
    });
    exp('GAME_L' + i, function () {
      return net(this).l[i - 1];
    });
    cmd('GAME_L' + i, async function (n, f) {
      const a = this.arg(n);
      net(this).l[i - 1] = a ? await this.bool(a, f) : false;
    });
  }
  exp('GAME_HOST', () => false);
  exp('PLAYER_MAX', function () {
    return net(this).max;
  });
  cmd('PLAYER_MAX', async function (n, f) {
    net(this).max = Math.max(0, ri(await this.argNum(n, f)));
  });
  exp('PLAYER_INX', () => -1);
  exp('GAME_PACKET', () => -1);
  exp('GAME_IP', () => '127.0.0.1');
  for (const k of ['GAME_PACKET', 'GAME_DATAN', 'GAME_DATAB']) {
    if (k !== 'GAME_PACKET') exp(k, () => 0);
    cmd(k, async function (n, f) {
      await this.argNum(n, f);
    });
  }
  exp('GAME_DATAL', () => false);
  cmd('GAME_DATAL', async function (n, f) {
    const a = this.arg(n);
    if (a) await this.bool(a, f);
  });
}

/** Směšovací zařízení (mixer) prohlížeč neovládá: prvky se chovají jako bez zařízení. */
export function registerMixer(H: Pick<D3DHelpers, 'cmd' | 'exp' | 'part'>) {
  const { cmd, exp, part } = H;
  part(['MIX_GROUP']);
  for (const k of ['MIX_DEVICE', 'MIX_LINE_DST', 'MIX_LINE_SRC', 'MIX_CONTROL', 'MIX_CONTROL_LIST']) {
    exp(k, () => '');
    cmd(k, async function (n, f) {
      const a = this.arg(n);
      if (a) await this.text(a, f);
    });
  }
  for (const [k, v] of [['MIX_LINE_TYPE', 0], ['MIX_CONTROL_TYPE', 0], ['MIX_CONTROL_VAL', 0], ['MIX_CHANNEL', -1]] as const) {
    exp(k, () => v);
    cmd(k, async function (n, f) {
      await this.argNum(n, f);
    });
  }
}

/** Čekání při zapnuté 3D grafice: vyrenderovat a počkat (při nulovém čekání na další snímek). */
export async function waitWith3D(it: Interp, hooks: D3DHelpers['hooks'], t: number) {
  const on = hooks.render?.(it) ?? false;
  if (on && t <= 0.02) await nextFrame();
  else await sleep(Math.max(0, t * 1000));
}

export { MS_FRAME, CMP_ALWAYS };
