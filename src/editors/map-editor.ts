// Editor plochy: mřížka políček, na která se přetahují předměty.
import type { MapValue } from '../model';
import { drag, type DragPayload } from '../tree';

const CELL = 32;

type Mode = 'icon' | 'swc1' | 'swc2' | 'swc3' | 'swc4' | 'swc5' | 'num1' | 'num2' | 'num3';
/** Číselné parametry políčka (jako MAP_VALUE1..3 v Petrovi): posun a maximum. */
const NUMS: Record<string, [number, number]> = { num1: [0, 1023], num2: [10, 1023], num3: [20, 127] };

function tbi(i: number): HTMLElement {
  const s = document.createElement('span');
  s.className = 'tbi';
  s.style.backgroundPosition = `-${i * 16}px 0`;
  return s;
}

let swcImg: HTMLImageElement | null = null;
let numImg: HTMLImageElement | null = null;

export interface MapEditorHost {
  iconSrc(defId: string | null): string; // URL obrázku předmětu
  iconName(defId: string | null): string;
  acceptIcon(p: DragPayload): boolean;
  iconFromPayload(p: DragPayload): Promise<string | null>; // vrátí id definice předmětu
  changed(): void;
}

export class MapEditor {
  readonly el: HTMLElement;
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private imgs = new Map<string, HTMLImageElement>();
  private brush: string | null = null;
  private brushEl: HTMLElement;
  private painting = 0;
  private hover: [number, number] | null = null;
  private info: HTMLElement;
  private mode: Mode = 'icon';
  private fillTool = false;
  private grid = true;
  private numVal = 1;
  private hint: HTMLElement;
  private numBox: HTMLElement;
  private btns = new Map<string, HTMLButtonElement>();

  constructor(private v: MapValue, private host: MapEditorHost) {
    this.el = document.createElement('div');
    this.el.className = 'map-editor';
    const bar = document.createElement('div');
    bar.className = 'map-bar';
    const wIn = this.spin('Šířka', v.w, (n) => this.resize(n, this.v.h));
    const hIn = this.spin('Výška', v.h, (n) => this.resize(this.v.w, n));
    this.brushEl = document.createElement('span');
    this.brushEl.className = 'brush';
    this.info = document.createElement('span');
    this.info.className = 'map-info';
    this.hint = document.createElement('span');
    this.hint.className = 'hint';
    const tools = document.createElement('span');
    tools.className = 'map-tools';
    const btn = (icon: number, title: string, key: string, f: () => void) => {
      const b = document.createElement('button');
      b.title = title;
      b.append(tbi(icon));
      b.addEventListener('click', f);
      this.btns.set(key, b);
      tools.append(b);
    };
    const sep = () => tools.append(Object.assign(document.createElement('span'), { className: 'sep' }));
    btn(48, 'Předměty – kreslení předmětů na políčka', 'icon', () => this.setMode('icon'));
    btn(93, 'Výplň – vyplní souvislou oblast stejných políček předmětem', 'fill', () => {
      this.fillTool = !this.fillTool;
      if (this.fillTool) this.setMode('icon');
      this.updateButtons();
    });
    sep();
    for (let i = 1; i <= 5; i++) btn(49 + i, `Přepínač ${i} políček (levé tlačítko zapne, pravé vypne)`, 'swc' + i, () => this.setMode(('swc' + i) as Mode));
    sep();
    for (let i = 1; i <= 3; i++)
      btn(54 + i, `Číselná hodnota ${i} políček (0–${NUMS['num' + i][1]})`, 'num' + i, () => this.setMode(('num' + i) as Mode));
    sep();
    btn(91, 'Rastr (mřížka)', 'grid', () => {
      this.grid = !this.grid;
      this.updateButtons();
      this.draw();
    });
    this.numBox = document.createElement('label');
    this.numBox.className = 'num-box';
    this.numBox.textContent = 'Hodnota ';
    const ni = document.createElement('input');
    ni.type = 'number';
    ni.min = '0';
    ni.value = String(this.numVal);
    ni.addEventListener('input', () => {
      const max = NUMS[this.mode]?.[1] ?? 1023;
      this.numVal = Math.max(0, Math.min(max, Math.round(Number(ni.value) || 0)));
    });
    this.numBox.append(ni);
    bar.append(wIn, hIn, tools, this.numBox, this.brushEl, this.info, this.hint);

    if (!swcImg) {
      swcImg = new Image();
      swcImg.src = 'mapswc.png';
      numImg = new Image();
      numImg.src = 'mapnum.png';
    }
    swcImg.addEventListener('load', () => this.draw());
    numImg!.addEventListener('load', () => this.draw());
    this.cv = document.createElement('canvas');
    this.cv.className = 'map-canvas';
    this.ctx = this.cv.getContext('2d')!;
    const wrap = document.createElement('div');
    wrap.className = 'map-wrap';
    wrap.append(this.cv);
    this.el.append(bar, wrap);

    this.cv.addEventListener('contextmenu', (e) => e.preventDefault());
    this.cv.addEventListener('mousedown', (e) => {
      this.painting = e.button === 2 ? 2 : 1;
      this.paint(e);
    });
    this.cv.addEventListener('mousemove', (e) => {
      this.hover = this.cellAt(e);
      this.showInfo();
      if (this.painting) this.paint(e);
    });
    this.cv.addEventListener('mouseleave', () => {
      this.hover = null;
      this.showInfo();
    });
    window.addEventListener('mouseup', this.up);
    this.cv.addEventListener('dragover', (e) => {
      if (drag.payload && this.host.acceptIcon(drag.payload) && this.cellAt(e)) {
        e.preventDefault();
        e.dataTransfer!.dropEffect = 'copy';
        this.hover = this.cellAt(e);
        this.draw();
      }
    });
    this.cv.addEventListener('drop', async (e) => {
      const p = drag.payload;
      const c = this.cellAt(e);
      if (!p || !c) return;
      e.preventDefault();
      drag.payload = null;
      const id = await this.host.iconFromPayload(p);
      if (id === undefined) return;
      this.brush = id;
      this.set(c[0], c[1], id);
      this.updateBrush();
      this.host.changed();
    });
    this.updateBrush();
    this.setMode('icon');
  }

