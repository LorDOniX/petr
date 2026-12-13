// Okna a ovládací prvky Windows (skupina „okna“ v Petrovi, ExecWin v Loaderu).
// Prvky mají čísla jako v Petrovi: 0 = hlavní okno, další se přidělují postupně a uvolněná se znovu použijí.
// Prvky hlavního okna leží ve vrstvě nad grafikou okna programu, další okna jsou plovoucí okna nad ním.
// Souřadnice: 1 = 32 bodů, osa Y roste nahoru od spodního okraje vnitřku rodičovského okna.
import { CELL, type Stage } from './stage';

export type Typ =
  | 'window'
  | 'windowro'
  | 'button'
  | 'defbutton'
  | 'buttonicon'
  | 'check'
  | 'check2'
  | 'check3'
  | 'radio'
  | 'radio2'
  | 'edit'
  | 'memo'
  | 'group'
  | 'listbox'
  | 'listedit'
  | 'combobox'
  | 'comboedit'
  | 'text'
  | 'icon'
  | 'pic'
  | 'richedit'
  | 'richmemo'
  | 'progress'
  | 'htrack'
  | 'vtrack'
  | 'table'
  | 'hscroll'
  | 'vscroll'
  | 'tabs';

/** Barvy Windows jako čísla Petra (0xBBGGRR). */
export const COL_FACE = 0xd8e9ec; // #ece9d8
export const COL_WINDOW = 0xffffff;
export const COL_TEXT = 0x000000;

const BORDER = 3; // okraj okna (body)
const CAPTION = 22; // titulek okna

interface Item {
  id: number;
  parent: number;
  typ: Typ;
  kids: number[]; // prvky okna v pořadí vytvoření
  el: HTMLElement; // vnější element
  client?: HTMLElement; // vnitřek okna
  ctl?: HTMLElement; // element, který dostává fokus
  left: number;
  top: number;
  width: number;
  height: number;
  cw: number;
  ch: number;
  text: string;
  show: boolean;
  disable: boolean;
  click: boolean;
  check: boolean;
  check3: boolean;
  mayClose: boolean;
  hasCaption: boolean;
  hasBorder: boolean;
  hasSize: boolean;
  alwaysTop: boolean;
  tabStop: boolean;
  group: boolean; // začátek skupiny (WS_GROUP)
  bold: boolean;
  italic: boolean;
  under: boolean;
  strike: boolean;
  serif: boolean;
  fixed: boolean;
  fontH: number; // body, 0 = běžná
  fontW: number;
  angle: number;
  fontCol: number;
  fontBack: number;
  align: 'left' | 'center' | 'right';
  icon: HTMLCanvasElement | null;
  pic: HTMLCanvasElement | null;
  pos: number; // jezdec, indikátor, posuvník (0..1)
  page: number; // velikost stránky posuvníku
  // tabulka
  heads: string[];
  rows: string[][];
  colW: number[];
  colAlign: number[];
  tabRow: number;
  tabRowF: number;
  tabCol: number;
  tabs: string[];
  tabSel: number;
}

const isWin = (t: Typ) => t === 'window' || t === 'windowro';
const isEditLike = (t: Typ) => t === 'edit' || t === 'memo' || t === 'richedit' || t === 'richmemo';
const isRadio = (t: Typ) => t === 'radio' || t === 'radio2';

/** Velikosti a vlastnosti prvků při vytvoření (WindowItemNew). */
const NEW: Record<string, { w: number; h: number; tab: boolean; group: boolean; border?: boolean }> = {
  button: { w: 80, h: 24, tab: true, group: true },
  defbutton: { w: 80, h: 24, tab: true, group: true },
  buttonicon: { w: 40, h: 40, tab: true, group: true },
  check: { w: 128, h: 16, tab: true, group: true },
  check2: { w: 80, h: 24, tab: true, group: true },
  check3: { w: 128, h: 16, tab: true, group: true },
  radio: { w: 128, h: 16, tab: false, group: false },
  radio2: { w: 128, h: 16, tab: true, group: true },
  group: { w: 192, h: 96, tab: false, group: false },
  progress: { w: 202, h: 16, tab: false, group: false },
  htrack: { w: 128, h: 34, tab: true, group: true },
  vtrack: { w: 42, h: 128, tab: true, group: true },
  hscroll: { w: 256, h: 18, tab: true, group: true },
  vscroll: { w: 18, h: 256, tab: true, group: true },
  edit: { w: 128, h: 21, tab: true, group: true, border: true },
  memo: { w: 160, h: 73, tab: true, group: true, border: true },
  richedit: { w: 160, h: 73, tab: true, group: true, border: true },
  richmemo: { w: 160, h: 73, tab: true, group: true, border: true },
  listbox: { w: 128, h: 192, tab: true, group: true, border: true },
  listedit: { w: 128, h: 192, tab: true, group: true },
  combobox: { w: 128, h: 192, tab: true, group: true },
  comboedit: { w: 128, h: 192, tab: true, group: true },
  tabs: { w: 256, h: 192, tab: true, group: true },
  table: { w: 256, h: 128, tab: true, group: true, border: true },
  text: { w: 128, h: 16, tab: false, group: false },
  icon: { w: 32, h: 32, tab: false, group: false },
  pic: { w: 32, h: 32, tab: false, group: false },
};

/** CSS barva z čísla Petra (bez průhlednosti). */
export function cssColor(c: number): string {
  const v = Math.round(c) >>> 0;
  return `rgb(${v & 255},${(v >>> 8) & 255},${(v >>> 16) & 255})`;
}

/** Hrubý převod RTF na prostý text (RichEdit). */
function rtfToText(t: string): string {
  if (!/^\{\\rtf/i.test(t)) return t;
  let s = t.replace(/\\par[d]?\b ?/g, '\n').replace(/\\'([0-9a-f]{2})/gi, (_, h) => new TextDecoder('windows-1250').decode(new Uint8Array([parseInt(h, 16)])));
  s = s.replace(/\{\\\*[^{}]*\}/g, '').replace(/\{\\(fonttbl|colortbl|stylesheet|info)[^]*?\}\}?/g, '');
  s = s.replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '');
  return s.replace(/^\s+/, '');
}

export class WinUI {
  private items: (Item | null)[] = [];
  private free: number[] = [];
  /** Aktuální prvek (WINDOW_ID), -1 = žádný. */
  id = 0;
  /** Aktivní okno, do kterého se přidávají prvky. */
  dialogParent = 0;
  focus = 0;
  esc = -1;
  reqClose = false;
  dialogMode = false;
  dialogGraph = false;
  private z = 10;
  /** Program změnil hodnotu prvku (nevyvolá „stisk“). */
  private filling = false;

