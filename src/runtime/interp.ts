// Interpret programu Petra. Prochází strom programu přímo (bez překladu) a vykonává
// příkazy asynchronně, aby šlo čekat na pohyb sprajtů, klávesy a vstup z konzoly.
// Sémantika prvků vychází ze zavaděče Petra (Loader/Exec*.cpp).
import { CLASS_SET, CLS, DEFAULTS, ID, PR, el, keyOf } from '../elements';
import { vkOfElement } from '../keys';
import type { FncValue, MapValue, PNode, Program } from '../model';
import type { Debugger } from './debugger';
import {
  EMPTY_SOUND, SoundEngine, addSounds, conv16Bit, conv8Bit, convMono, convRate, convSpeed, convStereo, encodeWav, loadPcm,
  pcmFromBytes, pcmLen, soundOf, tonGen, type Pcm, type SoundVal,
} from './audio';
import { MusicPlayer } from './midi';
import { loadSong, musicBytes, musicOf, type MusicVal } from './music';
import { decodeCp1250, encodeCp1250, normPath, vfs } from './vfs';
import { CELL, Stage, type SpriteState } from './stage';
import { WinUI, type Typ } from './winui';
import { registerD3D, waitWith3D } from './d3dcmd';
import { registerNet, releaseComm } from './netcmd';
import { registerMisc } from './misccmd';

export interface IconVal {
  key: string; // identita předmětu (pro porovnání)
  canvas: HTMLCanvasElement;
}

export interface MapVal {
  w: number;
  h: number;
  cells: IconVal[];
  params: number[];
}

export interface PicVal {
  key: string;
  canvas: HTMLCanvasElement;
}

/** Přístup interpretu k programu a připraveným datům. */
export interface RunEnv {
  prog: Program;
  resolve(id: string): PNode | undefined;
  /** Hodnoty globálních definic připravené před spuštěním (předměty, plochy, sprajty…). */
  initial: Map<string, any>;
  emptyIcon: IconVal;
  sprites: [SpriteState, SpriteState];
  mainMapId: string;
}

export class RunError extends Error {
  constructor(msg: string, public nodeId?: string) {
    super(msg);
  }
}
class BreakSignal {}
class ExitSignal {}
class StopSignal {}

type Frame = Map<string, any>;

const K = (k: string) => ID(k);

/** Prvky, které interpret umí. Ostatní jsou v Základních prvcích zobrazené šedě. */
export const IMPLEMENTED = new Set<number>();

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Napojení 3D grafiky (d3dcmd.ts): vykreslení scény při čekání a úklid po skončení programu. */
const hooks: { render: ((it: Interp) => boolean) | null; stop: ((it: Interp) => void) | null } = { render: null, stop: null };

function colorCss(c: number): string {
  const v = Math.round(c) >>> 0;
  const r = v & 255;
  const g = (v >>> 8) & 255;
  const b = (v >>> 16) & 255;
  const a = 255 - ((v >>> 24) & 255);
  return `rgba(${r},${g},${b},${a / 255})`;
}

export function formatNum(n: number): string {
  if (!isFinite(n)) return n > 0 ? '+∞' : n < 0 ? '-∞' : '?';
  const s = String(Number(n.toPrecision(15)));
  return s.replace('e+', 'e');
}

function parseNum(s: string): number {
  // šestnáctkové ($) a dvojkové (%) číslo jako Double() v Petrovi (znaménko se u nich neuplatní)
  const m = s.match(/^[\s+-]*([$%])[ \t]*([0-9a-fA-F]*)/);
  if (m) {
    let r = 0;
    for (const ch of m[2]) {
      const d = parseInt(ch, 16);
      if (m[1] === '%' && d > 1) break;
      r = r * (m[1] === '$' ? 16 : 2) + d;
    }
    return r;
  }
  const v = parseFloat(s.trim().replace(',', '.').replace(/\s/g, ''));
  return isNaN(v) ? 0 : v;
}

const SPRITE_PARTS: Record<string, string> = {
  SPRITE_X: 'x',
  SPRITE_Y: 'y',
  SPRITE_SMER: 'smer',
  SPRITE_MOVE: 'move',
  SPRITE_VISIBLE: 'vis',
  SPRITE_FAZE: 'faze',
  SPRITE_STATUS: 'status',
};

function cloneMap(m: MapVal): MapVal {
  return { w: m.w, h: m.h, cells: m.cells.slice(), params: m.params.slice() };
}

function wrap(i: number, size: number) {
  return ((i % size) + size) % size;
}

/** Počet záznamů seznamu: číslice jako potomci, jinak číslo na začátku popisu. */
function listSizeOf(n: PNode): number {
  let t = '';
  for (const c of n.children) if (!c.off && /^[0-9]$/.test(keyOf(c.fn))) t += keyOf(c.fn);
  if (!t) t = (n.name ?? '').match(/^\s*\d+/)?.[0] ?? '0';
  return parseInt(t, 10) || 0;
}

function eqNum(a: number, b: number) {
  return a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b));
}

// ------------------------------------------------------------------ handlers

type Cmd = (this: Interp, n: PNode, f: Frame) => Promise<void> | void;
type Exp = (this: Interp, n: PNode, f: Frame) => Promise<any> | any;

const CMD: Record<string, Cmd> = {};
const EXP: Record<string, Exp> = {};

function cmd(keys: string | string[], h: Cmd) {
  for (const k of [keys].flat()) {
    CMD[k] = h;
    IMPLEMENTED.add(K(k));
  }
}
function exp(keys: string | string[], h: Exp) {
  for (const k of [keys].flat()) {
    EXP[k] = h;
    IMPLEMENTED.add(K(k));
  }
}
/** Prvky, které jsou jen parametry nebo skupiny (fungují díky rodiči). */
function part(keys: string[]) {
  for (const k of keys) IMPLEMENTED.add(K(k));
}

export interface WatchRow {
  scope: 'global' | 'local';
  id: string;
  name: string;
  value: string;
  img?: HTMLCanvasElement;
}

function watchValue(fn: number, v: any): { value: string; img?: HTMLCanvasElement } {
  if (v == null) return { value: '–' };
  if (typeof v === 'number') return { value: formatNum(v) };
  if (typeof v === 'boolean') return { value: v ? 'ano' : 'ne' };
  if (typeof v === 'string') {
    const t = v.replace(/\r?\n/g, '⏎');
    return { value: '„' + (t.length > 60 ? t.slice(0, 60) + '…' : t) + '“' };
  }
  if (fn === CLS.MAP && v.cells) return { value: `plocha ${v.w} × ${v.h}` };
  if (fn === CLS.SPRITE && v.mesh) {
    const s = v as SpriteState;
    return { value: `x ${formatNum(Math.round(s.x * 100) / 100)}, y ${formatNum(Math.round(s.y * 100) / 100)}${s.visible ? '' : ', skrytý'}${s.steps > 0 ? ', v pohybu' : ''}` };
  }
  if (v.canvas) {
    const c = v.canvas as HTMLCanvasElement;
    return { value: fn === CLS.ICON ? 'předmět' : `obrázek ${formatNum(c.width / CELL)} × ${formatNum(c.height / CELL)}`, img: c };
  }
  return { value: typeof v === 'object' ? el(fn).name : String(v) };
}

export class Interp {
  globals = new Map<string, any>();
  /** Ladění (zarážky, krokování); hloubka vnoření volání funkcí. */
  dbg: Debugger | null = null;
  /** Příznak chyby souborových operací (prvek „chyba souborů“). */
  fileError = false;
  depth = 0;
  private ops = 0;
  private stopped = false;
  snd = new SoundEngine();
  mus = new MusicPlayer();
  backColor = 0;
  areaWidth = 0;
  retCode = 0;

  /** Proměnná v seznamu → id seznamu; části seznamu (počet, index, inkrementace) → seznam. */
  private listOf = new Map<string, string>();
  private listPart = new Map<string, { list: string; kind: 'size' | 'index' | 'auto' }>();
  /** Části sprajtu (souřadnice, směr, viditelnost…) → id sprajtu. */
  private spritePart = new Map<string, { sprite: string; kind: string }>();

  /** Okna a ovládací prvky (etapa 8). */
  win: WinUI;

  constructor(public env: RunEnv, public stage: Stage) {
    this.win = new WinUI(stage);
    for (const [k, v] of env.initial) this.globals.set(k, v);
    // výchozí hodnoty globálních proměnných a seznamy (místní proměnné funkcí řeší call)
    this.initDefs(env.prog.global, this.globals);
  }

  /** Připraví proměnné definic do úložiště (globální nebo rámec funkce). Vrací proměnné podle režimu. */
  private initDefs(l: PNode[], store: Map<string, any>, list: { id: string; size: number } | null = null, out?: (d: PNode) => void) {
    for (const d of l) {
      if (d.ref || d.role === 'in' || d.role === 'out') {
        if (d.role) this.initDefs(d.children, store, list, out);
        continue;
      }
      if (d.fn === CLS.LIST) {
        const sizeNode = d.children.find((c) => c.fn === K('LIST_SIZE'));
        const size = Math.max(0, Math.round(sizeNode ? listSizeOf(sizeNode) : 0));
        const part = (k: string) => d.children.find((c) => c.fn === K(k))?.value;
        const i0 = typeof part('LIST_INDEX') === 'number' ? Math.round(part('LIST_INDEX')) : 0;
        const a0 = typeof part('LIST_AUTO') === 'number' ? part('LIST_AUTO') : 0;
        store.set(d.id, { index: size > 0 ? wrap(i0, size) : 0, size, auto: a0 });
        for (const c of d.children) {
          const kind = c.fn === K('LIST_SIZE') ? 'size' : c.fn === K('LIST_INDEX') ? 'index' : c.fn === K('LIST_AUTO') ? 'auto' : null;
          if (kind) this.listPart.set(c.id, { list: d.id, kind });
        }
        this.initDefs(d.children, store, { id: d.id, size }, out);
        continue;
      }
      if (d.fn === CLS.GROUP) {
        this.initDefs(d.children, store, list, out);
        continue;
      }
      if (d.fn === CLS.FNC || !CLASS_SET.has(d.fn)) continue;
      if (d.fn === CLS.SPRITE)
        for (const c of d.children) {
          const kind = SPRITE_PARTS[keyOf(c.fn)];
          if (kind) this.spritePart.set(c.id, { sprite: d.id, kind });
        }
      const base = store.has(d.id) ? store.get(d.id) : this.defaultFor(d);
      if (list) {
        this.listOf.set(d.id, list.id);
        const isSprite = base && base.mesh;
        store.set(d.id, Array.from({ length: Math.max(1, list.size) }, (_, i) => (isSprite && i ? this.stage.cloneSprite(base) : base)));
      } else store.set(d.id, base);
      out?.(d);
    }
  }

  /** Index záznamu seznamu s automatickou inkrementací (jako CBufList::AutoIncInx). */
  private listIndex(listId: string, f: Frame): number {
    const ls = this.store(listId, f).get(listId) as { index: number; size: number; auto: number } | undefined;
    if (!ls || ls.size <= 0) return 0;
    const r = ls.index;
    if (ls.auto) ls.index = wrap(r + ls.auto, ls.size);
    return r;
  }

  /** Přehled proměnných pro sledování při ladění: globální a místní (rámec f). */
  watch(f: Frame | null): WatchRow[] {
    const rows: WatchRow[] = [];
    const add = (scope: WatchRow['scope'], store: Frame) => {
      for (const [id, raw] of store) {
        const d = this.env.resolve(id);
        if (!d || d.fn === CLS.FNC) continue;
        let v = raw;
        let name = d.name || el(d.fn).name;
        if (d.fn === CLS.LIST) {
          rows.push({ scope, id, name, value: `index ${raw.index} z ${raw.size}` + (raw.auto ? `, krok ${formatNum(raw.auto)}` : '') });
          continue;
        }
        const lid = this.listOf.get(id);
        if (lid && Array.isArray(raw)) {
          const ls = store.get(lid);
          const i = ls?.index ?? 0;
          v = raw[i];
          name += ` [${i}]`;
        }
        rows.push({ scope, id, name, ...watchValue(d.fn, v) });
      }
    };
    add('global', this.globals);
    if (f && f !== this.globals) add('local', f);
    return rows;
  }

  /** Konec programu: síťová hra, UDP a porty se uzavřou (okno může zůstat otevřené). */
  endComm() {
    releaseComm(this);
  }

  stop() {
    this.stopped = true;
    releaseComm(this);
    hooks.stop?.(this);
    this.dbg?.release();
    this.snd.destroy();
    this.mus.destroy();
  }

  get map(): MapVal {
    return this.globals.get(this.env.mainMapId);
  }

  async run(): Promise<void> {
    const main = this.findMain();
    if (!main) throw new RunError('Program nemá hlavní funkci');
    this.redrawMap();
    try {
      await this.call(main, [], new Map());
    } catch (e) {
      if (e instanceof StopSignal) return;
      throw e;
    }
  }

  private findMain(): PNode | undefined {
    let found: PNode | undefined;
    const rec = (l: PNode[]) =>
      l.forEach((n) => {
        if (n.role === 'main') found = n;
        rec(n.children);
      });
    rec(this.env.prog.global);
    return found;
  }

  // ------------------------------------------------------------ obecné

  private async tick() {
    if (this.stopped) throw new StopSignal();
    if (++this.ops % 2000 === 0) {
      await sleep(0);
      if (this.stopped) throw new StopSignal();
    }
  }

  /** Aktivní potomci (bez vypnutých a komentářů). */
  kids(n: PNode): PNode[] {
    return n.children.filter((c) => !c.off && c.fn !== K('COMMENT'));
  }

  sub(n: PNode, key: string): PNode | undefined {
    const id = K(key);
    return n.children.find((c) => c.fn === id && !c.off);
  }

  def(key: string, sub: string): any {
    return DEFAULTS[key]?.[sub];
  }

  /** Hodnota parametru (podřízeného prvku) jako číslo, jinak výchozí hodnota. */
  async pnum(n: PNode, sub: string, f: Frame, dflt?: number): Promise<number> {
    const s = this.sub(n, sub);
    const a = s && this.kids(s)[0];
    if (a) return this.num(a, f);
    const d = this.def(keyOf(n.fn), sub);
    return typeof d === 'number' ? d : (dflt ?? 0);
  }

  async pbool(n: PNode, sub: string, f: Frame, dflt = false): Promise<boolean> {
    const s = this.sub(n, sub);
    const a = s && this.kids(s)[0];
    if (a) return this.bool(a, f);
    const d = this.def(keyOf(n.fn), sub);
    return typeof d === 'boolean' ? d : dflt;
  }

  async ptext(n: PNode, sub: string, f: Frame): Promise<string> {
    const s = this.sub(n, sub);
    const a = s && this.kids(s)[0];
    return a ? this.text(a, f) : '';
  }

  /** První „hodnotový“ potomek (u prvků s PR_ONE). */
  arg(n: PNode): PNode | undefined {
    return this.kids(n)[0];
  }

  async num(n: PNode, f: Frame): Promise<number> {
    const v = await this.ev(n, f);
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string') return parseNum(v);
    return 0;
  }

  async bool(n: PNode, f: Frame): Promise<boolean> {
    const v = await this.ev(n, f);
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (typeof v === 'string') return v !== '';
    return !!v;
  }

  async text(n: PNode, f: Frame): Promise<string> {
    const v = await this.ev(n, f);
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return formatNum(v);
    if (typeof v === 'boolean') return v ? 'ano' : 'ne';
    return '';
  }

  async icon(n: PNode, f: Frame): Promise<IconVal> {
    const v = await this.ev(n, f);
    return v && v.canvas ? v : this.env.emptyIcon;
  }

  async argNum(n: PNode, f: Frame, dflt = 0) {
    const a = this.arg(n);
    return a ? this.num(a, f) : dflt;
  }

  async argsNum(n: PNode, f: Frame): Promise<number[]> {
    const r: number[] = [];
    for (const c of this.kids(n)) r.push(await this.num(c, f));
    return r;
  }

  // ------------------------------------------------------------ proměnné

  private store(id: string, f: Frame): Map<string, any> {
    return f.has(id) ? f : this.globals;
  }