  private setMode(m: Mode) {
    this.mode = m;
    if (m !== 'icon') this.fillTool = false;
    this.updateButtons();
    this.draw();
  }

  private updateButtons() {
    for (const [k, b] of this.btns) {
      if (k === 'fill') b.classList.toggle('on', this.fillTool);
      else if (k === 'grid') b.classList.toggle('on', this.grid);
      else b.classList.toggle('on', k === this.mode);
    }
    const m = this.mode;
    this.numBox.style.display = m.startsWith('num') ? '' : 'none';
    this.brushEl.style.display = m === 'icon' ? '' : 'none';
    this.hint.textContent =
      m === 'icon'
        ? this.fillTool
          ? 'Klik vyplní souvislou oblast stejných políček předmětem (pravé tlačítko prázdným políčkem).'
          : 'Předměty přetáhněte na políčka. Levé tlačítko kreslí naposledy použitým předmětem, pravé maže.'
        : m.startsWith('swc')
          ? 'Levé tlačítko přepínač zapne, pravé vypne (lze táhnout).'
          : 'Levé tlačítko nastaví hodnotu, pravé ji vynuluje.';
  }

  private up = () => {
    if (this.painting) {
      this.painting = 0;
      this.host.changed();
    }
  };

  destroy() {
    window.removeEventListener('mouseup', this.up);
  }

  private spin(label: string, val: number, on: (n: number) => void) {
    const l = document.createElement('label');
    l.textContent = label + ' ';
    const i = document.createElement('input');
    i.type = 'number';
    i.min = '1';
    i.max = '256';
    i.value = String(val);
    i.addEventListener('change', () => on(Math.max(1, Math.min(256, Math.round(Number(i.value) || 1)))));
    l.append(i);
    return l;
  }

  private resize(w: number, h: number) {
    const old = this.v;
    const cells: (string | null)[] = new Array(w * h).fill(null);
    const params: number[] = new Array(w * h).fill(0);
    for (let y = 0; y < Math.min(h, old.h); y++)
      for (let x = 0; x < Math.min(w, old.w); x++) {
        cells[x + y * w] = old.cells[x + y * old.w] ?? null;
        params[x + y * w] = old.params?.[x + y * old.w] ?? 0;
      }
    old.w = w;
    old.h = h;
    old.cells = cells;
    old.params = params;
    this.draw();
    this.host.changed();
  }