  constructor(private stage: Stage) {
    const main = this.blank(0, -1, 'window');
    main.el = stage.layer;
    main.client = stage.layer;
    main.show = true;
    main.hasBorder = true;
    main.hasCaption = true;
    main.mayClose = true;
    this.items[0] = main;
    this.sync0();
    stage.onDialogKey = (e) => this.onKey(e);
    stage.onCloseRequest = () => this.closeRequest(0);
    stage.layer.addEventListener('focusin', this.onFocusIn);
  }

  destroy() {
    for (const it of this.items) if (it && it.id !== 0) it.el.remove();
    this.stage.layer.removeEventListener('focusin', this.onFocusIn);
    this.stage.onDialogKey = null;
    this.stage.onCloseRequest = null;
  }

  private blank(id: number, parent: number, typ: Typ): Item {
    return {
      id,
      parent,
      typ,
      kids: [],
      el: null as unknown as HTMLElement,
      left: 0,
      top: 0,
      width: 0,
      height: 0,
      cw: 0,
      ch: 0,
      text: '',
      show: false,
      disable: false,
      click: false,
      check: false,
      check3: false,
      mayClose: true,
      hasCaption: false,
      hasBorder: false,
      hasSize: false,
      alwaysTop: false,
      tabStop: false,
      group: false,
      bold: false,
      italic: false,
      under: false,
      strike: false,
      serif: false,
      fixed: false,
      fontH: 0,
      fontW: 0,
      angle: 0,
      fontCol: COL_TEXT,
      fontBack: COL_FACE,
      align: 'left',
      icon: null,
      pic: null,
      pos: 0,
      page: 0.1,
      heads: [],
      rows: [],
      colW: [],
      colAlign: [],
      tabRow: 0,
      tabRowF: 0,
      tabCol: 0,
      tabs: [],
      tabSel: -1,
    };
  }

  private alloc(): number {
    if (this.free.length) return this.free.pop()!;
    this.items.push(null);
    return this.items.length - 1;
  }

  valid(i: number): boolean {
    return Number.isInteger(i) && i >= 0 && i < this.items.length && !!this.items[i];
  }

  get(i: number): Item | undefined {
    return this.valid(i) ? this.items[i]! : undefined;
  }

  /** Aktuální prvek. */
  cur(): Item | undefined {
    return this.get(this.id);
  }

  /** Rozměry hlavního okna podle okna programu. */
  private sync0() {
    const m = this.items[0]!;
    m.cw = this.stage.clientW;
    m.ch = this.stage.clientH;
    const b = m.hasBorder ? 2 * BORDER : 0;
    const c = m.hasCaption ? CAPTION : 0;
    m.width = m.cw + b;
    m.height = m.ch + b + c;
    if (!m.left && !m.top) {
      const r = this.stage.winRect();
      m.left = Math.round(r.left);
      m.top = Math.round(r.top);
    }
  }

  screenW() {
    return window.innerWidth;
  }
  screenH() {
    return window.innerHeight;
  }

  // ------------------------------------------------------------ vytváření

  newItem(typ: Typ, opt: { align?: 'left' | 'center' | 'right'; titles?: string } = {}): number {
    const id = this.alloc();
    const pid = this.dialogParent;
    if (pid === 0) this.setDialog(true);
    const parent = this.items[pid]!;
    if (pid === 0) this.sync0();
    const d = NEW[typ];
    const it = this.blank(id, pid, typ);
    it.width = d.w;
    it.height = d.h;
    it.left = Math.trunc((parent.cw - d.w) / 2);
    it.top = Math.trunc((parent.ch - d.h) / 2);
    it.tabStop = d.tab;
    it.group = d.group;
    it.hasBorder = !!d.border;
    it.align = opt.align ?? 'left';
    if (isEditLike(typ) || typ === 'listbox' || typ === 'listedit' || typ === 'comboedit' || typ === 'combobox' || typ === 'table') {
      it.fontBack = COL_WINDOW;
    }
    if (typ === 'table') {
      const t = (opt.titles ?? '').split('\n');
      it.heads = t.length ? t : [''];
      it.hasCaption = it.heads.some((h) => h !== '');
      it.colW = it.heads.map(() => 128);
      it.colAlign = it.heads.map(() => 2);
      it.rows = [it.heads.map(() => '')];
    }
    this.items[id] = it;
    parent.kids.push(id);
    this.build(it);
    (parent.client ?? parent.el).append(it.el);
    this.place(it);
    this.applyFont(it);
    this.id = id;
    return id;
  }

  newWindow(ro: boolean): number {
    const id = this.alloc();
    const pid = this.dialogParent;
    const parent = this.items[pid]!;
    if (pid === 0) this.sync0();
    const it = this.blank(id, pid, ro ? 'windowro' : 'window');
    it.hasBorder = true;
    it.hasCaption = true;
    it.left = parent.left;
    it.top = parent.top;
    it.width = parent.width;
    it.height = parent.height;
    if (it.width >= 2 * CELL) {
      it.left += CELL / 2;
      it.width -= CELL;
    }
    if (it.height >= 2 * CELL) {
      it.top += CELL / 2;
      it.height -= CELL;
    }
    this.clientOf(it);
    parent.disable = true;
    this.markDisabled(parent);
    this.items[id] = it;
    parent.kids.push(id);
    this.buildWindow(it);
    this.stage.el.append(it.el);
    this.place(it);
    this.applyFont(it);
    this.dialogParent = id;
    this.focus = id;
    this.id = id;
    return id;
  }

  private clientOf(it: Item) {
    const b = it.hasBorder ? 2 * BORDER : 0;
    const c = it.hasCaption ? CAPTION : 0;
    it.cw = Math.max(0, it.width - b);
    it.ch = Math.max(0, it.height - b - c);
  }

  private markDisabled(it: Item) {
    if (it.id === 0) this.stage.setClientDisabled(it.disable);
    else it.el.classList.toggle('wdis', it.disable);
  }