  getVar(id: string, f: Frame) {
    const sp = this.spritePart.get(id);
    if (sp) {
      const s = this.getVar(sp.sprite, f) as SpriteState | undefined;
      if (!s?.mesh) return 0;
      switch (sp.kind) {
        case 'x':
          return s.x;
        case 'y':
          return s.y;
        case 'smer':
          return s.smerR;
        case 'move':
          return this.stage.isMoving(s);
        case 'vis':
          return s.visible;
        case 'faze':
          return s.faze;
        case 'status':
          return s.status;
      }
    }
    const part = this.listPart.get(id);
    if (part) {
      const ls = this.store(part.list, f).get(part.list);
      return ls ? ls[part.kind] : 0;
    }
    const v = this.store(id, f).get(id);
    const list = this.listOf.get(id);
    if (list && Array.isArray(v)) return v[this.listIndex(list, f)];
    return v;
  }

  setVar(id: string, v: any, f: Frame) {
    const sp = this.spritePart.get(id);
    if (sp) {
      const s = this.getVar(sp.sprite, f) as SpriteState | undefined;
      if (!s?.mesh) return;
      const n = Number(v) || 0;
      // sprajty (kromě Petříka a Lucky) na dokončení pohybu nečekají
      if (sp.kind === 'x') this.stage.moveSprite(s, n, s.ty);
      else if (sp.kind === 'y') this.stage.moveSprite(s, s.tx, n);
      else if (sp.kind === 'smer') this.stage.setSpriteDir(s, n);
      else if (sp.kind === 'vis') this.stage.setSpriteVisible(s, !!v);
      else if (sp.kind === 'faze') this.stage.setSpriteFaze(s, n);
      else if (sp.kind === 'status') s.status = n;
      return;
    }
    const part = this.listPart.get(id);
    if (part) {
      const ls = this.store(part.list, f).get(part.list);
      if (!ls || part.kind === 'size') return;
      const n = Math.round(Number(v) || 0);
      ls[part.kind] = part.kind === 'index' ? (ls.size > 0 ? wrap(n, ls.size) : 0) : n;
      return;
    }
    const list = this.listOf.get(id);
    const st = this.store(id, f);
    const cur = list && Array.isArray(st.get(id)) ? st.get(id) : null;
    const idx = cur ? this.listIndex(list!, f) : -1;
    const old = cur ? cur[idx] : st.get(id);
    // plochy se přiřazují jako kopie (jako v Petrovi)
    if (v?.cells && Array.isArray(v.cells)) v = cloneMap(v);
    // přiřazení sprajtu: převezme se vzhled, sprajt zůstává na svém místě
    if (old?.mesh && v?.mesh) {
      this.stage.setSpriteLook(old, v);
      return;
    }
    if (cur) {
      cur[idx] = v;
      return;
    }
    st.set(id, v);
    if (id === this.env.mainMapId) this.redrawMap();
  }

  async evalForClass(cls: number, n: PNode, f: Frame): Promise<any> {
    switch (cls) {
      case CLS.REAL:
        return this.num(n, f);
      case CLS.BOOL:
        return this.bool(n, f);
      case CLS.TEXT:
        return this.text(n, f);
      case CLS.ICON:
        return this.icon(n, f);
      default:
        return this.ev(n, f);
    }
  }

  private defaultFor(d: PNode): any {
    switch (d.fn) {
      case CLS.REAL:
        return typeof d.value === 'number' ? d.value : 0;
      case CLS.BOOL:
        return !!d.value;
      case CLS.TEXT:
        return typeof d.value === 'string' ? d.value : '';
      default:
        return this.env.initial.get(d.id) ?? null;
    }
  }

  /** Volání funkce: lokální proměnné, vstupní parametry, výstupní hodnota. */
  async call(fn: PNode, args: PNode[], caller: Frame): Promise<any> {
    const v = fn.value as FncValue;
    const frame: Frame = new Map();
    const inputs: PNode[] = [];
    let output: PNode | undefined;
    for (const d of v.locals) {
      if (d.role === 'in') this.initDefs(d.children, frame, null, (x) => inputs.push(x));
      else if (d.role === 'out') this.initDefs(d.children, frame, null, (x) => (output ??= x));
      else this.initDefs([d], frame);
    }
    // Parametry: buď odkaz na proměnnou volané funkce s hodnotou (jako v Petrovi, bez hodnoty = výchozí),
    // nebo přímo hodnota, která se dosadí do dalšího vstupního parametru v pořadí.
    const locals = new Map<string, PNode>();
    const rec = (l: PNode[]) => l.forEach((d) => (locals.set(d.id, d), rec(d.children)));
    rec(v.locals);
    let pi = 0;
    for (const a of args) {
      const d = a.ref ? locals.get(a.ref) : undefined;
      if (d) {
        const c = this.kids(a)[0];
        if (c) frame.set(d.id, await this.evalForClass(d.fn, c, caller));
      } else if (pi < inputs.length) {
        const d2 = inputs[pi++];
        frame.set(d2.id, await this.evalForClass(d2.fn, a, caller));
      }
    }
    this.depth++;
    try {
      await this.execList(v.body, frame);
    } catch (e) {
      if (!(e instanceof ExitSignal)) throw e;
    } finally {
      this.depth--;
    }
    if (fn.role === 'main') {
      const rc = output && frame.get(output.id);
      if (typeof rc === 'number') this.retCode = rc;
    }
    return output ? frame.get(output.id) : undefined;
  }

  // ------------------------------------------------------------ provádění

  async execList(list: PNode[], f: Frame) {
    for (const n of list) {
      if (n.off) continue;
      await this.exec(n, f);
    }
  }

  async exec(n: PNode, f: Frame): Promise<void> {
    await this.tick();
    if (this.dbg && n.fn !== K('COMMENT')) {
      await this.dbg.hook(n, f, this.depth);
      if (this.stopped) throw new StopSignal();
    }
    try {
      if (n.ref) {
        const d = this.env.resolve(n.ref);
        if (!d) throw new RunError('Odkaz na neexistující proměnnou', n.id);
        if (d.fn === CLS.FNC) {
          await this.call(d, this.kids(n), f);
          return;
        }
        const a = this.arg(n);
        if (a) this.setVar(d.id, await this.evalForClass(d.fn, a, f), f);
        return;
      }
      const k = keyOf(n.fn);
      const h = CMD[k];
      if (h) return await h.call(this, n, f);
      if (EXP[k] && el(n.fn).src & PR.COMMAND) {
        await this.ev(n, f);
        return;
      }
      if (n.fn === K('COMMENT')) return;
      throw new RunError(`Prvek „${el(n.fn).name}“ zatím webová verze neumí`, n.id);
    } catch (e) {
      if (e instanceof RunError && !e.nodeId) e.nodeId = n.id;
      throw e;
    }
  }

  async ev(n: PNode, f: Frame): Promise<any> {
    if (!n) throw new RunError('Prvku chybí hodnota');
    await this.tick();
    try {
      if (n.ref) {
        const d = this.env.resolve(n.ref);
        if (!d) throw new RunError('Odkaz na neexistující proměnnou', n.id);
        if (d.fn === CLS.FNC) return await this.call(d, this.kids(n), f);
        return this.getVar(d.id, f);
      }
      const k = keyOf(n.fn);
      const h = EXP[k];
      if (h) return await h.call(this, n, f);
      const vk = vkOfElement(n.fn);
      if (vk !== undefined) return vk;
      throw new RunError(`Prvek „${el(n.fn).name}“ zatím webová verze neumí`, n.id);
    } catch (e) {
      if (e instanceof RunError && !e.nodeId) e.nodeId = n.id;
      throw e;
    }
  }

  // ------------------------------------------------------------ plocha a grafika

  redrawMap() {
    const m = this.map;
    if (!m) return;
    const ctx = this.stage.ctx;
    if (this.stage.W !== m.w * CELL || this.stage.H !== m.h * CELL) this.stage.resize(m.w, m.h);
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) this.drawCell(x, y, ctx);
    this.stage.backDirty = true;
  }

  drawCell(x: number, y: number, ctx = this.stage.ctx) {
    const m = this.map;
    const ic = m.cells[x + y * m.w] ?? this.env.emptyIcon;
    const py = (m.h - 1 - y) * CELL;
    ctx.clearRect(x * CELL, py, CELL, CELL);
    ctx.drawImage(ic.canvas, x * CELL, py);
    this.stage.backDirty = true;
  }

  setCell(x: number, y: number, ic: IconVal) {
    const m = this.map;
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) return;
    m.cells[x + y * m.w] = ic;
    this.drawCell(x, y);
  }

  getCell(x: number, y: number): IconVal {
    const m = this.map;
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) return this.env.emptyIcon;
    return m.cells[x + y * m.w] ?? this.env.emptyIcon;
  }

  /** Souřadnice Petra (políčka, Y nahoru) na body plátna. */
  px(x: number) {
    return x * CELL;
  }
  py(y: number) {
    return this.stage.H - y * CELL;
  }

  pen(color: number, width: number) {
    const c = this.stage.ctx;
    c.strokeStyle = c.fillStyle = colorCss(color);
    c.lineWidth = Math.max(1, width);
    c.lineCap = 'round';
    c.lineJoin = 'round';
  }

  drawn() {
    this.stage.backDirty = true;
  }

  // ------------------------------------------------------------ Petřík a Lucka

  /** Pole před sprajtem podle směru (jako PetrXYNext). */
  nextXY(s: SpriteState): [number, number, boolean] {
    let x = Math.round(s.tx);
    let y = Math.round(s.ty);
    const n = s.data?.smer ?? 4;
    const q = Math.floor((16 * s.smerN) / n);
    if (q >= 1 && q <= 3) {
      x++;
      y++;
    } else if (q === 4) y++;
    else if (q >= 5 && q <= 7) {
      y++;
      x--;
    } else if (q === 8) x--;
    else if (q >= 9 && q <= 11) {
      x--;
      y--;
    } else if (q === 12) y--;
    else if (q >= 13 && q <= 15) {
      y--;
      x++;
    } else x++;
    const m = this.map;
    return [x, y, x >= 0 && y >= 0 && x < m.w && y < m.h];
  }

  async waitSprite(s: SpriteState) {
    while (this.stage.isMoving(s)) {
      if (this.stopped) throw new StopSignal();
      await sleep(10);
    }
  }

  /** Zvuk z výrazu (prázdný zvuk, není-li zadán). */
  async sound(n: PNode | undefined, f: Frame): Promise<SoundVal> {
    const v = n ? await this.ev(n, f) : null;
    return v && typeof v === 'object' && typeof v.key === 'string' && (v.url || v.pcm) ? v : EMPTY_SOUND;
  }

  async pcm(n: PNode | undefined, f: Frame): Promise<Pcm> {
    return (await loadPcm(await this.sound(n, f))) ?? EMPTY_SOUND.pcm!;
  }

  /** Hudba z výrazu jako bajty souboru MIDI. */
  async music(n: PNode | undefined, f: Frame): Promise<MusicVal | null> {
    const v = n ? await this.ev(n, f) : null;
    return v && typeof v === 'object' && typeof v.key === 'string' && (v.url || v.bytes) ? v : null;
  }
}

// ================================================================== příkazy

part(['MAP_NEW_W', 'MAP_NEW_H', 'MAP_COPY_INPUT', 'MAP_COPY_X', 'MAP_COPY_Y', 'MAP_COPY_W', 'MAP_COPY_H', 'SPRITE_X', 'SPRITE_Y', 'SPRITE_SMER', 'SPRITE_MOVE', 'SPRITE_VISIBLE', 'SPRITE_FAZE', 'SPRITE_STATUS', 'SPRITE_EXTRA', 'LIST', 'LIST_SIZE', 'LIST_INDEX', 'LIST_AUTO', 'IF_COND', 'IF_YES', 'IF_NO', 'WHILE_COND', 'WHILE_BODY', 'REPEAT_N', 'CASE_SUM', 'CASE_ON', 'CASE_EQU', 'CASE_DEF', 'COMMENT',
  'OPER', 'CONST', 'VYPOC', 'FUNC', 'POROVNANI', 'LOG_OPER', 'UHEL', 'PETRIK', 'PETRA', 'PETER_EXTRA', 'PETRA_EXTRA', 'COMMAND',
  'KLAV', 'KLAV_VK', 'KLAV_FX', 'KLAV_PISM', 'KLAV_NUM', 'KLAV_RUZNE', 'KLAV_RID', 'MOUSE', 'TEXT_GROUP', 'GRAPH_GROUP', 'GRAPHIC_GROUP',
  'GRAPH_COLOR', 'GRAPH_WIDTH', 'POINT_X', 'POINT_Y', 'LINE_X1', 'LINE_Y1', 'LINE_X2', 'LINE_Y2', 'BOX_X1', 'BOX_Y1', 'BOX_X2', 'BOX_Y2',
  'BOX_FILL_X1', 'BOX_FILL_Y1', 'BOX_FILL_X2', 'BOX_FILL_Y2', 'FILL_X', 'FILL_Y', 'CIRCLE_X', 'CIRCLE_Y', 'CIRCLE_R', 'CIRCLE_FILL_X',
  'CIRCLE_FILL_Y', 'CIRCLE_FILL_R', 'SPHERE_X', 'SPHERE_Y', 'SPHERE_R', 'TRIANGLE_X1', 'TRIANGLE_Y1', 'TRIANGLE_X2', 'TRIANGLE_Y2',
  'TRIANGLE_X3', 'TRIANGLE_Y3', 'GRAPH_TEXT_TEXT', 'GRAPH_TEXT_X', 'GRAPH_TEXT_Y', 'GRAPH_TEXT_ANGLE', 'GRAPH_TEXT_H', 'GRAPH_TEXT_W',
  'GRAPH_TEXT_BOLD', 'GRAPH_TEXT_ITALIC', 'GRAPH_TEXT_UNDERLINE', 'GRAPH_TEXT_STRIKEOUT', 'GRAPH_TEXT_SERIF', 'GRAPH_TEXT_COURIER',
  'PICTURE_GROUP', 'PIC_BACK', 'PIC_X', 'PIC_Y', 'PIC_BLOCK_X', 'PIC_BLOCK_Y', 'PIC_BLOCK_W', 'PIC_BLOCK_H', 'MAP_GROUP', 'MAP_EXTRA',
  'MAP_INPUT', 'MAP_X', 'MAP_Y', 'TEXT_INPUT', 'TEXT_LEFT_LEN', 'TEXT_RIGHT_POS', 'TEXT_MID_POS', 'TEXT_MID_LEN', 'TEXT_FIND_SUB',
  'TEXTLINE_INDEX', 'COLOR_SYNTH_RED', 'COLOR_SYNTH_GREEN', 'COLOR_SYNTH_BLUE', 'COLOR_SYNTH_ALPHA', 'COLOR_LEVEL_N', 'GET_POINT_X',
  'GET_POINT_Y', 'MOUSE_REGION_X', 'MOUSE_REGION_Y', 'MOUSE_REGION_W', 'MOUSE_REGION_H', 'POLAR_X', 'POLAR_Y', 'CONSOLE_GROUP',
  'DATETIME_GROUP', 'DATETIME_COMP_YEAR', 'DATETIME_COMP_MONTH', 'DATETIME_COMP_DAY', 'DATETIME_COMP_HOUR', 'DATETIME_COMP_MINUTE',
  'DATETIME_COMP_SECONDE', 'DATETIME_COMP_MSECONDE', 'SOUNDMUSIC_GROUP', 'SOUND_GROUP', 'SOUND_PLAY_SOUND', 'SOUND_PLAY_VOL',
  'SOUND_PLAY_BAL', 'SOUND_PLAY_SPEED', 'SOUND_PLAY_LOOP', 'SOUND_PLAY_STOP', 'BIT_GROUP', 'NUM', 'DOT', 'MINUS', 'EXP']);
for (let i = 0; i <= 9; i++) part([String(i)]);
for (let id = ID('F1'); id <= ID('VK_SPACE'); id++) IMPLEMENTED.add(id);
IMPLEMENTED.add(ID('VK_NOKEY'));

cmd('GROUP', async function (n, f) {
  await this.execList(n.children, f);
});

cmd('IF', async function (n, f) {
  const c = this.sub(n, 'IF_COND');
  const a = c && this.arg(c);
  const ok = a ? await this.bool(a, f) : false;
  const br = this.sub(n, ok ? 'IF_YES' : 'IF_NO');
  if (br) await this.execList(br.children, f);
});

