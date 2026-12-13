// Definice stavebních prvků Petra. Data (názvy, ikony, pravidla přetahování a strom
// "Základní prvky") jsou vygenerovaná ze zdrojáků Petra 2.50 (Unlicense) skriptem
// scripts/gen-elements.py.
import data from './data/peter-elements.json';

export interface ElemDef {
  id: number;
  key: string;
  name: string;
  src: number; // co prvek "je" (PR_*)
  dst: number; // co prvek přijímá jako potomky (PR_*)
  par: number; // parametry (P.*)
  imp: string;
}

export const PR = {
  COMMAND: 0x1,
  EXPRES: 0x2,
  TEXT: 0x4,
  BOOL: 0x8,
  ICON: 0x10,
  MAP: 0x20,
  PIC: 0x40,
  SPRITE: 0x80,
  SOUND: 0x100,
  MUSIC: 0x200,
  DIGIT: 0x400,
} as const;
export const PR_ALLDATA = 0x3fe;

export const P = {
  EXP: 0x1,
  LOCK: 0x2,
  OFF: 0x8,
  ONE: 0x20,
  INTERN: 0x40,
  NOMOVE: 0x80,
  SETPAR: 0x200,
  PARPAR: 0x400,
} as const;

const byId = new Map<number, ElemDef>();
const byKey = new Map<string, ElemDef>();
for (const f of data.funcs as ElemDef[]) {
  byId.set(f.id, f);
  if (!byKey.has(f.key)) byKey.set(f.key, f);
}

export function el(id: number): ElemDef {
  const e = byId.get(id);
  if (!e) throw new Error('Neznámý prvek ' + id);
  return e;
}

/** Číslo prvku podle klíče (název konstanty IDF_ bez předpony). */
export function ID(key: string): number {
  const e = byKey.get(key);
  if (!e) throw new Error('Neznámý prvek ' + key);
  return e.id;
}

export function keyOf(id: number): string {
  return byId.get(id)?.key ?? '';
}

/** Strom "Základní prvky" – [úroveň, id prvku, bez reference]. */
export const STRUCT_TREE = data.struct as [number, number, number][];
/** Kořeny "Knihovny proměnných a funkcí". */
export const CLASS_IDS = (data.cls as [number, number, number][]).map((r) => r[1]);

export const IDF_BASE = 20000;

/** Třídy proměnných (typy definic). */
export const CLS = {
  FNC: ID('FNC'),
  REAL: ID('REAL'),
  BOOL: ID('BOOL'),
  TEXT: ID('TEXT'),
  ICON: ID('ICON'),
  MAP: ID('MAP'),
  PIC: ID('PIC'),
  SND: ID('SND'),
  MUS: ID('MUS'),
  SPRITE: ID('SPRITE'),
  GROUP: ID('GROUP'),
  LIST: ID('LIST'),
};

export const CLASS_SET = new Set<number>([CLS.FNC, CLS.REAL, CLS.BOOL, CLS.TEXT, CLS.ICON, CLS.MAP, CLS.PIC, CLS.SND, CLS.MUS, CLS.SPRITE]);

/** Složka knihovny (assets) pro danou třídu. */
export const CLASS_FOLDER: Record<number, string> = {
  [CLS.REAL]: 'NUMBER',
  [CLS.BOOL]: 'BOOL',
  [CLS.TEXT]: 'TEXT',
  [CLS.ICON]: 'ICON',
  [CLS.MAP]: 'MAP',
  [CLS.PIC]: 'PICTURE',
  [CLS.SND]: 'SOUND',
  [CLS.MUS]: 'MUSIC',
  [CLS.SPRITE]: 'SPRITE',
};

// ------------------------------------------------------------ ikony z atlasu

const ATLAS_COLS = 32;

/** Vytvoří element s ikonou prvku z atlasu public/peter-icons.png. */
export function atlasIcon(id: number, size = 32): HTMLElement {
  const d = document.createElement('span');
  d.className = 'ico';
  setAtlasIcon(d, id, size);
  return d;
}

export function setAtlasIcon(d: HTMLElement, id: number, size = 32) {
  const i = id - IDF_BASE;
  const s = size / 32;
  d.style.width = d.style.height = size + 'px';
  d.style.backgroundImage = 'url(peter-icons.png)';
  d.style.backgroundSize = `${1024 * s}px auto`;
  d.style.backgroundPosition = `-${(i % ATLAS_COLS) * size}px -${Math.floor(i / ATLAS_COLS) * size}px`;
}

let atlasImg: Promise<HTMLImageElement> | null = null;
export function loadAtlas(): Promise<HTMLImageElement> {
  atlasImg ??= new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = 'peter-icons.png';
  });
  return atlasImg;
}

/** Ikona prvku jako data URL PNG 32×32 (pro výchozí předměty). */
export async function atlasDataUrl(id: number): Promise<string> {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const img = await loadAtlas().catch(() => null);
  if (!img) return c.toDataURL(); // samostatná hra bez atlasu ikon
  const i = id - IDF_BASE;
  c.getContext('2d')!.drawImage(img, (i % ATLAS_COLS) * 32, Math.floor(i / ATLAS_COLS) * 32, 32, 32, 0, 0, 32, 32);
  return c.toDataURL();
}

/** Výchozí hodnoty parametrů prvků (z kompilátoru zavaděče Petra). */
export const DEFAULTS = (data as any).defaults as Record<string, Record<string, number | boolean>>;
