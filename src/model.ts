// Datový model programu Petra.
import { CLS, ID, P, el, CLASS_SET } from './elements';

/** Uzel stromu (definice v okně proměnných nebo příkaz v programu). */
export interface PNode {
  id: string;
  fn: number; // číslo prvku (IDF_*)
  name?: string; // vlastní jméno (u konstant je to hodnota)
  children: PNode[];
  exp?: boolean; // rozvinuto
  off?: boolean; // vypnuto
  ref?: string; // odkaz na definici proměnné/funkce
  role?: Role; // zvláštní význam výchozích prvků
  value?: any; // hodnota definice nebo konstanty (barva)
  icon?: string; // vlastní ikona (data URL nebo /lib/...)
  src?: string; // zdroj v knihovně (cesta v assets)
  ico?: string; // vlastní ikona prvku nastavená tlačítkem Ikona (data URL)
  lock?: boolean; // zamknuto proti úpravám (tlačítko Zamknout)
}

export type Role = 'root' | 'main' | 'map' | 'empty' | 'peter' | 'lucy' | 'params' | 'retcode' | 'in' | 'out';

export interface FncValue {
  body: PNode[];
  locals: PNode[]; // kořeny: vstupní proměnné, výstupní proměnná
}

export interface MapValue {
  w: number;
  h: number;
  cells: (string | null)[]; // id definice předmětu (null = prázdné políčko), řádky zdola nahoru
  params?: number[]; // parametry políček (hodnoty 1–3, přepínače)
}

export interface IconValue {
  png: string; // data URL 32×32
}

export interface Program {
  version: 1;
  name: string;
  global: PNode[];
}

let counter = 0;
export function uid(): string {
  return Date.now().toString(36) + '-' + (counter++).toString(36) + Math.random().toString(36).slice(2, 6);
}

export function node(fn: number, extra: Partial<PNode> = {}): PNode {
  return { id: uid(), fn, children: [], ...extra };
}

export function isDef(n: PNode): boolean {
  return !n.ref && CLASS_SET.has(n.fn) && n.role !== 'root';
}

/** Jméno uzlu pro zobrazení. */
export function displayName(n: PNode, resolve?: (id: string) => PNode | undefined): string {
  if (n.ref && resolve) {
    const d = resolve(n.ref);
    if (d) return d.name ?? el(d.fn).name;
    return '(chybí) ' + el(n.fn).name;
  }
  return n.name ?? el(n.fn).name;
}

export function walk(list: PNode[], fn: (n: PNode, parent: PNode | null) => void, parent: PNode | null = null) {
  for (const n of list) {
    fn(n, parent);
    walk(n.children, fn, n);
  }
}

export function findIn(list: PNode[], id: string): PNode | undefined {
  for (const n of list) {
    if (n.id === id) return n;
    const r = findIn(n.children, id);
    if (r) return r;
  }
  return undefined;
}

export function findParent(list: PNode[], id: string): { parent: PNode | null; list: PNode[]; index: number } | undefined {
  const rec = (arr: PNode[], parent: PNode | null): ReturnType<typeof findParent> => {
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].id === id) return { parent, list: arr, index: i };
      const r = rec(arr[i].children, arr[i]);
      if (r) return r;
    }
    return undefined;
  };
  return rec(list, null);
}

/** Hluboká kopie s novými id (včetně těla a místních proměnných funkcí); odkazy uvnitř kopie se přesměrují. */
export function cloneNode(n: PNode): PNode {
  const c: PNode = JSON.parse(JSON.stringify(n));
  const map = new Map<string, string>();
  const each = (x: PNode, f: (x: PNode) => void) => {
    f(x);
    x.children.forEach((y) => each(y, f));
    if (x.fn === CLS.FNC && !x.ref && x.value && Array.isArray(x.value.body)) {
      (x.value as FncValue).body.forEach((y) => each(y, f));
      (x.value as FncValue).locals.forEach((y) => each(y, f));
    }
  };
  each(c, (x) => {
    const id = uid();
    map.set(x.id, id);
    x.id = id;
  });
  each(c, (x) => {
    if (x.ref && map.has(x.ref)) x.ref = map.get(x.ref);
  });
  return c;
}

export function newLocals(): PNode[] {
  return [
    node(ID('PAR'), { role: 'in', exp: true }),
    node(ID('OUT'), { role: 'out', exp: true }),
  ];
}

export function newFnc(name?: string): PNode {
  return node(CLS.FNC, { name, value: { body: [], locals: newLocals() } as FncValue, exp: true });
}

export function defaultValue(fn: number): any {
  switch (fn) {
    case CLS.FNC:
      return { body: [], locals: newLocals() } as FncValue;
    case CLS.REAL:
      return 0;
    case CLS.BOOL:
      return false;
    case CLS.TEXT:
      return '';
    case CLS.MAP:
      return { w: 20, h: 15, cells: new Array(20 * 15).fill(null) } as MapValue;
    default:
      return null;
  }
}

/** Nový program podle výchozí prázdné aplikace Petra. */
export function newProgram(name = 'Nový program'): Program {
  const main = newFnc(name);
  main.role = 'main';
  const locals = (main.value as FncValue).locals;
  locals[0].children.push(node(ID('COMMAND_LINE'), { role: 'params' }));
  locals[1].children.push(node(ID('RETURN_CODE'), { role: 'retcode' }));
  const root = node(CLS.GROUP, {
    name: 'základní proměnné a funkce',
    role: 'root',
    exp: true,
    children: [
      main,
      node(CLS.MAP, { name: 'plocha', role: 'map', value: defaultValue(CLS.MAP) }),
      node(CLS.ICON, { name: 'prázdné políčko', role: 'empty', value: null }),
      node(CLS.SPRITE, { name: 'Petřík', role: 'peter', src: 'SPRITE/PETER.SPR' }),
      node(CLS.SPRITE, { name: 'Lucka', role: 'lucy', src: 'SPRITE/LUCY.SPR' }),
    ],
  });
  return { version: 1, name, global: [root] };
}

const FIXED_PARTS = new Set(
  ['LIST_SIZE', 'LIST_INDEX', 'LIST_AUTO', 'SPRITE_X', 'SPRITE_Y', 'SPRITE_SMER', 'SPRITE_VISIBLE', 'SPRITE_MOVE', 'SPRITE_FAZE', 'SPRITE_STATUS'].map((k) => ID(k)),
);

/** Prvky, které nelze smazat ani přesunout. */
export function isFixed(n: PNode): boolean {
  if (n.role) return true;
  // části seznamu a sprajtu v okně proměnných
  if (!n.ref && FIXED_PARTS.has(n.fn)) return true;
  if (!n.ref && !CLASS_SET.has(n.fn) && n.fn !== CLS.GROUP) {
    return (el(n.fn).par & P.NOMOVE) !== 0;
  }
  return false;
}

// ------------------------------------------------------------ uložení

const STORAGE_KEY = 'petr.program.v1';

export function saveLocal(p: Program) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* plné úložiště – ignorovat */
  }
}

export function loadLocal(): Program | null {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    if (!s) return null;
    const p = JSON.parse(s) as Program;
    return p.version === 1 ? p : null;
  } catch {
    return null;
  }
}