cmd('WHILE', async function (n, f) {
  const c = this.sub(n, 'WHILE_COND');
  const body = this.sub(n, 'WHILE_BODY');
  try {
    for (;;) {
      const a = c && this.arg(c);
      if (a && !(await this.bool(a, f))) break;
      if (body) await this.execList(body.children, f);
      else await sleep(0);
    }
  } catch (e) {
    if (!(e instanceof BreakSignal)) throw e;
  }
});

cmd('REPEAT', async function (n, f) {
  const c = this.sub(n, 'REPEAT_N');
  const a = c && this.arg(c);
  const cnt = a ? Math.round(await this.num(a, f)) : 0;
  const body = this.sub(n, 'WHILE_BODY');
  try {
    for (let i = 0; i < cnt; i++) if (body) await this.execList(body.children, f);
  } catch (e) {
    if (!(e instanceof BreakSignal)) throw e;
  }
});

cmd('WHILE_BREAK', function () {
  throw new BreakSignal();
});

cmd('EXIT', function () {
  throw new ExitSignal();
});

cmd('CASE', async function (n, f) {
  const s = this.sub(n, 'CASE_SUM');
  const a = s && this.arg(s);
  const v = a ? await this.ev(a, f) : undefined;
  const same = (x: any) => (typeof v === 'number' && typeof x === 'number' ? eqNum(v, x) : x === v || (x?.key && x.key === v?.key));
  for (const on of n.children.filter((c) => c.fn === K('CASE_ON') && !c.off)) {
    let hit = false;
    for (const e of on.children.filter((c) => c.fn === K('CASE_EQU') && !c.off)) {
      const ea = this.arg(e);
      if (ea && same(await this.ev(ea, f))) {
        hit = true;
        break;
      }
    }
    if (hit) {
      await this.execList(on.children.filter((c) => c.fn !== K('CASE_EQU')), f);
      return;
    }
  }
  const d = this.sub(n, 'CASE_DEF');
  if (d) await this.execList(d.children, f);
});

cmd('WAIT', async function (n, f) {
  const a = this.arg(n);
  const t = a ? await this.num(a, f) : 0.05;
  await waitWith3D(this, hooks, t);
});

// ------------------------------------------------------------ Petřík a Lucka

function petr(this: Interp, which: 0 | 1) {
  return this.env.sprites[which];
}

for (const [pre, w] of [['', 0], ['PETRA_', 1]] as const) {
  cmd(pre + 'KROK', async function () {
    const s = petr.call(this, w);
    await this.waitSprite(s);
    const [x, y, ok] = this.nextXY(s);
    if (ok) {
      this.stage.moveSprite(s, x, y);
      await this.waitSprite(s);
    }
  });
  const turn = (d: number) =>
    async function (this: Interp) {
      const s = petr.call(this, w);
      await this.waitSprite(s);
      this.stage.setSpriteDir(s, s.smerR + d);
    };
  cmd(pre + 'VLEVO', turn(Math.PI / 2));
  cmd(pre + 'VPRAVO', turn(-Math.PI / 2));
  cmd(pre + 'VZAD', turn(Math.PI));

  const prop = (key: string, get: (this: Interp, s: SpriteState) => any, set: (this: Interp, s: SpriteState, n: PNode, f: Frame) => Promise<void>) => {
    exp(key, function () {
      return get.call(this, petr.call(this, w));
    });
    cmd(key, async function (n, f) {
      const s = petr.call(this, w);
      if (this.arg(n)) await set.call(this, s, n, f);
    });
  };
  prop(w ? 'PETRA_RYCHLE' : 'RYCHLE', (s) => s.visible, async function (s, n, f) {
    s.visible = await this.bool(this.arg(n)!, f);
    if (!s.visible) {
      s.steps = 0;
      s.x = s.tx;
      s.y = s.ty;
    }
  });
  prop(pre + (w ? 'POZICEX' : 'POZICEX'), (s) => s.x, async function (s, n, f) {
    await this.waitSprite(s);
    this.stage.moveSprite(s, await this.num(this.arg(n)!, f), s.ty);
    await this.waitSprite(s);
  });
  prop(pre + 'POZICEY', (s) => s.y, async function (s, n, f) {
    await this.waitSprite(s);
    this.stage.moveSprite(s, s.tx, await this.num(this.arg(n)!, f));
    await this.waitSprite(s);
  });
  prop(pre + 'SMER', (s) => s.smerR, async function (s, n, f) {
    await this.waitSprite(s);
    this.stage.setSpriteDir(s, await this.num(this.arg(n)!, f));
  });
  prop(w ? 'PETRA_PREDMET' : 'PREDMET', function (s) {
    const [x, y, ok] = this.nextXY(s);
    return ok ? this.getCell(x, y) : this.env.emptyIcon;
  }, async function (s, n, f) {
    const [x, y, ok] = this.nextXY(s);
    const ic = await this.icon(this.arg(n)!, f);
    if (ok) this.setCell(x, y, ic);
  });
  prop(pre + 'PREDMET_POZ', function (s) {
    return this.getCell(Math.round(s.tx), Math.round(s.ty));
  }, async function (s, n, f) {
    this.setCell(Math.round(s.tx), Math.round(s.ty), await this.icon(this.arg(n)!, f));
  });
  // parametry políčka pod sprajtem (hodnoty 1–3 a přepínače 1–5)
  const cellParam = (key: string, get: (p: number) => any, set: (p: number, v: any) => number, isBool: boolean) =>
    prop(key, function (s) {
      const m = this.map;
      const x = Math.round(s.tx);
      const y = Math.round(s.ty);
      return get(m.params[x + y * m.w] ?? 0);
    }, async function (s, n, f) {
      const m = this.map;
      const i = Math.round(s.tx) + Math.round(s.ty) * m.w;
      const v = isBool ? await this.bool(this.arg(n)!, f) : await this.num(this.arg(n)!, f);
      m.params[i] = set(m.params[i] ?? 0, v);
    });
  const P2 = w ? 'PETRA_' : 'PETER_';
  cellParam(P2 + 'SWCN1', (p) => p & 0x3ff, (p, v) => (p & ~0x3ff) | (Math.round(v) & 0x3ff), false);
  cellParam(P2 + 'SWCN2', (p) => (p >>> 10) & 0x3ff, (p, v) => (p & ~0xffc00) | ((Math.round(v) & 0x3ff) << 10), false);
  cellParam(P2 + 'SWCN3', (p) => (p >>> 20) & 0x7f, (p, v) => (p & ~0x7f00000) | ((Math.round(v) & 0x7f) << 20), false);
  for (let i = 1; i <= 5; i++) {
    const bit = 1 << (26 + i);
    cellParam(P2 + 'SWC' + i, (p) => (p & bit) !== 0, (p, v) => (v ? p | bit : p & ~bit) >>> 0, true);
  }
}

// ------------------------------------------------------------ výpočty

exp('NUM', function (n) {
  let t = '';
  for (const c of n.children) {
    if (c.off) continue;
    const k = keyOf(c.fn);
    if (/^[0-9]$/.test(k)) t += k;
    else if (k === 'DOT') t += '.';
    else if (k === 'EXP') t += 'e';
    else if (k === 'MINUS') t += '-';
  }
  return parseNum(t || n.name || '0');
});
for (let i = 0; i <= 9; i++) exp(String(i), () => i);

const nary = (key: string, op: (a: number, b: number) => number, one: (a: number) => number) =>
  exp(key, async function (n, f) {
    const v = await this.argsNum(n, f);
    if (v.length === 0) return 0;
    if (v.length === 1) return one(v[0]);
    return v.reduce(op);
  });
nary('ADD', (a, b) => a + b, (a) => a);
nary('SUB', (a, b) => a - b, (a) => -a);
nary('MUL', (a, b) => a * b, (a) => a);
nary('DIV', (a, b) => a / b, (a) => 1 / a);
nary('MOD', (a, b) => a - Math.floor(a / b) * b, (a) => a);
nary('MOCN', (a, b) => Math.pow(a, b), (a) => a);

const fn1 = (key: string, f1: (a: number) => number) =>
  exp(key, async function (n, f) {
    return f1(await this.argNum(n, f));
  });
exp('RAND', async function (n, f) {
  const a = this.arg(n);
  if (!a) return Math.random();
  return Math.floor(Math.random() * Math.floor(await this.num(a, f)));
});
fn1('SQR', (a) => a * a);
fn1('SQRT', Math.sqrt);
fn1('ABS', Math.abs);
fn1('INTEGER', Math.trunc);
fn1('FRAC', (a) => a - Math.trunc(a));
fn1('INC', (a) => a + 1);
fn1('DEC', (a) => a - 1);
fn1('SIN', Math.sin);
fn1('COS', Math.cos);
fn1('TG', Math.tan);
fn1('COTG', (a) => 1 / Math.tan(a));
fn1('ARCSIN', Math.asin);
fn1('ARCCOS', Math.acos);
fn1('ARCTG', Math.atan);
fn1('ARCCOTG', (a) => Math.PI / 2 - Math.atan(a));
fn1('DEGRAD', (a) => (a * Math.PI) / 180);
fn1('RADDEG', (a) => (a * 180) / Math.PI);
fn1('LOG', Math.log10);
fn1('LN', Math.log);
fn1('PEXP', Math.exp);
fn1('FACT', (a) => {
  let r = 1;
  for (let i = 2; i <= Math.min(170, Math.round(a)); i++) r *= i;
  return r;
});
exp('POLAR_RADIUS', async function (n, f) {
  return Math.hypot(await this.pnum(n, 'POLAR_X', f), await this.pnum(n, 'POLAR_Y', f));
});
exp('POLAR_ANGLE', async function (n, f) {
  const a = Math.atan2(await this.pnum(n, 'POLAR_Y', f), await this.pnum(n, 'POLAR_X', f));
  return a < 0 ? a + 2 * Math.PI : a;
});
const konst = (key: string, v: number) => exp(key, () => v);
konst('M1', -1);
konst('PI', Math.PI);
konst('2PI', 2 * Math.PI);
konst('EUL', Math.E);
konst('BOD32', 1 / 32);
[0, 45, 90, 135, 180, 225, 270, 315].forEach((d) => konst('UHEL' + d, (d * Math.PI) / 180));

// bitové operace
nary('BIT_AND', (a, b) => (a & b) >>> 0, (a) => a);
nary('BIT_OR', (a, b) => (a | b) >>> 0, (a) => a);
nary('BIT_XOR', (a, b) => (a ^ b) >>> 0, (a) => a);
fn1('BIT_NOT', (a) => ~a >>> 0);
konst('BIT_MAX', 0x80000000);
fn1('BIT_LEFT', (a) => ((a << 1) | (a >>> 31)) >>> 0);
fn1('BIT_RIGHT', (a) => ((a >>> 1) | (a << 31)) >>> 0);

// porovnání (řetězově: a ? b ? c …)
const cmp = (key: string, op: (a: number, b: number) => boolean) =>
  exp(key, async function (n, f) {
    const v = await this.argsNum(n, f);
    for (let i = 1; i < v.length; i++) if (!op(v[i - 1], v[i])) return false;
    return true;
  });
cmp('EQU', eqNum);
cmp('NEQU', (a, b) => !eqNum(a, b));
cmp('GR', (a, b) => a > b && !eqNum(a, b));
cmp('LT', (a, b) => a < b && !eqNum(a, b));
cmp('EQGR', (a, b) => a >= b || eqNum(a, b));
cmp('EQLT', (a, b) => a <= b || eqNum(a, b));

exp('TRUE', () => true);
exp('FALSE', () => false);
exp('AND', async function (n, f) {
  for (const c of this.kids(n)) if (!(await this.bool(c, f))) return false;
  return true;
});
exp('OR', async function (n, f) {
  for (const c of this.kids(n)) if (await this.bool(c, f)) return true;
  return false;
});
exp('XOR', async function (n, f) {
  let r = false;
  for (const c of this.kids(n)) r = r !== (await this.bool(c, f));
  return r;
});
exp('NOT', async function (n, f) {
  const a = this.arg(n);
  return a ? !(await this.bool(a, f)) : true;
});

// ------------------------------------------------------------ texty

exp('TEXT_CONST', (n: PNode) => n.name ?? '');
exp('TEXT_CRLF', () => '\n');
exp('TEXT_ADD', async function (n, f) {
  let s = '';
  for (const c of this.kids(n)) s += await this.text(c, f);
  return s;
});
exp('EQU_TEXT', async function (n, f) {
  const k = this.kids(n);
  if (k.length < 2) return true;
  const a = await this.text(k[0], f);
  for (const c of k.slice(1)) if ((await this.text(c, f)) !== a) return false;
  return true;
});
exp('TEXT_GT', async function (n, f) {
  const k = this.kids(n);
  for (let i = 1; i < k.length; i++) {
    if ((await this.text(k[i - 1], f)).localeCompare(await this.text(k[i], f), 'cs') <= 0) return false;
  }
  return true;
});
exp('TEXT_LEFT', async function (n, f) {
  return (await this.ptext(n, 'TEXT_INPUT', f)).slice(0, Math.max(0, Math.round(await this.pnum(n, 'TEXT_LEFT_LEN', f))));
});
exp('TEXT_RIGHT', async function (n, f) {
  return (await this.ptext(n, 'TEXT_INPUT', f)).slice(Math.max(0, Math.round(await this.pnum(n, 'TEXT_RIGHT_POS', f))));
});
exp('TEXT_MID', async function (n, f) {
  const t = await this.ptext(n, 'TEXT_INPUT', f);
  const p = Math.max(0, Math.round(await this.pnum(n, 'TEXT_MID_POS', f)));
  const s = this.sub(n, 'TEXT_MID_LEN');
  const l = s && this.arg(s) ? Math.round(await this.num(this.arg(s)!, f)) : 1;
  return t.substr(p, Math.max(0, l));
});
exp('TEXT_LEN', async function (n, f) {
  const a = this.arg(n);
  return a ? (await this.text(a, f)).length : 0;
});
exp('TEXT_SCAN', async function (n, f) {
  const a = this.arg(n);
  return a ? parseNum(await this.text(a, f)) : 0;
});
exp('TEXT_FORMAT', async function (n, f) {
  return formatNum(await this.argNum(n, f));
});
exp('TEXT_FORMAT2', async function (n, f) {
  return String(Math.round(await this.argNum(n, f))).padStart(2, '0');
});
exp('TEXT_FORMATH', async function (n, f) {
  return (Math.round(await this.argNum(n, f)) >>> 0).toString(16).toUpperCase().padStart(8, '0');
});
exp('ORD', async function (n, f) {
  const a = this.arg(n);
  const t = a ? await this.text(a, f) : '';
  if (!t) return 0;
  // Petr pracuje se znaky Windows-1250 (kódy 128–255)
  const c = t.charCodeAt(0);
  if (c < 128) return c;
  const b = encodeCp1250(t[0]);
  return b.length === 1 && b[0] !== 63 ? b[0] : c;
});
exp('CHAR', async function (n, f) {
  const c = Math.round(await this.argNum(n, f)) & 0xffff;
  return c >= 128 && c < 256 ? decodeCp1250(new Uint8Array([c])) : String.fromCharCode(c);
});
exp('TEXT_LOWER', async function (n, f) {
  const a = this.arg(n);
  return a ? (await this.text(a, f)).toLocaleLowerCase('cs') : '';
});
exp('TEXT_UPPER', async function (n, f) {
  const a = this.arg(n);
  return a ? (await this.text(a, f)).toLocaleUpperCase('cs') : '';
});
exp('TEXT_FIND', async function (n, f) {
  return (await this.ptext(n, 'TEXT_INPUT', f)).indexOf(await this.ptext(n, 'TEXT_FIND_SUB', f));
});
exp('TEXTLINE_NUM', async function (n, f) {
  const a = this.arg(n);
  const t = a ? await this.text(a, f) : '';
  return t ? t.split(/\r?\n/).length : 0;
});
exp('TEXTLINE_GET', async function (n, f) {
  const t = await this.ptext(n, 'TEXT_INPUT', f);
  return t.split(/\r?\n/)[Math.round(await this.pnum(n, 'TEXTLINE_INDEX', f))] ?? '';
});

