// Zbývající prvky Petra: registry Windows (náhrada v úložišti prohlížeče), znaková sada,
// přezdívky souborů (ALIASES.INI) a čtení/zápis předmětů (ICO) a sprajtů (SPR) v souborech.
// Převod ExecCom/ExecNum/ExecTxt.cpp, BufIcon.cpp (CIcon::LoadFile/SaveFile) a BufSprt.cpp.
import { iniGet, iniSet, type D3DHelpers, type IniState } from './d3dcmd';
import { decodeIcoAt, encodeIco } from '../formats/ico';
import { decodeSpr, encodeSpr, sprLength, type RgbaImage, type SpriteData } from '../formats/peter';
import type { Interp, IconVal } from './interp';
import type { SpriteState } from './stage';
import palette from '../data/peter-palette.json';

const PAL = palette as number[][];
const ri = (v: number) => (isFinite(v) ? Math.round(v) : 0);

// ------------------------------------------------------------------ registry

/** Registry se ukládají v prohlížeči (localStorage), klíče i položky bez rozlišení velikosti písmen. */
type RegValue = { n: string; t: 's' | 'n'; v: string | number };
const REG_STORE = 'petr-registry';
let regCache: Record<string, Record<string, RegValue>> | null = null;
function regAll(): Record<string, Record<string, RegValue>> {
  if (regCache) return regCache;
  try {
    regCache = JSON.parse(localStorage.getItem(REG_STORE) || '{}');
  } catch {
    regCache = {};
  }
  return regCache!;
}
function regSave() {
  try {
    localStorage.setItem(REG_STORE, JSON.stringify(regAll()));
  } catch {
    /* plné nebo nedostupné úložiště */
  }
}

interface RegState {
  key: number;
  subkey: string;
  value: string;
}
const REGS = new WeakMap<Interp, RegState>();
function regOf(it: Interp): RegState {
  let s = REGS.get(it);
  if (!s) {
    // jako v Petrovi: Software\<Jméno programu> (první písmeno velké, ostatní malá)
    const p = (it.env.prog.name || 'program').toLowerCase();
    REGS.set(it, (s = { key: 1, subkey: 'Software\\' + p.charAt(0).toUpperCase() + p.slice(1), value: 'Config' }));
  }
  return s;
}
const regPath = (s: RegState) =>
  s.key + '\\' + s.subkey.split('\\').map((x) => x.trim()).filter(Boolean).join('\\').toLowerCase();

function regGet(it: Interp): RegValue | undefined {
  const s = regOf(it);
  return regAll()[regPath(s)]?.[s.value.toLowerCase()];
}
function regSet(it: Interp, v: RegValue | null) {
  const s = regOf(it);
  const all = regAll();
  const k = regPath(s);
  if (v) (all[k] ??= {})[s.value.toLowerCase()] = v;
  else {
    if (!all[k]) return;
    delete all[k][s.value.toLowerCase()];
  }
  regSave();
}

// ------------------------------------------------------------------ přezdívky (ALIASES.INI)

/** Soubor ALIASES.INI ve složce souboru a klíč = jméno souboru (InitAlias). */
function aliasOf(name: string): { dir: string; key: string } {
  name = name.trim().replace(/\\$/, '');
  let pos = name.lastIndexOf('\\') + 1;
  if (pos === 0) pos = name.lastIndexOf(':') + 1;
  return { dir: name.slice(0, pos), key: name.slice(pos) };
}
const LANG_CZ = 5, LANG_EN = 9;
const LANGS = [LANG_CZ, LANG_EN, 7, 10, 12, 14, 16, 19, 21, 25, 27, 29, 36, 1, 2, 3, 4, 6, 8, 11, 13, 15, 17, 18, 20, 22, 24, 26, 30, 31, 32, 34];

// ------------------------------------------------------------------ obrázky

function canvasRgba(c: HTMLCanvasElement): RgbaImage {
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  return { w: c.width, h: c.height, data: d.data };
}
function rgbaCanvas(img: RgbaImage): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.w;
  c.height = img.h;
  c.getContext('2d', { willReadFrequently: true })!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
  return c;
}
let icoSeq = 0;

/** Sprajt bez dat (zobrazený jen ikonou) jako jednofázový sprajt Petra. */
function spriteData(s: SpriteState): SpriteData | null {
  if (s.data) return s.data;
  if (!s.fallback) return null;
  return { faze: 1, smer: 1, klid: 1, w: s.fallback.width, h: s.fallback.height, delay: 55, level: 1000, kroku: 8, frames: [canvasRgba(s.fallback)] };
}

// ------------------------------------------------------------------ registrace prvků

