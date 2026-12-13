// Editor obrázku (předmět 32×32, ikona prvku, fáze sprajtu) s nástroji a paletou Petra.
import palette from '../data/peter-palette.json';

/** Barvy Petra seřazené jako v originálu: sloupce = odstíny, řádky = jas (6 úrovní). */
export function peterColors(): number[][] {
  const pal = palette as number[][];
  const out: number[][] = [];
  for (let r = 0; r < 6; r++) for (let h = 0; h < 37; h++) out.push(pal[2 + h * 6 + r]);
  return out;
}

type RGBA = [number, number, number, number];
type Tool = 'pen' | 'line' | 'box' | 'fillbox' | 'circle' | 'fillcircle' | 'ellipse' | 'fillellipse' | 'spray' | 'pipe' | 'fill' | 'select';
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Nástroje: [nástroj, popis, index obrázku v toolbar.png] – obrázky z Petra. */
const TOOLS: [Tool, string, number][] = [
  ['pen', 'Pero', 18],
  ['line', 'Čára', 20],
  ['box', 'Obdélník', 21],
  ['fillbox', 'Vyplněný obdélník', 22],
  ['circle', 'Kružnice', 23],
  ['fillcircle', 'Kruh', 24],
  ['ellipse', 'Elipsa', 25],
  ['fillellipse', 'Ovál', 26],
  ['spray', 'Sprej', 34],
  ['pipe', 'Kapátko – převzetí barvy', 32],
  ['fill', 'Výplň', 33],
  ['select', 'Výběr bloku – tažením vyberete, tažením uvnitř přesunete (s Ctrl zkopírujete), Delete smaže', 36],
];

const TRANSP: RGBA = [0, 0, 0, 0];

function tbi(i: number): HTMLElement {
  const s = document.createElement('span');
  s.className = 'tbi';
  s.style.backgroundPosition = `-${i * 16}px 0`;
  return s;
}

export class IconEditor {
  readonly el: HTMLElement;
  private readonly W: number;
  private readonly H: number;
  private buf: Uint8ClampedArray;
  private base: Uint8ClampedArray | null = null; // stav při stisku myši
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private px: HTMLCanvasElement;
  private pctx: CanvasRenderingContext2D;
  private S: number;
  private colA: RGBA = [0, 0, 0, 255];
  private colB: RGBA = TRANSP;
  private tool: Tool = 'pen';
  private width = 1;
  private grid = true;
  private drawing = 0; // 1 levé, 2 pravé tlačítko
  private p0: [number, number] = [0, 0];
  private last: [number, number] | null = null;
  private sel: Rect | null = null;
  private moving: { block: Uint8ClampedArray; from: Rect; dx: number; dy: number } | null = null;
  private swA: HTMLElement;
  private swB: HTMLElement;
  private toolBtns = new Map<string, HTMLButtonElement>();