/** Blok textu podle CString::GetBlock (řádky a pozice od 0, -1 = konec). */
export function textBlock(t: string, bl: number, bp: number, el: number, ep: number): string {
  const MAX = 0x7fffffff;
  if (bl < 0) bl = MAX;
  if (bp < 0) bp = MAX;
  if (el < 0) el = MAX;
  if (ep < 0) ep = MAX;
  const endmax = el === MAX && ep === MAX;
  if (el < bl || (el === bl && ep < bp)) [bl, el, bp, ep] = [el, bl, ep, bp];
  el -= bl;
  if (el === 0) ep -= bp;
  if (el === 0 && ep === 0) return '';
  const n = t.length;
  let i = 0;
  if (bl > 0) {
    for (; i < n; i++) if (t[i] === '\n' && --bl === 0) { i++; break; }
  }
  for (; i < n && bp > 0 && t[i] !== '\n'; i++) bp--;
  let e = n;
  if (!endmax) {
    e = i;
    if (el > 0) {
      for (; e < n; e++) if (t[e] === '\n' && --el === 0) { e++; break; }
    }
    for (; e < n && ep > 0 && t[e] !== '\n'; e++) ep--;
  }
  return t.slice(i, e);
}
exp('TEXT_BLOCK', async function (n, f) {
  const a = this.kids(n).find((c) => !keyOf(c.fn).startsWith('TEXT_BLOCK_'));
  const t = a ? await this.text(a, f) : '';
  const g = (k: string) => this.pnum(n, 'TEXT_BLOCK_' + k, f).then(Math.round);
  return textBlock(t, await g('BEGLINE'), await g('BEGPOS'), await g('ENDLINE'), await g('ENDPOS'));
});
part(['TEXT_BLOCK_BEGLINE', 'TEXT_BLOCK_BEGPOS', 'TEXT_BLOCK_ENDLINE', 'TEXT_BLOCK_ENDPOS']);

// ------------------------------------------------------------ grafika

cmd('POINT', async function (n, f) {
  const col = await this.pnum(n, 'GRAPH_COLOR', f);
  const w = await this.pnum(n, 'GRAPH_WIDTH', f);
  const x = this.px(await this.pnum(n, 'POINT_X', f));
  const y = this.py(await this.pnum(n, 'POINT_Y', f));
  this.pen(col, w);
  const c = this.stage.ctx;
  if (w <= 1) c.fillRect(Math.floor(x), Math.floor(y) - 1, 1, 1);
  else {
    c.beginPath();
    c.arc(x, y, w / 2, 0, Math.PI * 2);
    c.fill();
  }
  this.drawn();
});

cmd('LINE', async function (n, f) {
  this.pen(await this.pnum(n, 'GRAPH_COLOR', f), await this.pnum(n, 'GRAPH_WIDTH', f));
  const c = this.stage.ctx;
  c.beginPath();
  c.moveTo(this.px(await this.pnum(n, 'LINE_X1', f)), this.py(await this.pnum(n, 'LINE_Y1', f)));
  c.lineTo(this.px(await this.pnum(n, 'LINE_X2', f)), this.py(await this.pnum(n, 'LINE_Y2', f)));
  c.stroke();
  this.drawn();
});

cmd('BOX', async function (n, f) {
  this.pen(await this.pnum(n, 'GRAPH_COLOR', f), await this.pnum(n, 'GRAPH_WIDTH', f));
  const x1 = this.px(await this.pnum(n, 'BOX_X1', f));
  const y1 = this.py(await this.pnum(n, 'BOX_Y1', f));
  const x2 = this.px(await this.pnum(n, 'BOX_X2', f));
  const y2 = this.py(await this.pnum(n, 'BOX_Y2', f));
  this.stage.ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  this.drawn();
});

cmd('BOX_FILL', async function (n, f) {
  this.pen(await this.pnum(n, 'GRAPH_COLOR', f), 1);
  const clamp = (v: number) => Math.max(-10000, Math.min(10000, v));
  const x1 = clamp(this.px(await this.pnum(n, 'BOX_FILL_X1', f)));
  const y1 = clamp(this.py(await this.pnum(n, 'BOX_FILL_Y1', f)));
  const x2 = clamp(this.px(await this.pnum(n, 'BOX_FILL_X2', f)));
  const y2 = clamp(this.py(await this.pnum(n, 'BOX_FILL_Y2', f)));
  this.stage.ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  this.drawn();
});

const circle = (key: string, pre: string, fill: boolean, sphere = false) =>
  cmd(key, async function (n, f) {
    const col = await this.pnum(n, 'GRAPH_COLOR', f);
    this.pen(col, fill ? 1 : await this.pnum(n, 'GRAPH_WIDTH', f));
    const x = this.px(await this.pnum(n, pre + '_X', f));
    const y = this.py(await this.pnum(n, pre + '_Y', f));
    const r = Math.abs(await this.pnum(n, pre + '_R', f)) * CELL;
    const c = this.stage.ctx;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    if (sphere) {
      const g = c.createRadialGradient(x - r / 3, y - r / 3, r / 10, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, colorCss(col));
      g.addColorStop(1, 'rgba(0,0,0,1)');
      c.fillStyle = g;
      c.fill();
    } else if (fill) c.fill();
    else c.stroke();
    this.drawn();
  });
circle('CIRCLE', 'CIRCLE', false);
circle('CIRCLE_FILL', 'CIRCLE_FILL', true);
circle('SPHERE', 'SPHERE', true, true);

cmd('TRIANGLE', async function (n, f) {
  this.pen(await this.pnum(n, 'GRAPH_COLOR', f), 1);
  const c = this.stage.ctx;
  c.beginPath();
  c.moveTo(this.px(await this.pnum(n, 'TRIANGLE_X1', f)), this.py(await this.pnum(n, 'TRIANGLE_Y1', f)));
  c.lineTo(this.px(await this.pnum(n, 'TRIANGLE_X2', f)), this.py(await this.pnum(n, 'TRIANGLE_Y2', f)));
  c.lineTo(this.px(await this.pnum(n, 'TRIANGLE_X3', f)), this.py(await this.pnum(n, 'TRIANGLE_Y3', f)));
  c.closePath();
  c.fill();
  this.drawn();
});

cmd('FILL', async function (n, f) {
  const col = Math.round(await this.pnum(n, 'GRAPH_COLOR', f)) >>> 0;
  const x0 = Math.floor(this.px(await this.pnum(n, 'FILL_X', f)));
  const y0 = Math.floor(this.py(await this.pnum(n, 'FILL_Y', f))) - 1;
  const { W, H, ctx } = this.stage;
  if (x0 < 0 || y0 < 0 || x0 >= W || y0 >= H) return;
  const img = ctx.getImageData(0, 0, W, H);
  const d = new Uint32Array(img.data.buffer);
  const target = d[x0 + y0 * W];
  const a = 255 - ((col >>> 24) & 255);
  const repl = ((a << 24) | (((col >>> 16) & 255) << 16) | (((col >>> 8) & 255) << 8) | (col & 255)) >>> 0;
  if (target === repl) return;
  const stack = [x0 + y0 * W];
  while (stack.length) {
    const p = stack.pop()!;
    if (d[p] !== target) continue;
    d[p] = repl;
    const x = p % W;
    if (x > 0) stack.push(p - 1);
    if (x < W - 1) stack.push(p + 1);
    if (p >= W) stack.push(p - W);
    if (p < W * (H - 1)) stack.push(p + W);
  }
  ctx.putImageData(img, 0, 0);
  this.drawn();
});

cmd('GRAPH_TEXT', async function (n, f) {
  const t = await this.ptext(n, 'GRAPH_TEXT_TEXT', f);
  this.pen(await this.pnum(n, 'GRAPH_COLOR', f), 1);
  const x = this.px(await this.pnum(n, 'GRAPH_TEXT_X', f));
  const y = this.py(await this.pnum(n, 'GRAPH_TEXT_Y', f));
  const ang = await this.pnum(n, 'GRAPH_TEXT_ANGLE', f);
  let h = (await this.pnum(n, 'GRAPH_TEXT_H', f)) * CELL;
  if (h <= 0) h = 16;
  const bold = await this.pbool(n, 'GRAPH_TEXT_BOLD', f);
  const ital = await this.pbool(n, 'GRAPH_TEXT_ITALIC', f);
  const serif = await this.pbool(n, 'GRAPH_TEXT_SERIF', f);
  const cour = await this.pbool(n, 'GRAPH_TEXT_COURIER', f);
  const c = this.stage.ctx;
  c.save();
  c.font = `${ital ? 'italic ' : ''}${bold ? 'bold ' : ''}${h}px ${cour ? 'Courier New, monospace' : serif ? 'Times New Roman, serif' : 'Arial, sans-serif'}`;
  c.textBaseline = 'bottom';
  c.translate(x, y);
  c.rotate(-ang);
  const lines = t.split(/\r?\n/);
  // šířka pole k výpisu textu: text se v poli vystředí (GRAPH_AREA_WIDTH)
  const area = this.areaWidth * CELL;
  lines.forEach((l, i) => {
    const tw = c.measureText(l).width;
    c.fillText(l, area > tw ? (area - tw) / 2 : 0, -(lines.length - 1 - i) * h);
  });
  c.restore();
  this.drawn();
});

exp('COLOR', (n: PNode) => (typeof n.value === 'number' ? n.value : 0xffffff));
exp('COLOR_SYNTH', async function (n, f) {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const r = c(await this.pnum(n, 'COLOR_SYNTH_RED', f));
  const g = c(await this.pnum(n, 'COLOR_SYNTH_GREEN', f));
  const b = c(await this.pnum(n, 'COLOR_SYNTH_BLUE', f));
  const s = this.sub(n, 'COLOR_SYNTH_ALPHA');
  const a = s && this.arg(s) ? c(await this.num(this.arg(s)!, f)) : 255;
  return (r | (g << 8) | (b << 16) | ((a ^ 255) << 24)) >>> 0;
});
exp('GET_POINT', async function (n, f) {
  const x = Math.floor(this.px(await this.pnum(n, 'GET_POINT_X', f)));
  const y = Math.floor(this.py(await this.pnum(n, 'GET_POINT_Y', f))) - 1;
  if (x < 0 || y < 0 || x >= this.stage.W || y >= this.stage.H) return 0;
  const d = this.stage.ctx.getImageData(x, y, 1, 1).data;
  return (d[0] | (d[1] << 8) | (d[2] << 16) | ((255 - d[3]) << 24)) >>> 0;
});

cmd('PIC_DISP', async function (n, f) {
  const s = this.sub(n, 'PIC_BACK');
  const a = s && this.arg(s);
  const pic = a ? await this.ev(a, f) : null;
  if (!pic?.canvas) return;
  const cv: HTMLCanvasElement = pic.canvas;
  const bx = Math.max(0, (await this.pnum(n, 'PIC_BLOCK_X', f)) * CELL);
  const by = Math.max(0, (await this.pnum(n, 'PIC_BLOCK_Y', f)) * CELL);
  const bw = Math.min(cv.width - bx, (await this.pnum(n, 'PIC_BLOCK_W', f)) * CELL);
  const bh = Math.min(cv.height - by, (await this.pnum(n, 'PIC_BLOCK_H', f)) * CELL);
  if (bw <= 0 || bh <= 0) return;
  const x = this.px(await this.pnum(n, 'PIC_X', f));
  const y = this.py(await this.pnum(n, 'PIC_Y', f));
  this.stage.ctx.drawImage(cv, bx, cv.height - by - bh, bw, bh, x, y - bh, bw, bh);
  this.drawn();
});
exp('PICTURE_WIDTH', async function (n, f) {
  const a = this.arg(n);
  const p = a ? await this.ev(a, f) : null;
  return p?.canvas ? p.canvas.width / CELL : 0;
});
exp('PICTURE_HEIGHT', async function (n, f) {
  const a = this.arg(n);
  const p = a ? await this.ev(a, f) : null;
  return p?.canvas ? p.canvas.height / CELL : 0;
});

// ------------------------------------------------------------ plocha a předměty

exp('NONE', function () {
  return this.env.emptyIcon;
});
exp('EQU_ICO', async function (n, f) {
  const k = this.kids(n);
  if (k.length < 2) return true;
  const a = (await this.icon(k[0], f)).key;
  for (const c of k.slice(1)) if ((await this.icon(c, f)).key !== a) return false;
  return true;
});
const mapOf = async function (this: Interp, n: PNode, f: Frame): Promise<MapVal> {
  const s = this.sub(n, 'MAP_INPUT');
  const a = s && this.arg(s);
  const m = a ? await this.ev(a, f) : null;
  return m?.cells ? m : this.map;
};
exp('MAP_ICON', async function (n, f) {
  const m = await mapOf.call(this, n, f);
  const x = Math.round(await this.pnum(n, 'MAP_X', f));
  const y = Math.round(await this.pnum(n, 'MAP_Y', f));
  if (x < 0 || y < 0 || x >= m.w || y >= m.h) return this.env.emptyIcon;
  return m.cells[x + y * m.w] ?? this.env.emptyIcon;
});
exp('OKRAJ', function () {
  return this.env.emptyIcon;
});
exp('MAP_NEW', async function (n, f) {
  let w = Math.round(await this.pnum(n, 'MAP_NEW_W', f));
  let h = Math.round(await this.pnum(n, 'MAP_NEW_H', f));
  if (w <= 0) w = this.map.w;
  if (h <= 0) h = this.map.h;
  w = Math.min(w, 4096);
  h = Math.min(h, 4096);
  return { w, h, cells: new Array(w * h).fill(this.env.emptyIcon), params: new Array(w * h).fill(0) } as MapVal;
});
exp('MAP_COPY', async function (n, f) {
  // kopie výřezu jedné plochy do druhé (FMapCopy)
  const map = cloneMap(await mapOf.call(this, n, f));
  let dx = Math.round(await this.pnum(n, 'MAP_X', f));
  let dy = Math.round(await this.pnum(n, 'MAP_Y', f));
  const cs = this.sub(n, 'MAP_COPY_INPUT');
  const ca = cs && this.arg(cs);
  const sv = ca ? await this.ev(ca, f) : null;
  const src: MapVal = sv?.cells ? sv : this.map;
  let sx = Math.round(await this.pnum(n, 'MAP_COPY_X', f));
  let sy = Math.round(await this.pnum(n, 'MAP_COPY_Y', f));
  let w = Math.round(await this.pnum(n, 'MAP_COPY_W', f, 2000000));
  let h = Math.round(await this.pnum(n, 'MAP_COPY_H', f, 2000000));
  if (dx >= map.w || dy >= map.h) return map;
  if (dx < 0) ((sx -= dx), (w += dx), (dx = 0));
  if (dx + w > map.w) w = map.w - dx;
  if (dy < 0) ((sy -= dy), (h += dy), (dy = 0));
  if (dy + h > map.h) h = map.h - dy;
  if (sx >= src.w || sy >= src.h) return map;
  if (sx < 0) ((dx -= sx), (w += sx), (sx = 0));
  if (sx + w > src.w) w = src.w - sx;
  if (sy < 0) ((dy -= sy), (h += sy), (sy = 0));
  if (sy + h > src.h) h = src.h - sy;
  if (w <= 0 || h <= 0) return map;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      map.cells[dx + x + (dy + y) * map.w] = src.cells[sx + x + (sy + y) * src.w];
      map.params[dx + x + (dy + y) * map.w] = src.params[sx + x + (sy + y) * src.w];
    }
  return map;
});
exp('EQU_MAP', async function (n, f) {
  const k = this.kids(n);
  const ms: MapVal[] = [];
  for (const c of k) ms.push(await this.ev(c, f));
  const a = ms[0];
  for (const b of ms.slice(1)) {
    if (!a?.cells || !b?.cells || a.w !== b.w || a.h !== b.h) return false;
    for (let i = 0; i < a.cells.length; i++) if (a.cells[i]?.key !== b.cells[i]?.key || (a.params[i] ?? 0) !== (b.params[i] ?? 0)) return false;
  }
  return true;
});
exp('FULLSCREEN', function () {
  return document.fullscreenElement === this.stage.el;
});
cmd('FULLSCREEN', async function (n, f) {
  const a = this.arg(n);
  const on = a ? await this.bool(a, f) : !document.fullscreenElement;
  await this.stage.toggleFullscreen(on);
});
exp('MAP_WIDTH', async function (n, f) {
  const a = this.arg(n);
  const m = a ? await this.ev(a, f) : this.map;
  return m?.w ?? 0;
});
exp('MAP_HEIGHT', async function (n, f) {
  const a = this.arg(n);
  const m = a ? await this.ev(a, f) : this.map;
  return m?.h ?? 0;
});
for (let i = 1; i <= 5; i++) {
  const bit = 1 << (26 + i);
  exp('MAP_SWC' + i, async function (n, f) {
    const m = await mapOf.call(this, n, f);
    const x = Math.round(await this.pnum(n, 'MAP_X', f));
    const y = Math.round(await this.pnum(n, 'MAP_Y', f));
    return ((m.params[x + y * m.w] ?? 0) & bit) !== 0;
  });
}
[['MAP_NUM1', 0, 0x3ff], ['MAP_NUM2', 10, 0x3ff], ['MAP_NUM3', 20, 0x7f]].forEach(([k, sh, mask]) =>
  exp(k as string, async function (n, f) {
    const m = await mapOf.call(this, n, f);
    const x = Math.round(await this.pnum(n, 'MAP_X', f));
    const y = Math.round(await this.pnum(n, 'MAP_Y', f));
    return ((m.params[x + y * m.w] ?? 0) >>> (sh as number)) & (mask as number);
  }),
);

