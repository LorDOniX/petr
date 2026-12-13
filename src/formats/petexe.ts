// Import původních programů Petra (.exe s datovou sekcí „.petprg“) do formátu webové verze.
// Podle zdrojáků Petra 2.50: ProgFile.h / ProgFile.cpp (FileLoad*), Loader/Load.cpp (distribuční verze).

import { CLS, ID, keyOf } from '../elements';
import type { FncValue, MapValue, PNode, Program, Role } from '../model';
import { uid } from '../model';
import { decompress, indexedToRgba, type RgbaImage } from './peter';
import funcs from '../data/peter-elements.json';

const ICONW = 32;
const ICONSIZE = ICONW * ICONW;

// příznaky položky programu (PETPROG.Param)
const F_CHILDS = 0x01;
const F_NEXT = 0x02;
const F_EXP = 0x04;
const F_LOCK = 0x08;
const F_OFF = 0x10;

interface RawItem {
  param: number;
  refBlok: number;
  refIndex: number;
  datBlok: number;
  datIndex: number;
  icon: number;
  name: number;
  children: RawItem[];
  index: number;
}

interface Block {
  name: string;
  len: number;
  count: number;
  ver: number;
  extra2: number;
  off: number;
}

export interface ImportResult {
  prog: Program;
  warnings: string[];
}

/** Převod obrázku na data URL (v prohlížeči přes canvas; v testech lze nahradit). */
export type ImageEncoder = (img: RgbaImage) => string;

const IMP = new Map<string, number>();
for (const f of (funcs as any).funcs as { id: number; imp: string }[]) if (f.imp && !IMP.has(f.imp)) IMP.set(f.imp, f.id);

const LANG_PREF = [5, 9]; // čeština, angličtina