  private buildWindow(it: Item) {
    const el = document.createElement('div');
    el.className = 'wwin';
    el.style.zIndex = String(++this.z);
    const title = document.createElement('div');
    title.className = 'wtitle';
    const t = document.createElement('span');
    title.append(t);
    if (it.typ === 'window') {
      const x = document.createElement('button');
      x.className = 'wclose';
      x.textContent = '✕';
      x.addEventListener('click', () => this.closeRequest(it.id));
      title.append(x);
    }
    const client = document.createElement('div');
    client.className = 'wclient';
    el.append(title, client);
    it.el = el;
    it.client = client;
    // přesun okna tažením za titulek
    title.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      const sx = e.clientX - it.left;
      const sy = e.clientY - it.top;
      const mv = (ev: MouseEvent) => {
        it.left = Math.round(ev.clientX - sx);
        it.top = Math.round(ev.clientY - sy);
        this.place(it);
      };
      const up = () => {
        window.removeEventListener('mousemove', mv);
        window.removeEventListener('mouseup', up);
      };
      window.addEventListener('mousemove', mv);
      window.addEventListener('mouseup', up);
    });
    client.addEventListener('mousemove', (e) => {
      if (this.dialogParent !== it.id) return;
      const r = client.getBoundingClientRect();
      this.stage.setMouse((e.clientX - r.left) / CELL, (it.ch - (e.clientY - r.top)) / CELL);
    });
    client.addEventListener('mousedown', (e) => {
      if (this.dialogParent !== it.id || (e.target as HTMLElement).closest('.wc')) return;
      this.stage.mouseDown(e.button);
    });
    client.addEventListener('focusin', this.onFocusIn);
    el.addEventListener('mousedown', () => {
      if (!it.alwaysTop) el.style.zIndex = String(++this.z);
    });
  }

  /** Žádost o zavření okna (křížek). Vrací true, když okno zavřít nejde (program dostane požadavek). */
  private closeRequest(id: number): boolean {
    const it = this.get(id);
    if (!it) return false;
    if (it.disable) return true;
    if (it.mayClose) {
      if (id === 0) return false;
      this.del(id);
      return true;
    }
    // program předchozí požadavek nepřevzal (např. během úvodu ho netestuje) – zavřít hned
    if (this.reqClose && id === 0) return false;
    this.reqClose = true;
    return true;
  }

  private setDialog(on: boolean) {
    if (this.dialogMode === on) return;
    this.dialogMode = on;
    this.stage.setDialogMode(on, this.dialogGraph);
  }

  setDialogGraph(on: boolean) {
    this.dialogGraph = on;
    this.stage.setDialogMode(this.dialogMode, on);
  }

  // ------------------------------------------------------------ stavba prvků

  private build(it: Item) {
    const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '') => {
      const e = document.createElement(tag);
      e.className = ('wc ' + cls).trim();
      return e;
    };
    const click = () => this.clicked(it);
    const changed = () => {
      if (this.filling) return;
      this.clicked(it);
    };
    switch (it.typ) {
      case 'button':
      case 'defbutton':
      case 'buttonicon':
      case 'check2': {
        const b = mk('button', 'wbtn' + (it.typ === 'defbutton' ? ' wdef' : '') + (it.typ === 'buttonicon' ? ' wicobtn' : ''));
        b.type = 'button';
        b.addEventListener('click', click);
        it.el = it.ctl = b;
        break;
      }
      case 'check':
      case 'check3':
      case 'radio':
      case 'radio2': {
        const l = mk('label', 'wchk');
        const i = document.createElement('input');
        i.type = isRadio(it.typ) ? 'radio' : 'checkbox';
        const s = document.createElement('span');
        l.append(i, s);
        i.addEventListener('click', (e) => {
          if (it.typ === 'check3') {
            // automatický 3-stavový box: nezapnuto → zapnuto → neurčito → nezapnuto
            e.preventDefault();
            setTimeout(() => {
              if (it.check3) {
                it.check3 = false;
                it.check = false;
              } else if (it.check) {
                it.check = false;
                it.check3 = true;
              } else it.check = true;
              this.paintCheck(it);
              this.clicked(it);
            });
            return;
          }
          if (isRadio(it.typ)) {
            const was = it.check;
            this.radioSet(it.id);
            if (!was) this.clicked(it);
            return;
          }
          it.check = i.checked;
          this.clicked(it);
        });
        it.el = l;
        it.ctl = i;
        break;
      }
      case 'group': {
        const f = mk('fieldset', 'wgroup');
        f.append(document.createElement('legend'));
        it.el = f;
        break;
      }
      case 'edit': {
        const i = mk('input', 'wedit');
        i.type = 'text';
        i.spellcheck = false;
        i.addEventListener('input', changed);
        it.el = it.ctl = i;
        break;
      }
      case 'memo':
      case 'richedit':
      case 'richmemo': {
        const t = mk('textarea', 'wmemo');
        t.spellcheck = false;
        if (it.typ === 'richmemo') t.wrap = 'off';
        t.addEventListener('input', changed);
        it.el = it.ctl = t;
        break;
      }
      case 'listbox': {
        const s = mk('select', 'wlist');
        s.size = 2;
        s.addEventListener('change', changed);
        it.el = it.ctl = s;
        break;
      }
      case 'combobox': {
        const s = mk('select', 'wcombo');
        s.addEventListener('change', changed);
        it.el = it.ctl = s;
        break;
      }
      case 'comboedit':
      case 'listedit': {
        const d = mk('div', it.typ === 'listedit' ? 'wlistedit' : 'wcomboedit');
        const i = document.createElement('input');
        i.type = 'text';
        i.spellcheck = false;
        const s = document.createElement('select');
        if (it.typ === 'listedit') s.size = 2;
        else s.innerHTML = '<option></option>';
        i.addEventListener('input', changed);
        s.addEventListener('change', () => {
          const o = s.selectedOptions[0];
          if (it.typ === 'comboedit') {
            const k = s.selectedIndex - 1;
            if (k >= 0) i.value = this.listOf(it)[k] ?? '';
            s.selectedIndex = 0;
            it.pos = k;
          } else if (o) i.value = o.text;
          changed();
        });
        d.append(i, s);
        it.el = d;
        it.ctl = i;
        break;
      }
      case 'text': {
        const d = mk('div', 'wtext');
        d.addEventListener('click', click);
        it.el = d;
        break;
      }
      case 'icon':
      case 'pic': {
        const d = mk('div', it.typ === 'icon' ? 'wicon' : 'wpic');
        d.addEventListener('click', click);
        it.el = d;
        break;
      }
      case 'progress': {
        const d = mk('div', 'wprog');
        d.append(document.createElement('div'));
        it.el = d;
        break;
      }
      case 'htrack':
      case 'vtrack': {
        const r = mk('input', 'wtrack' + (it.typ === 'vtrack' ? ' wvert' : ''));
        r.type = 'range';
        r.min = '0';
        r.max = '100';
        r.value = '0';
        r.addEventListener('input', () => {
          it.pos = Number(r.value) / 100;
          this.clicked(it, true);
        });
        it.el = it.ctl = r;
        break;
      }
      case 'hscroll':
      case 'vscroll': {
        const d = mk('div', it.typ === 'hscroll' ? 'wscroll wh' : 'wscroll wv');
        d.tabIndex = 0;
        d.append(document.createElement('div'));
        d.addEventListener('scroll', () => {
          if (this.filling) return;
          const h = it.typ === 'hscroll';
          const max = h ? d.scrollWidth - d.clientWidth : d.scrollHeight - d.clientHeight;
          const p = max > 0 ? (h ? d.scrollLeft : d.scrollTop) / max : 0;
          if (Math.abs(p - it.pos) > 1e-9) {
            it.pos = Math.round(p * 1e4) / 1e4;
            this.clicked(it, true);
          }
        });
        it.el = it.ctl = d;
        it.page = 0.1;
        break;
      }
      case 'tabs': {
        const d = mk('div', 'wtabs');
        d.tabIndex = 0;
        d.append(Object.assign(document.createElement('div'), { className: 'wtabbar' }), Object.assign(document.createElement('div'), { className: 'wtabbody' }));
        it.el = it.ctl = d;
        break;
      }
      case 'table': {
        const d = mk('div', 'wtable');
        d.tabIndex = 0;
        d.append(document.createElement('table'));
        it.el = it.ctl = d;
        this.paintTable(it);
        break;
      }
      default:
        it.el = mk('div');
    }
    it.el.dataset.id = String(it.id);
    it.el.style.display = 'none';
  }

  /** Uživatel změnil prvek: příznak stisku prvku i jeho okna. */
  private clicked(it: Item, toDialogParent = false) {
    it.click = true;
    if (it.typ === 'edit' || isEditLike(it.typ)) it.text = this.readText(it);
    const p = toDialogParent ? this.items[this.dialogParent] : this.items[it.parent];
    if (p) p.click = true;
  }

  private onFocusIn = (e: FocusEvent) => {
    const el = (e.target as HTMLElement).closest?.('[data-id]') as HTMLElement | null;
    if (!el) return;
    const id = Number(el.dataset.id);
    if (this.valid(id)) this.focus = id;
  };

  /** Klávesy v dialogovém režimu: Esc, Enter. Vrací true, když je klávesa zpracovaná. */
  private onKey(e: KeyboardEvent): boolean {
    if (e.key === 'Escape') {
      const b = this.get(this.esc);
      if (b && !b.disable && ['window', 'windowro', 'button', 'defbutton', 'buttonicon', 'check2', 'text', 'icon', 'pic'].includes(b.typ)) {
        b.click = true;
        return true;
      }
      return false;
    }
    if (e.key === 'Enter' && (this.dialogMode || this.dialogParent !== 0)) {
      const f = this.get(this.focus);
      const inCtl = (e.target as HTMLElement).closest?.('.wc');
      if (f && inCtl) {
        if (['button', 'buttonicon', 'check2', 'defbutton'].includes(f.typ)) return false; // tlačítko samo
        if ((f.typ === 'memo' || f.typ === 'richmemo' || f.typ === 'richedit') && !f.disable) return false;
      }
      const p = this.items[this.dialogParent]!;
      for (const k of p.kids) {
        const it = this.items[k];
        if (it && it.typ === 'defbutton' && !it.disable && it.show) {
          e.preventDefault();
          this.focus = k;
          (it.ctl as HTMLElement).focus();
          this.clicked(it);
          return true;
        }
      }
    }
    return false;
  }

  // ------------------------------------------------------------ zobrazení

  /** Umístí prvek podle souřadnic. */
  private place(it: Item) {
    const s = it.el.style;
    if (isWin(it.typ)) {
      if (it.id === 0) return;
      this.clientOf(it);
      s.left = it.left + 'px';
      s.top = it.top + 'px';
      s.width = it.width + 'px';
      s.height = it.height + 'px';
      it.el.classList.toggle('wnoborder', !it.hasBorder);
      it.el.classList.toggle('wnocaption', !it.hasCaption);
      s.display = it.show ? '' : 'none';
      if (it.alwaysTop) s.zIndex = '1000';
      return;
    }
    s.left = it.left + 'px';
    s.top = it.top + 'px';
    s.width = Math.max(0, it.width) + 'px';
    s.height = Math.max(0, it.height) + 'px';
    s.display = it.show ? '' : 'none';
    it.el.classList.toggle('wborder', it.hasBorder);
    if (it.typ === 'combobox' || it.typ === 'comboedit') s.height = Math.min(it.height, 22) + 'px';
    if (it.typ === 'listbox') (it.el as HTMLSelectElement).size = Math.max(2, Math.floor(it.height / 16));
    if (it.typ === 'hscroll' || it.typ === 'vscroll') this.paintScroll(it);
    if (it.typ === 'pic' || it.typ === 'icon') this.paintImage(it);
  }

  private applyFont(it: Item) {
    if (it.typ === 'icon' || it.typ === 'pic') return;
    const s = (it.typ === 'window' || it.typ === 'windowro') && it.client ? it.client.style : it.el.style;
    const h = it.fontH > 0 ? it.fontH : 16;
    s.fontFamily = it.fixed ? (it.serif ? '"Courier New", monospace' : '"Courier New", monospace') : it.serif ? '"Times New Roman", serif' : 'Arial, Helvetica, sans-serif';
    s.fontSize = Math.round(h * 0.86 * 10) / 10 + 'px';
    s.fontWeight = it.bold ? 'bold' : 'normal';
    s.fontStyle = it.italic ? 'italic' : 'normal';
    s.textDecoration = [it.under ? 'underline' : '', it.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none';
    s.color = cssColor(it.fontCol);
    if (it.fontW > 0) s.fontStretch = Math.max(50, Math.min(200, Math.round(it.fontW * 100))) + '%';
    const noBack = ['button', 'defbutton', 'buttonicon', 'check2', 'progress', 'htrack', 'vtrack', 'hscroll', 'vscroll'];
    if (!noBack.includes(it.typ)) s.backgroundColor = it.typ === 'group' ? 'transparent' : cssColor(it.fontBack);
    if (it.typ === 'text') s.textAlign = it.align;
    if (it.angle) s.transform = `rotate(${-it.angle}rad)`;
    else s.transform = '';
    if (it.id !== 0) this.paintText(it);
  }

  /** Zobrazí text prvku. */
  private paintText(it: Item) {
    const t = it.text;
    switch (it.typ) {
      case 'window':
      case 'windowro':
        (it.el.querySelector('.wtitle span') as HTMLElement).textContent = t;
        break;
      case 'button':
      case 'defbutton':
      case 'check2':
        it.el.textContent = t.replace(/&(.)/g, '$1');
        this.paintCheck(it);
        break;
      case 'buttonicon':
        this.paintImage(it);
        break;
      case 'check':
      case 'check3':
      case 'radio':
      case 'radio2':
        (it.el.querySelector('span') as HTMLElement).textContent = t.replace(/&(.)/g, '$1');
        this.paintCheck(it);
        break;
      case 'group':
        (it.el.querySelector('legend') as HTMLElement).textContent = t.replace(/&(.)/g, '$1');
        it.el.querySelector('legend')!.style.display = t ? '' : 'none';
        break;
      case 'text':
        it.el.textContent = t;
        break;
    }
  }

  private paintCheck(it: Item) {
    if (it.ctl instanceof HTMLInputElement) {
      it.ctl.checked = it.check;
      it.ctl.indeterminate = it.check3;
    } else if (it.typ === 'check2' || it.typ === 'buttonicon') {
      it.el.classList.toggle('wpressed', it.check);
      it.el.classList.toggle('wmixed', it.check3);
    } else if (it.typ === 'icon' || it.typ === 'pic') {
      it.el.classList.toggle('wpressed', it.check);
    }
  }

  private paintImage(it: Item) {
    const src = it.typ === 'pic' ? it.pic : it.icon;
    let cv = it.el.querySelector('canvas');
    if (!src) {
      cv?.remove();
      return;
    }
    if (!cv) {
      cv = document.createElement('canvas');
      it.el.append(cv);
    }
    cv.width = src.width;
    cv.height = src.height;
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, cv.width, cv.height);
    c.drawImage(src, 0, 0);
    if (it.typ === 'pic') {
      cv.style.width = it.width + 'px';
      cv.style.height = it.height + 'px';
    }
  }

  private paintScroll(it: Item) {
    const d = it.el;
    const inner = d.firstElementChild as HTMLElement;
    const h = it.typ === 'hscroll';
    const page = Math.max(1e-3, Math.min(1, it.page));
    if (h) {
      inner.style.width = it.width / page + 'px';
      inner.style.height = '1px';
    } else {
      inner.style.height = it.height / page + 'px';
      inner.style.width = '1px';
    }
    this.filling = true;
    requestAnimationFrame(() => {
      const max = h ? d.scrollWidth - d.clientWidth : d.scrollHeight - d.clientHeight;
      if (h) d.scrollLeft = it.pos * max;
      else d.scrollTop = it.pos * max;
      requestAnimationFrame(() => (this.filling = false));
    });
  }

  private paintTabs(it: Item) {
    const bar = it.el.querySelector('.wtabbar')!;
    bar.innerHTML = '';
    it.tabs.forEach((t, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'wtab' + (i === it.tabSel ? ' sel' : '');
      b.textContent = t;
      b.tabIndex = -1;
      b.addEventListener('click', () => {
        if (it.tabSel === i) return;
        it.tabSel = i;
        this.paintTabs(it);
        this.clicked(it);
      });
      bar.append(b);
    });
  }

  private paintTable(it: Item) {
    const tb = it.el.querySelector('table')!;
    tb.innerHTML = '';
    const al = (a: number) => (a === 1 ? 'right' : a === 2 ? 'center' : 'left');
    if (it.hasCaption) {
      const tr = document.createElement('tr');
      it.heads.forEach((h, c) => {
        const th = document.createElement('th');
        th.textContent = h;
        th.style.width = it.colW[c] + 'px';
        th.style.minWidth = it.colW[c] + 'px';
        tr.append(th);
      });
      tb.append(Object.assign(document.createElement('thead'), {}));
      tb.tHead!.append(tr);
    }
    const body = document.createElement('tbody');
    it.rows.forEach((row, r) => {
      const tr = document.createElement('tr');
      if (r === it.tabRowF) tr.className = 'sel';
      row.forEach((v, c) => {
        const td = document.createElement('td');
        td.textContent = v;
        td.style.width = it.colW[c] + 'px';
        td.style.maxWidth = it.colW[c] + 'px';
        td.style.textAlign = al(c === 0 ? 0 : it.colAlign[c]);
        td.addEventListener('click', () => {
          it.tabRow = it.tabRowF = r;
          it.tabCol = c;
          tb.querySelectorAll('tr.sel').forEach((x) => x.classList.remove('sel'));
          tr.classList.add('sel');
          this.clicked(it);
        });
        tr.append(td);
      });
      body.append(tr);
    });
    tb.append(body);
  }

  // ------------------------------------------------------------ rušení

  del(inx: number) {
    if (inx === 0) return;
    if (this.id === inx) this.id = -1;
    const it = this.get(inx);
    if (!it) return;
    const parent = this.items[it.parent];
    if (!isWin(it.typ)) {
      it.el.remove();
      if (parent) parent.kids = parent.kids.filter((k) => k !== inx);
      if (inx === this.focus) this.focus = it.parent;
      if (it.parent === 0 && parent && parent.kids.every((k) => isWin(this.items[k]!.typ))) this.setDialog(false);
    } else {
      for (let i = this.items.length - 1; i >= 0; i--) if (this.items[i] && this.items[i]!.parent === inx) this.del(i);
      it.el.remove();
      if (parent) {
        parent.kids = parent.kids.filter((k) => k !== inx);
        parent.disable = false;
        this.markDisabled(parent);
      }
      this.dialogParent = it.parent;
      this.focus = it.parent;
      this.reqClose = false;
    }
    if (this.esc === inx) this.esc = -1;
    this.items[inx] = null;
    this.free.push(inx);
  }

  // ------------------------------------------------------------ souřadnice

  private parentCH(it: Item): number {
    if (isWin(it.typ)) return this.screenH();
    if (it.parent === 0) this.sync0();
    return this.items[it.parent]?.ch ?? 0;
  }

  getX() {
    const it = this.cur();
    if (it?.id === 0) this.sync0();
    return it ? it.left / CELL : 0;
  }
  getY() {
    const it = this.cur();
    if (!it) return 0;
    if (it.id === 0) this.sync0();
    return (this.parentCH(it) - it.top - it.height) / CELL;
  }
  getW() {
    const it = this.cur();
    if (it?.id === 0) this.sync0();
    return it ? it.width / CELL : this.screenW() / CELL;
  }
  getH() {
    const it = this.cur();
    if (it?.id === 0) this.sync0();
    return it ? it.height / CELL : this.screenH() / CELL;
  }
  getWInt() {
    const it = this.cur();
    if (it?.id === 0) this.sync0();
    return it ? it.cw / CELL : this.screenW() / CELL;
  }
  getHInt() {
    const it = this.cur();
    if (it?.id === 0) this.sync0();
    return it ? it.ch / CELL : this.screenH() / CELL;
  }

  private moved(it: Item) {
    if (it.id === 0) {
      this.stage.setClientSize(Math.max(1, it.cw), Math.max(1, it.ch));
      return;
    }
    this.place(it);
  }

  setX(v: number) {
    const it = this.cur();
    if (!it) return;
    if (it.id === 0) this.sync0();
    it.left = Math.round(v * CELL);
    this.moved(it);
  }
  setY(v: number) {
    const it = this.cur();
    if (!it) return;
    if (it.id === 0) this.sync0();
    it.top = this.parentCH(it) - it.height - Math.round(v * CELL);
    this.moved(it);
  }
  setW(v: number, inner = false) {
    const it = this.cur();
    if (!it) return;
    if (it.id === 0) this.sync0();
    const dw = Math.round(v * CELL) - (inner ? it.cw : it.width);
    if (!dw) return;
    it.width += dw;
    it.cw += dw;
    this.moved(it);
  }
  setH(v: number, inner = false) {
    const it = this.cur();
    if (!it) return;
    if (it.id === 0) this.sync0();
    const dh = Math.round(v * CELL) - (inner ? it.ch : it.height);
    if (!dh) return;
    it.height += dh;
    it.ch += dh;
    it.top -= dh;
    this.moved(it);
  }

  // ------------------------------------------------------------ text

  private listOf(it: Item): string[] {
    if (it.typ === 'tabs') return it.tabs;
    const s = it.typ === 'listbox' || it.typ === 'combobox' ? (it.el as HTMLSelectElement) : it.el.querySelector('select');
    if (!s) return [];
    const o = [...s.options].map((x) => x.text);
    return it.typ === 'comboedit' ? o.slice(1) : o;
  }

  private readText(it: Item): string {
    switch (it.typ) {
      case 'edit':
      case 'memo':
      case 'richedit':
      case 'richmemo':
        return (it.ctl as HTMLInputElement).value;
      case 'listedit':
      case 'comboedit':
        return (it.ctl as HTMLInputElement).value;
      case 'listbox':
      case 'combobox': {
        const s = it.el as HTMLSelectElement;
        return s.selectedIndex >= 0 ? s.options[s.selectedIndex].text : '';
      }
      case 'tabs':
        return it.tabs[it.tabSel] ?? '';
      case 'table':
        return it.rows[it.tabRow]?.[it.tabCol] ?? '';
      default:
        return it.text;
    }
  }

  getText(): string {
    const it = this.cur();
    if (!it) return '';
    if (it.id === 0) return this.stage.title();
    return this.readText(it);
  }

  setText(t: string) {
    const it = this.cur();
    if (!it) return;
    t = t.replace(/\r\n/g, '\n');
    if (it.id === 0) {
      this.stage.setTitle(t);
      return;
    }
    this.filling = true;
    switch (it.typ) {
      case 'edit':
      case 'memo':
      case 'richedit':
      case 'richmemo': {
        const c = it.ctl as HTMLInputElement;
        if (it.typ === 'richedit' || it.typ === 'richmemo') t = rtfToText(t);
        if (c.value !== t) {
          const p = Math.min(c.selectionStart ?? 0, t.length);
          const st = c.scrollTop;
          c.value = t;
          if (document.activeElement === c) c.setSelectionRange(p, p);
          c.scrollTop = st;
        }
        it.text = t;
        break;
      }
      case 'listedit':
      case 'comboedit':
        (it.ctl as HTMLInputElement).value = t;
        it.text = t;
        break;
      case 'listbox':
      case 'combobox': {
        const s = it.el as HTMLSelectElement;
        const low = t.toLowerCase();
        const k = [...s.options].findIndex((o) => o.text.toLowerCase().startsWith(low));
        if (k >= 0) s.selectedIndex = k;
        break;
      }
      case 'icon':
      case 'pic':
        break;
      case 'tabs':
        break;
      case 'table': {
        this.tabSize(it, it.tabRow + 1);
        if (it.tabCol >= 0 && it.tabCol < it.heads.length && it.tabRow >= 0) {
          it.rows[it.tabRow][it.tabCol] = t;
          this.paintTable(it);
        }
        break;
      }
      default:
        it.text = t;
        this.paintText(it);
    }
    this.filling = false;
  }

  private tabSize(it: Item, rows: number) {
    if (rows > 100000) return;
    while (it.rows.length < rows) it.rows.push(it.heads.map(() => ''));
  }

  // ------------------------------------------------------------ přepínače a stavy

  getVisible() {
    return this.cur()?.show ?? false;
  }
  setVisible(v: boolean | null) {
    const it = this.cur();
    if (!it || it.id === 0) return;
    it.show = v === null ? !it.show : v;
    if (isWin(it.typ)) {
      it.el.style.display = it.show ? '' : 'none';
      if (it.show) it.el.style.zIndex = String(it.alwaysTop ? 1000 : ++this.z);
    } else {
      it.el.style.display = it.show ? '' : 'none';
      if (it.show && (it.typ === 'hscroll' || it.typ === 'vscroll')) this.paintScroll(it);
    }
  }

  getDisable() {
    return this.cur()?.disable ?? false;
  }
  setDisable(v: boolean | null) {
    const it = this.cur();
    if (!it || isWin(it.typ)) return;
    it.disable = v === null ? !it.disable : v;
    if (isEditLike(it.typ)) (it.ctl as HTMLInputElement).readOnly = it.disable;
    else if (it.typ === 'table') it.el.classList.toggle('wdisabled', it.disable);
    else {
      const c = (it.ctl ?? it.el) as HTMLButtonElement;
      if ('disabled' in c) c.disabled = it.disable;
      it.el.classList.toggle('wdisabled', it.disable);
      if (it.typ === 'listedit' || it.typ === 'comboedit') it.el.querySelectorAll('input,select').forEach((x) => ((x as HTMLInputElement).disabled = it.disable));
    }
  }

  getCheck() {
    return this.cur()?.check ?? false;
  }
  setCheck(v: boolean | null) {
    const it = this.cur();
    if (!it) return;
    if (v !== null && it.check === v) return;
    if (isRadio(it.typ) && !it.check) {
      this.radioSet(it.id);
      return;
    }
    if (['check', 'check2', 'check3', 'buttonicon', 'radio', 'radio2', 'icon', 'pic'].includes(it.typ)) {
      it.check = !it.check;
      it.check3 = false;
      this.paintCheck(it);
    }
  }

  getCheck3() {
    return this.cur()?.check3 ?? false;
  }
  setCheck3(v: boolean | null) {
    const it = this.cur();
    if (!it) return;
    if (v !== null && it.check3 === v) return;
    if (['check3', 'buttonicon', 'check2', 'icon', 'pic'].includes(it.typ)) {
      it.check = false;
      it.check3 = !it.check3;
      this.paintCheck(it);
    }
  }

  /** Zapne přepínač a vypne ostatní ve skupině. */
  private radioSet(id: number) {
    const it = this.items[id]!;
    const p = this.items[it.parent];
    if (!p) return;
    const k = p.kids.indexOf(id);
    let a = k;
    while (a > 0 && !(this.items[p.kids[a]]!.group || !isRadio(this.items[p.kids[a]]!.typ))) a--;
    let b = k + 1;
    while (b < p.kids.length && isRadio(this.items[p.kids[b]]!.typ) && !this.items[p.kids[b]]!.group) b++;
    for (let i = a; i < b; i++) {
      const r = this.items[p.kids[i]]!;
      if (!isRadio(r.typ)) continue;
      r.check = r.id === id;
      r.check3 = false;
      this.paintCheck(r);
    }
  }

  getClick(): boolean {
    const it = this.cur();
    if (!it) return false;
    const c = it.click;
    it.click = false;
    return c;
  }

  setFocus(id: number) {
    const it = this.get(id);
    if (!it || isWin(it.typ)) return;
    this.focus = id;
    const c = (it.ctl ?? it.el) as HTMLElement;
    c.focus?.();
  }

  setEsc(id: number) {
    this.esc = this.valid(id) ? id : -1;
  }

  setMayClose(v: boolean) {
    this.items[this.dialogParent]!.mayClose = v;
    this.reqClose = false;
  }
  getMayClose(): boolean {
    const r = this.reqClose;
    this.reqClose = false;
    return r;
  }

  // ------------------------------------------------------------ písmo

  font(prop: 'bold' | 'italic' | 'under' | 'strike' | 'serif' | 'fixed', v: boolean | null) {
    const it = this.cur();
    if (!it) return;
    it[prop] = v === null ? !it[prop] : v;
    this.applyFont(it);
  }
  getFont(prop: 'bold' | 'italic' | 'under' | 'strike' | 'serif' | 'fixed'): boolean {
    return this.cur()?.[prop] ?? false;
  }
  setFontNum(prop: 'fontH' | 'fontW' | 'angle' | 'fontCol' | 'fontBack', v: number) {
    const it = this.cur();
    if (!it) return;
    if (prop === 'fontH') v = Math.abs(Math.round(v * CELL));
    if (prop === 'fontCol' || prop === 'fontBack') v = Math.round(v) & 0xffffff;
    it[prop] = v;
    this.applyFont(it);
  }
  getFontNum(prop: 'fontH' | 'fontW' | 'angle' | 'fontCol' | 'fontBack'): number {
    const it = this.cur();
    if (!it) return prop === 'fontBack' ? COL_FACE : prop === 'fontCol' ? COL_TEXT : 0;
    return prop === 'fontH' ? it.fontH / CELL : it[prop];
  }

  // ------------------------------------------------------------ seznamy, pozice

  listAdd(t: string) {
    const it = this.cur();
    if (!it) return;
    if (it.typ === 'tabs') {
      it.tabs.push(t);
      if (it.tabSel < 0) it.tabSel = 0;
      this.paintTabs(it);
      return;
    }
    const s = it.typ === 'listbox' || it.typ === 'combobox' ? (it.el as HTMLSelectElement) : ['listedit', 'comboedit'].includes(it.typ) ? it.el.querySelector('select') : null;
    if (!s) return;
    const o = document.createElement('option');
    o.text = t;
    s.add(o);
    if (it.typ === 'combobox' && s.options.length === 1) s.selectedIndex = -1;
  }

  listClear() {
    const it = this.cur();
    if (!it) return;
    if (it.typ === 'tabs') {
      it.tabs = [];
      it.tabSel = -1;
      this.paintTabs(it);
    } else if (it.typ === 'table') {
      it.rows = [it.heads.map(() => '')];
      it.tabRow = it.tabRowF = it.tabCol = 0;
      this.paintTable(it);
    } else {
      const s = it.typ === 'listbox' || it.typ === 'combobox' ? (it.el as HTMLSelectElement) : it.el.querySelector('select');
      if (!s) return;
      s.innerHTML = it.typ === 'comboedit' ? '<option></option>' : '';
      if (it.typ === 'comboedit') it.pos = -1;
    }
  }

  getPos(): number {
    const it = this.cur();
    if (!it) return 0;
    switch (it.typ) {
      case 'htrack':
        return Number((it.ctl as HTMLInputElement).value) / 100;
      case 'vtrack':
        return Number((it.ctl as HTMLInputElement).value) / 100;
      case 'progress':
        return Math.round(it.pos * 100) / 100;
      case 'listbox':
      case 'combobox':
        return (it.el as HTMLSelectElement).selectedIndex;
      case 'listedit': {
        const s = it.el.querySelector('select')!;
        return s.selectedIndex;
      }
      case 'comboedit': {
        const v = (it.ctl as HTMLInputElement).value;
        const k = this.listOf(it).indexOf(v);
        return k;
      }
      case 'tabs':
        return it.tabSel;
      case 'edit': {
        const c = it.ctl as HTMLInputElement;
        return c.selectionStart ?? 0;
      }
      case 'memo':
      case 'richedit':
      case 'richmemo': {
        const c = it.ctl as HTMLTextAreaElement;
        return c.value.slice(0, c.selectionStart ?? 0).split('\n').length - 1;
      }
      case 'table':
        return it.tabRowF;
      case 'hscroll':
      case 'vscroll':
        return it.pos;
    }
    return 0;
  }

  setPos(v: number) {
    const it = this.cur();
    if (!it) return;
    this.filling = true;
    const n = Math.round(v);
    switch (it.typ) {
      case 'htrack':
      case 'vtrack':
      case 'progress': {
        const p = Math.max(0, Math.min(100, Math.round(v * 100)));
        it.pos = p / 100;
        if (it.typ === 'progress') (it.el.firstElementChild as HTMLElement).style.width = p + '%';
        else (it.ctl as HTMLInputElement).value = String(p);
        break;
      }
      case 'listbox':
      case 'combobox':
        (it.el as HTMLSelectElement).selectedIndex = n;
        break;
      case 'listedit': {
        const s = it.el.querySelector('select')!;
        s.selectedIndex = n;
        (it.ctl as HTMLInputElement).value = s.selectedIndex >= 0 ? s.options[s.selectedIndex].text : '';
        break;
      }
      case 'comboedit':
        (it.ctl as HTMLInputElement).value = this.listOf(it)[n] ?? '';
        break;
      case 'tabs':
        if (n !== it.tabSel) {
          it.tabSel = n >= 0 && n < it.tabs.length ? n : -1;
          this.paintTabs(it);
        }
        break;
      case 'edit': {
        const c = it.ctl as HTMLInputElement;
        const p = Math.max(0, Math.min(c.value.length, n));
        c.setSelectionRange(p, p);
        break;
      }
      case 'memo':
      case 'richedit':
      case 'richmemo': {
        const c = it.ctl as HTMLTextAreaElement;
        const lines = c.value.split('\n');
        const sel = c.selectionStart ?? 0;
        const before = c.value.slice(0, sel).split('\n');
        const col = before[before.length - 1].length;
        const r = Math.max(0, Math.min(lines.length - 1, n));
        let idx = 0;
        for (let i = 0; i < r; i++) idx += lines[i].length + 1;
        idx = Math.min(idx + Math.min(col, lines[r].length), c.value.length);
        c.setSelectionRange(idx, idx);
        break;
      }
      case 'table':
        if (n !== it.tabRow || n !== it.tabRowF) {
          it.tabRow = n;
          if (it.tabCol >= 0 && it.tabCol < it.heads.length) {
            it.tabRowF = n;
            this.tabSize(it, n + 1);
            this.paintTable(it);
          }
        }
        break;
      case 'hscroll':
      case 'vscroll':
        it.pos = Math.max(0, Math.min(1, v));
        this.paintScroll(it);
        break;
    }
    if (it.typ !== 'hscroll' && it.typ !== 'vscroll') this.filling = false;
  }

  getPos2(): number {
    const it = this.cur();
    if (!it) return 0;
    switch (it.typ) {
      case 'memo':
      case 'richedit':
      case 'richmemo': {
        const c = it.ctl as HTMLTextAreaElement;
        const b = c.value.slice(0, c.selectionStart ?? 0).split('\n');
        return b[b.length - 1].length;
      }
      case 'table':
        return it.tabCol;
      case 'hscroll':
      case 'vscroll':
        return it.page;
    }
    return 0;
  }

  setPos2(v: number) {
    const it = this.cur();
    if (!it) return;
    switch (it.typ) {
      case 'memo':
      case 'richedit':
      case 'richmemo': {
        const c = it.ctl as HTMLTextAreaElement;
        const sel = c.selectionStart ?? 0;
        const start = c.value.lastIndexOf('\n', sel - 1) + 1;
        let end = c.value.indexOf('\n', start);
        if (end < 0) end = c.value.length;
        const p = Math.max(start, Math.min(end, start + Math.round(v)));
        c.setSelectionRange(p, p);
        break;
      }
      case 'table':
        it.tabCol = Math.round(v);
        break;
      case 'hscroll':
      case 'vscroll':
        it.page = Math.max(1 / 1000, Math.min(1, v));
        this.paintScroll(it);
        break;
    }
  }

  tableWidth(v?: number): number {
    const it = this.cur();
    if (!it || it.typ !== 'table' || it.tabCol < 0 || it.tabCol >= it.heads.length) return 0;
    if (v !== undefined) {
      it.colW[it.tabCol] = Math.max(0, Math.round(v * CELL));
      this.paintTable(it);
    }
    return it.colW[it.tabCol] / CELL;
  }
  tableAlign(v?: number): number {
    const it = this.cur();
    if (!it || it.typ !== 'table' || it.tabCol < 0 || it.tabCol >= it.heads.length) return 0;
    if (v !== undefined) {
      it.colAlign[it.tabCol] = Math.round(v) & 3;
      this.paintTable(it);
    }
    return it.colAlign[it.tabCol];
  }

  // ------------------------------------------------------------ obrázky, rámeček, okno

  setIcon(c: HTMLCanvasElement | null) {
    const it = this.cur();
    if (!it) return;
    it.icon = c;
    if (it.typ === 'icon' || it.typ === 'buttonicon') this.paintImage(it);
  }
  setPic(c: HTMLCanvasElement | null) {
    const it = this.cur();
    if (!it) return;
    it.pic = c;
    if (it.typ === 'pic') this.paintImage(it);
  }

  getFlag(prop: 'hasBorder' | 'hasCaption' | 'hasSize' | 'alwaysTop'): boolean {
    return this.cur()?.[prop] ?? false;
  }
  setFlag(prop: 'hasBorder' | 'hasCaption' | 'hasSize' | 'alwaysTop', v: boolean) {
    const it = this.cur();
    if (!it || it[prop] === v) return;
    if (prop === 'alwaysTop' && !isWin(it.typ)) return;
    if (isWin(it.typ)) {
      // vnitřek okna zůstává, mění se vnější rozměr
      if (it.id === 0) this.sync0();
      const cw = it.cw;
      const ch = it.ch;
      it[prop] = v;
      const b = it.hasBorder ? 2 * BORDER : 0;
      const c = it.hasCaption ? CAPTION : 0;
      it.width = cw + b;
      it.height = ch + b + c;
      if (it.id === 0) this.stage.setFrame(it.hasBorder, it.hasCaption);
      else this.place(it);
      return;
    }
    it[prop] = v;
    this.place(it);
  }

  /** Test myši v prvku (souřadnice jako MOUSE_X/Y). */
  mouseIn(id: number, mx: number, my: number): boolean {
    if (id < 0) return true;
    const it = this.get(id);
    if (!it || id === 0) return !!it;
    const ch = this.parentCH(it);
    const x1 = it.left / CELL;
    const x2 = (it.left + it.width) / CELL;
    const y1 = (ch - it.top - it.height) / CELL;
    const y2 = (ch - it.top) / CELL;
    return mx >= x1 && mx < x2 && my >= y1 && my < y2;
  }

  /** Hlavní okno se smí měnit podle velikosti plochy, dokud program sám nezměnil jeho rozměry. */
  mainSized(): boolean {
    return this.stage.clientCustom;
  }
}