// ------------------------------------------------------------ ovládání

exp('KLAV_VKEY', function () {
  this.stage.useKeyboard();
  return this.stage.keyQueue.shift() ?? 0;
});
exp('KLAV_VKEY_WAIT', async function () {
  this.stage.useKeyboard();
  hooks.render?.(this);
  while (!this.stage.keyQueue.length) await this.stage.waitKey();
  return this.stage.keyQueue.shift()!;
});
exp('KLAV_CHAR', function () {
  this.stage.useKeyboard();
  return this.stage.charQueue.shift() ?? '';
});
exp('KLAV_CHAR_WAIT', async function () {
  this.stage.useKeyboard();
  hooks.render?.(this);
  while (!this.stage.charQueue.length) await this.stage.waitKey();
  return this.stage.charQueue.shift()!;
});
exp('KLAV_TEST', async function (n, f) {
  this.stage.useKeyboard();
  const a = this.arg(n);
  if (!a) return this.stage.keysDown.size > 0;
  return this.stage.keysDown.has(Math.round(await this.num(a, f)));
});
cmd('KLAV_FLUSH', function () {
  this.stage.keyQueue.length = 0;
  this.stage.charQueue.length = 0;
});
exp('MOUSE_X', function () {
  return this.stage.mouseX;
});
exp('MOUSE_Y', function () {
  return this.stage.mouseY;
});
exp('MOUSE_L', function () {
  return this.stage.mouseL;
});
exp('MOUSE_R', function () {
  return this.stage.mouseR;
});
const click = (key: string, prop: 'clickL' | 'clickR' | 'dclickL' | 'dclickR') =>
  exp(key, function () {
    const v = this.stage[prop];
    this.stage[prop] = false;
    return v;
  });
click('MOUSE_LCLICK', 'clickL');
click('MOUSE_RCLICK', 'clickR');
click('MOUSE_LDCLICK', 'dclickL');
click('MOUSE_RDCLICK', 'dclickR');
exp('MOUSE_REGION', async function (n, f) {
  const x = await this.pnum(n, 'MOUSE_REGION_X', f);
  const y = await this.pnum(n, 'MOUSE_REGION_Y', f);
  const w = await this.pnum(n, 'MOUSE_REGION_W', f, 1);
  const h = await this.pnum(n, 'MOUSE_REGION_H', f, 1);
  const { mouseX: mx, mouseY: my } = this.stage;
  return mx >= x && mx < x + w && my >= y && my < y + h;
});
const textProp = (key: string, set: (this: Interp, t: string) => void) => {
  cmd(key, async function (n, f) {
    const a = this.arg(n);
    if (a) set.call(this, await this.text(a, f));
  });
  exp(key, () => '');
};
textProp('CAPTION', function (t) {
  this.stage.setTitle(t);
});
exp('CAPTION', function () {
  return this.stage.title();
});
textProp('STATUS_LINE', function (t) {
  this.stage.setStatus(t);
});

// ------------------------------------------------------------ okna a ovládací prvky Windows (etapa 8)

/** Logický přepínač prvku: příkaz bez parametru přepne, s parametrem nastaví. */
const winBool = (key: string, get: (this: Interp) => boolean, set: (this: Interp, v: boolean | null) => void) => {
  exp(key, function () {
    return get.call(this);
  });
  cmd(key, async function (n, f) {
    const a = this.arg(n);
    set.call(this, a ? await this.bool(a, f) : null);
  });
};
const winNum = (key: string, get: (this: Interp) => number, set: (this: Interp, v: number) => void) => {
  exp(key, function () {
    return get.call(this);
  });
  cmd(key, async function (n, f) {
    set.call(this, await this.argNum(n, f));
  });
};

const NEWS: [string, Typ, ('left' | 'center' | 'right')?][] = [
  ['BUTTON_NEW', 'button'],
  ['DEFBUTTON_NEW', 'defbutton'],
  ['BUTTONICON_NEW', 'buttonicon'],
  ['BUTTONCHECK_NEW', 'check'],
  ['BUTTONCHECK_NEW2', 'check2'],
  ['BUTTON3_NEW', 'check3'],
  ['BUTTONRADIO_NEW', 'radio'],
  ['BUTTONRADIO_NEW2', 'radio2'],
  ['GROUPBOX_NEW', 'group'],
  ['EDIT_NEW', 'edit'],
  ['MEMO_NEW', 'memo'],
  ['RICHEDIT_NEW', 'richedit'],
  ['RICHMEMO_NEW', 'richmemo'],
  ['LISTBOX_NEW', 'listbox'],
  ['LISTEDIT_NEW', 'listedit'],
  ['COMBOBOX_NEW', 'combobox'],
  ['COMBOEDIT_NEW', 'comboedit'],
  ['WINTEXT_NEW', 'text', 'left'],
  ['WINTEXT_NEW_CENTER', 'text', 'center'],
  ['WINTEXT_NEW_RIGHT', 'text', 'right'],
  ['WINICON_NEW', 'icon'],
  ['WINPIC_NEW', 'pic'],
  ['PROGRESS_NEW', 'progress'],
  ['HTRACKBAR_NEW', 'htrack'],
  ['VTRACKBAR_NEW', 'vtrack'],
  ['HSCROLLBAR_NEW', 'hscroll'],
  ['VSCROLLBAR_NEW', 'vscroll'],
  ['TABS_NEW', 'tabs'],
];
for (const [key, typ, align] of NEWS)
  exp(key, function () {
    return this.win.newItem(typ, { align });
  });
exp('TABLE_NEW', async function (n, f) {
  const a = this.arg(n);
  const t = a ? await this.text(a, f) : '';
  return this.win.newItem('table', { titles: t });
});
exp('WINDOW_NEW', function () {
  return this.win.newWindow(false);
});
exp('WINDOWRO_NEW', function () {
  return this.win.newWindow(true);
});
part(['WINDOWS', 'WINDOWNEW_GROUP', 'WINDOWPAR_GROUP', 'WINDOWLIST_GROUP', 'FONTGROUP', 'DIALOG_GROUP']);

exp('WINDOW_ID', function () {
  return this.win.id;
});
cmd('WINDOW_ID', async function (n, f) {
  const i = Math.round(await this.argNum(n, f));
  this.win.id = this.win.valid(i) ? i : -1;
});
cmd('WINDOW_DEL', async function (n, f) {
  this.win.del(Math.round(await this.argNum(n, f)));
});
winNum('WINDOW_X', function () { return this.win.getX(); }, function (v) { this.win.setX(v); });
winNum('WINDOW_Y', function () { return this.win.getY(); }, function (v) { this.win.setY(v); });
winNum('WINDOW_W', function () { return this.win.getW(); }, function (v) { this.win.setW(v); });
winNum('WINDOW_H', function () { return this.win.getH(); }, function (v) { this.win.setH(v); });
winNum('WINDOW_W_INT', function () { return this.win.getWInt(); }, function (v) { this.win.setW(v, true); });
winNum('WINDOW_H_INT', function () { return this.win.getHInt(); }, function (v) { this.win.setH(v, true); });
exp('WINDOW_TEXT', function () {
  return this.win.getText();
});
cmd('WINDOW_TEXT', async function (n, f) {
  const a = this.arg(n);
  this.win.setText(a ? await this.text(a, f) : '');
});
winBool('WINDOW_VISIBLE', function () { return this.win.getVisible(); }, function (v) { this.win.setVisible(v); });
winBool('WINDOW_DISABLE', function () { return this.win.getDisable(); }, function (v) { this.win.setDisable(v); });
winBool('CHECKBOX_ON', function () { return this.win.getCheck(); }, function (v) { this.win.setCheck(v); });
winBool('BUTTON3_ON', function () { return this.win.getCheck3(); }, function (v) { this.win.setCheck3(v); });
exp('BUTTON_CLICK', function () {
  return this.win.getClick();
});
winNum('FOCUS', function () { return this.win.focus; }, function (v) { this.win.setFocus(Math.round(v)); });
winNum('BUTTON_ESC', function () { return this.win.esc; }, function (v) { this.win.setEsc(Math.round(v)); });
winNum('WINDOW_POS', function () { return this.win.getPos(); }, function (v) { this.win.setPos(v); });
winNum('WINDOW_POS2', function () { return this.win.getPos2(); }, function (v) { this.win.setPos2(v); });
winNum('TABLE_WIDTH', function () { return this.win.tableWidth(); }, function (v) { this.win.tableWidth(v); });
winNum('TABLE_ALIGN', function () { return this.win.tableAlign(); }, function (v) { this.win.tableAlign(v); });
cmd('LISTBOX_ADD', async function (n, f) {
  const a = this.arg(n);
  this.win.listAdd(a ? await this.text(a, f) : '');
});
cmd('LISTBOX_CLEAR', function () {
  this.win.listClear();
});
for (const [key, prop] of [
  ['FONTBOLD', 'bold'],
  ['FONTITALIC', 'italic'],
  ['FONTUNDER', 'under'],
  ['FONTSTRIKE', 'strike'],
  ['FONTSERIF', 'serif'],
  ['FONTFIXED', 'fixed'],
] as const)
  winBool(key, function () { return this.win.getFont(prop); }, function (v) { this.win.font(prop, v); });
for (const [key, prop] of [
  ['FONTHEIGHT', 'fontH'],
  ['FONTWIDTH', 'fontW'],
  ['FONTANGLE', 'angle'],
  ['FONTCOL', 'fontCol'],
  ['FONTBACK', 'fontBack'],
] as const)
  winNum(key, function () { return this.win.getFontNum(prop); }, function (v) { this.win.setFontNum(prop, v); });
const winImg = new WeakMap<Interp, Map<number, { icon?: unknown; pic?: unknown }>>();
const imgOf = (it: Interp) => {
  let m = winImg.get(it);
  if (!m) winImg.set(it, (m = new Map()));
  let e = m.get(it.win.id);
  if (!e) m.set(it.win.id, (e = {}));
  return e;
};
exp('WINDOW_ICON', function () {
  return this.win.cur() ? (imgOf(this).icon ?? this.env.emptyIcon) : this.env.emptyIcon;
});
cmd('WINDOW_ICON', async function (n, f) {
  const a = this.arg(n);
  const v = a ? await this.icon(a, f) : this.env.emptyIcon;
  if (!this.win.cur()) return;
  imgOf(this).icon = v;
  this.win.setIcon(v === this.env.emptyIcon ? null : v.canvas);
});
exp('WINDOW_PIC', function () {
  return this.win.cur() ? (imgOf(this).pic ?? null) : null;
});
cmd('WINDOW_PIC', async function (n, f) {
  const a = this.arg(n);
  const v = a ? await this.ev(a, f) : null;
  if (!this.win.cur()) return;
  imgOf(this).pic = v;
  this.win.setPic(v?.canvas ?? null);
});
const winFlag = (key: string, prop: 'hasBorder' | 'hasCaption' | 'hasSize' | 'alwaysTop') =>
  winBool(key, function () { return this.win.getFlag(prop); }, function (v) { this.win.setFlag(prop, v ?? !this.win.getFlag(prop)); });
winFlag('WINDOW_FRAME', 'hasBorder');
winFlag('WINDOW_CAPTION', 'hasCaption');
winFlag('WINDOW_RESIZABLE', 'hasSize');
winFlag('WINDOW_TOP', 'alwaysTop');
exp('WINDOW_MAY_CLOSE', function () {
  return this.win.getMayClose();
});
cmd('WINDOW_MAY_CLOSE', async function (n, f) {
  const a = this.arg(n);
  this.win.setMayClose(a ? await this.bool(a, f) : true);
});
// maximalizace a minimalizace okna v prohlížeči nejsou; maximalizace hlavního okna = celá obrazovka
exp('WINDOW_MAXIM', function () {
  return this.win.dialogParent === 0 && !!document.fullscreenElement;
});
cmd('WINDOW_MAXIM', async function (n, f) {
  const a = this.arg(n);
  const on = a ? await this.bool(a, f) : true;
  if (this.win.dialogParent !== 0) return;
  await this.stage.toggleFullscreen(on);
});
exp('WINDOW_MINIM', () => false);
cmd('WINDOW_MINIM', async function (n, f) {
  const a = this.arg(n);
  if (a) await this.bool(a, f);
});
winBool('DIALOG_GRAPHIC', function () { return this.win.dialogGraph; }, function (v) { this.win.setDialogGraph(v ?? !this.win.dialogGraph); });
exp('MOUSE_ITEM', async function (n, f) {
  const i = Math.round(await this.argNum(n, f, -1));
  return this.win.mouseIn(i, this.stage.mouseX, this.stage.mouseY);
});
exp('WINDOW_HANDLE', function () {
  return this.win.cur() ? this.win.id + 1 : 0;
});
exp('ACTIVE', () => document.hasFocus() && document.visibilityState === 'visible');
for (const [key, lock] of [
  ['STATUS_NUMLOCK', 'NumLock'],
  ['STATUS_CAPSLOCK', 'CapsLock'],
  ['STATUS_SCROLLLOCK', 'ScrollLock'],
  ['STATUS_INSERT', 'Insert'],
] as const) {
  exp(key, function () {
    return this.stage.locks[lock];
  });
  cmd(key, async function (n, f) {
    const a = this.arg(n);
    this.stage.locks[lock] = a ? await this.bool(a, f) : !this.stage.locks[lock];
  });
}
konst('VK_WINR', 92);
exp('COMMAND_PAR', async function (n, f) {
  const i = Math.round(await this.argNum(n, f));
  return i === 0 ? (this.env.prog.name || 'program') + '.exe' : '';
});
// písma: v prohlížeči jen základní sada
let userFont = 'Impact';
exp('USERFONT', () => userFont);
cmd('USERFONT', async function (n, f) {
  const a = this.arg(n);
  if (a) userFont = await this.text(a, f);
});
exp('ENUMFONTS', () => ['Arial', 'Courier New', 'Georgia', 'Impact', 'Tahoma', 'Times New Roman', 'Verdana'].join('\n'));

