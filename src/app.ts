// Hlavní okno editoru Petra: čtyři stromy a okno detailu uprostřed.
import { CLASS_FOLDER, CLASS_IDS, CLASS_SET, CLS, DEFAULTS, ID, IDF_BASE, P, PR, PR_ALLDATA, STRUCT_TREE, atlasIcon, el, keyOf } from './elements';
import { IconEditor, peterColors } from './editors/icon-editor';
import { MapEditor } from './editors/map-editor';
import { SpriteEditor, emptySprite, spriteFromValue, type SpriteValue } from './editors/sprite-editor';
import { libIconPng, libIndex, libMap, libSprite, libText, libUrl, rgbaToCanvas, type LibIndex, type LibNode } from './lib';
import {
  cloneNode, defaultValue, displayName, findParent, isDef, isFixed, loadLocal, newProgram, node, saveLocal, walk,
  type FncValue, type MapValue, type PNode, type Program,
} from './model';
import { isImplemented, formatNum } from './runtime/interp';
import { Runner } from './runtime/runner';
import { MusicPlayer } from './runtime/midi';
import { loadSong } from './runtime/music';
import { importPetExe } from './formats/petexe';
import { browsePrograms } from './progbrowser';
import { exportHtml } from './export/pack';
import { TreeView, drag, type DragPayload, type DropPos, type TreeAdapter } from './tree';

type TreeName = 'global' | 'local' | 'edit' | 'struct' | 'classes';
type PanelName = 'global' | 'local' | 'detail' | 'struct' | 'classes';

/** Ikona tlačítek Sbalit vše / Rozbalit vše: malý strom s rámečkem − nebo + (jako přepínače větví). */
const TREE_ICON = (k: 'plus' | 'minus') =>
  `<svg class="tbs" width="16" height="16" viewBox="0 0 16 16" shape-rendering="crispEdges">` +
  `<path d="M4.5 9v6M5 10.5h4M5 14.5h4" stroke="#404040" stroke-dasharray="1 1" fill="none"/>` +
  `<rect x="9.5" y="9.5" width="5" height="2" fill="#ffd84a" stroke="#806000"/>` +
  `<rect x="9.5" y="13.5" width="5" height="2" fill="#ffd84a" stroke="#806000"/>` +
  `<rect x="0.5" y="0.5" width="8" height="8" fill="#fff" stroke="#404040"/>` +
  `<path d="M2 4.5h5${k === 'plus' ? 'M4.5 2v5' : ''}" stroke="#000" fill="none"/></svg>`;

/** Horní lišta: [akce, popis, index obrázku v toolbar.png] – pořadí a obrázky jako v Petrovi. */
const TOOLBAR: ([string, string, number] | '|')[] = [
  ['run', 'Spustit (F5)', 0],
  ['open', 'Otevřít (Ctrl+O)', 2],
  ['save', 'Uložit (Ctrl+S)', 4],
  '|',
  ['undo', 'Zpět (Ctrl+Z)', 6],
  ['redo', 'Vpřed (Ctrl+Y)', 7],
  ['cut', 'Vyjmout (Ctrl+X)', 8],
  ['copy', 'Kopírovat (Ctrl+C)', 9],
  ['paste', 'Vložit (Ctrl+V)', 10],
  ['del', 'Smazat (Delete)', 11],
  ['all', 'Vybrat vše – rozbalí všechny větve (Ctrl+A)', 12],
  '|',
  ['zin', 'Zvětšit', 16],
  ['zout', 'Zmenšit', 17],
  ['hprev', 'Předešlá editace (Alt+←)', 66],
  ['hnext', 'Následující editace (Alt+→)', 67],
  '|',
  ['lock', 'Zamknout', 74],
  ['off', 'Vypnout', 75],
  ['name', 'Popis (F2)', 81],
  ['defname', 'Implicitní popis', 76],
  ['icon', 'Ikona', 82],
  ['deficon', 'Implicitní ikona', 77],
  '|',
  ['decl', 'Deklarace', 71],
  ['rprev', 'Předešlé použití', 72],
  ['rnext', 'Další použití', 73],
  '|',
  ['find', 'Hledání textu (Ctrl+F)', 68],
  ['fprev', 'Zpětně text (Shift+F3)', 69],
  ['fnext', 'Další text (F3)', 70],
];

/** Části seznamu a sprajtu v okně proměnných. */
const PART_KEYS = new Set(['LIST_SIZE', 'LIST_INDEX', 'LIST_AUTO', 'SPRITE_X', 'SPRITE_Y', 'SPRITE_SMER', 'SPRITE_VISIBLE', 'SPRITE_MOVE', 'SPRITE_FAZE', 'SPRITE_STATUS']);
const spriteParts = () =>
  ['SPRITE_X', 'SPRITE_Y', 'SPRITE_SMER', 'SPRITE_VISIBLE', 'SPRITE_MOVE', 'SPRITE_FAZE', 'SPRITE_STATUS'].map((k) => node(ID(k)));

const ZOOMS = [0.5, 0.625, 0.75, 0.875, 1, 1.25, 1.5, 2];

interface SNode {
  idx: number;
  fn: number;
  level: number;
  children: SNode[];
  usable: boolean;
}

type CNode = { k: 'cls'; fn: number } | { k: 'lib'; fn: number; lib: LibNode };

// ---------------------------------------------------------------- strom Základních prvků

function buildStruct(): SNode[] {
  const roots: SNode[] = [];
  const stack: SNode[] = [];
  STRUCT_TREE.forEach(([level, fn], idx) => {
    const s: SNode = { idx, fn, level, children: [], usable: false };
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    (stack.length ? stack[stack.length - 1].children : roots).push(s);
    stack.push(s);
  });
  const mark = (s: SNode): boolean => {
    let any = false;
    for (const c of s.children) any = mark(c) || any;
    const e = el(s.fn);
    s.usable = isImplemented(s.fn) && (e.src !== 0 || e.dst !== 0 || any);
    return s.usable || any;
  };
  roots.forEach(mark);
  return roots;
}

export class App {
  prog: Program;
  private index = new Map<string, PNode>();
  private refCount = new Map<string, number>();
  private struct = buildStruct();
  private structByIdx = new Map<number, SNode>();
  private structExp = new Set<number>();
  private clsExp = new Set<string>();
  private lib: LibIndex = {};
  private editId = '';
  private localOwnerId = '';
  private sel: { tree: TreeName; key: string } | null = null;
  private trees!: Record<'global' | 'local' | 'struct' | 'classes', TreeView<any>>;
  private editTree: TreeView<PNode> | null = null;
  private detailEl!: HTMLElement;
  private detailTitle!: HTMLElement;
  private statusEl!: HTMLElement;
  private cleanup: (() => void) | null = null;
  private runner: Runner | null = null;
  // ladění
  private breakpoints = new Set<string>();
  private execId: string | null = null;
  private dbgEl: HTMLElement | null = null;
  private iconCache = new Map<string, string>();
  // horní lišta
  private activePanel: PanelName = 'detail';
  private iconMode: string | null = null; // id prvku, jehož ikona se edituje uprostřed
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private lastSnap = '';
  private lastPush = 0;
  private lastMerge = false;
  private batching = false;
  private clip: { kind: 'def' | 'cmd'; json: string } | null = null; // json = pole uzlů
  private multi: { tree: TreeName; keys: Set<string>; anchor?: string } | null = null; // vícenásobný výběr
  private nav: { id: string; icon: boolean }[] = [];
  private navPos = -1;
  private navLock = false;
  private zoom: Record<string, number> = (() => {
    try {
      return JSON.parse(localStorage.getItem('petr.zoom') ?? '{}');
    } catch {
      return {};
    }
  })();
  private findInput!: HTMLInputElement;
  private fileInput!: HTMLInputElement;

  constructor(private root: HTMLElement) {
    this.prog = loadLocal() ?? newProgram();
    const idx = (l: SNode[]) =>
      l.forEach((s) => {
        this.structByIdx.set(s.idx, s);
        idx(s.children);
      });
    idx(this.struct);
    this.ensureParts(this.prog.global);
    this.reindex();
    this.lastSnap = JSON.stringify(this.prog);
    this.editId = this.mainFn()?.id ?? '';
    this.localOwnerId = this.editId;
    this.layout();
    this.renderAll();
    this.showDetail();
    libIndex().then((l) => {
      this.lib = l;
      if (!Object.keys(l).length) this.status('Knihovna (složka assets) není k dispozici – spusťte aplikaci přes „npm run dev“.', true);
      this.trees.classes.render();
    });
  }

  // ------------------------------------------------------------ data

  private mainFn(): PNode | undefined {
    return [...this.index.values()].find((n) => n.role === 'main');
  }

  resolve = (id: string) => this.index.get(id);

  private reindex() {
    this.index.clear();
    this.refCount.clear();
    const rec = (l: PNode[]) =>
      l.forEach((n) => {
        this.index.set(n.id, n);
        if (n.ref) this.refCount.set(n.ref, (this.refCount.get(n.ref) ?? 0) + 1);
        if (n.fn === CLS.FNC && !n.ref && n.value) {
          rec((n.value as FncValue).body);
          rec((n.value as FncValue).locals);
        }
        rec(n.children);
      });
    rec(this.prog.global);
  }

  /** Kořenový seznam, ve kterém uzel leží (globální, lokální nebo tělo funkce). */
  private locate(id: string): { list: PNode[]; parent: PNode | null; index: number; tree: TreeName; fn?: PNode } | undefined {
    const g = findParent(this.prog.global, id);
    if (g) return { ...g, tree: 'global' };
    for (const n of this.index.values()) {
      if (n.fn !== CLS.FNC || n.ref || !n.value) continue;
      const v = n.value as FncValue;
      const l = findParent(v.locals, id);
      if (l) return { ...l, tree: 'local', fn: n };
      const b = findParent(v.body, id);
      if (b) return { ...b, tree: 'edit', fn: n };
    }
    return undefined;
  }

  private get editDef(): PNode | undefined {
    return this.index.get(this.editId);
  }

  private get localOwner(): PNode | undefined {
    return this.index.get(this.localOwnerId) ?? this.mainFn();
  }

  changed(full = true) {
    this.reindex();
    if (!this.batching) this.record(!full);
    saveLocal(this.prog);
    if (full) this.renderAll();
    else this.updateToolbar();
  }

  /** Více změn jako jeden krok pro Zpět. */
  private batch(f: () => void) {
    this.batching = true;
    try {
      f();
    } finally {
      this.batching = false;
      this.lastPush = 0;
      this.record();
      this.updateToolbar();
    }
  }

  /** Uloží stav pro Zpět/Vpřed (rychle po sobě jdoucí změny, např. psaní, se sloučí). */
  private record(merge = false) {
    const snap = JSON.stringify(this.prog);
    if (snap === this.lastSnap) return;
    const now = Date.now();
    if (!merge || !this.lastMerge || now - this.lastPush > 1000 || !this.undoStack.length) {
      this.undoStack.push(this.lastSnap);
      if (this.undoStack.length > 200) this.undoStack.shift();
    }
    this.lastPush = now;
    this.lastMerge = merge;
    this.redoStack = [];
    this.lastSnap = snap;
  }

  private status(t: string, err = false) {
    this.statusEl.textContent = t;
    this.statusEl.classList.toggle('err', err);
  }

  // ------------------------------------------------------------ rozvržení