  private cellAt(e: MouseEvent): [number, number] | null {
    const r = this.cv.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * this.v.w);
    const yTop = Math.floor(((e.clientY - r.top) / r.height) * this.v.h);
    if (x < 0 || yTop < 0 || x >= this.v.w || yTop >= this.v.h) return null;
    return [x, this.v.h - 1 - yTop];
  }

  private paint(e: MouseEvent) {
    const c = this.cellAt(e);
    if (!c) return;
    const on = this.painting !== 2;
    const i = c[0] + c[1] * this.v.w;
    if (this.mode === 'icon') {
      const id = on ? this.brush : null;
      if (this.fillTool) {
        if (e.type === 'mousedown') this.floodFill(c[0], c[1], id);
      } else this.set(c[0], c[1], id);
      return;
    }
    this.v.params ??= new Array(this.v.w * this.v.h).fill(0);
    const p = this.v.params[i] ?? 0;
    let np = p;
    if (this.mode.startsWith('swc')) {
      const bit = 1 << (26 + Number(this.mode[3]));
      np = on ? p | bit : p & ~bit;
    } else {
      const [sh, max] = NUMS[this.mode];
      const val = on ? Math.min(this.numVal, max) : 0;
      np = (p & ~(max << sh)) | (val << sh);
    }
    np >>>= 0;
    if (np !== p) {
      this.v.params[i] = np;
      this.draw();
    }
  }

  private floodFill(x0: number, y0: number, id: string | null) {
    const { w, h, cells } = this.v;
    const target = cells[x0 + y0 * w] ?? null;
    if (target === id) return;
    const st = [x0 + y0 * w];
    while (st.length) {
      const p = st.pop()!;
      if ((cells[p] ?? null) !== target) continue;
      cells[p] = id;
      const x = p % w;
      if (x > 0) st.push(p - 1);
      if (x < w - 1) st.push(p + 1);
      if (p >= w) st.push(p - w);
      if (p < w * (h - 1)) st.push(p + w);
    }
    this.draw();
  }

  private set(x: number, y: number, id: string | null) {
    const i = x + y * this.v.w;
    if (this.v.cells[i] === id) return;
    this.v.cells[i] = id;
    this.draw();
  }

  private updateBrush() {
    this.brushEl.replaceChildren();
    const img = new Image();
    img.src = this.host.iconSrc(this.brush);
    this.brushEl.append('Kreslí se: ', img, ' ' + this.host.iconName(this.brush));
  }

  private showInfo() {
    if (!this.hover) {
      this.info.textContent = '';
      return;
    }
    const [x, y] = this.hover;
    const p = this.v.params?.[x + y * this.v.w] ?? 0;
    let extra = '';
    if (this.mode.startsWith('swc')) extra = (p & (1 << (26 + Number(this.mode[3])))) !== 0 ? ' – zapnuto' : ' – vypnuto';
    else if (this.mode.startsWith('num')) {
      const [sh, max] = NUMS[this.mode];
      extra = ' – hodnota ' + ((p >>> sh) & max);
    }
    this.info.textContent = `X ${x}, Y ${y}: ${this.host.iconName(this.v.cells[x + y * this.v.w] ?? null)}${extra}`;
  }

  private img(src: string): HTMLImageElement {
    let i = this.imgs.get(src);
    if (!i) {
      i = new Image();
      i.onload = () => this.draw();
      i.src = src;
      this.imgs.set(src, i);
    }
    return i;
  }

  /** Značka přepínače nebo číselná hodnota v levém horním rohu políčka (jako v Petrovi). */
  private overlay(x: number, y: number, px: number, py: number) {
    const m = this.mode;
    if (m === 'icon') return;
    const p = this.v.params?.[x + y * this.v.w] ?? 0;
    const c = this.ctx;
    if (m.startsWith('swc')) {
      const k = Number(m[3]) - 1;
      const on = (p & (1 << (27 + k))) !== 0;
      if (swcImg?.complete) c.drawImage(swcImg, (2 * k + (on ? 0 : 1)) * 12, 0, 12, 12, px, py, 12, 12);
      return;
    }
    const [sh, max] = NUMS[m];
    const digits = String((p >>> sh) & max);
    if (numImg?.complete) for (let i = 0; i < digits.length; i++) c.drawImage(numImg, Number(digits[i]) * 8, 0, 8, 12, px + i * 8, py, 8, 12);
  }

  draw() {
    const { w, h } = this.v;
    if (this.cv.width !== w * CELL || this.cv.height !== h * CELL) {
      this.cv.width = w * CELL;
      this.cv.height = h * CELL;
    }
    const c = this.ctx;
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const im = this.img(this.host.iconSrc(this.v.cells[x + y * w] ?? null));
        const py = (h - 1 - y) * CELL;
        if (im.complete && im.naturalWidth) c.drawImage(im, x * CELL, py, CELL, CELL);
        this.overlay(x, y, x * CELL, py);
      }
    if (!this.grid) return;
    c.strokeStyle = 'rgba(0,0,128,0.55)';
    c.lineWidth = 1;
    c.beginPath();
    for (let x = 0; x <= w; x++) {
      c.moveTo(x * CELL + 0.5, 0);
      c.lineTo(x * CELL + 0.5, h * CELL);
    }
    for (let y = 0; y <= h; y++) {
      c.moveTo(0, y * CELL + 0.5);
      c.lineTo(w * CELL, y * CELL + 0.5);
    }
    c.stroke();
  }
}