// dialogy
const DIALOG_TEXT_PARTS = ['DIALOG_TEXT1', 'DIALOG_TEXT2', 'DIALOG_TEXT3', 'DIALOG_TEXT_PAR', 'DIALOG_BOX_CAPTION'];
/** Přímý parametr prvku (první potomek, který není pojmenovaný parametr). */
function directArg(this: Interp, n: PNode, parts: string[]): PNode | undefined {
  const ids = new Set(parts.map((p) => K(p)));
  return this.kids(n).find((c) => !ids.has(c.fn));
}
exp('DIALOG_TEXT', async function (n, f) {
  // nadpis je parametr „nadpis“ (IDF_DIALOG_BOX_CAPTION), ve starších programech i přímý text
  const c = directArg.call(this, n, DIALOG_TEXT_PARTS);
  const caption = (await this.ptext(n, 'DIALOG_BOX_CAPTION', f)) || (c ? await this.text(c, f) : '');
  const lines = [await this.ptext(n, 'DIALOG_TEXT1', f), await this.ptext(n, 'DIALOG_TEXT2', f), await this.ptext(n, 'DIALOG_TEXT3', f)];
  const preset = await this.ptext(n, 'DIALOG_TEXT_PAR', f);
  const r = await this.stage.inputBox(caption, lines, preset);
  return r ?? preset;
});
part(DIALOG_TEXT_PARTS);
exp('DIALOG_FIND', async function (n, f) {
  const a = this.arg(n);
  const t = a ? await this.text(a, f) : '';
  return (await this.stage.inputBox('Najít', ['Hledaný text:'], t)) ?? '';
});
exp('DIALOG_COLOR', async function (n, f) {
  const a = this.arg(n);
  const c = a ? await this.num(a, f) : 0;
  const r = await this.stage.colorBox(c);
  return r ?? c;
});
const DIALOG_FILE_PARTS = ['DIALOG_FILES', 'DIALOG_EXT', 'DIALOG_NAME', 'DIALOG_BOX_CAPTION'];
/** Maska „*.txt;*.doc“ → test jména. */
function maskTest(mask: string): (name: string) => boolean {
  const ms = mask
    .split(/[;,\s]+/)
    .filter(Boolean)
    .map((m) => new RegExp('^' + m.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i'));
  return (n) => !ms.length || ms.some((r) => r.test(n));
}
for (const save of [false, true])
  exp(save ? 'DIALOG_SAVE' : 'DIALOG_OPEN', async function (n, f) {
    const c = directArg.call(this, n, DIALOG_FILE_PARTS);
    const title = (await this.ptext(n, 'DIALOG_BOX_CAPTION', f)) || (c ? await this.text(c, f) : '');
    const files = await this.ptext(n, 'DIALOG_FILES', f);
    const ext = await this.ptext(n, 'DIALOG_EXT', f);
    const name = (await this.ptext(n, 'DIALOG_NAME', f)).trim();
    const s = fsOf(this);
    const dir = normPath(s.cwd || '');
    await vfs.load();
    const ok = maskTest(ext.split('|')[0]);
    const names = vfs
      .list(dir)
      .filter((x) => !x.dir && ok(x.name.split('\\').pop() ?? x.name))
      .map((x) => x.name.split('\\').pop() ?? x.name)
      .sort((a, b) => a.localeCompare(b, 'cs'));
    const preset = name.includes('*') ? '' : name.split('\\').pop() ?? '';
    const r = await this.stage.fileBox(title, save, files.split('\n')[0], names, preset, async (file) => {
      vfs.put(normPath(file.name, s.cwd), file.name, new Uint8Array(await file.arrayBuffer()));
      return file.name;
    });
    if (r === null) return '';
    // doplnění přípony podle masky
    let out = r;
    const e1 = ext.split(/[;,\s|]+/)[0]?.match(/^\*\.([^*?]+)$/)?.[1];
    if (save && e1 && !/\.[^\\.]+$/.test(out)) out += '.' + e1;
    return out;
  });
part(DIALOG_FILE_PARTS);

// spouštění jiných programů v prohlížeči nejde
exp('EXEC_WAIT', async function (n, f) {
  const a = this.arg(n);
  if (a) await this.text(a, f);
  this.fileError = true;
  return -1;
});

// atributy souboru (virtuální disk): jen DIR a R/O
for (const [key, bit] of [
  ['FILE_RO', 1],
  ['FILE_HID', 2],
  ['FILE_SYS', 4],
  ['FILE_DIR', 16],
  ['FILE_ARC', 32],
  ['FILE_TMP', 256],
  ['FILE_CMP', 2048],
  ['FILE_OFF', 4096],
] as const) {
  exp(key, function () {
    const s = fsOf(this);
    const fl = s.read ? vfs.get(normPath(s.read, s.cwd)) : undefined;
    if (!fl) return false;
    if (bit === 16) return !!fl.dir;
    return ((fl.attr ?? (fl.dir ? 0 : 32)) & bit) !== 0;
  });
  cmd(key, async function (n, f) {
    const a = this.arg(n);
    const v = a ? await this.bool(a, f) : true;
    const s = fsOf(this);
    const p = s.read ? normPath(s.read, s.cwd) : '';
    const fl = p ? vfs.get(p) : undefined;
    if (!fl) {
      this.fileError = true;
      return;
    }
    if (bit === 16) return;
    const cur = fl.attr ?? (fl.dir ? 0 : 32);
    fl.attr = v ? cur | bit : cur & ~bit;
    const t = fl.time;
    vfs.touch(p);
    fl.time = t;
  });
}

// ------------------------------------------------------------ konzola

cmd('CONSOLE_ON', function () {
  this.stage.showConsole();
});
cmd('CONSOLE_OUT', async function (n, f) {
  const a = this.arg(n);
  if (a) this.stage.print(await this.text(a, f));
});
cmd('CONSOLE_ERR', async function (n, f) {
  const a = this.arg(n);
  if (a) this.stage.print(await this.text(a, f), true);
});
exp('CONSOLE_IN', async function () {
  return this.stage.readLine();
});
exp('COMMAND_LINE', () => '');
exp('RETURN_CODE', function () {
  return this.retCode;
});
cmd('RETURN_CODE', async function (n, f) {
  this.retCode = await this.argNum(n, f);
});

// ------------------------------------------------------------ datum a čas

const EPOCH1601 = 11644473600;
const nowLocal = () => Date.now() / 1000 - new Date().getTimezoneOffset() * 60 + EPOCH1601;
const dt = (v: number) => new Date((v - EPOCH1601) * 1000);
exp('DATETIME_CURRENT', nowLocal);
const dget = (key: string, g: (d: Date) => number) =>
  exp(key, async function (n, f) {
    const a = this.arg(n);
    return g(dt(a ? await this.num(a, f) : nowLocal()));
  });
dget('DATETIME_GET_YEAR', (d) => d.getUTCFullYear());
dget('DATETIME_GET_MONTH', (d) => d.getUTCMonth() + 1);
dget('DATETIME_GET_DAY', (d) => d.getUTCDate());
dget('DATETIME_GET_WEEK', (d) => d.getUTCDay());
dget('DATETIME_GET_HOUR', (d) => d.getUTCHours());
dget('DATETIME_GET_MINUTE', (d) => d.getUTCMinutes());
dget('DATETIME_GET_SECONDE', (d) => d.getUTCSeconds());
dget('DATETIME_GET_MSECONDE', (d) => d.getUTCMilliseconds());
/** Posun místního času proti UTC v sekundách pro daný okamžik. */
const tzOff = (v: number) => -new Date((v - EPOCH1601) * 1000).getTimezoneOffset() * 60;
exp('DATETIME_UTC', async function (n, f) {
  const a = this.arg(n);
  const v = a ? await this.num(a, f) : nowLocal();
  return v - tzOff(v - tzOff(v));
});
exp('DATETIME_LOCAL', async function (n, f) {
  const a = this.arg(n);
  const v = a ? await this.num(a, f) : nowLocal() - tzOff(nowLocal());
  return v + tzOff(v);
});
exp('DATETIME_COMP', async function (n, f) {
  const g = (k: string, d: number) => this.pnum(n, 'DATETIME_COMP_' + k, f, d);
  const ms = Date.UTC(await g('YEAR', 1601), (await g('MONTH', 1)) - 1, await g('DAY', 1), await g('HOUR', 0), await g('MINUTE', 0), await g('SECONDE', 0), await g('MSECONDE', 0));
  return ms / 1000 + EPOCH1601;
});
const p2 = (v: number) => String(v).padStart(2, '0');
const dfmt = (key: string, fmt: (d: Date) => string) =>
  exp(key, async function (n, f) {
    const a = this.arg(n);
    return fmt(dt(a ? await this.num(a, f) : nowLocal()));
  });
dfmt('DATETIME_DATEEUR', (d) => `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`);
dfmt('DATETIME_DATEUSA', (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`);
dfmt('DATETIME_DATEJAP', (d) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`);
dfmt('DATETIME_TIME24', (d) => `${d.getUTCHours()}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`);
dfmt('DATETIME_TIME12', (d) => `${((d.getUTCHours() + 11) % 12) + 1}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())} ${d.getUTCHours() < 12 ? 'a' : 'p'}`);

// ------------------------------------------------------------ zvuk (základ)

// (zvuk a hudba – viz konec souboru)

export function isImplemented(fn: number): boolean {
  return IMPLEMENTED.has(fn);
}

export type { MapValue };

// ------------------------------------------------------------ sprajty – rozšíření

cmd('SPRITE_SHIFT_X', async function (n, f) {
  this.stage.shiftSprites(await this.argNum(n, f), 0);
});
cmd('SPRITE_SHIFT_Y', async function (n, f) {
  this.stage.shiftSprites(0, await this.argNum(n, f));
});
const spriteWin = (key: string, i: number) => {
  exp(key, function () {
    const w = this.stage.spriteWin ?? [0, 0, this.stage.W / CELL, this.stage.H / CELL];
    return w[i];
  });
  cmd(key, async function (n, f) {
    const w = this.stage.spriteWin ?? [0, 0, this.stage.W / CELL, this.stage.H / CELL];
    w[i] = await this.argNum(n, f);
    this.stage.spriteWin = w;
  });
};
spriteWin('SPRITE_WIN_X1', 0);
spriteWin('SPRITE_WIN_Y1', 1);
spriteWin('SPRITE_WIN_X2', 2);
spriteWin('SPRITE_WIN_Y2', 3);
exp('EQU_SPR', async function (n, f) {
  const v: any[] = [];
  for (const c of this.kids(n)) v.push(await this.ev(c, f));
  for (let i = 1; i < v.length; i++) if (v[i]?.data !== v[0]?.data || v[i]?.fallback !== v[0]?.fallback) return false;
  return true;
});

// ------------------------------------------------------------ obrázky

let picSeq = 0;
function mkCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
function pic(c: HTMLCanvasElement): PicVal {
  return { key: 'pic' + ++picSeq, canvas: c };
}
async function picParam(this: Interp, n: PNode, sub: string | null, f: Frame): Promise<HTMLCanvasElement | null> {
  const s = sub ? this.sub(n, sub) : n;
  const a = s && this.arg(s);
  const v = a ? await this.ev(a, f) : null;
  return v?.canvas ?? null;
}
function ctx2(c: HTMLCanvasElement) {
  return c.getContext('2d', { willReadFrequently: true })!;
}
function rgbOf(c: number): [number, number, number, number] {
  const v = Math.round(c) >>> 0;
  return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, 255 - ((v >>> 24) & 255)];
}

exp('GRAPH_AREA_WIDTH', function () {
  return this.areaWidth;
});
cmd('GRAPH_AREA_WIDTH', async function (n, f) {
  this.areaWidth = Math.max(0, await this.argNum(n, f));
});

/** Výřez z grafické vrstvy okna (souřadnice v políčkách, Y nahoru). */
function grab(this: Interp, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const W = this.stage.W;
  const H = this.stage.H;
  let x0 = Math.round(x * CELL);
  let y0 = Math.round(H - (y + h) * CELL);
  let x1 = Math.round((x + w) * CELL);
  let y1 = Math.round(H - y * CELL);
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(W, x1);
  y1 = Math.min(H, y1);
  const c = mkCanvas(Math.max(1, x1 - x0), Math.max(1, y1 - y0));
  if (x1 > x0 && y1 > y0) ctx2(c).drawImage(this.stage.back, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
  return c;
}
exp('PIC_GET', async function (n, f) {
  const x = await this.pnum(n, 'PIC_BLOCK_X', f);
  const y = await this.pnum(n, 'PIC_BLOCK_Y', f);
  const w = await this.pnum(n, 'PIC_BLOCK_W', f, 2000000);
  const h = await this.pnum(n, 'PIC_BLOCK_H', f, 2000000);
  return pic(grab.call(this, x, y, Math.min(w, 100000), Math.min(h, 100000)));
});
exp('ICON_GET', async function (n, f) {
  const x = await this.pnum(n, 'PIC_BLOCK_X', f);
  const y = await this.pnum(n, 'PIC_BLOCK_Y', f);
  const c = mkCanvas(CELL, CELL);
  const g = grab.call(this, x, y, 1, 1);
  ctx2(c).drawImage(g, 0, 0);
  return { key: 'ico' + ++picSeq, canvas: c } as IconVal;
});
exp('MAP_PICTURE', async function (n, f) {
  const a = this.arg(n);
  const v = a ? await this.ev(a, f) : null;
  const m: MapVal = v?.cells ? v : this.map;
  const c = mkCanvas(m.w * CELL, m.h * CELL);
  const g = ctx2(c);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) g.drawImage((m.cells[x + y * m.w] ?? this.env.emptyIcon).canvas, x * CELL, (m.h - 1 - y) * CELL);
  return pic(c);
});
exp('ICON_PICTURE', async function (n, f) {
  const a = this.arg(n);
  const ic = a ? await this.icon(a, f) : this.env.emptyIcon;
  const c = mkCanvas(ic.canvas.width, ic.canvas.height);
  ctx2(c).drawImage(ic.canvas, 0, 0);
  return pic(c);
});
exp('EQU_PIC', async function (n, f) {
  const cs: (HTMLCanvasElement | null)[] = [];
  for (const k of this.kids(n)) cs.push((await this.ev(k, f))?.canvas ?? null);
  const a = cs[0];
  for (const b of cs.slice(1)) {
    if (!a || !b) {
      if (a !== b) return false;
      continue;
    }
    if (a.width !== b.width || a.height !== b.height) return false;
    const da = ctx2(a).getImageData(0, 0, a.width, a.height).data;
    const db = ctx2(b).getImageData(0, 0, b.width, b.height).data;
    for (let i = 0; i < da.length; i++) if (da[i] !== db[i]) return false;
  }
  return true;
});
const flip = (key: string, hor: boolean) =>
  exp(key, async function (n, f) {
    const src = await picParam.call(this, n, null, f);
    if (!src) return null;
    const c = mkCanvas(src.width, src.height);
    const g = ctx2(c);
    g.translate(hor ? src.width : 0, hor ? 0 : src.height);
    g.scale(hor ? -1 : 1, hor ? 1 : -1);
    g.drawImage(src, 0, 0);
    return pic(c);
  });
flip('PICTURE_XFLIP', true);
flip('PICTURE_YFLIP', false);
exp('PICTURE_ZOOM', async function (n, f) {
  const src = await picParam.call(this, n, 'PICTURE_ZOOM_PIC', f);
  if (!src) return null;
  const has = (k: string) => {
    const s = this.sub(n, k);
    return !!(s && this.arg(s));
  };
  let w = has('PICTURE_ZOOM_WIDTH') ? (await this.pnum(n, 'PICTURE_ZOOM_WIDTH', f)) * CELL : NaN;
  let h = has('PICTURE_ZOOM_HEIGHT') ? (await this.pnum(n, 'PICTURE_ZOOM_HEIGHT', f)) * CELL : NaN;
  if (isNaN(w) && isNaN(h)) return pic(src);
  if (isNaN(w)) w = (Math.abs(h) * src.width) / src.height;
  if (isNaN(h)) h = (Math.abs(w) * src.height) / src.width;
  const c = mkCanvas(Math.abs(w), Math.abs(h));
  const g = ctx2(c);
  g.imageSmoothingEnabled = await this.pbool(n, 'PICTURE_ZOOM_INT', f);
  g.translate(w < 0 ? c.width : 0, h < 0 ? c.height : 0);
  g.scale(w < 0 ? -1 : 1, h < 0 ? -1 : 1);
  g.drawImage(src, 0, 0, c.width, c.height);
  return pic(c);
});
exp('PICTURE_LEVEL', async function (n, f) {
  const src = await picParam.call(this, n, 'PICTURE_LEVEL_PIC', f);
  if (!src) return null;
  const k = await this.pnum(n, 'PICTURE_LEVEL_N', f, 1);
  const c = mkCanvas(src.width, src.height);
  const g = ctx2(c);
  g.drawImage(src, 0, 0);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) d[i + j] = Math.min(255, d[i + j] * k);
  g.putImageData(img, 0, 0);
  return pic(c);
});
exp('PICTURE_ROTATE', async function (n, f) {
  const src = await picParam.call(this, n, 'PICTURE_ROTATE_PIC', f);
  if (!src) return null;
  const a = await this.pnum(n, 'PICTURE_ROTATE_ANGLE', f);
  const cos = Math.abs(Math.cos(a));
  const sin = Math.abs(Math.sin(a));
  const c = mkCanvas(src.width * cos + src.height * sin, src.width * sin + src.height * cos);
  const g = ctx2(c);
  g.imageSmoothingEnabled = await this.pbool(n, 'PICTURE_ZOOM_INT', f);
  g.translate(c.width / 2, c.height / 2);
  g.rotate(-a); // úhel proti směru hodinových ručiček (osa Y nahoru)
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return pic(c);
});
exp('PICTURE_MASK', async function (n, f) {
  const src = await picParam.call(this, n, 'PICTURE_MASK_PIC', f);
  const mask = await picParam.call(this, n, 'PICTURE_MASK_MASK', f);
  if (!src) return null;
  const c = mkCanvas(src.width, src.height);
  const g = ctx2(c);
  g.drawImage(src, 0, 0);
  if (!mask) return pic(c);
  const img = g.getImageData(0, 0, c.width, c.height);
  const m = ctx2(mask).getImageData(0, 0, mask.width, mask.height).data;
  for (let y = 0; y < Math.min(c.height, mask.height); y++)
    for (let x = 0; x < Math.min(c.width, mask.width); x++) if (m[(y * mask.width + x) * 4 + 3] < 128) img.data[(y * c.width + x) * 4 + 3] = 0;
  g.putImageData(img, 0, 0);
  return pic(c);
});
const recolor = (key: string, k1: string, k2: string, swap: boolean) =>
  exp(key, async function (n, f) {
    const src = await picParam.call(this, n, 'PICTURE_MASK_PIC', f);
    if (!src) return null;
    const a = rgbOf(await this.pnum(n, k1, f, 0xffffff));
    const b = rgbOf(await this.pnum(n, k2, f, 0));
    const c = mkCanvas(src.width, src.height);
    const g = ctx2(c);
    g.drawImage(src, 0, 0);
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    const eq = (i: number, q: number[]) => (q[3] < 128 ? d[i + 3] < 128 : d[i + 3] >= 128 && d[i] === q[0] && d[i + 1] === q[1] && d[i + 2] === q[2]);
    for (let i = 0; i < d.length; i += 4) {
      let to: number[] | null = null;
      if (eq(i, a)) to = b;
      else if (swap && eq(i, b)) to = a;
      if (to) [d[i], d[i + 1], d[i + 2], d[i + 3]] = [to[0], to[1], to[2], to[3] < 128 ? 0 : 255];
    }
    g.putImageData(img, 0, 0);
    return pic(c);
  });
recolor('PICTURE_XCOL', 'PICTURE_XCOL1', 'PICTURE_XCOL2', true);
recolor('PICTURE_SCOL', 'PICTURE_SCOL1', 'PICTURE_SCOL2', false);
exp('COLOR_LEVEL', async function (n, f) {
  const [r, g, b, a] = rgbOf(await this.pnum(n, 'GRAPH_COLOR', f, 0xffffff));
  const k = Math.max(0, await this.pnum(n, 'COLOR_LEVEL_N', f, 1));
  const mx = Math.max(r, g, b, 1);
  const q = (v: number) => Math.max(0, Math.min(255, Math.round((v * 255 * k) / mx)));
  return (q(r) | (q(g) << 8) | (q(b) << 16) | ((255 - a) << 24)) >>> 0;
});
cmd('TRANSPARENT', function () {
  // sejmutí obrazovky pod oknem prohlížeč neumožňuje – příkaz nic nedělá
});
cmd('PRINT_PICTURE', async function (n, f) {
  const c = await picParam.call(this, n, null, f);
  const url = (c ?? this.stage.back).toDataURL();
  const fr = document.createElement('iframe');
  fr.style.cssText = 'position:fixed;width:0;height:0;border:0';
  document.body.append(fr);
  fr.contentDocument!.write(`<img src="${url}" style="max-width:100%" onload="print()">`);
  fr.contentDocument!.close();
  setTimeout(() => fr.remove(), 60000);
});
part(['PICTURE_ZOOM_PIC', 'PICTURE_ZOOM_WIDTH', 'PICTURE_ZOOM_HEIGHT', 'PICTURE_ZOOM_INT', 'PICTURE_ZOOM_DITH', 'PICTURE_LEVEL_PIC',
  'PICTURE_LEVEL_N', 'PICTURE_ROTATE_PIC', 'PICTURE_ROTATE_ANGLE', 'PICTURE_MASK_PIC', 'PICTURE_MASK_MASK', 'PICTURE_XCOL1', 'PICTURE_XCOL2',
  'PICTURE_SCOL1', 'PICTURE_SCOL2']);

// ------------------------------------------------------------ jazyk
// Texty importovaných programů jsou převzaté v češtině; nastavení jazyka se jen zapamatuje.
let language = 5;
exp('LANGUAGE', () => language);
cmd('LANGUAGE', async function (n, f) {
  const a = this.arg(n);
  if (a) language = Math.round(await this.num(a, f)) || 5;
});

konst('VK_SHIFTR', 161);
konst('VK_CTRLR', 163);
konst('VK_ALTR', 165);

// ------------------------------------------------------------ dialog a kurzor myši

exp('DIALOG_BOX', async function (n, f) {
  const caption = (await this.ptext(n, 'DIALOG_BOX_CAPTION', f)).split(/\r?\n/)[0];
  const text = await this.ptext(n, 'DIALOG_BOX_TEXT', f);
  let icon = Math.round(await this.pnum(n, 'DIALOG_BOX_ICON', f));
  let but = Math.round(await this.pnum(n, 'DIALOG_BOX_BUTTON', f));
  const def = Math.round(await this.pnum(n, 'DIALOG_BOX_DEFAULT', f, 1));
  if (icon < 0 || icon > 4) icon = 0;
  if (but < 0 || but > 5) but = 0;
  hooks.render?.(this);
  return this.stage.messageBox(caption, text, icon, but, def);
});
part(['DIALOG_BOX_CAPTION', 'DIALOG_BOX_TEXT', 'DIALOG_BOX_ICON', 'DIALOG_BOX_BUTTON', 'DIALOG_BOX_DEFAULT']);

cmd('MOUSE_CURSOR', async function (n, f) {
  const s = this.sub(n, 'MOUSE_CURSOR_PIC');
  const a = s && this.arg(s);
  const ic = a ? await this.icon(a, f) : null;
  let css = '';
  if (ic && ic !== this.env.emptyIcon) css = `url(${ic.canvas.toDataURL()}) 16 16, auto`;
  this.stage.setCursorRegion(
    await this.pnum(n, 'MOUSE_CURSOR_X', f),
    await this.pnum(n, 'MOUSE_CURSOR_Y', f),
    await this.pnum(n, 'MOUSE_CURSOR_W', f, 2000000),
    await this.pnum(n, 'MOUSE_CURSOR_H', f, 2000000),
    css,
  );
});
part(['MOUSE_CURSOR_PIC', 'MOUSE_CURSOR_X', 'MOUSE_CURSOR_Y', 'MOUSE_CURSOR_W', 'MOUSE_CURSOR_H']);

// spouštění jiných programů v prohlížeči nejde; jméno programu = název programu
exp('EXEC_NAME', function () {
  return (this.env.prog.name || 'program') + '.exe';
});
cmd('EXEC', async function (n, f) {
  const a = this.arg(n);
  if (a) await this.text(a, f);
  this.fileError = true;
});

// ------------------------------------------------------------ soubory (virtuální disk v prohlížeči)

interface FileState {
  cwd: string;
  read: string;
  readOff: number;
  write: string;
  writeOff: number;
  unicode: boolean;
  textNLen: number;
}
const FS = new WeakMap<Interp, FileState>();
const fsOf = (it: Interp): FileState => {
  let s = FS.get(it);
  if (!s) FS.set(it, (s = { cwd: '', read: '', readOff: 0, write: '', writeOff: 0, unicode: false, textNLen: 10 }));
  return s;
};
const asked = new Set<string>();

/** Obsah souboru ke čtení (případně se zeptá uživatele na soubor z počítače). */
async function readData(this: Interp): Promise<Uint8Array | null> {
  const s = fsOf(this);
  if (!s.read) {
    this.fileError = true;
    return null;
  }
  const p = normPath(s.read, s.cwd);
  let fl = vfs.get(p);
  // konfiguraci a uložené pozice si program vytváří sám – na ty se neptat
  if (!fl && !asked.has(p) && !/\.(cfg|ini|sav|log|tmp|bak|hi|hsc|scr)$/i.test(s.read)) {
    asked.add(p);
    const file = await this.stage.askFile(s.read);
    if (file) {
      vfs.put(p, s.read, new Uint8Array(await file.arrayBuffer()));
      fl = vfs.get(p);
    }
  }
  if (!fl || fl.dir) {
    this.fileError = true;
    return null;
  }
  return fl.data;
}

async function readBytes(this: Interp, n: number): Promise<number[]> {
  const d = await readData.call(this);
  const s = fsOf(this);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!d || s.readOff >= d.length) {
      this.fileError = true;
      out.push(0);
      s.readOff++;
      continue;
    }
    out.push(d[s.readOff++]);
  }
  return out;
}