  constructor(png: string | null, private onChange: (png: string) => void, opts: { w?: number; h?: number } = {}) {
    this.W = opts.w ?? 32;
    this.H = opts.h ?? 32;
    this.buf = new Uint8ClampedArray(this.W * this.H * 4);
    this.S = Math.max(2, Math.floor(512 / Math.max(this.W, this.H)));
    this.el = document.createElement('div');
    this.el.className = 'icon-editor';
    this.el.tabIndex = 0;
    this.px = document.createElement('canvas');
    this.px.width = this.W;
    this.px.height = this.H;
    this.pctx = this.px.getContext('2d', { willReadFrequently: true })!;
    this.cv = document.createElement('canvas');
    this.cv.width = this.W * this.S;
    this.cv.height = this.H * this.S;
    this.cv.className = 'icon-canvas';
    const k = Math.max(this.W, this.H);
    this.cv.style.width = `min(${(512 * this.W) / k}px, ${(55 * this.W) / k}vh)`;
    this.cv.style.height = `min(${(512 * this.H) / k}px, ${(55 * this.H) / k}vh)`;
    this.ctx = this.cv.getContext('2d')!;

    // ---- lišta nástrojů
    const tools = document.createElement('div');
    tools.className = 'icon-tools';
    const btn = (icon: number, title: string, f: () => void, key?: string) => {
      const b = document.createElement('button');
      b.title = title;
      b.append(tbi(icon));
      b.addEventListener('click', f);
      if (key) this.toolBtns.set(key, b);
      tools.append(b);
      return b;
    };
    const sep = () => tools.append(Object.assign(document.createElement('span'), { className: 'sep' }));
    for (const [t, title, i] of TOOLS) btn(i, title, () => this.setTool(t), t);
    sep();
    for (let w = 1; w <= 5; w++) btn(26 + w, `Šířka ${w}`, () => this.setWidth(w), 'w' + w);
    sep();
    btn(37, 'Převrátit vodorovně', () => this.transform('yflip'));
    btn(38, 'Převrátit svisle', () => this.transform('xflip'));
    btn(39, 'Otočit doprava', () => this.transform('rrot'));
    btn(40, 'Otočit doleva', () => this.transform('lrot'));
    sep();
    btn(
      91,
      'Rastr (mřížka)',
      () => {
        this.grid = !this.grid;
        this.toolBtns.get('grid')!.classList.toggle('on', this.grid);
        this.redraw();
      },
      'grid',
    ).classList.add('on');
    btn(11, 'Vymazat (celý obrázek nebo výběr)', () => this.clearArea());
    sep();
    this.swA = document.createElement('span');
    this.swA.className = 'sw';
    this.swA.title = 'Barva levého tlačítka myši';
    this.swB = document.createElement('span');
    this.swB.className = 'sw';
    this.swB.title = 'Barva pravého tlačítka myši';
    tools.append(this.swA, this.swB);
    this.setTool('pen');
    this.setWidth(1);

    // ---- paleta
    const pal = document.createElement('div');
    pal.className = 'palette';
    const colors: RGBA[] = [TRANSP, ...peterColors().map((c) => [c[0], c[1], c[2], 255] as RGBA)];
    for (const c of colors) {
      const s = document.createElement('span');
      s.style.background = this.css(c);
      if (!c[3]) s.className = 'transparent';
      s.title = c[3] ? `rgb(${c[0]},${c[1]},${c[2]})` : 'průhledná';
      s.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (e.button === 2) this.colB = c;
        else this.colA = c;
        this.updateSw();
      });
      s.addEventListener('contextmenu', (e) => e.preventDefault());
      pal.append(s);
    }
    this.updateSw();

    // ---- myš a klávesy
    this.cv.addEventListener('contextmenu', (e) => e.preventDefault());
    this.cv.addEventListener('mousedown', (e) => this.down(e));
    window.addEventListener('mousemove', this.move);
    window.addEventListener('mouseup', this.up);
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' && this.sel) {
        e.preventDefault();
        e.stopPropagation();
        this.clearArea();
      } else if (e.key === 'Escape' && this.sel) {
        this.sel = null;
        this.redraw();
      }
    });

    const wrap = document.createElement('div');
    wrap.className = 'icon-wrap';
    wrap.append(this.cv);
    this.el.append(tools, wrap, pal);
    this.load(png);
  }

  destroy() {
    window.removeEventListener('mouseup', this.up);
    window.removeEventListener('mousemove', this.move);
  }

  private css(c: RGBA) {
    return c[3] ? `rgb(${c[0]},${c[1]},${c[2]})` : 'transparent';
  }

  private updateSw() {
    this.swA.style.background = this.css(this.colA);
    this.swB.style.background = this.css(this.colB);
  }

  private setTool(t: Tool) {
    this.tool = t;
    if (t !== 'select') this.sel = null;
    for (const [k, b] of this.toolBtns) if (!k.startsWith('w') && k !== 'grid') b.classList.toggle('on', k === t);
    this.cv.style.cursor = t === 'select' ? 'cell' : 'crosshair';
    this.redraw();
  }

  private setWidth(w: number) {
    this.width = w;
    for (let i = 1; i <= 5; i++) this.toolBtns.get('w' + i)!.classList.toggle('on', i === w);
  }

  /** Obrázek jako data URL (pro zápis). */
  png(): string {
    this.pctx.putImageData(new ImageData(new Uint8ClampedArray(this.buf), this.W, this.H), 0, 0);
    return this.px.toDataURL();
  }

  load(png: string | null) {
    this.buf.fill(0);
    this.sel = null;
    this.redraw();
    if (!png) return;
    const img = new Image();
    img.onload = () => {
      this.pctx.clearRect(0, 0, this.W, this.H);
      this.pctx.drawImage(img, 0, 0, this.W, this.H);
      this.buf = new Uint8ClampedArray(this.pctx.getImageData(0, 0, this.W, this.H).data);
      this.redraw();
    };
    img.src = png;
  }

  // ------------------------------------------------------------ kreslení do bufferu

  private get(x: number, y: number): RGBA {
    const i = (y * this.W + x) * 4;
    const b = this.buf;
    return [b[i], b[i + 1], b[i + 2], b[i + 3]];
  }

  private set(x: number, y: number, c: RGBA) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = (y * this.W + x) * 4;
    this.buf[i] = c[0];
    this.buf[i + 1] = c[1];
    this.buf[i + 2] = c[2];
    this.buf[i + 3] = c[3];
  }

  /** Bod štětcem zvolené šířky. */
  private dot(x: number, y: number, c: RGBA) {
    const w = this.width;
    const o = Math.floor((w - 1) / 2);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) this.set(x - o + i, y - o + j, c);
  }

  private line(x0: number, y0: number, x1: number, y1: number, c: RGBA) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) this.dot(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), c);
  }

  private box(r: Rect, c: RGBA, fill: boolean) {
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        const edge = x - r.x < this.width || r.x + r.w - 1 - x < this.width || y - r.y < this.width || r.y + r.h - 1 - y < this.width;
        if (fill || edge) this.set(x, y, c);
      }
  }

  private ellipse(r: Rect, c: RGBA, fill: boolean) {
    const rx = r.w / 2;
    const ry = r.h / 2;
    const cx = r.x + rx;
    const cy = r.y + ry;
    const inside = (x: number, y: number, sx: number, sy: number) =>
      sx > 0 && sy > 0 && ((x + 0.5 - cx) / sx) ** 2 + ((y + 0.5 - cy) / sy) ** 2 <= 1;
    const w = this.width;
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        if (!inside(x, y, rx, ry)) continue;
        if (fill || !inside(x, y, rx - w, ry - w)) this.set(x, y, c);
      }
  }

  private flood(x0: number, y0: number, c: RGBA) {
    const d = new Uint32Array(this.buf.buffer);
    const rep = new Uint32Array(new Uint8ClampedArray(c).buffer)[0];
    const target = d[x0 + y0 * this.W];
    if (target === rep) return;
    const st = [x0 + y0 * this.W];
    while (st.length) {
      const p = st.pop()!;
      if (d[p] !== target) continue;
      d[p] = rep;
      const x = p % this.W;
      if (x > 0) st.push(p - 1);
      if (x < this.W - 1) st.push(p + 1);
      if (p >= this.W) st.push(p - this.W);
      if (p < this.W * (this.H - 1)) st.push(p + this.W);
    }
  }

  private rectOf(a: [number, number], b: [number, number], square: boolean): Rect {
    let [x1, y1] = b;
    if (square) {
      const s = Math.max(Math.abs(x1 - a[0]), Math.abs(y1 - a[1]));
      x1 = a[0] + (x1 >= a[0] ? s : -s);
      y1 = a[1] + (y1 >= a[1] ? s : -s);
    }
    const x = Math.min(a[0], x1);
    const y = Math.min(a[1], y1);
    return { x, y, w: Math.abs(x1 - a[0]) + 1, h: Math.abs(y1 - a[1]) + 1 };
  }

  private cut(r: Rect, src = this.buf): Uint8ClampedArray {
    const out = new Uint8ClampedArray(r.w * r.h * 4);
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const sx = r.x + x;
        const sy = r.y + y;
        if (sx < 0 || sy < 0 || sx >= this.W || sy >= this.H) continue;
        out.set(src.subarray((sy * this.W + sx) * 4, (sy * this.W + sx) * 4 + 4), (y * r.w + x) * 4);
      }
    return out;
  }

  private paste(block: Uint8ClampedArray, r: Rect, transparentKeeps = true) {
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const i = (y * r.w + x) * 4;
        if (transparentKeeps && block[i + 3] === 0) continue;
        this.set(r.x + x, r.y + y, [block[i], block[i + 1], block[i + 2], block[i + 3]]);
      }
  }

  // ------------------------------------------------------------ myš

  private pos(e: MouseEvent): [number, number] {
    const r = this.cv.getBoundingClientRect();
    return [Math.floor(((e.clientX - r.left) / r.width) * this.W), Math.floor(((e.clientY - r.top) / r.height) * this.H)];
  }

  private down(e: MouseEvent) {
    e.preventDefault();
    this.el.focus();
    const [x, y] = this.pos(e);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    this.drawing = e.button === 2 ? 2 : 1;
    const col = this.drawing === 2 ? this.colB : this.colA;
    this.p0 = [x, y];
    this.last = [x, y];
    this.base = new Uint8ClampedArray(this.buf);
    switch (this.tool) {
      case 'pipe': {
        const c = this.get(x, y);
        const v: RGBA = c[3] < 128 ? TRANSP : [c[0], c[1], c[2], 255];
        if (this.drawing === 2) this.colB = v;
        else this.colA = v;
        this.updateSw();
        this.drawing = 0;
        return;
      }
      case 'fill':
        this.flood(x, y, col);
        this.drawing = 0;
        this.finish();
        return;
      case 'select': {
        const s = this.sel;
        if (s && x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h) {
          const block = this.cut(s);
          if (!(e.ctrlKey || e.metaKey)) this.box(s, this.colB, true); // uvolněné místo = barva pravého tlačítka (pozadí)
          this.base = new Uint8ClampedArray(this.buf);
          this.moving = { block, from: { ...s }, dx: 0, dy: 0 };
          this.paste(block, s);
        } else this.sel = { x, y, w: 1, h: 1 };
        this.redraw();
        return;
      }
      case 'pen':
        this.dot(x, y, col);
        break;
      case 'spray':
        this.spray(x, y, col);
        break;
      default:
        this.shape(x, y, col);
    }
    this.redraw();
  }

  private move = (e: MouseEvent) => {
    if (!this.drawing) return;
    let [x, y] = this.pos(e);
    const col = this.drawing === 2 ? this.colB : this.colA;
    if (this.last && x === this.last[0] && y === this.last[1]) return;
    switch (this.tool) {
      case 'pen':
        x = Math.max(-5, Math.min(this.W + 5, x));
        y = Math.max(-5, Math.min(this.H + 5, y));
        this.line(this.last![0], this.last![1], x, y, col);
        break;
      case 'spray':
        this.spray(x, y, col);
        break;
      case 'select':
        if (this.moving) {
          const m = this.moving;
          m.dx = x - this.p0[0];
          m.dy = y - this.p0[1];
          this.buf = new Uint8ClampedArray(this.base!);
          this.sel = { ...m.from, x: m.from.x + m.dx, y: m.from.y + m.dy };
          this.paste(m.block, this.sel);
        } else {
          x = Math.max(0, Math.min(this.W - 1, x));
          y = Math.max(0, Math.min(this.H - 1, y));
          this.sel = this.rectOf(this.p0, [x, y], false);
        }
        break;
      default:
        this.buf = new Uint8ClampedArray(this.base!);
        this.shape(x, y, col);
    }
    this.last = [x, y];
    this.redraw();
  };

  private up = () => {
    if (!this.drawing) return;
    this.drawing = 0;
    if (this.tool === 'select') {
      const m = this.moving;
      this.moving = null;
      if (m && (m.dx !== 0 || m.dy !== 0)) this.finish();
      else if (m) {
        // jen klik do výběru bez posunu – vrátit původní stav
        this.paste(m.block, m.from, false);
        this.redraw();
      }
      return;
    }
    this.finish();
  };

  private shape(x: number, y: number, col: RGBA) {
    const t = this.tool;
    const square = t === 'circle' || t === 'fillcircle';
    const r = this.rectOf(this.p0, [x, y], square);
    if (t === 'line') this.line(this.p0[0], this.p0[1], x, y, col);
    else if (t === 'box' || t === 'fillbox') this.box(r, col, t === 'fillbox');
    else this.ellipse(r, col, t === 'fillcircle' || t === 'fillellipse');
  }

  private spray(x: number, y: number, col: RGBA) {
    const rad = this.width * 2 + 1;
    for (let i = 0; i < rad * 2; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * rad;
      this.set(Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d), col);
    }
  }

  private finish() {
    this.base = null;
    this.redraw();
    this.onChange(this.png());
  }

  // ------------------------------------------------------------ úpravy celého obrázku / výběru

  private clearArea() {
    if (this.sel) this.box(this.sel, this.colB, true);
    else this.buf.fill(0);
    this.finish();
  }

  private transform(kind: 'xflip' | 'yflip' | 'rrot' | 'lrot') {
    const r: Rect = this.sel ?? { x: 0, y: 0, w: this.W, h: this.H };
    const src = this.cut(r);
    const rot = kind === 'rrot' || kind === 'lrot';
    const nw = rot ? r.h : r.w;
    const nh = rot ? r.w : r.h;
    const out = new Uint8ClampedArray(nw * nh * 4);
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        let nx = x;
        let ny = y;
        if (kind === 'yflip') nx = r.w - 1 - x;
        if (kind === 'xflip') ny = r.h - 1 - y;
        if (kind === 'rrot') [nx, ny] = [r.h - 1 - y, x];
        if (kind === 'lrot') [nx, ny] = [y, r.w - 1 - x];
        out.set(src.subarray((y * r.w + x) * 4, (y * r.w + x) * 4 + 4), (ny * nw + nx) * 4);
      }
    // otočený blok se umístí na stejný střed
    const nr: Rect = { x: Math.round(r.x + (r.w - nw) / 2), y: Math.round(r.y + (r.h - nh) / 2), w: nw, h: nh };
    this.box(r, this.sel ? this.colB : TRANSP, true);
    this.paste(out, nr, false);
    if (this.sel) this.sel = nr;
    this.finish();
  }

  // ------------------------------------------------------------ zobrazení

  private redraw() {
    const S = this.S;
    const c = this.ctx;
    const W = this.W;
    const H = this.H;
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        c.fillStyle = (x + y) % 2 ? '#cfcfcf' : '#e8e8e8';
        c.fillRect(x * S, y * S, S, S);
      }
    this.pctx.putImageData(new ImageData(new Uint8ClampedArray(this.buf), W, H), 0, 0);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.px, 0, 0, W * S, H * S);
    if (this.grid && S >= 6) {
      c.strokeStyle = 'rgba(0,0,0,0.25)';
      c.lineWidth = 1;
      c.beginPath();
      for (let i = 0; i <= W; i++) {
        c.moveTo(i * S + 0.5, 0);
        c.lineTo(i * S + 0.5, H * S);
      }
      for (let i = 0; i <= H; i++) {
        c.moveTo(0, i * S + 0.5);
        c.lineTo(W * S, i * S + 0.5);
      }
      c.stroke();
    }
    if (this.sel) {
      const s = this.sel;
      c.save();
      c.lineWidth = 2;
      c.setLineDash([6, 4]);
      c.strokeStyle = '#000';
      c.strokeRect(s.x * S + 1, s.y * S + 1, s.w * S - 2, s.h * S - 2);
      c.strokeStyle = '#fff';
      c.lineDashOffset = 5;
      c.strokeRect(s.x * S + 1, s.y * S + 1, s.w * S - 2, s.h * S - 2);
      c.restore();
    }
  }
}