function decodeText(bytes: Uint8Array, cp: number): string {
  if (cp === 0) {
    let s = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
    return s;
  }
  const labels: Record<number, string> = { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' };
  try {
    return new TextDecoder(labels[cp] ?? 'windows-' + cp).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Najde datovou sekci Petra v souboru EXE. Vrací offset záhlaví PET a příznak distribuční verze. */
function findSection(u8: Uint8Array, dv: DataView): { off: number; release: boolean } {
  if (u8[0] === 0x4d && u8[1] === 0x5a) {
    const pe = dv.getUint32(0x3c, true);
    if (pe + 24 < u8.length && dv.getUint32(pe, true) === 0x00004550) {
      const nsec = dv.getUint16(pe + 6, true);
      const opt = dv.getUint16(pe + 20, true);
      const so = pe + 24 + opt;
      for (let i = 0; i < nsec; i++) {
        const s = so + i * 40;
        const name = String.fromCharCode(...u8.subarray(s, s + 8)).replace(/\0.*$/, '');
        if (name === '.petprg' || name === '.rtexts') {
          const off = dv.getUint32(s + 20, true);
          return { off, release: u8[off] === 0x52 };
        }
      }
    }
    throw new Error('Soubor neobsahuje program Petra (chybí sekce .petprg).');
  }
  // samostatná data (bez zavaděče)
  return { off: 0, release: u8[0] === 0x52 };
}

export function importPetExe(buf: ArrayBuffer, fileName: string, encode: ImageEncoder): ImportResult {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  const warnings: string[] = [];
  const { off, release } = findSection(u8, dv);
  const ident = String.fromCharCode(u8[off], u8[off + 1], u8[off + 2]);
  if ((ident !== 'PET' && ident !== 'REL') || u8[off + 3] !== 1) throw new Error('Neznámý formát dat programu Petra.');
  const dataOff = dv.getInt32(off + 8, true);
  const nblocks = dv.getInt32(off + 12, true);
  if (nblocks <= 0) throw new Error('Soubor neobsahuje žádný program (jen zavaděč).');
  const blocks: Block[] = [];
  let p = off + dataOff;
  for (let i = 0; i < nblocks; i++) {
    const b = off + 16 + i * 32;
    const len = Math.max(0, dv.getInt32(b, true));
    blocks.push({
      name: String.fromCharCode(...u8.subarray(b + 8, b + 16)).trim(),
      len,
      count: Math.max(0, dv.getInt32(b + 4, true)),
      ver: dv.getInt32(b + 16, true),
      extra2: dv.getInt32(b + 20, true),
      off: p,
    });
    p += len;
  }
  const blk = (name: string) => blocks.find((b) => b.name === name);
  const blkIndex = (name: string) => blocks.findIndex((b) => b.name === name);

  // ---------------------------------------------------------- palety
  const pal: number[][] = [];
  const pb = blk('PALETTE');
  if (pb) for (let i = 0; i < pb.count; i++) pal.push([u8[pb.off + i * 4 + 2], u8[pb.off + i * 4 + 1], u8[pb.off + i * 4]]);
  const palIndex = (i: number) => pal[i] ?? [255, 255, 255];

  // ---------------------------------------------------------- jednoduchá data
  const reals: number[] = [];
  const rb = blk('REAL');
  if (rb) for (let i = 0; i < rb.count; i++) reals.push(dv.getFloat64(rb.off + i * 8, true));
  const bools: boolean[] = [];
  const bb = blk('BOOL');
  if (bb) for (let i = 0; i < bb.count; i++) bools.push(u8[bb.off + i] !== 0);

  // ---------------------------------------------------------- texty (vícejazyčné)
  const texts: string[] = [];
  const tb = blk('TEXT');
  if (tb) {
    const langs: { lang: number; arr: string[] }[] = [];
    let q = tb.off;
    const end = tb.off + tb.len;
    const nl = tb.ver === 1 ? Math.max(1, tb.extra2) : 1;
    for (let l = 0; l < nl; l++) {
      let lang = 0;
      let cp = 0;
      if (tb.ver === 1) {
        lang = dv.getInt32(q, true) & 0xff;
        cp = dv.getInt32(q + 4, true);
        q += 8;
      }
      const arr: string[] = [];
      for (let i = 0; i < tb.count && q + 4 <= end; i++) {
        const n = Math.max(0, dv.getInt32(q, true));
        q += 4;
        const bytes = u8.slice(q, q + n * (cp === 0 ? 2 : 1));
        q += bytes.length;
        if (release) for (let k = 0; k < bytes.length; k++) bytes[k] = (123 - bytes[k]) & 0xff;
        arr.push(decodeText(bytes, cp));
      }
      langs.push({ lang, arr });
    }
    const order = [...LANG_PREF.map((lg) => langs.find((x) => x.lang === lg)), ...langs].filter((x): x is { lang: number; arr: string[] } => !!x && x.lang !== 0);
    if (!order.length && langs.length) order.push(langs[0]);
    for (let i = 0; i < tb.count; i++) {
      let t = '';
      for (const L of order) {
        t = L.arr[i] ?? '';
        if (t) break;
      }
      texts.push(t);
    }
  }

  // ---------------------------------------------------------- ikony (předměty 32×32)
  const iconPx: Uint8Array[] = [];
  const ib = blk('PICTURE');
  if (ib) {
    let q = ib.off;
    const end = ib.off + ib.len;
    for (let i = 0; i < ib.count && q < end; i++) {
      if (ib.ver === 1) {
        const size = dv.getInt32(q, true);
        iconPx.push(decompress(u8, q + 4, ICONSIZE, ICONW));
        q += size + 4;
      } else {
        iconPx.push(u8.slice(q, q + ICONSIZE));
        q += ICONSIZE;
      }
    }
  }
  const iconUrlCache = new Map<number, string>();
  const iconUrl = (i: number): string | undefined => {
    if (!iconPx[i]) return undefined;
    if (!iconUrlCache.has(i)) iconUrlCache.set(i, encode(indexedToRgba(iconPx[i], 0, ICONW, ICONW, pal)));
    return iconUrlCache.get(i);
  };
  /** Barva barevné konstanty = prostřední bod ikony (CompNum.cpp, IDF_COLOR). */
  const iconColor = (i: number): number => {
    const px = iconPx[i];
    if (!px) return 0xffffff;
    const c = px[ICONW * (ICONW / 2) + ICONW / 2];
    if (c === 0) return 0xff000000; // průhledná
    const [r, g, b] = palIndex(c);
    return r | (g << 8) | (b << 16);
  };

  // ---------------------------------------------------------- plochy
  const maps: { w: number; h: number; icons: number[]; params: number[] }[] = [];
  const mb = blk('MAP');
  if (mb) {
    let q = mb.off;
    for (let i = 0; i < mb.count; i++) {
      const w = Math.max(1, dv.getInt32(q, true));
      const h = Math.max(1, dv.getInt32(q + 4, true));
      q += 8;
      const icons: number[] = [];
      const params: number[] = [];
      for (let k = 0; k < w * h; k++) {
        icons.push(dv.getInt32(q, true));
        params.push(dv.getUint32(q + 4, true));
        q += 8;
      }
      maps.push({ w, h, icons, params });
    }
  }

  // ---------------------------------------------------------- obrázky (pozadí)
  const pics: string[] = [];
  const gb = blk('BACKGRND');
  if (gb) {
    let q = gb.off;
    for (let i = 0; i < gb.count; i++) {
      const w = Math.max(1, dv.getInt32(q, true));
      const h = Math.max(1, dv.getInt32(q + 4, true));
      q += 8;
      let px: Uint8Array;
      if (gb.ver === 1) {
        const size = dv.getInt32(q, true);
        px = decompress(u8, q + 4, w * h, w);
        q += size + 4;
      } else {
        px = u8.subarray(q, q + w * h);
        q += w * h;
      }
      pics.push(encode(indexedToRgba(px, 0, w, h, pal)));
    }
  }

  // ---------------------------------------------------------- sprajty
  const sprites: any[] = [];
  const sb = blk('SPRITE');
  if (sb) {
    let q = sb.off;
    for (let i = 0; i < sb.count; i++) {
      const faze = Math.max(1, dv.getInt32(q, true));
      const smer = Math.max(1, dv.getInt32(q + 4, true));
      const klid = Math.min(faze, Math.max(1, dv.getInt32(q + 8, true)));
      const w = Math.max(1, dv.getUint16(q + 12, true));
      const h = Math.max(1, dv.getUint16(q + 14, true));
      const delay = Math.max(0, dv.getInt32(q + 16, true));
      const level = dv.getInt32(q + 20, true);
      const kroku = Math.max(0, dv.getFloat64(q + 24, true));
      q += 32;
      const frames: string[] = [];
      for (let k = 0; k < faze * smer; k++) {
        let px: Uint8Array;
        if (sb.ver === 1) {
          const size = dv.getInt32(q, true);
          px = decompress(u8, q + 4, w * h, w);
          q += size + 4;
        } else {
          px = u8.subarray(q, q + w * h);
          q += w * h;
        }
        frames.push(encode(indexedToRgba(px, 0, w, h, pal)));
      }
      sprites.push({ faze, klid, smer, w, h, delay, kroku, level, frames });
    }
  }

  // ---------------------------------------------------------- zvuky a hudba
  const sounds: string[] = [];
  const wb = blk('SOUND');
  if (wb) {
    let q = wb.off;
    for (let i = 0; i < wb.count; i++) {
      const size = Math.max(0, dv.getInt32(q, true));
      const samples = dv.getUint32(q + 4, true);
      const format = dv.getUint16(q + 8, true);
      const channels = u8[q + 10] === 2 ? 2 : 1;
      const bits = u8[q + 11] === 16 ? 16 : 8;
      const data = u8.subarray(q + 12, q + 12 + size);
      sounds.push(wavUrl(data, format, samples, channels, bits));
      q += 12 + size;
    }
  }
  const musics: string[] = [];
  const ub = blk('MUSIC');
  if (ub) {
    let q = ub.off;
    for (let i = 0; i < ub.count; i++) {
      const size = Math.max(0, dv.getInt32(q, true));
      musics.push('data:audio/midi;base64,' + b64(u8.subarray(q + 4, q + 4 + size)));
      q += 4 + size;
    }
  }

  // ---------------------------------------------------------- import funkcí
  const imports: { name: string; fn: number }[] = [];
  const mpb = blk('IMPORT');
  if (mpb) {
    let q = mpb.off;
    for (let i = 0; i < mpb.count; i++) {
      const n = u8[q];
      const name = String.fromCharCode(...u8.subarray(q + 1, q + 1 + n));
      q += 1 + n;
      const fn = name === 'd3d_zbias' ? IMP.get('d3d_zgroup') : IMP.get(name);
      if (fn == null) warnings.push(`neznámý prvek „${name}“`);
      imports.push({ name, fn: fn ?? ID('COMMENT') });
    }
  }

  // ---------------------------------------------------------- stromy programu
  const readTree = (name: string): { roots: RawItem[]; all: RawItem[] } => {
    const b = blk(name);
    const all: RawItem[] = [];
    const roots: RawItem[] = [];
    if (!b) return { roots, all };
    const stack: RawItem[] = [];
    const next: boolean[] = [true];
    for (let i = 0; i < b.count; i++) {
      const q = b.off + i * 32;
      const it: RawItem = {
        param: dv.getInt32(q, true),
        refBlok: dv.getInt32(q + 4, true),
        refIndex: dv.getInt32(q + 8, true),
        datBlok: dv.getInt32(q + 12, true),
        datIndex: dv.getInt32(q + 16, true),
        icon: dv.getInt32(q + 20, true),
        name: dv.getInt32(q + 24, true),
        children: [],
        index: i,
      };
      all.push(it);
      (stack.length ? stack[stack.length - 1].children : roots).push(it);
      next[stack.length] = (it.param & F_NEXT) !== 0;
      if (it.param & F_CHILDS) {
        stack.push(it);
        next[stack.length] = true;
      } else {
        while (!next[stack.length] && stack.length > 0) stack.pop();
      }
    }
    return { roots, all };
  };
  const G = readTree('GLOBAL');
  const L = readTree('LOCAL');
  const E = readTree('PROGRAM');
  const iGlobal = blkIndex('GLOBAL');
  const iLocal = blkIndex('LOCAL');
  const iImport = blkIndex('IMPORT');
  const iClass = blkIndex('CLASS');
  const bn = (i: number) => blocks[i]?.name;

  // id pro každou definici (globální a místní)
  const gid = G.all.map(() => uid());
  const lid = L.all.map(() => uid());
  const idOf = (blok: number, index: number): string | undefined =>
    blok === iGlobal ? gid[index] : blok === iLocal ? lid[index] : undefined;
  /** Kořen místních proměnných (LOCAL) → funkce, která ho vlastní (kvůli odkazům na kořen). */
  const localOwner = new Map<number, string>();

  /** Prvek (fn) podle deklarace: interní prvek z tabulky importu, nebo definice proměnné/funkce. */
  const fnOf = (it: RawItem, depth = 0): number => {
    if (it.refBlok === iImport || it.refBlok === iClass) return imports[it.refIndex]?.fn ?? ID('COMMENT');
    const tgt = it.refBlok === iGlobal ? G.all[it.refIndex] : it.refBlok === iLocal ? L.all[it.refIndex] : undefined;
    if (tgt && depth < 50) return fnOf(tgt, depth + 1);
    return ID('COMMENT');
  };
  const isDefRef = (it: RawItem) => it.refBlok === iGlobal || it.refBlok === iLocal;

  // roles podle indexu dat (ProgFile.cpp Save: ikona 0 = pozadí, plocha 0, sprajt 0 = Petřík, 1 = Lucka)
  const roleOf = (it: RawItem, fn: number): Role | undefined => {
    const d = bn(it.datBlok);
    if (fn === CLS.MAP && d === 'MAP' && it.datIndex === 0) return 'map';
    if ((fn === CLS.ICON || fn === ID('NONE')) && d === 'PICTURE' && it.datIndex === 0) return 'empty';
    if (fn === CLS.SPRITE && d === 'SPRITE' && it.datIndex === 0) return 'peter';
    if (fn === CLS.SPRITE && d === 'SPRITE' && it.datIndex === 1) return 'lucy';
    return undefined;
  };
  const usedRoles = new Set<Role>();

  /** Odkazy z ploch na ikony: index ikony → id definice předmětu. */
  const iconDef = new Map<number, string>();
  const pendingMaps: { node: PNode; map: number }[] = [];

  const flags = (n: PNode, it: RawItem) => {
    if (it.param & F_EXP) n.exp = true;
    if (it.param & F_OFF) n.off = true;
    if (it.param & F_LOCK) n.lock = true;
  };

  /** Definice (okno globálních nebo místních proměnných). */
  const convDef = (it: RawItem, ids: string[]): PNode => {
    let fn = fnOf(it);
    const n: PNode = { id: ids[it.index], fn, children: [] };
    flags(n, it);
    if (it.name >= 0 && texts[it.name] != null) n.name = texts[it.name];
    let role = roleOf(it, fn);
    if (role && usedRoles.has(role)) role = undefined;
    if (role) {
      usedRoles.add(role);
      n.role = role;
      if (role === 'empty') n.fn = fn = CLS.ICON;
    }
    const d = bn(it.datBlok);
    if (fn === CLS.FNC) {
      n.value = fncValue(it, n.id);
    } else if (d === 'REAL') n.value = reals[it.datIndex] ?? 0;
    else if (d === 'BOOL') n.value = bools[it.datIndex] ?? false;
    else if (d === 'TEXT') n.value = texts[it.datIndex] ?? '';
    else if (d === 'PICTURE') {
      if (role !== 'empty') n.value = iconUrl(it.datIndex) ? { png: iconUrl(it.datIndex) } : null;
      else n.value = null;
      if (!iconDef.has(it.datIndex)) iconDef.set(it.datIndex, n.id);
    } else if (d === 'MAP') pendingMaps.push({ node: n, map: it.datIndex });
    else if (d === 'BACKGRND') n.value = pics[it.datIndex] ? { png: pics[it.datIndex] } : null;
    else if (d === 'SPRITE') n.value = sprites[it.datIndex] ?? null;
    else if (d === 'SOUND') n.value = sounds[it.datIndex] ? { wav: sounds[it.datIndex] } : null;
    else if (d === 'MUSIC') n.value = musics[it.datIndex] ? { mid: musics[it.datIndex] } : null;
    // vlastní ikona prvku (u předmětů je ikona zároveň hodnotou)
    if (it.icon >= 0 && fn !== CLS.ICON && fn !== ID('COLOR')) {
      const u = iconUrl(it.icon);
      if (u) n.ico = u;
    }
    if (keyOf(fn) === 'COMMAND_LINE') n.role = 'params';
    if (keyOf(fn) === 'RETURN_CODE') n.role = 'retcode';
    if (fn === ID('PAR')) n.role = 'in';
    if (fn === ID('OUT')) n.role = 'out';
    n.children = it.children.map((c) => convDef(c, ids));
    return n;
  };

  /** Tělo a místní proměnné funkce (FNC → kořen v LOCAL → kořen v PROGRAM). */
  const fncValue = (it: RawItem, ownerId: string): FncValue => {
    let localRoot: RawItem | undefined;
    let editRoot: RawItem | undefined;
    if (bn(it.datBlok) === 'LOCAL') localRoot = L.all[it.datIndex];
    else if (bn(it.datBlok) === 'PROGRAM') editRoot = E.all[it.datIndex];
    if (localRoot) {
      localOwner.set(localRoot.index, ownerId);
      if (bn(localRoot.datBlok) === 'PROGRAM') editRoot = E.all[localRoot.datIndex];
    }
    const locals = localRoot ? localRoot.children.map((c) => convDef(c, lid)) : [];
    if (!locals.some((x) => x.role === 'in')) locals.unshift({ id: uid(), fn: ID('PAR'), role: 'in', exp: true, children: [] });
    if (!locals.some((x) => x.role === 'out')) locals.splice(1, 0, { id: uid(), fn: ID('OUT'), role: 'out', exp: true, children: [] });
    const v: FncValue = { body: [], locals };
    if (editRoot) bodies.push({ v, root: editRoot });
    return v;
  };
  const bodies: { v: FncValue; root: RawItem }[] = [];

  /** Příkazy a výrazy v těle funkce. */
  const convCmd = (it: RawItem): PNode => {
    const fn = fnOf(it);
    const n: PNode = { id: uid(), fn, children: [] };
    flags(n, it);
    if (isDefRef(it)) {
      let ref = idOf(it.refBlok, it.refIndex);
      if (it.refBlok === iLocal && localOwner.has(it.refIndex)) ref = localOwner.get(it.refIndex);
      if (ref) n.ref = ref;
    } else {
      if (it.name >= 0 && texts[it.name] != null) n.name = texts[it.name];
      if (fn === ID('COLOR')) n.value = it.icon >= 0 ? iconColor(it.icon) : 0xffffff;
      else if (it.icon >= 0) {
        const u = iconUrl(it.icon);
        if (u) n.ico = u;
      }
      if (it.refBlok === iImport && imports[it.refIndex] && !IMP.has(imports[it.refIndex].name)) n.name = `(neznámý prvek ${imports[it.refIndex].name})`;
    }
    n.children = it.children.map(convCmd);
    return n;
  };

  // globální definice; funkce dostanou tělo až po převedení všech definic (odkazy)
  const global = G.roots.map((r) => convDef(r, gid));
  // místní kořeny bez vlastníka (nepoužité funkce) se nepřevádějí
  for (const b of bodies) b.v.body = b.root.children.map(convCmd);

  // hlavní funkce: ta, jejíž tělo je kořen 0 v PROGRAM
  const fncs: PNode[] = [];
  const rec = (l: PNode[]) =>
    l.forEach((x) => {
      if (x.fn === CLS.FNC && x.value) fncs.push(x);
      rec(x.children);
    });
  rec(global);
  let main = fncs.find((f) => bodies.some((b) => b.v === f.value && b.root.index === 0)) ?? fncs[0];
  if (main) main.role = 'main';
  else warnings.push('program nemá hlavní funkci');
  if (global[0]?.fn === CLS.GROUP) global[0].role = 'root';

  // plochy: ikony podle definic předmětů; chybějící předměty se doplní do skupiny
  const extra: PNode[] = [];
  for (const { node, map } of pendingMaps) {
    const m = maps[map];
    if (!m) {
      node.value = { w: 20, h: 15, cells: new Array(300).fill(null) } as MapValue;
      continue;
    }
    const cells = m.icons.map((ic) => {
      if (ic <= 0) return null;
      let id = iconDef.get(ic);
      if (!id && iconPx[ic]) {
        id = uid();
        iconDef.set(ic, id);
        extra.push({ id, fn: CLS.ICON, name: `předmět ${ic}`, children: [], value: { png: iconUrl(ic) } });
      }
      return id ?? null;
    });
    node.value = { w: m.w, h: m.h, cells, params: m.params } as MapValue;
  }
  if (extra.length) global.push({ id: uid(), fn: CLS.GROUP, name: 'předměty z ploch (doplněno při importu)', children: extra });

  const name = (main?.name || fileName.replace(/\.[^.]*$/, '')).trim() || 'Program';
  return { prog: { version: 1, name, global }, warnings };
}

function b64(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Sestaví soubor WAV z dat zvuku Petra (PCM nebo jiný formát s hlavičkou WAVEFORMATEX na začátku dat). */
function wavUrl(data: Uint8Array, format: number, samples: number, channels: number, bits: number): string {
  let fmt: Uint8Array;
  let body: Uint8Array;
  if (format === 1 || data.length < 18) {
    fmt = new Uint8Array(16);
    const f = new DataView(fmt.buffer);
    f.setUint16(0, 1, true);
    f.setUint16(2, channels, true);
    f.setUint32(4, samples, true);
    f.setUint32(8, (samples * channels * bits) / 8, true);
    f.setUint16(12, (channels * bits) / 8, true);
    f.setUint16(14, bits, true);
    body = data;
  } else {
    const cb = data[16] | (data[17] << 8);
    fmt = data.subarray(0, 18 + cb);
    body = data.subarray(18 + cb);
  }
  const pad = fmt.length & 1;
  const total = 4 + 8 + fmt.length + pad + 8 + body.length;
  const out = new Uint8Array(8 + total);
  const o = new DataView(out.buffer);
  const str = (p: number, s: string) => [...s].forEach((c, i) => (out[p + i] = c.charCodeAt(0)));
  str(0, 'RIFF');
  o.setUint32(4, total, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  o.setUint32(16, fmt.length, true);
  out.set(fmt, 20);
  let p = 20 + fmt.length + pad;
  str(p, 'data');
  o.setUint32(p + 4, body.length, true);
  out.set(body, p + 8);
  return 'data:audio/wav;base64,' + b64(out);
}
