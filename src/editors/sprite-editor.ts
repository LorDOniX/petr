// Editor sprajtu: parametry (fáze, směry, prodleva, kroky, hladina, rozměry), mřížka fází, editace fáze a náhled pohybu.
import type { RgbaImage, SpriteData } from '../formats/peter';
import { IconEditor } from './icon-editor';

/** Upravený sprajt uložený v programu (fáze jako PNG). Index fáze = faze + smer * počet fází. */
export interface SpriteValue {
  faze: number;
  klid: number;
  smer: number;
  w: number;
  h: number;
  delay: number;
  kroku: number;
  level: number;
  frames: string[];
}

export const SPRITE_DEFAULTS = { delay: 55, level: 1000, kroku: 8 }; // BufSprt.h

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
}

/** Převede uložený sprajt na data pro běh programu. */
export async function spriteFromValue(v: SpriteValue): Promise<SpriteData> {
  const c = document.createElement('canvas');
  c.width = v.w;
  c.height = v.h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const frames: RgbaImage[] = [];
  for (const f of v.frames) {
    ctx.clearRect(0, 0, v.w, v.h);
    if (f) ctx.drawImage(await loadImg(f), 0, 0);
    frames.push({ w: v.w, h: v.h, data: new Uint8ClampedArray(ctx.getImageData(0, 0, v.w, v.h).data) });
  }
  return { faze: v.faze, smer: v.smer, klid: v.klid, w: v.w, h: v.h, delay: v.delay, level: v.level, kroku: v.kroku, frames };
}

export function emptySprite(w = 32, h = 32): SpriteData {
  return { faze: 1, smer: 1, klid: 1, w, h, ...SPRITE_DEFAULTS, frames: [{ w, h, data: new Uint8ClampedArray(w * h * 4) }] };
}

const DIRS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];

export class SpriteEditor {
  readonly el: HTMLElement;
  private p: Omit<SpriteData, 'frames'>;
  private frames: HTMLCanvasElement[];
  private cur = 0;
  private grid: HTMLElement;
  private editHost: HTMLElement;
  private ed: IconEditor | null = null;
  private preview: HTMLCanvasElement;
  private timer = 0;
  private bar: HTMLElement;

  constructor(data: SpriteData, private onChange: (v: SpriteValue) => void) {
    const { frames, ...p } = data;
    this.p = p;
    this.frames = frames.map((f) => this.toCanvas(f));
    this.el = document.createElement('div');
    this.el.className = 'sprite-editor';
    this.bar = document.createElement('div');
    this.bar.className = 'map-bar sprite-bar';
    const top = document.createElement('div');
    top.className = 'sprite-top';
    this.grid = document.createElement('div');
    this.grid.className = 'sprite-grid-wrap';
    const pv = document.createElement('div');
    pv.className = 'sprite-preview';
    this.preview = document.createElement('canvas');
    pv.append('Náhled pohybu', this.preview);
    top.append(this.grid, pv);
    this.editHost = document.createElement('div');
    this.editHost.className = 'sprite-frame-editor';
    this.el.append(this.bar, top, this.editHost);
    this.buildBar();
    this.render();
    this.select(0);
    this.startPreview();
  }

  destroy() {
    clearInterval(this.timer);
    this.ed?.destroy();
  }