export function registerMisc(H: Pick<D3DHelpers, 'cmd' | 'exp' | 'part' | 'fileState' | 'readData' | 'writeBytes'>) {
  const { cmd, exp } = H;

  // registry
  exp('REG_KEY', function () {
    return regOf(this).key;
  });
  cmd('REG_KEY', async function (n, f) {
    regOf(this).key = ri(await this.argNum(n, f));
  });
  for (const [k, p] of [['REG_SUBKEY', 'subkey'], ['REG_VALUE', 'value']] as const) {
    exp(k, function () {
      return regOf(this)[p];
    });
    cmd(k, async function (n, f) {
      const a = this.arg(n);
      regOf(this)[p] = a ? await this.text(a, f) : '';
    });
  }
  exp('REG_STRING', async function (n, f) {
    const a = this.arg(n);
    const dflt = a ? await this.text(a, f) : '';
    const v = regGet(this);
    return v && v.t === 's' ? String(v.v) : dflt;
  });
  cmd('REG_STRING', async function (n, f) {
    const a = this.arg(n);
    if (!a) return regSet(this, null); // bez hodnoty = zrušení položky
    regSet(this, { n: regOf(this).value, t: 's', v: await this.text(a, f) });
  });
  exp('REG_NUM', async function (n, f) {
    const dflt = ri(await this.argNum(n, f));
    const v = regGet(this);
    return v && v.t === 'n' ? Number(v.v) : dflt;
  });
  cmd('REG_NUM', async function (n, f) {
    if (!this.arg(n)) return regSet(this, null);
    regSet(this, { n: regOf(this).value, t: 'n', v: ri(await this.argNum(n, f)) | 0 });
  });

  // znaková sada (texty webová verze drží v Unicode, čísla se jen pamatují jako v Petrovi)
  const CP = new WeakMap<Interp, number>();
  exp('CODEPAGE', function () {
    return CP.get(this) ?? 1250;
  });
  cmd('CODEPAGE', async function (n, f) {
    CP.set(this, Math.max(0, ri(await this.argNum(n, f))));
  });

  // přezdívka souboru
  exp('ALIAS', function () {
    const fs = H.fileState(this);
    if (!fs.read) {
      this.fileError = true;
      return '';
    }
    const { dir, key } = aliasOf(fs.read);
    const dot = key.lastIndexOf('.');
    const dflt = dot >= 0 ? key.slice(0, dot) : key;
    const NONE = '\u0000';
    for (const lang of LANGS) {
      const st: IniState = { file: dir + 'ALIASES.INI', section: 'LANGID ' + lang, key };
      const v = iniGet(this, H, NONE, st);
      if (v !== NONE) return v;
    }
    return dflt;
  });
  cmd('ALIAS', async function (n, f) {
    const a = this.arg(n);
    const t = (a ? await this.text(a, f) : '').trim();
    const fs = H.fileState(this);
    if (!fs.write) {
      this.fileError = true;
      return;
    }
    const { dir, key } = aliasOf(fs.write);
    iniSet(this, H, t || null, { file: dir + 'ALIASES.INI', section: 'LANGID ' + LANG_CZ, key });
  });

  // předmět (ICO) v souboru
  exp('FILE_ICON', async function () {
    const data = await H.readData.call(this);
    const fs = H.fileState(this);
    const r = data ? decodeIcoAt(data, fs.readOff) : null;
    if (!r) {
      this.fileError = true;
      return this.env.emptyIcon;
    }
    fs.readOff += r.len;
    return { key: 'fico' + ++icoSeq, canvas: rgbaCanvas(r.img) } as IconVal;
  });
  cmd('FILE_ICON', async function (n, f) {
    const a = this.arg(n);
    const ic = a ? await this.icon(a, f) : this.env.emptyIcon;
    H.writeBytes.call(this, encodeIco(canvasRgba(ic.canvas), PAL));
  });

  // sprajt (SPR) v souboru
  exp('FILE_SPRITE', async function () {
    const data = await H.readData.call(this);
    const fs = H.fileState(this);
    const len = data ? sprLength(data, fs.readOff) : 0;
    let spr: SpriteData | null = null;
    if (len) {
      try {
        spr = decodeSpr(data!.slice(fs.readOff, fs.readOff + len).buffer);
      } catch {
        spr = null;
      }
    }
    if (!spr) {
      this.fileError = true;
      return { data: null, fallback: null, mesh: true, look: true };
    }
    fs.readOff += len;
    // „vzhled“ sprajtu: přiřazením do proměnné sprajtu se převezme, poloha zůstane
    return { data: spr, fallback: null, mesh: true, look: true };
  });
  cmd('FILE_SPRITE', async function (n, f) {
    const a = this.arg(n);
    const v = a ? ((await this.ev(a, f)) as SpriteState | null) : null;
    const d = v ? spriteData(v) : null;
    if (!d) {
      this.fileError = true;
      return;
    }
    H.writeBytes.call(this, encodeSpr(d, PAL));
  });
}