function writeBytes(this: Interp, bytes: ArrayLike<number>) {
  const s = fsOf(this);
  if (!s.write) {
    this.fileError = true;
    return;
  }
  const p = normPath(s.write, s.cwd);
  const fl = vfs.get(p);
  if (fl?.dir) {
    this.fileError = true;
    return;
  }
  let data = fl?.data ?? new Uint8Array(0);
  const end = s.writeOff + bytes.length;
  if (end > data.length) {
    const nd = new Uint8Array(end);
    nd.set(data);
    data = nd;
  }
  data.set(bytes as any, s.writeOff);
  s.writeOff = end;
  if (fl) {
    fl.data = data;
    vfs.touch(p);
  } else vfs.put(p, s.write, data);
}

const fileName = async function (this: Interp, n: PNode, f: Frame) {
  const a = this.arg(n);
  return a ? (await this.text(a, f)).trim() : '';
};

// jméno souboru pro čtení / zápis (nastavení nuluje offset)
exp('FILE_READ', function () {
  return fsOf(this).read;
});
cmd('FILE_READ', async function (n, f) {
  const s = fsOf(this);
  s.read = await fileName.call(this, n, f);
  s.readOff = 0;
});
exp('FILE_WRITE', function () {
  return fsOf(this).write;
});
cmd('FILE_WRITE', async function (n, f) {
  const s = fsOf(this);
  s.write = await fileName.call(this, n, f);
  s.writeOff = 0;
});
exp('FILE_READOFF', function () {
  return fsOf(this).readOff;
});
cmd('FILE_READOFF', async function (n, f) {
  fsOf(this).readOff = Math.max(0, Math.round(await this.argNum(n, f)));
});
exp('FILE_WRITEOFF', function () {
  return fsOf(this).writeOff;
});
cmd('FILE_WRITEOFF', async function (n, f) {
  fsOf(this).writeOff = Math.max(0, Math.round(await this.argNum(n, f)));
});
exp('FILE_ERROR', function () {
  return this.fileError;
});
cmd('FILE_ERROR', async function (n, f) {
  const a = this.arg(n);
  this.fileError = a ? await this.bool(a, f) : false;
});
exp('FILE_TEXT_UNICODE', function () {
  return fsOf(this).unicode;
});
cmd('FILE_TEXT_UNICODE', async function (n, f) {
  const a = this.arg(n);
  fsOf(this).unicode = a ? await this.bool(a, f) : false;
});
exp('FILE_TEXTN_LEN', function () {
  return fsOf(this).textNLen;
});
cmd('FILE_TEXTN_LEN', async function (n, f) {
  const v = Math.round(await this.argNum(n, f));
  fsOf(this).textNLen = v <= 0 ? 1 : v;
});
exp('FILE_SIZE', async function () {
  const d = await readData.call(this);
  return d ? d.length : 0;
});
cmd('FILE_SIZE', async function (n, f) {
  const s = fsOf(this);
  const size = Math.max(0, Math.round(await this.argNum(n, f)));
  if (!s.write) {
    this.fileError = true;
    return;
  }
  const p = normPath(s.write, s.cwd);
  const old = vfs.get(p)?.data ?? new Uint8Array(0);
  const nd = new Uint8Array(size);
  nd.set(old.subarray(0, size));
  vfs.put(p, s.write, nd);
});
exp('FILE_ACT', function () {
  return fsOf(this).cwd ? 'C:\\' + fsOf(this).cwd : 'C:\\';
});
cmd('FILE_ACT', async function (n, f) {
  const s = fsOf(this);
  const p = normPath(await fileName.call(this, n, f), s.cwd).replace(/^[a-z]:(\\|$)/, '');
  s.cwd = p;
});
exp('FILE_TEST', async function (n, f) {
  const name = await fileName.call(this, n, f);
  if (!name) return false;
  if (/^[a-z]:\\?$/i.test(name)) return /^c/i.test(name);
  const p = normPath(name, fsOf(this).cwd);
  const has = () => vfs.files.has(p) || [...vfs.files.keys()].some((k) => k.startsWith(p + '\\'));
  if (has()) return true;
  // datový soubor programu (např. hry ve 3DGRAPH) ještě není na virtuálním disku: nabídnout jeho výběr
  // (jen datové soubory a média, ne konfigurace a uložené pozice, které si program vytváří sám)
  if (/\.(dat|pak|res|bin|x|jpg|bmp|gif|ico|wav|mid|spr|map)$/i.test(name) && !asked.has(p)) {
    asked.add(p);
    const file = await this.stage.askFile(name);
    if (file) vfs.put(p, name, new Uint8Array(await file.arrayBuffer()));
  }
  return has();
});
const fileNew = async function (this: Interp, n: PNode, f: Frame, dir: boolean) {
  const name = await fileName.call(this, n, f);
  if (!name || (!dir && name.endsWith('\\'))) {
    this.fileError = true;
    return false;
  }
  const p = normPath(name, fsOf(this).cwd);
  const ex = vfs.get(p);
  if (ex) {
    if (ex.dir !== dir) {
      this.fileError = true;
      return false;
    }
    if (!dir) vfs.put(p, name, new Uint8Array(0));
    return true;
  }
  vfs.put(p, name, new Uint8Array(0), dir);
  return true;
};
exp('FILE_FILENEW', async function (n, f) {
  return fileNew.call(this, n, f, false);
});
cmd('FILE_FILENEW', async function (n, f) {
  await fileNew.call(this, n, f, false);
});
exp('FILE_DIRNEW', async function (n, f) {
  return fileNew.call(this, n, f, true);
});
cmd('FILE_DIRNEW', async function (n, f) {
  await fileNew.call(this, n, f, true);
});
const fileDel = async function (this: Interp, n: PNode, f: Frame) {
  const p = normPath(await fileName.call(this, n, f), fsOf(this).cwd);
  const ok = !!p && vfs.remove(p);
  if (!ok) this.fileError = true;
  return ok;
};
exp('FILE_DELETE', fileDel);
cmd('FILE_DELETE', async function (n, f) {
  await fileDel.call(this, n, f);
});
const fileCopy = async function (this: Interp, move: boolean) {
  const s = fsOf(this);
  s.readOff = 0;
  s.writeOff = 0;
  if (!s.read || !s.write) {
    this.fileError = true;
    return false;
  }
  const src = normPath(s.read, s.cwd);
  const dst = normPath(s.write, s.cwd);
  const fl = vfs.get(src);
  if (!fl || vfs.get(dst)) {
    this.fileError = true;
    return false;
  }
  vfs.put(dst, s.write, fl.data.slice(), fl.dir);
  if (move) vfs.remove(src);
  return true;
};
exp('FILE_COPY', function () {
  return fileCopy.call(this, false);
});
cmd('FILE_COPY', async function () {
  await fileCopy.call(this, false);
});
exp('FILE_MOVE', function () {
  return fileCopy.call(this, true);
});
cmd('FILE_MOVE', async function () {
  await fileCopy.call(this, true);
});
exp('FILE_LIST', async function (n, f) {
  // seznam souborů aktivního adresáře (jména oddělená novým řádkem)
  const a = this.arg(n);
  const mask = a ? (await this.text(a, f)).trim() : '';
  const re = mask ? new RegExp('^' + mask.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i') : null;
  return vfs
    .list(fsOf(this).cwd)
    .map((x) => x.name.split(/[\\/]/).pop()! + (x.dir ? '\\' : ''))
    .filter((x) => !re || re.test(x.replace(/\\$/, '')))
    .join('\n');
});
konst('FILE_DISKSIZE', 1e9);
konst('FILE_DISKFREE', 5e8);
konst('FILE_DISKSERIAL', 0x50455452);
konst('FILE_DISK_TYPE', 3);
exp('FILE_DISKLABEL', () => 'PETR');
cmd('FILE_DISKLABEL', async function () {});

// číselná data
const numFmt = (key: string, size: number, rd: (dv: DataView) => number, wr: (dv: DataView, v: number) => void, clamp?: [number, number]) => {
  exp(key, async function () {
    const b = await readBytes.call(this, size);
    return rd(new DataView(new Uint8Array(b).buffer));
  });
  cmd(key, async function (n, f) {
    let v = await this.argNum(n, f);
    if (clamp) v = Math.min(clamp[1], Math.max(clamp[0], Math.round(v)));
    const buf = new Uint8Array(size);
    wr(new DataView(buf.buffer), v);
    writeBytes.call(this, buf);
  });
};
numFmt('FILE_BYTES', 1, (d) => d.getInt8(0), (d, v) => d.setInt8(0, v), [-0x80, 0x7f]);
numFmt('FILE_BYTEU', 1, (d) => d.getUint8(0), (d, v) => d.setUint8(0, v), [0, 0xff]);
numFmt('FILE_WORDS', 2, (d) => d.getInt16(0, true), (d, v) => d.setInt16(0, v, true), [-0x8000, 0x7fff]);
numFmt('FILE_WORDU', 2, (d) => d.getUint16(0, true), (d, v) => d.setUint16(0, v, true), [0, 0xffff]);
numFmt('FILE_3BYTES', 3, (d) => (d.getUint16(0, true) | (d.getInt8(2) << 16)), (d, v) => {
  d.setUint16(0, v & 0xffff, true);
  d.setInt8(2, v >> 16);
}, [-0x800000, 0x7fffff]);
numFmt('FILE_3BYTEU', 3, (d) => d.getUint16(0, true) + d.getUint8(2) * 0x10000, (d, v) => {
  d.setUint16(0, v & 0xffff, true);
  d.setUint8(2, (v >>> 16) & 0xff);
}, [0, 0xffffff]);
numFmt('FILE_DWORDS', 4, (d) => d.getInt32(0, true), (d, v) => d.setInt32(0, v, true), [-0x80000000, 0x7fffffff]);
numFmt('FILE_DWORDU', 4, (d) => d.getUint32(0, true), (d, v) => d.setUint32(0, v, true), [0, 0xffffffff]);
numFmt('FILE_FLOAT', 4, (d) => d.getFloat32(0, true), (d, v) => d.setFloat32(0, v, true));
numFmt('FILE_DOUBLE', 8, (d) => d.getFloat64(0, true), (d, v) => d.setFloat64(0, v, true));
exp('FILE_LOGIC', async function () {
  return (await readBytes.call(this, 1))[0] !== 0;
});
cmd('FILE_LOGIC', async function (n, f) {
  const a = this.arg(n);
  writeBytes.call(this, [a && (await this.bool(a, f)) ? 1 : 0]);
});

// texty
async function readChar(this: Interp): Promise<number> {
  const s = fsOf(this);
  if (s.unicode) {
    const b = await readBytes.call(this, 2);
    return b[0] | (b[1] << 8);
  }
  return (await readBytes.call(this, 1))[0];
}
function charsToText(this: Interp, codes: number[]): string {
  if (fsOf(this).unicode) return String.fromCharCode(...codes);
  return decodeCp1250(new Uint8Array(codes));
}
function textToBytes(this: Interp, t: string, terminator: number[] = []): number[] {
  if (fsOf(this).unicode) {
    const out: number[] = [];
    for (const ch of [...t].map((c) => c.charCodeAt(0)).concat(terminator)) out.push(ch & 0xff, ch >> 8);
    return out;
  }
  return [...encodeCp1250(t), ...terminator];
}
exp('FILE_TEXT0', async function () {
  const d = await readData.call(this);
  if (!d) return '';
  const codes: number[] = [];
  for (;;) {
    if (fsOf(this).readOff >= d.length) {
      this.fileError = true;
      break;
    }
    const c = await readChar.call(this);
    if (c === 0) break;
    codes.push(c);
  }
  return charsToText.call(this, codes);
});
cmd('FILE_TEXT0', async function (n, f) {
  const a = this.arg(n);
  writeBytes.call(this, textToBytes.call(this, a ? (await this.text(a, f)).replace(/\n/g, '\r\n') : '', [0]));
});
exp('FILE_TEXTCR', async function () {
  const s = fsOf(this);
  const d = await readData.call(this);
  if (!d) return '';
  const w = s.unicode ? 2 : 1;
  const codes: number[] = [];
  let c = 0;
  for (;;) {
    if (s.readOff >= d.length) {
      this.fileError = true;
      c = 0;
      break;
    }
    c = await readChar.call(this);
    if (c === 0 || c === 13 || c === 10) break;
    codes.push(c);
  }
  if (c === 13 || c === 10) {
    if (s.readOff < d.length) {
      const c2 = await readChar.call(this);
      if (c2 !== (c === 13 ? 10 : 13)) s.readOff -= w;
    }
  }
  return charsToText.call(this, codes);
});
cmd('FILE_TEXTCR', async function (n, f) {
  const a = this.arg(n);
  writeBytes.call(this, textToBytes.call(this, a ? (await this.text(a, f)).replace(/\n/g, '\r\n') : '', [13, 10]));
});
exp('FILE_TEXTN', async function () {
  const s = fsOf(this);
  const codes: number[] = [];
  for (let i = 0; i < s.textNLen; i++) {
    const c = await readChar.call(this);
    codes.push(c === 0 ? 32 : c);
  }
  return charsToText.call(this, codes);
});
cmd('FILE_TEXTN', async function (n, f) {
  const s = fsOf(this);
  const a = this.arg(n);
  let t = a ? await this.text(a, f) : '';
  t = t.slice(0, s.textNLen).padEnd(s.textNLen, ' ');
  writeBytes.call(this, textToBytes.call(this, t));
});

// ------------------------------------------------------------ zvuk (ExecSnd.cpp, BufSnd.cpp)

part(['SOUND_INPUT', 'SOUND_SPEED_K', 'TONGEN_F', 'TONGEN_T', 'SOUND_FUNCTIONS', 'MUSIC_GROUP', 'CD_GROUP']);

cmd('SOUND_PLAY', async function (n, f) {
  const s = this.sub(n, 'SOUND_PLAY_SOUND');
  const snd = await this.sound(s && this.arg(s), f);
  const volume = await this.pnum(n, 'SOUND_PLAY_VOL', f, 1);
  const balance = await this.pnum(n, 'SOUND_PLAY_BAL', f, 0);
  const speed = await this.pnum(n, 'SOUND_PLAY_SPEED', f, 1);
  const loop = Math.round(await this.pnum(n, 'SOUND_PLAY_LOOP', f, 1));
  const stop = await this.pbool(n, 'SOUND_PLAY_STOP', f, true);
  await this.snd.play(snd, loop, stop, volume, balance, speed);
});
cmd('SOUND_STOP', async function (n, f) {
  const a = this.arg(n);
  this.snd.stop(a ? await this.sound(a, f) : null);
});
exp('SOUND_TEST', async function (n, f) {
  const a = this.arg(n);
  return this.snd.test(a ? await this.sound(a, f) : null);
});
exp('SOUND_POS', function () {
  return this.snd.getPos();
});
cmd('SOUND_POS', async function (n, f) {
  this.snd.setPos(await this.argNum(n, f));
});
exp('SOUND_PAUSE', function () {
  return this.snd.paused;
});
cmd('SOUND_PAUSE', async function (n, f) {
  const a = this.arg(n);
  this.snd.pause(a ? await this.bool(a, f) : !this.snd.paused);
});
exp('SOUND_DISTINGUISH', function () {
  return this.snd.id;
});
cmd('SOUND_DISTINGUISH', async function (n, f) {
  this.snd.id = Math.round(await this.argNum(n, f)) & 0xffff;
});
exp('SOUND_BIT', async function (n, f) {
  return (await this.pcm(this.arg(n), f)).bits;
});
exp('SOUND_FREQ', async function (n, f) {
  return (await this.pcm(this.arg(n), f)).rate;
});
exp('SOUND_STEREO', async function (n, f) {
  return (await this.pcm(this.arg(n), f)).ch.length === 2;
});
exp('SOUND_LENGTH', async function (n, f) {
  const p = await this.pcm(this.arg(n), f);
  return pcmLen(p) / p.rate;
});
const sconv = (key: string, fn: (p: Pcm) => Pcm) =>
  exp(key, async function (n, f) {
    return soundOf(fn(await this.pcm(this.arg(n), f)));
  });
sconv('SOUND_CONV_8BIT', conv8Bit);
sconv('SOUND_CONV_16BIT', conv16Bit);
sconv('SOUND_CONV_STEREO', convStereo);
sconv('SOUND_CONV_MONO', convMono);
sconv('SOUND_CONV_11025', (p) => convRate(p, 11025));
sconv('SOUND_CONV_22050', (p) => convRate(p, 22050));
sconv('SOUND_CONV_44100', (p) => convRate(p, 44100));
exp('SOUND_CONV_PCM', async function (n, f) {
  const s = await this.sound(this.arg(n), f);
  await loadPcm(s);
  return s;
});
exp('SOUND_ADD', async function (n, f) {
  const k = this.kids(n);
  if (k.length === 1) return this.sound(k[0], f);
  let p: Pcm | null = null;
  for (const c of k) {
    const q = await this.pcm(c, f);
    p = p ? addSounds(p, q) : q;
  }
  return p ? soundOf(p) : EMPTY_SOUND;
});
exp('SOUND_SPEED', async function (n, f) {
  const s = this.sub(n, 'SOUND_INPUT');
  const p = await this.pcm(s && this.arg(s), f);
  return soundOf(convSpeed(p, await this.pnum(n, 'SOUND_SPEED_K', f, 1)));
});
exp('TONGEN', async function (n, f) {
  return soundOf(tonGen(await this.pnum(n, 'TONGEN_F', f, 1000), await this.pnum(n, 'TONGEN_T', f, 1)));
});
exp('EQU_SND', async function (n, f) {
  const k = this.kids(n);
  if (k.length < 2) return true;
  const a = (await this.sound(k[0], f)).key;
  for (const c of k.slice(1)) if ((await this.sound(c, f)).key !== a) return false;
  return true;
});
exp('FILE_SOUND', async function () {
  const d = await readData.call(this);
  const s = fsOf(this);
  if (!d || s.readOff >= d.length) {
    this.fileError = true;
    return EMPTY_SOUND;
  }
  let part = d.subarray(s.readOff);
  if (part.length >= 8 && part[0] === 0x52 && part[1] === 0x49 && part[2] === 0x46 && part[3] === 0x46) {
    const size = (part[4] | (part[5] << 8) | (part[6] << 16) | (part[7] << 24)) >>> 0;
    part = part.subarray(0, Math.min(part.length, size + 8));
  }
  s.readOff += part.length;
  const pcm = await pcmFromBytes(part.slice().buffer);
  if (!pcm) {
    this.fileError = true;
    return EMPTY_SOUND;
  }
  return soundOf(pcm);
});
cmd('FILE_SOUND', async function (n, f) {
  writeBytes.call(this, encodeWav(await this.pcm(this.arg(n), f)));
});

// ------------------------------------------------------------ hudba (ExecMus.cpp)

const musicPlay = (loop: boolean) =>
  async function (this: Interp, n: PNode, f: Frame) {
    const m = await this.music(this.arg(n), f);
    const song = m ? await loadSong(m) : null;
    if (song) this.mus.play(song, loop);
    else this.mus.stop();
  };
cmd('MUSIC_PLAY', musicPlay(false));
cmd('MUSIC_LOOP', musicPlay(true));
cmd('MUSIC_STOP', function () {
  this.mus.stop();
});
exp('MUSIC_PAUSE', function () {
  return this.mus.paused;
});
cmd('MUSIC_PAUSE', async function (n, f) {
  const a = this.arg(n);
  this.mus.setPause(a ? await this.bool(a, f) : !this.mus.paused);
});
exp('MUSIC_TEST', function () {
  return this.mus.playing;
});
exp('MUSIC_POS', function () {
  return Math.round(this.mus.position * 1000) / 1000;
});
cmd('MUSIC_POS', async function (n, f) {
  this.mus.setPosition(Math.round((await this.argNum(n, f)) * 1000) / 1000);
});
exp('MUSIC_LEN', function () {
  return Math.round(this.mus.length * 1000) / 1000;
});
exp('EQU_MUS', async function (n, f) {
  const k = this.kids(n);
  if (k.length < 2) return true;
  const a = (await this.music(k[0], f))?.key;
  for (const c of k.slice(1)) if ((await this.music(c, f))?.key !== a) return false;
  return true;
});
exp('FILE_MUSIC', async function () {
  const d = await readData.call(this);
  const s = fsOf(this);
  if (!d || s.readOff >= d.length) {
    this.fileError = true;
    return null;
  }
  const b = d.subarray(s.readOff);
  const u32 = (o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  let len = -1;
  if (b.length >= 16 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 16)) === 'RMIDdata')
    len = ((b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0) + 8;
  else if (b.length >= 14 && String.fromCharCode(...b.subarray(0, 4)) === 'MThd') {
    let o = 8 + u32(4);
    for (let t = (b[10] << 8) | b[11]; t > 0 && o + 8 <= b.length; t--) {
      if (String.fromCharCode(...b.subarray(o, o + 4)) !== 'MTrk') break;
      o += 8 + u32(o + 4);
    }
    len = o;
  }
  if (len < 0) {
    this.fileError = true;
    return null;
  }
  len = Math.min(len, b.length);
  s.readOff += len;
  return musicOf(b.slice(0, len));
});
cmd('FILE_MUSIC', async function (n, f) {
  const m = await this.music(this.arg(n), f);
  const b = m ? await musicBytes(m) : null;
  if (b) writeBytes.call(this, b);
});

// ------------------------------------------------------------ audio CD (v prohlížeči není k dispozici)

cmd(['CD_PLAY', 'CD_STOP', 'CD_PAUSE', 'CD_EJECT'], function () {});
exp(['CD_TEST', 'CD_PAUSE'], () => false);
exp(['CD_LENGTH', 'CD_TRACKS', 'CD_POS', 'CD_TRACK', 'CD_TRACK_LENGTH', 'CD_TRACK_POS'], () => 0);
cmd(['CD_POS', 'CD_TRACK', 'CD_TRACK_POS'], function () {});

// ------------------------------------------------------------ joystick (Gamepad API), přesný čas, časy souborů

part(['JOYSTICK_GROUP']);
const pad = (i: number): Gamepad | null => {
  if (i < 0 || i >= 4) return null;
  return (navigator.getGamepads?.() ?? []).filter((g) => g)[i] ?? null;
};
const axis = (k: string, ax: number, sign: number) =>
  exp(k, async function (n, f) {
    const v = pad(Math.round(await this.argNum(n, f)))?.axes[ax] ?? 0;
    return Math.abs(v) < 0.002 ? 0 : (Math.round(v * sign * 1000) / 1000);
  });
axis('JOYSTICK_X', 0, 1);
axis('JOYSTICK_Y', 1, -1);
axis('JOYSTICK_Z', 2, 1);
for (const b of [1, 2, 3, 4])
  exp('JOYSTICK_' + b, async function (n, f) {
    return !!pad(Math.round(await this.argNum(n, f)))?.buttons[b - 1]?.pressed;
  });
exp('PRECISE_TIMER', () => performance.now() / 1000);

const fileTime = function (this: Interp) {
  const s = fsOf(this);
  return s.read ? vfs.get(normPath(s.read, s.cwd)) : undefined;
};
exp(['FILE_CREATE', 'FILE_OPEN', 'FILE_MODI'], function () {
  const fl = fileTime.call(this);
  if (!fl) return 0;
  return fl.time / 1000 - new Date(fl.time).getTimezoneOffset() * 60 + EPOCH1601;
});
cmd(['FILE_CREATE', 'FILE_OPEN', 'FILE_MODI'], async function (n, f) {
  const fl = fileTime.call(this);
  const v = await this.argNum(n, f);
  if (!fl) {
    this.fileError = true;
    return;
  }
  const ms = (v - EPOCH1601 - tzOff(v)) * 1000;
  fl.time = ms;
  const s = fsOf(this);
  const p = normPath(s.read, s.cwd);
  const t = fl.time;
  vfs.touch(p);
  fl.time = t;
});

// ------------------------------------------------------------ 3D grafika, paměťové bloky, konfigurace, síť (d3dcmd.ts)

registerD3D({ cmd, exp, part, pic, picParam, fileState: fsOf, readData, writeBytes, hooks });
registerNet({ cmd, exp, part });
registerMisc({ cmd, exp, part, fileState: fsOf, readData, writeBytes });