  private toCanvas(f: RgbaImage): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = f.w;
    c.height = f.h;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(f.data), f.w, f.h), 0, 0);
    return c;
  }

  private buildBar() {
    const p = this.p;
    const field = (label: string, val: number, min: number, max: number, on: (n: number) => void, title = '') => {
      const l = document.createElement('label');
      l.textContent = label + ' ';
      if (title) l.title = title;
      const i = document.createElement('input');
      i.type = 'number';
      i.min = String(min);
      i.max = String(max);
      i.value = String(val);
      i.addEventListener('change', () => {
        const n = Math.max(min, Math.min(max, Math.round(Number(i.value) || min)));
        i.value = String(n);
        on(n);
      });
      l.append(i);
      this.bar.append(l);
    };
    this.bar.replaceChildren();
    field('Šířka', p.w, 1, 1024, (n) => this.reshape({ w: n }));
    field('Výška', p.h, 1, 1024, (n) => this.reshape({ h: n }));
    field('Fáze v klidu', p.klid, 1, 64, (n) => this.reshape({ klid: n }));
    field('Fáze pohybu', p.faze - p.klid, 0, 64, (n) => this.reshape({ pohyb: n }));
    field('Směry', p.smer, 1, 16, (n) => this.reshape({ smer: n }));
    field('Prodleva (ms)', p.delay, 1, 3600000, (n) => ((p.delay = n), this.emit(), this.startPreview()), 'Prodleva mezi fázemi pohybu');
    field('Fází na políčko', p.kroku, 1, 1000, (n) => ((p.kroku = n), this.emit()), 'Kolik fází trvá přechod o jedno políčko');
    field('Hladina', p.level, -1000000, 1000000, (n) => ((p.level = n), this.emit()), 'Pořadí překreslování (vyšší je vpředu)');
  }

  /** Změna počtu fází, směrů nebo rozměrů – existující fáze se zachovají, nové se zkopírují z nejbližší. */
  private reshape(ch: { w?: number; h?: number; klid?: number; pohyb?: number; smer?: number }) {
    const p = this.p;
    const oldK = p.klid;
    const oldF = p.faze;
    const oldS = p.smer;
    const klid = ch.klid ?? oldK;
    const pohyb = ch.pohyb ?? oldF - oldK;
    const smer = ch.smer ?? oldS;
    const w = ch.w ?? p.w;
    const h = ch.h ?? p.h;
    const faze = klid + pohyb;
    const pick = (f: number, s: number): HTMLCanvasElement => {
      const ss = Math.min(s, oldS - 1);
      let of: number;
      if (f < klid) of = Math.min(f, oldK - 1);
      else of = oldF > oldK ? oldK + Math.min(f - klid, oldF - oldK - 1) : oldK - 1;
      return this.frames[of + ss * oldF];
    };
    const out: HTMLCanvasElement[] = [];
    for (let s = 0; s < smer; s++)
      for (let f = 0; f < faze; f++) {
        const src = pick(f, s);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        // obrázek zůstane dole uprostřed (postava stojí na zemi)
        if (src) c.getContext('2d')!.drawImage(src, Math.round((w - src.width) / 2), h - src.height);
        out.push(c);
      }
    Object.assign(p, { klid, faze, smer, w, h });
    this.frames = out;
    this.cur = Math.min(this.cur, out.length - 1);
    this.buildBar();
    this.render();
    this.select(this.cur);
    this.emit();
    this.startPreview();
  }

  private render() {
    const p = this.p;
    const t = document.createElement('table');
    t.className = 'sprite-grid';
    const head = t.insertRow();
    head.insertCell();
    for (let f = 0; f < p.faze; f++) {
      const c = head.insertCell();
      c.textContent = f < p.klid ? 'K' + (f + 1) : String(f - p.klid + 1);
      c.title = f < p.klid ? 'fáze v klidu' : 'fáze pohybu';
      if (f < p.klid) c.className = 'klid';
    }
    for (let s = 0; s < p.smer; s++) {
      const r = t.insertRow();
      const c0 = r.insertCell();
      c0.className = 'dir';
      c0.textContent = p.smer <= 8 ? DIRS[Math.round((s * 8) / p.smer) % 8] : String(s);
      for (let f = 0; f < p.faze; f++) {
        const i = f + s * p.faze;
        const td = r.insertCell();
        td.className = 'frame' + (i === this.cur ? ' cur' : '');
        const cv = document.createElement('canvas');
        cv.width = p.w;
        cv.height = p.h;
        cv.getContext('2d')!.drawImage(this.frames[i], 0, 0);
        td.append(cv);
        td.title = 'Klikněte pro úpravu této fáze';
        td.addEventListener('click', () => this.select(i));
      }
    }
    this.grid.replaceChildren(t);
  }

  private select(i: number) {
    this.cur = i;
    this.grid.querySelectorAll('td.frame').forEach((td, k) => td.classList.toggle('cur', k === i));
    this.ed?.destroy();
    const f = this.frames[i];
    this.ed = new IconEditor(
      f.toDataURL(),
      async (png) => {
        const img = await loadImg(png);
        const ctx = f.getContext('2d')!;
        ctx.clearRect(0, 0, f.width, f.height);
        ctx.drawImage(img, 0, 0);
        const td = this.grid.querySelectorAll('td.frame')[i] as HTMLElement | undefined;
        const cv = td?.querySelector('canvas');
        if (cv) {
          const c = cv.getContext('2d')!;
          c.clearRect(0, 0, cv.width, cv.height);
          c.drawImage(f, 0, 0);
        }
        this.emit();
      },
      { w: this.p.w, h: this.p.h },
    );
    const s = Math.floor(i / this.p.faze);
    const fz = i % this.p.faze;
    const title = document.createElement('div');
    title.className = 'sprite-frame-title';
    title.textContent = `Směr ${s + 1}, ${fz < this.p.klid ? 'fáze v klidu ' + (fz + 1) : 'fáze pohybu ' + (fz - this.p.klid + 1)}`;
    this.editHost.replaceChildren(title, this.ed.el);
  }

  /** Náhled: střídání fází pohybu (nebo klidu) ve směru vybrané fáze. */
  private startPreview() {
    clearInterval(this.timer);
    const p = this.p;
    const sc = Math.max(1, Math.min(3, Math.floor(96 / Math.max(p.w, p.h))));
    this.preview.width = p.w * sc;
    this.preview.height = p.h * sc;
    let k = 0;
    const tick = () => {
      const s = Math.floor(this.cur / p.faze);
      const moving = p.faze > p.klid;
      const from = moving ? p.klid : 0;
      const n = moving ? p.faze - p.klid : p.klid;
      const f = this.frames[from + (k++ % n) + s * p.faze];
      const c = this.preview.getContext('2d')!;
      c.imageSmoothingEnabled = false;
      c.clearRect(0, 0, this.preview.width, this.preview.height);
      if (f) c.drawImage(f, 0, 0, this.preview.width, this.preview.height);
    };
    tick();
    this.timer = window.setInterval(tick, Math.max(30, Math.min(2000, p.delay)));
  }

  private emit() {
    this.onChange({ ...this.p, frames: this.frames.map((c) => c.toDataURL()) });
  }
}