  private layout() {
    this.root.innerHTML = `
      <div class="toolbar">${TOOLBAR.map((b) =>
        b === '|' ? '<span class="sep"></span>' : `<button data-a="${b[0]}" title="${b[1]}"><span class="tbi" style="background-position:-${b[2] * 16}px 0"></span></button>`,
      ).join('')}
        <input class="tb-find" type="search" placeholder="hledaný text" title="Hledaný text – Enter: další, Shift+Enter: předchozí" />
        <span class="sep"></span>
        <button data-a="treeclose" title="Sbalit vše – sbalí všechny větve stromu v aktivní sekci">${TREE_ICON('minus')}</button>
        <button data-a="treeopen" title="Rozbalit vše – rozbalí všechny větve stromu v aktivní sekci">${TREE_ICON('plus')}</button>
        <span class="tb-right">
          <button data-a="programs" class="txt" title="Otevřít program ze složky převedených programů (složky a programy s ikonami jako v Petrovi)">Otevřít program</button>
          <button data-a="new" class="txt" title="Nový program">Nový</button>
          <button data-a="export" class="txt" title="Uložit program jako samostatnou webovou hru (jeden soubor HTML)">Exportovat hru</button>
          <button data-a="help" class="txt" title="Nápověda k vybranému prvku (F1)">?</button>
        </span>
        <input type="file" accept=".json,.petr,.exe" hidden />
      </div>
      <div class="main">
        <div class="col left">
          <section class="panel p-global"><h2>Společné proměnné a funkce</h2></section>
          <div class="splitter h"></div>
          <section class="panel p-local"><h2>Místní proměnné a funkce</h2></section>
        </div>
        <section class="panel p-detail"><h2 class="detail-title"></h2><div class="detail"></div></section>
        <div class="col right">
          <section class="panel p-struct"><h2>Základní prvky, koš</h2></section>
          <div class="splitter h"></div>
          <section class="panel p-classes"><h2>Knihovna proměnných a funkcí</h2></section>
        </div>
      </div>
      <div class="statusbar"></div>`;
    this.detailEl = this.root.querySelector('.detail')!;
    this.detailTitle = this.root.querySelector('.detail-title')!;
    this.statusEl = this.root.querySelector('.statusbar')!;
    this.trees = {
      global: new TreeView(this.defAdapter('global'), 't-global'),
      local: new TreeView(this.defAdapter('local'), 't-local'),
      struct: new TreeView(this.structAdapter(), 't-struct'),
      classes: new TreeView(this.classAdapter(), 't-classes'),
    };
    this.root.querySelector('.p-global')!.append(this.trees.global.el);
    this.root.querySelector('.p-local')!.append(this.trees.local.el);
    this.root.querySelector('.p-struct')!.append(this.trees.struct.el);
    this.root.querySelector('.p-classes')!.append(this.trees.classes.el);

    const file = this.root.querySelector('input[type=file]') as HTMLInputElement;
    this.root.querySelector('.toolbar')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!b || b.disabled) return;
      if (b.dataset.a === 'open') file.click();
      else this.action(b.dataset.a!);
    });
    this.findInput = this.root.querySelector('.tb-find') as HTMLInputElement;
    this.findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.find(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') this.findInput.blur();
    });
    this.fileInput = file;
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      try {
        const buf = await f.arrayBuffer();
        const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
        if (head[0] === 0x4d && head[1] === 0x5a) {
          // původní program Petra (.exe)
          const r = importPetExe(buf, f.name, (img) => rgbaToCanvas(img).toDataURL());
          this.load(r.prog);
          this.status(
            'Program „' + r.prog.name + '“ převzat z ' + f.name + '.' + (r.warnings.length ? ' Upozornění: ' + r.warnings.join('; ') : ' Uložte ho tlačítkem Uložit.'),
            r.warnings.length > 0,
          );
          return;
        }
        const p = JSON.parse(new TextDecoder().decode(buf)) as Program;
        if (p.version !== 1 || !Array.isArray(p.global)) throw new Error('neznámý formát');
        this.load(p);
        this.status('Program „' + p.name + '“ načten.');
      } catch (err) {
        this.status('Soubor nelze načíst: ' + (err as Error).message, true);
      }
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    // aktivní sekce má výrazné záhlaví (jako v originálu)
    const panels = [...this.root.querySelectorAll('.panel')] as HTMLElement[];
    const activate = (p: HTMLElement | null) => {
      if (!p) return;
      panels.forEach((x) => x.classList.toggle('active', x === p));
      this.activePanel = (p.className.match(/p-(\w+)/)?.[1] ?? 'detail') as PanelName;
      this.updateToolbar();
    };
    this.root.querySelector('.main')!.addEventListener('mousedown', (e) => activate((e.target as HTMLElement).closest('.panel')), true);
    this.root.querySelector('.main')!.addEventListener('focusin', (e) => activate((e.target as HTMLElement).closest('.panel')));
    activate(this.root.querySelector('.p-detail'));
    this.root.querySelectorAll('.splitter').forEach((s) => this.splitter(s as HTMLElement));
    this.root.querySelector('.main')!.addEventListener('contextmenu', (e) => this.contextMenu(e as MouseEvent));
    window.addEventListener('mousedown', (e) => {
      if (!(e.target as HTMLElement).closest('.ctx-menu')) document.querySelector('.ctx-menu')?.remove();
    });
    this.applyZoom();
    this.status('Přetahujte prvky ze „Základních prvků“ do programu. Proměnné vytvoříte přetažením z Knihovny do Společných proměnných.');
  }

  private splitter(s: HTMLElement) {
    s.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const col = s.parentElement!;
      const top = s.previousElementSibling as HTMLElement;
      const r = col.getBoundingClientRect();
      const move = (ev: MouseEvent) => {
        const h = Math.max(80, Math.min(r.height - 80, ev.clientY - r.top));
        top.style.flex = `0 0 ${h}px`;
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
  }

  private renderAll() {
    this.trees.global.render();
    this.trees.local.render();
    this.trees.struct.render();
    this.trees.classes.render();
    this.editTree?.render();
    this.detailTitle.textContent = this.editDef ? displayName(this.editDef) : '';
    this.root.querySelector('.p-local h2')!.textContent =
      'Místní proměnné a funkce' + (this.localOwner && this.localOwner.role !== 'main' ? ' – ' + displayName(this.localOwner) : '');
    this.applyZoom();
    this.updateToolbar();
  }

  /** Okno „Otevřít program“ se složkami a programy s ikonami (programs-web). */
  private async openFromPrograms() {
    const r = await browsePrograms();
    if (!r) return;
    this.load(r.prog);
    this.status('Program „' + r.prog.name + '“ otevřen ze složky programů (' + r.path + '). Spustíte ho klávesou F5.');
  }

  private load(p: Program) {
    this.prog = p;
    this.ensureParts(p.global);
    this.reindex();
    this.lastPush = 0;
    this.record();
    this.editId = this.mainFn()?.id ?? '';
    this.localOwnerId = this.editId;
    this.sel = null;
    saveLocal(p);
    this.renderAll();
    this.showDetail();
  }

  private async exportGame() {
    this.status('Připravuji samostatnou hru…');
    try {
      const { html, problems } = await exportHtml(this.prog);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      a.download = (this.prog.name || 'hra').replace(/[\\/:*?"<>|]/g, '_') + '.html';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      this.status(problems.length ? `Hra uložena, ale něco chybí: ${problems.join('; ')}` : `Hra uložena jako ${a.download} – otevře se v libovolném prohlížeči.`);
    } catch (e) {
      this.status('Export se nepovedl: ' + (e as Error).message);
    }
  }

  private newProgram() {
    if (!confirm('Zahodit aktuální program a začít nový?')) return;
    this.load(newProgram());
    this.status('Nový program připraven. Lze ho hned spustit.');
  }

  private saveFile() {
    const blob = new Blob([JSON.stringify(this.prog, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (this.prog.name || 'program').replace(/[\\/:*?"<>|]/g, '_') + '.petr.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private helpData: Promise<{ topics: string[]; ids: Record<string, number> }> | null = null;

  /** Prvek, ke kterému se zobrazí nápověda (vybraný v libovolném stromu). */
  private helpFn(): number | null {
    if (!this.sel) return null;
    if (this.sel.tree === 'struct') return this.structByIdx.get(Number(this.sel.key.slice(1)))?.fn ?? null;
    if (this.sel.tree === 'classes') return this.sel.key.startsWith('c') ? Number(this.sel.key.slice(1)) : null;
    const n = this.selNode();
    if (!n) return null;
    const d = n.ref ? this.resolve(n.ref) : n;
    return d ? d.fn : null;
  }

  /** Nápověda (F1): popis prvku z originální nápovědy Petra, jinak ovládání webové verze. */
  private async help(fn = this.helpFn()) {
    this.helpData ??= fetch('peter-help.json').then((r) => r.json());
    let win = document.querySelector('.help-win') as HTMLElement | null;
    if (!win) {
      win = document.createElement('div');
      win.className = 'help-win';
      const t = document.createElement('div');
      t.className = 'help-title';
      const close = document.createElement('button');
      close.textContent = '✕';
      close.title = 'Zavřít (Esc)';
      close.addEventListener('click', () => win!.remove());
      t.append(Object.assign(document.createElement('span'), { textContent: 'Nápověda' }), close);
      const body = document.createElement('div');
      body.className = 'help-body';
      body.addEventListener('click', (e) => {
        const a = (e.target as HTMLElement).closest('a[data-id]') as HTMLElement | null;
        if (a) void this.help(Number(a.dataset.id));
      });
      win.append(t, body);
      win.addEventListener('keydown', (e) => e.key === 'Escape' && win!.remove());
      document.body.append(win);
    }
    const body = win.querySelector('.help-body') as HTMLElement;
    let html = '';
    if (fn != null) {
      try {
        const h = await this.helpData;
        const i = h.ids[String(fn)];
        if (i != null) html = h.topics[i];
      } catch {
        html = '';
      }
    }
    if (html) {
      body.innerHTML = html;
      body.querySelectorAll('i.hi[data-icon]').forEach((x) =>
        x.replaceWith(atlasIcon(Number((x as HTMLElement).dataset.icon), x.closest('h3') ? 32 : 20)),
      );
      if (fn != null && !isImplemented(fn))
        body.insertAdjacentHTML('afterbegin', '<p class="help-note">Tento prvek webová verze zatím neumí.</p>');
    } else {
      body.innerHTML = `<h3>Ovládání webové verze</h3><ul>
        <li>Prvky přetahujte myší ze „Základních prvků“ do programu (okno uprostřed).</li>
        <li>Novou proměnnou vytvoříte přetažením typu (číslo, příznak, text, předmět…) nebo souboru z „Knihovny“ do „Společných“ nebo „Místních“ proměnných.</li>
        <li>Proměnnou použijete přetažením ze Společných/Místních proměnných do programu.</li>
        <li>Prvek smažete klávesou Delete nebo přetažením do „Základních prvků, koše“.</li>
        <li>Více prvků vyberete s Ctrl nebo Shift, Ctrl+A vybere vše.</li>
        <li>Přejmenování a zadání hodnoty konstanty: dvojklik na název nebo F2. Barvu zvolíte dvojklikem na prvek „barva“.</li>
        <li>Ctrl při puštění = kopie místo přesunu. Pravé tlačítko otevře nabídku akcí.</li>
        <li>Červené „=“ před prvkem znamená, že mu chybí hodnota.</li>
        <li>F5 spustí program (předtím se zkontroluje), Esc ho ukončí. F1 zobrazí nápovědu k vybranému prvku.</li>
        <li>Šedé prvky webová verze zatím neumí.</li></ul>`;
    }
    body.scrollTop = 0;
  }

  // ------------------------------------------------------------ ikony

  private iconFor(n: PNode, size = 32): HTMLElement {
    if (n.ref) {
      const d = this.resolve(n.ref);
      if (d) return this.iconFor(d, size);
    }
    if (!n.ref && n.ico) {
      const img = document.createElement('img');
      img.className = 'ico';
      img.width = img.height = size;
      img.src = n.ico;
      img.draggable = false;
      return img;
    }
    if (n.fn === ID('COLOR') && !n.ref) {
      const s = document.createElement('span');
      s.className = 'ico color-ico';
      s.style.width = s.style.height = size + 'px';
      const v = typeof n.value === 'number' ? n.value : 0xffffff;
      s.style.background = `rgb(${v & 255},${(v >>> 8) & 255},${(v >>> 16) & 255})`;
      return s;
    }
    if (!n.ref && !n.icon && !n.value?.png) {
      if (n.role === 'empty') return atlasIcon(ID('NONE'), size);
      if (n.role === 'peter') return atlasIcon(ID('PETRIK'), size);
      if (n.role === 'lucy') return atlasIcon(ID('PETRA'), size);
    }
    const src = this.defIconSrc(n);
    if (src) {
      const img = document.createElement('img');
      img.className = 'ico';
      img.width = img.height = size;
      img.src = src;
      img.draggable = false;
      return img;
    }
    return atlasIcon(n.fn, size);
  }

  /** URL ikony definice (předmět, soubor z knihovny), nebo null pro ikonu z atlasu. */
  private defIconSrc(n: PNode): string | null {
    if (n.ref) return null;
    if (n.fn === CLS.ICON) {
      if (n.value?.png) return n.value.png;
      if (n.role === 'empty') return null;
    }
    if (n.icon) return n.icon.startsWith('data:') ? n.icon : libUrl(n.icon);
    return null;
  }

  /** URL obrázku předmětu pro editor plochy. */
  private iconSrc = (id: string | null): string => {
    const d = id ? this.resolve(id) : this.emptyDef();
    if (d?.value?.png) return d.value.png;
    if (d?.icon) return d.icon.startsWith('data:') ? d.icon : libUrl(d.icon);
    let s = this.iconCache.get('atlas-none');
    if (!s) {
      s = this.atlasPng(ID('NONE'));
      this.iconCache.set('atlas-none', s);
    }
    return s;
  };

  private atlasPng(fn: number): string {
    const img = document.querySelector('#atlas-img') as HTMLImageElement | null;
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    if (img?.complete) {
      const i = fn - IDF_BASE;
      c.getContext('2d')!.drawImage(img, (i % 32) * 32, Math.floor(i / 32) * 32, 32, 32, 0, 0, 32, 32);
    }
    return c.toDataURL();
  }

  private emptyDef() {
    return [...this.index.values()].find((n) => n.role === 'empty');
  }

  // ------------------------------------------------------------ pravidla přetahování

  private masks(n: PNode): { src: number; dst: number; par: number } {
    if (n.ref) {
      const d = this.resolve(n.ref);
      if (!d) return { src: 0, dst: 0, par: 0 };
      if (d.fn === CLS.FNC) {
        const out = (d.value as FncValue).locals.find((x) => x.role === 'out')?.children.find((x) => !x.ref && CLASS_SET.has(x.fn));
        const t = out ? el(out.fn).src & ~PR.COMMAND : 0;
        const ins = (d.value as FncValue).locals.find((x) => x.role === 'in')?.children.length ?? 0;
        return { src: PR.COMMAND | t, dst: ins ? PR_ALLDATA : 0, par: 0 };
      }
      const e = el(d.fn);
      return { src: e.src, dst: e.dst, par: e.par };
    }
    const e = el(n.fn);
    return { src: e.src, dst: e.dst, par: e.par };
  }

  /** Masky toho, co by vzniklo z payloadu v okně programu. */
  private payloadMasks(p: DragPayload): { src: number; dst: number; par: number } | null {
    if (p.type === 'struct') return el(this.structByIdx.get(p.idx)!.fn);
    if (p.type === 'node') {
      const n = this.resolve(p.id);
      if (!n) return null;
      if (p.tree === 'edit') return this.masks(n);
      if (isDef(n) || this.isPart(n)) return this.masks({ ...n, ref: n.id });
      if (n.role === 'params' || n.role === 'retcode') return el(n.fn);
    }
    return null;
  }

  private isInside(id: string, maybeChild: PNode | null): boolean {
    for (let p = maybeChild; p; p = this.locate(p.id)?.parent ?? null) if (p.id === id) return true;
    return false;
  }

  private canDropEdit(p: DragPayload, t: PNode | null, pos: DropPos): boolean {
    const m = this.payloadMasks(p);
    if (!m) return false;
    const moving = p.type === 'node' && p.tree === 'edit' ? p.id : null;
    return this.canPlaceEdit(m, moving, t, pos);
  }

  private canPlaceEdit(m: { src: number }, moving: string | null, t: PNode | null, pos: DropPos): boolean {
    const fn = this.editDef;
    if (!fn || fn.fn !== CLS.FNC || this.isLocked(fn)) return false;
    let parent: PNode | null;
    if (!t || t === fn) {
      if (t === fn && pos !== 'inside') return false;
      parent = null;
    } else if (pos === 'inside') parent = t;
    else parent = this.locate(t.id)?.parent ?? null;
    if (parent && this.isLocked(parent)) return false;
    if (moving && (moving === t?.id || (parent && this.isInside(moving, parent)))) return false;
    const pm = parent ? this.masks(parent) : { src: 0, dst: PR.COMMAND, par: 0 };
    if ((m.src & pm.dst) === 0) return false;
    if (parent && pm.par & P.ONE && parent.children.filter((c) => c.id !== moving).length >= 1) return false;
    return true;
  }

  private canDropDefs(tree: 'global' | 'local', p: DragPayload, t: PNode | null, pos: DropPos): boolean {
    if (tree === 'local' && !this.localOwner) return false;
    let ok = false;
    if (p.type === 'class' || p.type === 'lib') ok = true;
    let isList = false;
    if (p.type === 'struct') {
      const fn = this.structByIdx.get(p.idx)!.fn;
      ok = fn === CLS.GROUP || fn === CLS.LIST;
      isList = fn === CLS.LIST;
    } else if (p.type === 'node' && (p.tree === 'global' || p.tree === 'local')) {
      const n = this.resolve(p.id);
      ok = !!n && !isFixed(n) && (isDef(n) || n.fn === CLS.GROUP || n.fn === CLS.LIST);
      if (ok && t && (n!.id === t.id || this.isInside(n!.id, t))) return false;
      isList = !!n && (n.fn === CLS.LIST || this.hasList(n));
    }
    if (!ok) return false;
    // uvnitř seznamu nemůže být další seznam
    if (isList && t) {
      for (let h: PNode | null = pos === 'inside' ? t : (this.locate(t.id)?.parent ?? null); h; h = this.locate(h.id)?.parent ?? null)
        if (h.fn === CLS.LIST) return false;
    }
    return this.canDefTarget(tree, t, pos);
  }

  private hasList(n: PNode): boolean {
    return n.children.some((c) => c.fn === CLS.LIST || this.hasList(c));
  }

  /** Části seznamu a sprajtu (počet, index, souřadnice, směr…) – v programu se používají jako proměnné. */
  private isPart(n: PNode): boolean {
    return !n.ref && PART_KEYS.has(keyOf(n.fn));
  }

  /** Doplní části sprajtů a seznamů, které chybí (starší programy). */
  private ensureParts(l: PNode[]) {
    for (const n of l) {
      if (n.ref) continue;
      if (n.fn === CLS.SPRITE && !n.role && !n.children.some((c) => this.isPart(c))) n.children.push(...spriteParts());
      if (n.fn === CLS.LIST) {
        const have = new Set(n.children.map((c) => keyOf(c.fn)));
        const add = ['LIST_SIZE', 'LIST_INDEX', 'LIST_AUTO'].filter((k) => !have.has(k)).map((k) => node(ID(k), k === 'LIST_SIZE' ? { name: '10' } : {}));
        n.children.unshift(...add);
      }
      if (n.fn === CLS.FNC && n.value?.locals) this.ensureParts((n.value as FncValue).locals);
      this.ensureParts(n.children);
    }
  }

  private canDefTarget(tree: 'global' | 'local', t: PNode | null, pos: DropPos): boolean {
    if (tree === 'local' && (!this.localOwner || this.isLocked(this.localOwner))) return false;
    if (!t) return true;
    const host = pos === 'inside' ? t : this.locate(t.id)?.parent;
    if (host && this.isLocked(host)) return false;
    if (pos === 'inside') {
      if ((t.fn !== CLS.GROUP && t.fn !== CLS.LIST) || t.ref) return false;
      if (t.role === 'out') return t.children.length === 0;
      return true;
    }
    const par = this.locate(t.id)?.parent;
    if (par?.role === 'out') return false;
    if (tree === 'local' && !par && (t.role === 'in' || t.role === 'out') && pos === 'before') return false;
    return true;
  }

  /** Stavová ikona „=“ v okně programu: prvek čeká na hodnotu (podle CBufProg::GetStateImage). */
  private stateOf(n: PNode): 'set' | 'setopt' | null {
    if (n.children.length) return null;
    const m = this.masks(n);
    if (!(m.dst & PR_ALLDATA) || m.dst & PR.COMMAND) return null;
    const parent = this.locate(n.id)?.parent ?? null;
    const pm = parent ? this.masks(parent) : { src: 0, dst: PR.COMMAND, par: 0 };
    const parentFnc = !!parent?.ref && this.resolve(parent.ref)?.fn === CLS.FNC;
    if (pm.dst & PR.COMMAND || parentFnc || m.par & P.PARPAR || !(m.src & PR.COMMAND)) return m.par & P.SETPAR ? 'set' : 'setopt';
    return null;
  }

  /** Parametr, za který zavaděč Petra dosadí výchozí hodnotu, když chybí. */
  private hasDefault(n: PNode): boolean {
    const parent = this.locate(n.id)?.parent;
    return !!parent && DEFAULTS[keyOf(parent.fn)]?.[keyOf(n.fn)] !== undefined;
  }

  /** Parametr volané funkce bez hodnoty – funkce použije výchozí hodnotu proměnné. */
  private isCallArg(n: PNode): boolean {
    const parent = this.locate(n.id)?.parent;
    return !!parent?.ref && this.resolve(parent.ref)?.fn === CLS.FNC;
  }

  private canDelete(n: PNode): boolean {
    return !isFixed(n) && !this.isLocked(n);
  }

  /** Zamknutý prvek, nebo leží v zamknuté skupině / zamknuté funkci. */
  private isLocked(n: PNode): boolean {
    for (let p: PNode | null = n; p; ) {
      if (p.lock) return true;
      const l = this.locate(p.id);
      p = l ? (l.parent ?? l.fn ?? null) : null;
    }
    return false;
  }

  // ------------------------------------------------------------ vytváření prvků

  private fromStruct(idx: number): PNode {
    const s = this.structByIdx.get(idx)!;
    const n = node(s.fn);
    for (const c of s.children) if (el(c.fn).par & P.NOMOVE) n.children.push(this.fromStruct(c.idx));
    const k = keyOf(s.fn);
    if (k === 'NUM') n.name = '0';
    if (k === 'COLOR') n.value = 0xffffff;
    if (n.children.length) n.exp = true;
    return n;
  }

  private async fromLib(fn: number, lib: LibNode): Promise<PNode[]> {
    const n = node(fn, { name: lib.n, src: lib.p, icon: lib.i });
    try {
      switch (fn) {
        case CLS.REAL:
          n.value = parseFloat((await libText(lib.p)).trim().replace(',', '.')) || 0;
          break;
        case CLS.BOOL:
          n.value = /^\s*(TRUE|1|ANO|YES)/i.test(await libText(lib.p));
          break;
        case CLS.TEXT:
          n.value = await libText(lib.p);
          break;
        case CLS.ICON:
          n.value = { png: await libIconPng(lib.p) };
          n.icon = undefined;
          break;
        case CLS.MAP: {
          const m = await libMap(lib.p);
          const group = node(CLS.GROUP, { name: lib.n + ' – předměty', exp: false });
          const ids = m.icons.map((ic) => {
            const d = node(CLS.ICON, { name: ic.name || 'předmět', value: { png: rgbaToCanvas(ic.img).toDataURL() } });
            group.children.push(d);
            return d.id;
          });
          n.value = {
            w: m.w,
            h: m.h,
            cells: m.cells.map((c) => ids[c.icon] ?? null),
            params: m.cells.map((c) => c.param),
          } as MapValue;
          return [n, group];
        }
        case CLS.SPRITE:
          await libSprite(lib.p);
          n.children = spriteParts();
          break;
        default:
          break;
      }
    } catch (e) {
      this.status('Soubor z knihovny nelze načíst: ' + (e as Error).message, true);
    }
    return [n];
  }

  private newDef(fn: number): PNode {
    const n = node(fn, { name: el(fn).name, value: defaultValue(fn) });
    if (fn === CLS.FNC) n.exp = true;
    if (fn === CLS.SPRITE) n.children = spriteParts();
    return n;
  }

  private insert(list: PNode[], parent: PNode | null, t: PNode | null, pos: DropPos, items: PNode[]) {
    if (!t) {
      list.push(...items);
      return;
    }
    if (pos === 'inside') {
      t.children.push(...items);
      t.exp = true;
      return;
    }
    const arr = parent ? parent.children : list;
    const i = arr.indexOf(t);
    arr.splice(pos === 'before' ? i : i + 1, 0, ...items);
  }

  private detach(id: string): PNode | undefined {
    const l = this.locate(id);
    if (!l) return undefined;
    return l.list.splice(l.index, 1)[0];
  }

  private async dropDefs(tree: 'global' | 'local', p: DragPayload, t: PNode | null, pos: DropPos, copy: boolean) {
    const rootList = tree === 'global' ? this.prog.global : (this.localOwner!.value as FncValue).locals;
    let items: PNode[] = [];
    if (p.type === 'class') items = [this.newDef(p.fn)];
    else if (p.type === 'struct') {
      const fn = this.structByIdx.get(p.idx)!.fn;
      items = [
        fn === CLS.LIST
          ? node(CLS.LIST, {
              exp: true,
              children: [node(ID('LIST_SIZE'), { name: '10' }), node(ID('LIST_INDEX')), node(ID('LIST_AUTO'))],
            })
          : node(CLS.GROUP, { exp: true }),
      ];
    }
    else if (p.type === 'lib') {
      this.status('Načítám ' + p.lib.n + '…');
      items = await this.fromLib(p.fn, p.lib);
      this.status('Vytvořena proměnná „' + p.lib.n + '“.');
    } else if (p.type === 'node') {
      const n = this.resolve(p.id)!;
      items = [copy ? cloneNode(n) : n];
      if (!copy) this.detach(n.id);
    }
    const parent = t ? (pos === 'inside' ? t : (this.locate(t.id)?.parent ?? null)) : null;
    const list = parent ? parent.children : rootList;
    this.insert(list, pos === 'inside' ? null : parent, t, pos, items);
    this.changed();
    const first = items[0];
    if (first && (p.type === 'class' || p.type === 'lib')) {
      this.select(tree, first);
      setTimeout(() => this.trees[tree].startRenameByKey(first.id), 0);
    }
  }

  private dropEdit(p: DragPayload, t: PNode | null, pos: DropPos, copy: boolean) {
    const fn = this.editDef!;
    const body = (fn.value as FncValue).body;
    let item: PNode;
    if (p.type === 'struct') item = this.fromStruct(p.idx);
    else {
      const n = this.resolve(p.id)!;
      if (p.tree === 'edit') {
        item = copy ? cloneNode(n) : n;
        if (!copy) this.detach(n.id);
      } else if (isDef(n) || this.isPart(n)) {
        item = node(n.fn, { ref: n.id });
      } else item = node(n.fn);
    }
    if (!t || t === fn) body.push(item);
    else {
      const parent = pos === 'inside' ? t : (this.locate(t.id)?.parent ?? null);
      this.insert(body, parent, t, pos, [item]);
    }
    this.sel = { tree: 'edit', key: item.id };
    this.changed();
    const k = keyOf(item.fn);
    if (!item.ref && (k === 'NUM' || k === 'TEXT_CONST' || k === 'COMMENT')) setTimeout(() => this.editTree?.startRenameByKey(item.id), 0);
  }

  private remove(n: PNode) {
    if (!this.canDelete(n)) {
      this.status(this.isLocked(n) ? 'Prvek je zamknutý.' : 'Tento prvek nelze smazat.', true);
      return;
    }
    if (isDef(n)) {
      const used: string[] = [];
      const rec = (x: PNode) => {
        if ((this.refCount.get(x.id) ?? 0) > 0) used.push(displayName(x));
        x.children.forEach(rec);
      };
      rec(n);
      if (used.length) {
        this.status(`„${used[0]}“ je použito v programu. Nejdřív odstraňte jeho použití.`, true);
        return;
      }
    }
    if (n.fn === CLS.GROUP || n.fn === CLS.LIST) {
      const stack = [n];
      while (stack.length) {
        const x = stack.pop()!;
        if ((this.refCount.get(x.id) ?? 0) > 0) {
          this.status(`„${displayName(x)}“ ve skupině je použito v programu.`, true);
          return;
        }
        stack.push(...x.children);
      }
    }
    this.detach(n.id);
    if (this.editId === n.id) this.editId = this.mainFn()?.id ?? '';
    if (this.localOwnerId === n.id) this.localOwnerId = this.mainFn()?.id ?? '';
    this.changed();
    if (!this.index.has(this.editId)) this.showDetail();
    else if (isDef(n)) this.showDetail();
  }

  // ------------------------------------------------------------ adaptéry stromů

  private select(tree: TreeName, n: PNode) {
    this.sel = { tree, key: n.id };
    if ((tree === 'global' || tree === 'local') && (isDef(n) || n.role === 'main')) {
      if (n.fn === CLS.FNC) this.localOwnerId = n.id;
      if (this.editId !== n.id || this.iconMode === n.id) {
        this.editId = n.id;
        this.iconMode = null;
        this.showDetail();
      }
    }
    this.renderAll();
  }

  private defAdapter(tree: 'global' | 'local'): TreeAdapter<PNode> {
    return {
      roots: () => (tree === 'global' ? this.prog.global : this.localOwner ? (this.localOwner.value as FncValue).locals : []),
      children: (n) => n.children,
      hasChildren: (n) => n.children.length > 0,
      key: (n) => n.id,
      label: (n) => (keyOf(n.fn) === 'LIST_SIZE' && !n.ref ? `${el(n.fn).name}: ${n.name ?? '0'}` : displayName(n)),
      icon: (n) => this.iconFor(n),
      expanded: (n) => !!n.exp,
      setExpanded: (n, v) => {
        n.exp = v;
        saveLocal(this.prog);
      },
      rowClass: (n) => (n.id === this.editId ? 'editing' : '') + (n.lock ? ' locked' : ''),
      title: (n) => (isDef(n) ? el(n.fn).name : undefined),
      payload: (n) =>
        n.role === 'root' || n.role === 'in' || n.role === 'out' || this.isLocked(n) ? null : { type: 'node', tree, id: n.id },
      canDrop: (p, t, pos) => this.canDropDefs(tree, p, t, pos),
      drop: (p, t, pos, copy) => void this.dropDefs(tree, p, t, pos, copy),
      select: (n, e) => {
        if (!this.clickSel(tree, n, e)) this.select(tree, n);
      },
      isSelected: (n) => this.isMultiSel(tree, n.id),
      rename: (n) => (n.role === 'in' || n.role === 'out' || this.isLocked(n) ? null : displayName(n)),
      commitRename: (n, text) => {
        const t = text.trim();
        if (!t) return;
        // počet záznamů seznamu je číselná konstanta (za číslem může být libovolný text)
        if (keyOf(n.fn) === 'LIST_SIZE' && !/^\d/.test(t)) {
          this.status('Počet záznamů seznamu musí začínat číslem.', true);
          return;
        }
        n.name = t;
        if (n.role === 'main') this.prog.name = t;
        this.changed();
      },
      remove: (n) => (this.multiKeys() ? this.action('del') : this.remove(n)),
      selectedKey: () => (this.sel?.tree === tree ? this.sel.key : null),
    };
  }

  private editAdapter(fn: PNode): TreeAdapter<PNode> {
    return {
      roots: () => [fn],
      children: (n) => (n === fn ? (fn.value as FncValue).body : n.children),
      hasChildren: (n) => (n === fn ? (fn.value as FncValue).body.length > 0 : n.children.length > 0),
      key: (n) => n.id,
      label: (n) => {
        if (n === fn) return displayName(fn);
        const k = keyOf(n.fn);
        if (!n.ref && k === 'TEXT_CONST') return n.name != null ? `„${n.name}“` : el(n.fn).name;
        const d = n.ref ? this.resolve(n.ref) : undefined;
        if (d && this.isPart(d) && d.name == null) {
          const owner = this.locate(d.id)?.parent;
          return `${el(d.fn).name} (${owner ? displayName(owner) : ''})`;
        }
        return displayName(n, this.resolve);
      },
      icon: (n) => this.iconFor(n),
      expanded: (n) => (n === fn ? true : !!n.exp),
      setExpanded: (n, v) => {
        if (n !== fn) n.exp = v;
        saveLocal(this.prog);
      },
      rowClass: (n) => {
        if (n === fn) return 'root' + (fn.lock ? ' locked' : '');
        let c = (n.off ? 'off' : '') + (n.lock ? ' locked' : '') + (n.id === this.editId ? ' editing' : '');
        if (this.breakpoints.has(n.id)) c += ' brk';
        if (n.id === this.execId) c += ' exec';
        if (!n.ref && !isImplemented(n.fn)) c += ' dim';
        if (n.ref && !this.resolve(n.ref)) c += ' broken';
        return c;
      },
      title: (n) => (n !== fn && !n.ref && !isImplemented(n.fn) ? 'Tento prvek webová verze zatím neumí' : undefined),
      state: (n) => (n === fn ? null : this.stateOf(n)),
      payload: (n) => (n === fn || isFixed(n) || this.isLocked(n) ? null : { type: 'node', tree: 'edit', id: n.id }),
      canDrop: (p, t, pos) => this.canDropEdit(p, t, pos),
      drop: (p, t, pos, copy) => this.dropEdit(p, t, pos, copy),
      isSelected: (n) => this.isMultiSel('edit', n.id),
      select: (n, e) => {
        if (n !== fn && this.clickSel('edit', n, e)) return;
        this.multi = null;
        this.sel = { tree: 'edit', key: n.id };
        this.editTree?.render();
        this.trees.global.render();
        this.trees.local.render();
        this.updateToolbar();
      },
      activate: (n) => {
        if (n.ref) {
          const d = this.resolve(n.ref);
          if (d) {
            this.editId = d.id;
            if (d.fn === CLS.FNC) this.localOwnerId = d.id;
            this.showDetail();
            this.renderAll();
          }
          return;
        }
        if (keyOf(n.fn) === 'COLOR') this.pickColor(n);
        else if (n.children.length) {
          n.exp = !n.exp;
          this.editTree?.render();
        }
      },
      rename: (n, explicit) => {
        if (this.isLocked(n)) return null;
        if (n === fn) return displayName(fn);
        if (n.ref) return explicit ? displayName(n, this.resolve) : null;
        const k = keyOf(n.fn);
        if (k === 'NUM') return n.name ?? '0';
        if (k === 'TEXT_CONST' || k === 'COMMENT') return n.name ?? '';
        return explicit ? displayName(n) : null;
      },
      commitRename: (n, text) => {
        const k = keyOf(n.fn);
        if (n.ref) {
          const d = this.resolve(n.ref);
          if (d && text.trim()) d.name = text.trim();
          if (d?.role === 'main') this.prog.name = d.name!;
        } else if (n !== fn && k !== 'NUM' && k !== 'TEXT_CONST' && k !== 'COMMENT') {
          n.name = text.trim() && text.trim() !== el(n.fn).name ? text.trim() : undefined;
        } else if (n === fn) {
          if (text.trim()) {
            fn.name = text.trim();
            if (fn.role === 'main') this.prog.name = fn.name;
          }
        } else if (keyOf(n.fn) === 'NUM') {
          const v = parseFloat(text.replace(',', '.').replace(/\s/g, ''));
          n.name = isNaN(v) ? '0' : formatNum(v);
          n.children = [];
        } else n.name = keyOf(n.fn) === 'COMMENT' && !text.trim() ? undefined : text;
        this.changed();
      },
      remove: (n) => {
        if (n === fn) return;
        if (this.multiKeys()) this.action('del');
        else this.remove(n);
      },
      selectedKey: () => (this.sel?.tree === 'edit' ? this.sel.key : null),
    };
  }

  private structAdapter(): TreeAdapter<SNode> {
    return {
      roots: () => this.struct,
      children: (s) => s.children,
      hasChildren: (s) => s.children.length > 0,
      key: (s) => 's' + s.idx,
      label: (s) => el(s.fn).name,
      icon: (s) => atlasIcon(s.fn),
      expanded: (s) => this.structExp.has(s.idx),
      setExpanded: (s, v) => (v ? this.structExp.add(s.idx) : this.structExp.delete(s.idx)),
      rowClass: (s) => (s.usable ? '' : 'dim'),
      title: (s) => (s.usable ? undefined : el(s.fn).src ? 'Tento prvek webová verze zatím neumí' : undefined),
      payload: (s) =>
        s.usable && (el(s.fn).src || s.fn === CLS.LIST) && !this.isPart(node(s.fn)) ? { type: 'struct', idx: s.idx } : null,
      // koš: přetažení prvku z programu nebo proměnných ho smaže
      canDrop: (p) => p.type === 'node' && !!this.resolve(p.id) && this.canDelete(this.resolve(p.id)!),
      drop: (p) => {
        const n = this.resolve(p.id);
        if (n) this.remove(n);
      },
      selectedKey: () => (this.sel?.tree === 'struct' ? this.sel.key : null),
      select: (s) => {
        this.sel = { tree: 'struct', key: 's' + s.idx };
        this.status(el(s.fn).name + (s.usable ? '' : ' – zatím není ve webové verzi k dispozici'));
        this.trees.struct.render();
        this.updateToolbar();
      },
    };
  }

  private classAdapter(): TreeAdapter<CNode> {
    const kids = (c: CNode): CNode[] => {
      if (c.k === 'cls') {
        const f = CLASS_FOLDER[c.fn];
        return f ? (this.lib[f] ?? []).map((lib) => ({ k: 'lib', fn: c.fn, lib })) : [];
      }
      return (c.lib.c ?? []).map((lib) => ({ k: 'lib', fn: c.fn, lib }));
    };
    const key = (c: CNode) => (c.k === 'cls' ? 'c' + c.fn : 'l' + c.lib.p);
    return {
      roots: () => CLASS_IDS.map((fn) => ({ k: 'cls', fn }) as CNode),
      children: kids,
      hasChildren: (c) => kids(c).length > 0,
      key,
      label: (c) => (c.k === 'cls' ? el(c.fn).name : c.lib.n),
      icon: (c) => {
        if (c.k === 'cls') return atlasIcon(c.fn);
        if (c.lib.d) return atlasIcon(CLS.GROUP);
        if (c.lib.i) {
          const img = document.createElement('img');
          img.className = 'ico';
          img.width = img.height = 32;
          img.loading = 'lazy';
          img.src = libUrl(c.lib.i);
          img.draggable = false;
          return img;
        }
        return atlasIcon(c.fn);
      },
      expanded: (c) => this.clsExp.has(key(c)),
      setExpanded: (c, v) => (v ? this.clsExp.add(key(c)) : this.clsExp.delete(key(c))),
      title: (c) => (c.k === 'cls' ? 'Přetáhněte do Společných proměnných a vznikne nová proměnná' : c.lib.p),
      payload: (c) => (c.k === 'cls' ? { type: 'class', fn: c.fn } : c.lib.d ? null : { type: 'lib', fn: c.fn, lib: c.lib }),
      selectedKey: () => (this.sel?.tree === 'classes' ? this.sel.key : null),
      select: (c) => {
        this.sel = { tree: 'classes', key: key(c) };
        this.trees.classes.render();
        this.updateToolbar();
      },
    };
  }

  private pickColor(n: PNode) {
    const pop = document.createElement('div');
    pop.className = 'color-pop';
    const grid = document.createElement('div');
    grid.className = 'palette';
    for (const c of peterColors()) {
      const s = document.createElement('span');
      s.style.background = `rgb(${c[0]},${c[1]},${c[2]})`;
      s.addEventListener('click', () => {
        n.value = (c[0] | (c[1] << 8) | (c[2] << 16)) >>> 0;
        pop.remove();
        this.changed();
      });
      grid.append(s);
    }
    const close = document.createElement('button');
    close.textContent = 'Zavřít';
    close.addEventListener('click', () => pop.remove());
    pop.append(grid, close);
    document.body.append(pop);
  }

  // ------------------------------------------------------------ detail

  private showDetail() {
    this.cleanup?.();
    this.cleanup = null;
    this.editTree = null;
    this.detailEl.replaceChildren();
    this.detailEl.className = 'detail';
    const d = this.editDef;
    this.detailTitle.textContent = d ? displayName(d) : '';
    if (!d) return;
    if (this.iconMode !== d.id) this.iconMode = null;
    this.recordNav();
    if (this.iconMode) {
      // tlačítko Ikona: úprava ikony prvku (funkce, proměnné, příkazu)
      const ed = new IconEditor(d.ico ?? this.defaultIconSrc(d), (png) => {
        d.ico = png;
        this.changed();
      });
      this.cleanup = () => ed.destroy();
      this.detailEl.append(ed.el);
      if (this.isLocked(d)) this.detailEl.classList.add('locked');
      return;
    }
    if (d.fn !== CLS.FNC && this.isLocked(d)) this.detailEl.classList.add('locked');
    const box = (cls: string) => {
      const b = document.createElement('div');
      b.className = 'detail-center ' + cls;
      this.detailEl.append(b);
      return b;
    };
    switch (d.fn) {
      case CLS.FNC: {
        this.editTree = new TreeView(this.editAdapter(d), 't-edit');
        this.detailEl.classList.add('white');
        this.detailEl.append(this.editTree.el);
        this.editTree.render();
        break;
      }
      case CLS.REAL: {
        const i = document.createElement('input');
        i.className = 'num-input';
        i.value = formatNum(typeof d.value === 'number' ? d.value : 0);
        i.addEventListener('change', () => {
          const v = parseFloat(i.value.replace(',', '.').replace(/\s/g, ''));
          d.value = isNaN(v) ? 0 : v;
          i.value = formatNum(d.value);
          this.changed(false);
        });
        box('').append(i);
        setTimeout(() => i.select(), 0);
        break;
      }
      case CLS.BOOL: {
        const b = box('bool');
        const mk = (v: boolean) => {
          const btn = document.createElement('button');
          btn.className = 'bool-btn' + (!!d.value === v ? ' on' : '');
          btn.append(atlasIcon(ID(v ? 'TRUE' : 'FALSE'), 48), v ? 'Ano' : 'Ne');
          btn.addEventListener('click', () => {
            d.value = v;
            this.changed(false);
            this.showDetail();
          });
          return btn;
        };
        b.append(mk(true), mk(false));
        break;
      }
      case CLS.TEXT: {
        const t = document.createElement('textarea');
        t.className = 'text-input';
        t.value = typeof d.value === 'string' ? d.value : '';
        t.addEventListener('input', () => {
          d.value = t.value;
          this.changed(false);
        });
        this.detailEl.classList.add('white');
        this.detailEl.append(t);
        break;
      }
      case CLS.ICON: {
        if (d.role === 'empty' && !d.value) d.value = { png: this.atlasPng(ID('NONE')) };
        const ed = new IconEditor(d.value?.png ?? null, (png) => {
          d.value = { png };
          d.icon = undefined;
          this.changed();
        });
        this.cleanup = () => ed.destroy();
        this.detailEl.append(ed.el);
        break;
      }
      case CLS.MAP: {
        d.value ??= defaultValue(CLS.MAP);
        const ed = new MapEditor(d.value as MapValue, {
          iconSrc: this.iconSrc,
          iconName: (id) => (id ? displayName(this.resolve(id) ?? node(CLS.ICON)) : 'prázdné políčko'),
          acceptIcon: (p) => {
            if (p.type === 'lib') return p.fn === CLS.ICON;
            if (p.type === 'class') return false;
            if (p.type === 'node') {
              const n = this.resolve(p.id);
              return !!n && !n.ref && n.fn === CLS.ICON;
            }
            return false;
          },
          iconFromPayload: async (p) => {
            if (p.type === 'node') {
              const n = this.resolve(p.id)!;
              return n.role === 'empty' ? null : n.id;
            }
            if (p.type === 'lib') {
              // předmět z knihovny se přidá do společných proměnných (jednou)
              const existing = [...this.index.values()].find((x) => x.fn === CLS.ICON && x.src === p.lib.p && !x.ref);
              if (existing) return existing.id;
              const [n] = await this.fromLib(CLS.ICON, p.lib);
              n.src = p.lib.p;
              const rootGroup = this.prog.global.find((x) => x.role === 'root');
              (rootGroup ? rootGroup.children : this.prog.global).push(n);
              this.changed();
              return n.id;
            }
            return null;
          },
          changed: () => this.changed(false),
        });
        this.cleanup = () => ed.destroy();
        this.detailEl.append(ed.el);
        break;
      }
      case CLS.SPRITE:
        this.showSprite(d, box('sprite'));
        break;
      case CLS.PIC: {
        const b = box('pic');
        const src = d.value?.png ?? (d.src ? libUrl(d.src) : null);
        if (src) {
          const img = document.createElement('img');
          img.src = src;
          img.className = 'pic';
          b.append(img);
        } else b.textContent = 'Prázdný obrázek. Obrázek vytvoříte přetažením souboru z Knihovny (obrázek).';
        break;
      }
      case CLS.SND:
      case CLS.MUS: {
        const b = box('');
        if (d.value?.wav || (d.src && /\.(wav|mp3)$/i.test(d.src))) {
          const a = document.createElement('audio');
          a.controls = true;
          a.src = d.value?.wav ?? libUrl(d.src!);
          b.append(a);
        } else if (d.value?.mid || (d.src && /\.(mid|rmi)$/i.test(d.src))) {
          this.showMidi(d.value?.mid ?? libUrl(d.src!), b);
        } else b.textContent = d.fn === CLS.MUS ? 'Prázdná hudba.' : 'Prázdný zvuk.';
        break;
      }
    }
  }

  /** Náhled hudby MIDI: přehrát/zastavit a délka skladby. */
  private async showMidi(url: string, b: HTMLElement) {
    const song = await loadSong({ key: url, url });
    if (!song) {
      b.textContent = 'Soubor hudby se nepodařilo přečíst.';
      return;
    }
    const player = new MusicPlayer();
    const btn = document.createElement('button');
    const info = document.createElement('span');
    const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const upd = () => {
      btn.textContent = player.playing ? '■ Zastavit' : '▶ Přehrát';
      info.textContent = ` ${fmt(player.position)} / ${fmt(song.duration)}`;
    };
    btn.onclick = () => {
      if (player.playing) player.stop();
      else player.play(song, false);
      upd();
    };
    const timer = setInterval(upd, 250);
    upd();
    b.append(btn, info);
    const prev = this.cleanup;
    this.cleanup = () => {
      prev?.();
      clearInterval(timer);
      player.destroy();
    };
  }

  private async showSprite(d: PNode, b: HTMLElement) {
    let data;
    try {
      if (d.value?.frames) data = await spriteFromValue(d.value as SpriteValue);
      else if (d.src) data = await libSprite(d.src);
      else data = emptySprite();
    } catch (e) {
      b.textContent = 'Sprajt nelze načíst: ' + (e as Error).message;
      return;
    }
    if (this.editDef !== d) return; // mezitím se přepnulo jinam
    const ed = new SpriteEditor(data, (v) => {
      d.value = v;
      this.changed();
    });
    this.cleanup = () => ed.destroy();
    b.replaceWith(ed.el);
    if (this.isLocked(d)) this.detailEl.classList.add('locked');
  }


  // ------------------------------------------------------------ horní lišta

  /** Vybraný prvek programu nebo proměnných (u kořene okna programu je to funkce). */
  private selNode(): PNode | undefined {
    if (!this.sel || this.sel.tree === 'struct' || this.sel.tree === 'classes') return undefined;
    return this.resolve(this.sel.key);
  }

  private treeView(tree: TreeName): TreeView<any> | null {
    return tree === 'edit' ? this.editTree : this.trees[tree];
  }

  /** Platný vícenásobný výběr (musí obsahovat aktuální prvek). */
  private multiKeys(): string[] | null {
    const m = this.multi;
    if (!m || !this.sel || m.tree !== this.sel.tree || !m.keys.has(this.sel.key) || m.keys.size < 2) return null;
    return [...m.keys].filter((k) => this.index.has(k));
  }

  private isMultiSel(tree: TreeName, key: string): boolean {
    return !!this.multiKeys() && this.multi!.tree === tree && this.multi!.keys.has(key);
  }

  /** Ctrl+klik přidá/odebere prvek, Shift+klik vybere rozsah. Vrací true, pokud šlo o vícenásobný výběr. */
  private clickSel(tree: TreeName, n: PNode, e?: MouseEvent): boolean {
    const ctrl = !!e && (e.ctrlKey || e.metaKey);
    const shift = !!e?.shiftKey;
    if (!ctrl && !shift) {
      this.multi = null;
      return false;
    }
    const tv = this.treeView(tree);
    if (shift && this.sel?.tree === tree && tv) {
      const keys = tv.visibleKeys();
      const a = keys.indexOf(this.sel.key);
      const b = keys.indexOf(n.id);
      if (a >= 0 && b >= 0) {
        const anchor = this.multi?.tree === tree && this.multi.anchor ? this.multi.anchor : this.sel.key;
        const ai = keys.indexOf(anchor) >= 0 ? keys.indexOf(anchor) : a;
        const [lo, hi] = ai < b ? [ai, b] : [b, ai];
        this.multi = { tree, keys: new Set(keys.slice(lo, hi + 1)), anchor: keys[ai] };
        this.sel = { tree, key: n.id };
      }
    } else if (ctrl) {
      if (!this.multi || this.multi.tree !== tree || !this.multiKeys())
        this.multi = { tree, keys: new Set(this.sel?.tree === tree ? [this.sel.key] : []) };
      if (this.multi.keys.has(n.id)) {
        this.multi.keys.delete(n.id);
        const other = [...this.multi.keys][0];
        this.sel = other ? { tree, key: other } : { tree, key: n.id };
      } else {
        this.multi.keys.add(n.id);
        this.sel = { tree, key: n.id };
      }
    }
    // kořen okna programu do výběru nepatří
    if (tree === 'edit' && this.multi) this.multi.keys.delete(this.editId);
    if (this.sel && !this.multi?.keys.has(this.sel.key) && this.multi?.keys.size) this.sel = { tree, key: [...this.multi.keys][0] };
    tv?.render();
    const cnt = this.multiKeys()?.length ?? 1;
    this.status(cnt > 1 ? `Vybráno ${cnt} prvků.` : '');
    this.updateToolbar();
    return true;
  }

  /** Vybrané prvky bez těch, které leží uvnitř jiného vybraného prvku. */
  private selNodes(): PNode[] {
    const keys = this.multiKeys() ?? (this.sel ? [this.sel.key] : []);
    if (!this.sel || this.sel.tree === 'struct' || this.sel.tree === 'classes') return [];
    const nodes = keys.map((k) => this.resolve(k)).filter((x): x is PNode => !!x);
    const ids = new Set(nodes.map((x) => x.id));
    return nodes.filter((x) => {
      for (let p = this.locate(x.id)?.parent ?? null; p; p = this.locate(p.id)?.parent ?? null) if (ids.has(p.id)) return false;
      return true;
    });
  }

  /** Prvek, kterého se týká popis/ikona: u použití proměnné či funkce její deklarace. */
  private selTarget(): PNode | undefined {
    const n = this.selNode();
    return n?.ref ? this.resolve(n.ref) : n;
  }

  private isEditRoot(n: PNode | undefined): boolean {
    return !!n && this.sel?.tree === 'edit' && n.fn === CLS.FNC && !n.ref && this.locate(n.id)?.tree !== 'edit';
  }

  private canCopy(n: PNode | undefined): boolean {
    if (!n || this.isEditRoot(n)) return false;
    if (this.sel?.tree === 'edit') return !isFixed(n);
    return !n.role && (isDef(n) || n.fn === CLS.GROUP);
  }

  private hasCustomName(n: PNode | undefined): boolean {
    if (!n || n.name == null) return false;
    const k = keyOf(n.fn);
    return k !== 'NUM' && k !== 'TEXT_CONST';
  }

  private refsOf(defId: string): PNode[] {
    return [...this.index.values()].filter((x) => x.ref === defId);
  }

  private updateToolbar() {
    const bar = this.root.querySelector('.toolbar');
    if (!bar) return;
    const n = this.selNode();
    const t = this.selTarget();
    const editItem = !!n && this.sel?.tree === 'edit' && !this.isEditRoot(n);
    const sel = this.selNodes();
    const locked = !!t && this.isLocked(t);
    const def = n?.ref ? this.resolve(n.ref) : n && isDef(n) ? n : undefined;
    const en: Record<string, boolean> = {
      undo: this.undoStack.length > 0,
      redo: this.redoStack.length > 0,
      cut: sel.length > 0 && sel.every((x) => this.canCopy(x) && this.canDelete(x)),
      copy: sel.length > 0 && sel.every((x) => this.canCopy(x)),
      paste: !!this.clip,
      del: sel.length > 0 && sel.every((x) => !this.isEditRoot(x) && this.canDelete(x)),
      hprev: this.navPos > 0,
      hnext: this.navPos < this.nav.length - 1,
      lock: !!n && (!!n.lock || !this.isLocked(n)),
      off: editItem && sel.every((x) => !isFixed(x) && !this.isLocked(x)),
      name: !!n && n.role !== 'in' && n.role !== 'out' && !locked,
      defname: this.hasCustomName(t) && !locked && t!.role !== 'root',
      icon: !!t && t.role !== 'in' && t.role !== 'out' && !locked,
      deficon: !!t?.ico && !locked,
      decl: !!n?.ref && !!this.resolve(n.ref),
      rprev: !!def && this.refsOf(def.id).length > 0,
      rnext: !!def && this.refsOf(def.id).length > 0,
    };
    bar.querySelectorAll('button[data-a]').forEach((b) => {
      const a = (b as HTMLButtonElement).dataset.a!;
      (b as HTMLButtonElement).disabled = a in en ? !en[a] : false;
    });
    const lockBtn = bar.querySelector('button[data-a=lock]') as HTMLElement;
    lockBtn.classList.toggle('on', !!n?.lock);
    const offBtn = bar.querySelector('button[data-a=off]') as HTMLElement;
    offBtn.classList.toggle('on', editItem && !!n?.off);
  }

  action(a: string) {
    switch (a) {
      case 'run':
        return this.run();
      case 'debug':
        return this.run(false, true);
      case 'bp':
        return this.toggleBreakpoint();
      case 'dbg-run':
        return this.runner?.dbg.go('run');
      case 'dbg-step':
        return this.runner?.dbg.go('step');
      case 'dbg-over':
        return this.runner?.dbg.go('over');
      case 'dbg-out':
        return this.runner?.dbg.go('out');
      case 'dbg-pause':
        if (this.runner) this.runner.dbg.pauseReq = true;
        return;
      case 'open':
        return this.fileInput.click();
      case 'save':
        return this.saveFile();
      case 'programs':
        return void this.openFromPrograms();
      case 'new':
        return this.newProgram();
      case 'export':
        return this.exportGame();
      case 'help':
        return void this.help();
      case 'undo':
        return this.undo(-1);
      case 'redo':
        return this.undo(1);
      case 'cut':
        return this.copy(true);
      case 'copy':
        return this.copy(false);
      case 'paste':
        return this.paste();
      case 'del': {
        this.batch(() => {
          for (const n of this.selNodes()) if (!this.isEditRoot(n)) this.remove(n);
        });
        this.multi = null;
        return;
      }
      case 'all':
        return this.expandAll();
      case 'treeopen':
        return this.treeAll(true);
      case 'treeclose':
        return this.treeAll(false);
      case 'zin':
        return this.setZoom(1);
      case 'zout':
        return this.setZoom(-1);
      case 'hprev':
        return this.navGo(-1);
      case 'hnext':
        return this.navGo(1);
      case 'lock': {
        const all = this.selNodes();
        const t = this.selNode();
        if (!t) return;
        const v = t.lock ? undefined : true;
        for (const x of all.length ? all : [t]) x.lock = v;
        this.status(
          all.length > 1
            ? `${all.length} prvků ${v ? 'zamknuto' : 'odemknuto'}.`
            : `„${displayName(t, this.resolve)}“ ${v ? 'je zamknuto – nelze ho měnit, přesouvat ani mazat.' : 'je odemknuto.'}`,
        );
        this.changed();
        this.showDetail();
        return;
      }
      case 'off': {
        const n = this.selNode();
        if (!n || this.sel?.tree !== 'edit' || this.isEditRoot(n)) return;
        const v = n.off ? undefined : true;
        for (const x of this.selNodes()) if (!this.isEditRoot(x)) x.off = v;
        this.changed();
        return;
      }
      case 'name': {
        const n = this.selNode();
        if (!n || !this.sel) return;
        const tv = this.sel.tree === 'edit' ? this.editTree : this.sel.tree === 'global' || this.sel.tree === 'local' ? this.trees[this.sel.tree] : null;
        tv?.startRenameByKey(this.sel.key, true);
        return;
      }
      case 'defname': {
        const t = this.selTarget();
        if (!t || !this.hasCustomName(t)) return;
        t.name = undefined;
        if (t.role === 'main') this.prog.name = displayName(t);
        this.changed();
        return;
      }
      case 'icon': {
        const t = this.selTarget();
        if (!t) return;
        this.editId = t.id;
        // předmět má jako ikonu svůj obrázek – edituje se přímo
        this.iconMode = t.fn === CLS.ICON && isDef(t) ? null : t.id;
        if (t.fn === CLS.FNC && this.locate(t.id)?.tree !== 'edit') this.localOwnerId = t.id;
        this.showDetail();
        this.renderAll();
        return;
      }
      case 'deficon': {
        const t = this.selTarget();
        if (!t?.ico) return;
        t.ico = undefined;
        this.changed();
        if (this.iconMode === t.id) this.showDetail();
        return;
      }
      case 'decl': {
        const n = this.selNode();
        const d = n?.ref ? this.resolve(n.ref) : undefined;
        if (d) this.goTo(d.id);
        return;
      }
      case 'rprev':
      case 'rnext': {
        const n = this.selNode();
        const def = n?.ref ? this.resolve(n.ref) : n && isDef(n) ? n : undefined;
        if (!def) return;
        const refs = this.refsOf(def.id);
        if (!refs.length) {
          this.status(`„${displayName(def)}“ není v programu použito.`);
          return;
        }
        const cur = n!.ref ? refs.indexOf(n!) : -1;
        const i = a === 'rnext' ? (cur + 1) % refs.length : cur <= 0 ? refs.length - 1 : cur - 1;
        this.goTo(refs[i].id);
        this.status(`Použití „${displayName(def)}“: ${i + 1} z ${refs.length}`);
        return;
      }
      case 'find':
        this.findInput.focus();
        this.findInput.select();
        return;
      case 'fprev':
        return this.find(-1);
      case 'fnext':
        return this.find(1);
    }
  }

  private onKey(e: KeyboardEvent) {
    if (this.runner) {
      // pozastavený program: klávesy ladění
      if (!this.runner.dbg.paused) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const d =
        e.key === 'F5' ? 'dbg-run' : e.key === 'F8' ? (ctrl ? 'dbg-out' : e.shiftKey ? 'dbg-over' : 'dbg-step') : e.key === 'F9' ? 'bp' : null;
      if (d) {
        e.preventDefault();
        this.action(d);
      }
      return;
    }
    if (e.key === 'F8' || e.key === 'F9') {
      e.preventDefault();
      this.action(e.key === 'F8' ? 'debug' : 'bp');
      return;
    }
    const tgt = e.target as HTMLElement;
    const typing = tgt.matches('input, textarea');
    const ctrl = e.ctrlKey || e.metaKey;
    let a: string | null = null;
    const k = e.key.toLowerCase();
    if (e.key === 'F5') a = 'run';
    else if (e.key === 'F3') a = e.shiftKey ? 'fprev' : 'fnext';
    else if (e.key === 'F1') a = 'help';
    else if (ctrl && k === 'f') a = 'find';
    else if (ctrl && k === 's') a = 'save';
    else if (ctrl && k === 'o') a = 'open';
    else if (e.altKey && e.key === 'ArrowLeft') a = 'hprev';
    else if (e.altKey && e.key === 'ArrowRight') a = 'hnext';
    else if (!typing && ctrl && k === 'z') a = e.shiftKey ? 'redo' : 'undo';
    else if (!typing && ctrl && k === 'y') a = 'redo';
    else if (!typing && ctrl && k === 'x') a = 'cut';
    else if (!typing && ctrl && k === 'c') a = 'copy';
    else if (!typing && ctrl && k === 'v') a = 'paste';
    else if (!typing && ctrl && k === 'a' && tgt.closest('.tree')) a = 'all';
    if (!a) return;
    const b = this.root.querySelector(`.toolbar button[data-a=${a}]`) as HTMLButtonElement | null;
    e.preventDefault();
    if (b?.disabled) return;
    this.action(a);
  }

  /** Kontextové menu (pravé tlačítko) se stejnými akcemi jako horní lišta. */
  private contextMenu(e: MouseEvent) {
    const treeEl = (e.target as HTMLElement).closest('.tree') as HTMLElement | null;
    if (!treeEl) return;
    const tree: TreeName | null = treeEl.classList.contains('t-global')
      ? 'global'
      : treeEl.classList.contains('t-local')
        ? 'local'
        : treeEl.classList.contains('t-edit')
          ? 'edit'
          : null;
    if (!tree) return;
    e.preventDefault();
    const row = (e.target as HTMLElement).closest('.row') as HTMLElement | null;
    const n = row ? this.resolve(row.dataset.key!) : undefined;
    if (n && !this.isMultiSel(tree, n.id)) {
      this.multi = null;
      if (tree === 'edit') {
        this.sel = { tree, key: n.id };
        this.editTree?.render();
      } else this.select(tree, n);
    }
    this.updateToolbar();
    document.querySelector('.ctx-menu')?.remove();
    const menu = document.createElement('div');
    menu.className = 'ctx-menu';
    const groups = [
      ['cut', 'copy', 'paste', 'del'],
      ['lock', 'off', 'name', 'defname', 'icon', 'deficon'],
      ['decl', 'rprev', 'rnext'],
    ];
    groups.forEach((g, gi) => {
      if (gi) menu.append(Object.assign(document.createElement('div'), { className: 'ctx-sep' }));
      for (const a of g) {
        const def = TOOLBAR.find((t) => t !== '|' && t[0] === a) as [string, string, number];
        const btn = this.root.querySelector(`.toolbar button[data-a=${a}]`) as HTMLButtonElement;
        const it = document.createElement('div');
        it.className = 'ctx-item' + (btn.disabled ? ' disabled' : '') + (btn.classList.contains('on') ? ' on' : '');
        const ic = document.createElement('span');
        ic.className = 'tbi';
        ic.style.backgroundPosition = `-${def[2] * 16}px 0`;
        const label = def[1].replace(/ \(.*\)$/, '');
        const key = def[1].match(/\((.*)\)$/)?.[1] ?? '';
        it.append(ic, Object.assign(document.createElement('span'), { textContent: label }), Object.assign(document.createElement('span'), { className: 'key', textContent: key }));
        if (!btn.disabled)
          it.addEventListener('click', () => {
            menu.remove();
            this.action(a);
          });
        menu.append(it);
      }
    });
    if (tree === 'edit') {
      menu.append(Object.assign(document.createElement('div'), { className: 'ctx-sep' }));
      const dbgItems: [string, string, string, boolean][] = [
        ['bp', n && this.breakpoints.has(n.id) ? 'Zrušit zarážku' : 'Zarážka', 'F9', !!n && !this.isEditRoot(n)],
        ['debug', 'Ladit od začátku (krokovat)', 'F8', !this.runner],
      ];
      for (const [a, label, key, ok] of dbgItems) {
        const it = document.createElement('div');
        it.className = 'ctx-item' + (ok ? '' : ' disabled');
        const ic = document.createElement('span');
        ic.className = 'dbi dbi-' + a;
        it.append(ic, Object.assign(document.createElement('span'), { textContent: label }), Object.assign(document.createElement('span'), { className: 'key', textContent: key }));
        if (ok)
          it.addEventListener('click', () => {
            menu.remove();
            this.action(a);
          });
        menu.append(it);
      }
    }
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.min(e.clientX, window.innerWidth - r.width - 4) + 'px';
    menu.style.top = Math.min(e.clientY, window.innerHeight - r.height - 4) + 'px';
  }

  private undo(dir: -1 | 1) {
    const from = dir < 0 ? this.undoStack : this.redoStack;
    const to = dir < 0 ? this.redoStack : this.undoStack;
    const snap = from.pop();
    if (snap == null) return;
    to.push(this.lastSnap);
    this.lastSnap = snap;
    this.lastPush = 0;
    this.prog = JSON.parse(snap);
    this.reindex();
    saveLocal(this.prog);
    if (!this.index.has(this.editId)) this.editId = this.mainFn()?.id ?? '';
    if (!this.index.has(this.localOwnerId)) this.localOwnerId = this.mainFn()?.id ?? '';
    if (this.sel && (this.sel.tree === 'global' || this.sel.tree === 'local' || this.sel.tree === 'edit') && !this.index.has(this.sel.key))
      this.sel = null;
    this.showDetail();
    this.renderAll();
    this.status(dir < 0 ? 'Vráceno zpět.' : 'Obnoveno.');
  }

  private copy(cut: boolean) {
    const nodes = this.selNodes();
    if (!nodes.length || !nodes.every((x) => this.canCopy(x))) return;
    if (cut && !nodes.every((x) => this.canDelete(x))) return;
    this.clip = { kind: this.sel!.tree === 'edit' ? 'cmd' : 'def', json: JSON.stringify(nodes) };
    const what = nodes.length > 1 ? `${nodes.length} prvků` : `„${displayName(nodes[0], this.resolve)}“`;
    if (cut) {
      let removed = 0;
      this.batch(() => {
        for (const n of nodes) {
          const before = this.index.size;
          this.remove(n);
          if (this.index.size !== before) removed++;
        }
      });
      this.multi = null;
      if (removed < nodes.length) return; // něco nešlo smazat (je použito) – hlášení už je ve stavovém řádku
    } else this.updateToolbar();
    this.status(`${what} ${cut ? 'vyjmuto' : 'zkopírováno'} do schránky.`);
  }

  private paste() {
    if (!this.clip) return;
    const raw = JSON.parse(this.clip.json);
    const items = (Array.isArray(raw) ? raw : [raw]).map((x: PNode) => cloneNode(x));
    const t = this.selNode() ?? null;
    if (this.clip.kind === 'cmd') {
      const fn = this.editDef;
      if (!fn || fn.fn !== CLS.FNC) {
        this.status('Příkaz lze vložit jen do programu (okno uprostřed).', true);
        return;
      }
      const body = (fn.value as FncValue).body;
      const inEdit = this.sel?.tree === 'edit' && t && t !== fn && this.locate(t.id)?.fn === fn;
      const tries: [PNode | null, DropPos][] = inEdit ? [[t, 'after'], [t, 'inside']] : [[null, 'inside']];
      const ok = tries.find(([tt, pos]) => {
        if (pos === 'inside' && tt && items.length > 1 && this.masks(tt).par & P.ONE) return false;
        return items.every((it) => this.canPlaceEdit(this.masks(it), null, tt, pos));
      });
      if (!ok) {
        this.status('Sem nelze prvek ze schránky vložit.', true);
        return;
      }
      const [tt, pos] = ok;
      if (!tt) body.push(...items);
      else this.insert(body, pos === 'inside' ? tt : (this.locate(tt.id)?.parent ?? null), tt, pos, items);
      this.sel = { tree: 'edit', key: items[0].id };
    } else {
      const tree: 'global' | 'local' = this.sel?.tree === 'local' ? 'local' : 'global';
      const tt = this.sel?.tree === tree ? t : null;
      const tries: [PNode | null, DropPos][] = tt ? [[tt, 'after'], [tt, 'inside']] : [[null, 'inside']];
      const ok = tries.find(([x, pos]) => this.canDefTarget(tree, x, pos));
      if (!ok) {
        this.status('Sem nelze prvek ze schránky vložit.', true);
        return;
      }
      const rootList = tree === 'global' ? this.prog.global : (this.localOwner!.value as FncValue).locals;
      const [x, pos] = ok;
      const parent = x ? (pos === 'inside' ? x : (this.locate(x.id)?.parent ?? null)) : null;
      this.insert(parent ? parent.children : rootList, pos === 'inside' ? null : parent, x, pos, items);
      this.sel = { tree, key: items[0].id };
    }
    this.multi = items.length > 1 ? { tree: this.sel.tree, keys: new Set(items.map((i) => i.id)) } : null;
    this.changed();
    this.status(items.length > 1 ? `Vloženo ${items.length} prvků.` : `Vloženo „${displayName(items[0], this.resolve)}“.`);
  }

  /** Vybrat vše: v okně proměnných nebo programu vybere všechny prvky, v ostatních rozbalí větve. */
  private expandAll() {
    const act = document.activeElement as HTMLElement | null;
    if (act && act.matches('textarea, input')) {
      (act as HTMLInputElement).select();
      return;
    }
    const tree: TreeName | null =
      this.activePanel === 'global' || this.activePanel === 'local' ? this.activePanel : this.activePanel === 'detail' && this.editTree ? 'edit' : null;
    if (tree) {
      const tv = this.treeView(tree)!;
      const keys = tv.visibleKeys().filter((k) => {
        const n = this.resolve(k);
        return n && !(tree === 'edit' && k === this.editId) && n.role !== 'root' && n.role !== 'in' && n.role !== 'out';
      });
      if (!keys.length) return;
      this.multi = { tree, keys: new Set(keys) };
      this.sel = { tree, key: keys[0] };
      tv.render();
      this.status(`Vybráno ${keys.length} prvků.`);
      this.updateToolbar();
      return;
    }
    const exp = (l: PNode[]) => walk(l, (n) => n.children.length && (n.exp = true));
    switch (this.activePanel) {
      case 'global':
        exp(this.prog.global);
        break;
      case 'local':
        if (this.localOwner) exp((this.localOwner.value as FncValue).locals);
        break;
      case 'detail':
        if (this.editDef?.fn === CLS.FNC) exp((this.editDef.value as FncValue).body);
        break;
      case 'struct': {
        const rec = (l: SNode[]) => l.forEach((s) => s.children.length && (this.structExp.add(s.idx), rec(s.children)));
        rec(this.struct);
        break;
      }
      case 'classes':
        CLASS_IDS.forEach((fn) => this.clsExp.add('c' + fn));
        break;
    }
    saveLocal(this.prog);
    this.renderAll();
  }

  /** Sbalit vše / Rozbalit vše: všechny větve stromu v aktivní sekci. */
  private treeAll(open: boolean) {
    const k = this.activePanel;
    const tv = k === 'detail' ? this.editTree : this.trees[k];
    const title = this.root.querySelector(`.p-${k} > h2`)?.textContent ?? '';
    if (!tv) return this.status('V této sekci není strom k ' + (open ? 'rozbalení.' : 'sbalení.'));
    const n = tv.setAllExpanded(open);
    if (k !== 'struct' && k !== 'classes') saveLocal(this.prog);
    this.status(`${title}: ${open ? 'rozbaleno' : 'sbaleno'} ${n} ${n === 1 ? 'větev' : n >= 2 && n <= 4 ? 'větve' : 'větví'}.`);
  }

  private setZoom(dir: 1 | -1) {
    const k = this.activePanel;
    const cur = ZOOMS.indexOf(this.zoom[k] ?? 1);
    const i = Math.max(0, Math.min(ZOOMS.length - 1, (cur < 0 ? 4 : cur) + dir));
    this.zoom[k] = ZOOMS[i];
    localStorage.setItem('petr.zoom', JSON.stringify(this.zoom));
    this.applyZoom();
    this.status(`Zvětšení okna: ${Math.round(ZOOMS[i] * 100)} %`);
  }

  private applyZoom() {
    for (const k of ['global', 'local', 'detail', 'struct', 'classes'] as PanelName[]) {
      const p = this.root.querySelector('.p-' + k) as HTMLElement | null;
      p?.style.setProperty('--zoom', String(this.zoom[k] ?? 1));
    }
  }

  private defaultIconSrc(n: PNode): string {
    if (n.role === 'empty') return this.atlasPng(ID('NONE'));
    if (n.role === 'peter') return this.atlasPng(ID('PETRIK'));
    if (n.role === 'lucy') return this.atlasPng(ID('PETRA'));
    return this.defIconSrc({ ...n, ico: undefined }) ?? this.atlasPng(n.fn);
  }

  private recordNav() {
    if (this.navLock) return;
    const e = { id: this.editId, icon: this.iconMode === this.editId };
    const cur = this.nav[this.navPos];
    if (cur && cur.id === e.id && cur.icon === e.icon) return;
    this.nav.splice(this.navPos + 1);
    this.nav.push(e);
    if (this.nav.length > 100) this.nav.shift();
    this.navPos = this.nav.length - 1;
  }

  private navGo(dir: -1 | 1) {
    let p = this.navPos + dir;
    while (p >= 0 && p < this.nav.length && !this.index.has(this.nav[p].id)) p += dir;
    if (p < 0 || p >= this.nav.length) return;
    this.navPos = p;
    const e = this.nav[p];
    this.editId = e.id;
    this.iconMode = e.icon ? e.id : null;
    const d = this.index.get(e.id)!;
    if (d.fn === CLS.FNC && this.locate(d.id)?.tree !== 'edit') this.localOwnerId = d.id;
    this.navLock = true;
    this.showDetail();
    this.navLock = false;
    this.renderAll();
  }

  /** Zobrazí prvek kdekoliv v programu (deklarace, použití, nalezený text). */
  private goTo(id: string) {
    const l = this.locate(id);
    const n = this.index.get(id);
    if (!l || !n) return;
    if (l.tree === 'edit') {
      this.reveal(id);
      return;
    }
    for (let p = l.parent; p; p = this.locate(p.id)?.parent ?? null) p.exp = true;
    if (l.tree === 'local' && l.fn) this.localOwnerId = l.fn.id;
    const tree = l.tree as 'global' | 'local';
    if (isDef(n) || n.role === 'main') this.select(tree, n);
    else {
      this.sel = { tree, key: id };
      this.renderAll();
    }
    this.trees[tree].scrollToKey(id);
    this.trees[tree].el.focus();
  }

  private find(dir: -1 | 1) {
    const q = this.findInput.value.trim().toLowerCase();
    if (!q) {
      this.action('find');
      return;
    }
    const all = [...this.index.values()].filter((n) => n.role !== 'root');
    const label = (n: PNode) => {
      const k = keyOf(n.fn);
      if (!n.ref && (k === 'NUM' || k === 'TEXT_CONST')) return n.name ?? el(n.fn).name;
      return displayName(n, this.resolve);
    };
    const cur = this.sel ? all.findIndex((n) => n.id === this.sel!.key) : -1;
    for (let i = 1; i <= all.length; i++) {
      const j = (((cur < 0 && dir < 0 ? 0 : cur) + dir * i) % all.length + all.length) % all.length;
      if (label(all[j]).toLowerCase().includes(q)) {
        this.goTo(all[j].id);
        this.status(`Nalezeno: „${label(all[j])}“`);
        return;
      }
    }
    this.status(`Text „${this.findInput.value}“ nebyl nalezen.`, true);
  }

  // ------------------------------------------------------------ spuštění

  /** Kontrola programu před spuštěním: chybějící povinné hodnoty, neplatné odkazy, nepodporované prvky. */
  private checkProgram(): { n: PNode; fn: PNode; why: string }[] {
    const out: { n: PNode; fn: PNode; why: string }[] = [];
    for (const fn of this.index.values()) {
      if (fn.fn !== CLS.FNC || fn.ref || !fn.value?.body) continue;
      const rec = (l: PNode[]) =>
        l.forEach((n) => {
          if (n.off || n.fn === ID('COMMENT')) return; // vypnuté a komentáře (i s potomky) se neprovádějí
          if (n.ref && !this.resolve(n.ref)) out.push({ n, fn, why: 'odkaz na smazanou proměnnou nebo funkci' });
          else if (!n.ref && !isImplemented(n.fn)) out.push({ n, fn, why: 'prvek webová verze zatím neumí' });
          else if (this.stateOf(n) === 'set' && !this.hasDefault(n) && !this.isCallArg(n)) out.push({ n, fn, why: 'chybí hodnota (vložte např. číslo)' });
          rec(n.children);
        });
      rec((fn.value as FncValue).body);
    }
    return out;
  }

  private showProblems(list: { n: PNode; fn: PNode; why: string }[]) {
    document.querySelector('.check-pop')?.remove();
    const pop = document.createElement('div');
    pop.className = 'check-pop';
    const h = document.createElement('div');
    h.className = 'check-title';
    h.textContent = `Program obsahuje ${list.length} ${list.length === 1 ? 'problém' : list.length < 5 ? 'problémy' : 'problémů'}`;
    const ul = document.createElement('div');
    ul.className = 'check-list';
    for (const p of list) {
      const r = document.createElement('div');
      r.className = 'check-row';
      const lab = document.createElement('span');
      lab.innerHTML = '';
      const b = document.createElement('b');
      b.textContent = displayName(p.n, this.resolve);
      const w = document.createElement('span');
      w.className = 'why';
      w.textContent = ` – ${p.why} (funkce „${displayName(p.fn)}“)`;
      lab.append(b, w);
      r.append(this.iconFor(p.n, 24), lab);
      r.title = 'Klikněte pro zobrazení v programu';
      r.addEventListener('click', () => this.reveal(p.n.id));
      ul.append(r);
    }
    const bar = document.createElement('div');
    bar.className = 'check-bar';
    const runAny = document.createElement('button');
    runAny.textContent = 'Přesto spustit';
    runAny.addEventListener('click', () => {
      pop.remove();
      this.run(true);
    });
    const close = document.createElement('button');
    close.textContent = 'Zavřít';
    close.addEventListener('click', () => pop.remove());
    bar.append(runAny, close);
    pop.append(h, ul, bar);
    document.body.append(pop);
    close.focus();
  }

  private run(force = false, step = false) {
    if (this.runner) return;
    if (!force) {
      document.querySelector('.check-pop')?.remove();
      const problems = this.checkProgram();
      if (problems.length) {
        this.showProblems(problems);
        this.status('Před spuštěním zkontrolujte označené prvky.', true);
        return;
      }
    }
    this.status('Program běží… (Esc ukončí)');
    this.runner = new Runner(
      this.prog,
      this.resolve,
      (r) => this.runEnded(r),
      { breakpoints: this.breakpoints, step },
    );
    this.runner.stage.onKeyboardUse = () => {
      if (this.runner && !this.execId) this.status('Program běží… (program čte klávesnici, ukončí ho křížek okna)');
    };
    const dbg = this.runner.dbg;
    dbg.onPause = (n, f) => this.dbgPause(n, f);
    dbg.onResume = () => this.dbgResume();
    if (step) this.dbgPanel();
    void this.runner.start(document.body);
  }

  private runEnded(r: { error?: Error }) {
    this.runner = null;
    this.dbgEl = null;
    if (this.execId) {
      this.execId = null;
      this.editTree?.render();
    }
    if (r.error) {
      const nodeId = (r.error as any).nodeId as string | undefined;
      this.status('Chyba: ' + r.error.message, true);
      if (nodeId) this.reveal(nodeId);
    } else this.status('Program doběhl.');
  }

  // ------------------------------------------------------------ ladění

  /** Zarážka na vybraném příkazu (příkazech) editovaného programu. */
  private toggleBreakpoint() {
    const nodes = this.sel?.tree === 'edit' ? this.selNodes().filter((n) => !this.isEditRoot(n)) : [];
    if (!nodes.length) {
      this.status('Zarážku lze dát jen na příkaz v okně programu.', true);
      return;
    }
    const on = !nodes.every((n) => this.breakpoints.has(n.id));
    for (const n of nodes) on ? this.breakpoints.add(n.id) : this.breakpoints.delete(n.id);
    this.status(on ? 'Zarážka nastavena (F9 ji zruší).' : 'Zarážka zrušena.');
    this.editTree?.render();
  }

  /** Panel ladění v okně programu (tlačítka a sledování proměnných). */
  private dbgPanel(): HTMLElement {
    if (this.dbgEl || !this.runner) return this.dbgEl!;
    const el = this.runner.stage.dock();
    el.innerHTML = `
      <div class="dbg-bar">
        <button data-d="dbg-run" title="Pokračovat do další zarážky (F5)">▶ Pokračovat</button>
        <button data-d="dbg-step" title="Provést jeden příkaz, i uvnitř volané funkce (F8)">Krok</button>
        <button data-d="dbg-over" title="Provést příkaz včetně celé volané funkce (Shift+F8)">Krok přes</button>
        <button data-d="dbg-out" title="Dokončit aktuální funkci (Ctrl+F8)">Ven z funkce</button>
        <button data-d="dbg-pause" title="Zastavit před dalším příkazem">❚❚ Pozastavit</button>
      </div>
      <div class="dbg-where"></div>
      <div class="dbg-watch"><table></table></div>`;
    el.querySelectorAll<HTMLButtonElement>('.dbg-bar button').forEach((b) =>
      b.addEventListener('click', () => this.action(b.dataset.d!)),
    );
    this.dbgEl = el;
    this.dbgButtons(false);
    return el;
  }

  private dbgButtons(paused: boolean) {
    this.dbgEl?.querySelectorAll<HTMLButtonElement>('.dbg-bar button').forEach((b) => {
      b.disabled = (b.dataset.d === 'dbg-pause') === paused;
    });
  }

  private dbgPause(n: PNode, f: Map<string, any>) {
    const r = this.runner;
    if (!r) return;
    const pane = this.dbgPanel();
    r.stage.passKeys = true;
    this.execId = n.id;
    this.dbgButtons(true);
    const fn = this.locate(n.id)?.fn;
    const what = n.ref ? this.resolve(n.ref)?.name || el(n.fn).name : el(n.fn).name;
    pane.querySelector('.dbg-where')!.textContent = `Zastaveno${this.breakpoints.has(n.id) ? ' na zarážce' : ''}: ${what}${fn ? ' — funkce ' + (fn.name || el(fn.fn).name) : ''}`;
    // sledování proměnných
    const tb = pane.querySelector('.dbg-watch table')!;
    tb.innerHTML = '';
    const rows = r.interp?.watch(f) ?? [];
    let scope = '';
    for (const w of rows) {
      if (w.scope !== scope) {
        scope = w.scope;
        const tr = document.createElement('tr');
        tr.className = 'scope';
        tr.innerHTML = `<td colspan="2">${scope === 'global' ? 'Globální proměnné' : 'Místní proměnné'}</td>`;
        tb.append(tr);
      }
      const tr = document.createElement('tr');
      const d = this.resolve(w.id);
      const tdN = document.createElement('td');
      if (d) tdN.append(this.iconFor(d));
      tdN.append(document.createTextNode(w.name));
      const tdV = document.createElement('td');
      if (w.img) {
        const im = document.createElement('img');
        im.src = w.img.toDataURL();
        tdV.append(im);
      }
      tdV.append(document.createTextNode(w.value));
      tr.append(tdN, tdV);
      tr.addEventListener('dblclick', () => this.goTo(w.id));
      tb.append(tr);
    }
    r.stage.setStatus('Pozastaveno — F5 pokračovat, F8 krok, Shift+F8 krok přes, Ctrl+F8 ven z funkce, F9 zarážka, Esc ukončit.');
    this.status('Program je pozastavený.');
    this.reveal(n.id);
  }

  private dbgResume() {
    if (this.runner) {
      this.runner.stage.passKeys = false;
      this.runner.stage.setStatus('');
    }
    this.dbgButtons(false);
    this.execId = null;
    this.status('Program běží… (Esc ukončí)');
    this.editTree?.render();
  }

  /** Zobrazí a označí uzel programu (např. po chybě). */
  private reveal(id: string) {
    const l = this.locate(id);
    if (!l?.fn) return;
    this.editId = l.fn.id;
    this.localOwnerId = l.fn.id;
    for (let p = l.parent; p; p = this.locate(p.id)?.parent ?? null) p.exp = true;
    this.sel = { tree: l.tree, key: id };
    this.iconMode = null;
    this.showDetail();
    this.renderAll();
    this.editTree?.scrollToKey(id);
    this.editTree?.el.focus();
  }
}

export { drag };
