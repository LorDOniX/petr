// Obecný stromový pohled ve stylu Petra (rozbalovací +/−, ikony, přetahování).

export type DropPos = 'before' | 'after' | 'inside';

export interface DragPayload {
  type: 'struct' | 'class' | 'lib' | 'node';
  [k: string]: any;
}

export interface TreeAdapter<T> {
  roots(): T[];
  children(t: T): T[];
  hasChildren(t: T): boolean;
  key(t: T): string;
  label(t: T): string;
  icon(t: T): HTMLElement;
  expanded(t: T): boolean;
  setExpanded(t: T, v: boolean): void;
  rowClass?(t: T): string;
  title?(t: T): string | undefined;
  payload?(t: T): DragPayload | null;
  /** Ověří, zda lze payload pustit na pozici vůči cíli (null = konec kořene). */
  canDrop?(p: DragPayload, target: T | null, pos: DropPos): boolean;
  drop?(p: DragPayload, target: T | null, pos: DropPos, copy: boolean): void;
  select?(t: T, e?: MouseEvent): void;
  isSelected?(t: T): boolean; // součást vícenásobného výběru
  activate?(t: T): void; // dvojklik
  /** Stavová ikona před ikonou prvku (jako v Petrovi): 'set' = chybí povinný parametr, 'setopt' = nepovinný. */
  state?(t: T): 'set' | 'setopt' | null;
  rename?(t: T, explicit?: boolean): string | null; // vrací text k editaci nebo null (explicit = tlačítko Popis)
  commitRename?(t: T, text: string): void;
  remove?(t: T): void;
  selectedKey?(): string | null;
}

/** Sdílený stav právě přetahovaného prvku (HTML5 DnD neumožňuje číst data během dragover). */
export const drag: { payload: DragPayload | null } = { payload: null };

export class TreeView<T> {
  readonly el: HTMLElement;
  private byKey = new Map<string, T>();
  private marker: HTMLElement | null = null;

  constructor(private a: TreeAdapter<T>, cls = '') {
    this.el = document.createElement('div');
    this.el.className = 'tree ' + cls;
    this.el.tabIndex = 0;
    this.el.addEventListener('dragover', (e) => this.onDragOver(e));
    this.el.addEventListener('dragleave', (e) => {
      if (!this.el.contains(e.relatedTarget as Node)) this.clearMarker();
    });
    this.el.addEventListener('drop', (e) => this.onDrop(e));
    this.el.addEventListener('keydown', (e) => this.onKey(e));
  }

  /** Rozbalí nebo sbalí všechny větve stromu (tlačítka Rozbalit vše / Sbalit vše). Vrací počet změněných větví. */
  setAllExpanded(v: boolean): number {
    let n = 0;
    const rec = (l: T[]) => {
      for (const t of l) {
        if (!this.a.hasChildren(t)) continue;
        if (this.a.expanded(t) !== v) (this.a.setExpanded(t, v), n++);
        rec(this.a.children(t));
      }
    };
    rec(this.a.roots());
    this.render();
    return n;
  }

  render() {
    const scroll = this.el.scrollTop;
    this.byKey.clear();
    this.el.replaceChildren();
    const ul = document.createElement('ul');
    for (const r of this.a.roots()) ul.append(this.renderNode(r, 0));
    this.el.append(ul);
    this.el.scrollTop = scroll;
  }

  private renderNode(t: T, depth: number): HTMLElement {
    const a = this.a;
    const key = a.key(t);
    this.byKey.set(key, t);
    const li = document.createElement('li');
    const row = document.createElement('div');
    row.className = 'row ' + (a.rowClass?.(t) ?? '');
    row.dataset.key = key;
    if (a.selectedKey?.() === key || a.isSelected?.(t)) row.classList.add('sel');
    if (a.selectedKey?.() === key) row.classList.add('focus');
    const title = a.title?.(t);
    if (title) row.title = title;

    const has = a.hasChildren(t);
    const exp = has && a.expanded(t);
    const tog = document.createElement('span');
    tog.className = 'tog' + (has ? (exp ? ' open' : ' closed') : '');
    tog.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!has) return;
      a.setExpanded(t, !a.expanded(t));
      this.render();
    });
    row.append(tog);
    const st = a.state?.(t);
    if (st) {
      const sp = document.createElement('span');
      sp.className = 'st st-' + st;
      sp.title = st === 'set' ? 'Chybí hodnota – vložte sem parametr (např. číslo)' : 'Lze vložit parametr (nepovinný)';
      row.append(sp);
    }
    row.append(a.icon(t));
    const lab = document.createElement('span');
    lab.className = 'lab';
    lab.textContent = a.label(t);
    row.append(lab);

    row.addEventListener('click', (e) => {
      this.el.focus();
      a.select?.(t, e);
    });
    row.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (a.activate) a.activate(t);
      else if (has) {
        a.setExpanded(t, !a.expanded(t));
        this.render();
      }
    });
    lab.addEventListener('dblclick', (e) => {
      if (a.rename?.(t) != null) {
        e.stopPropagation();
        this.startRename(t, lab);
      }
    });

    const p = a.payload?.(t);
    if (p) {
      row.draggable = true;
      row.addEventListener('dragstart', (e) => {
        drag.payload = p;
        e.dataTransfer!.effectAllowed = 'copyMove';
        e.dataTransfer!.setData('text/plain', a.label(t));
        const img = row.querySelector('.ico, img') as HTMLElement | null;
        if (img) e.dataTransfer!.setDragImage(img, 16, 16);
      });
      row.addEventListener('dragend', () => {
        drag.payload = null;
        document.querySelectorAll('.drop-marker').forEach((m) => m.remove());
        document.querySelectorAll('.drop-into').forEach((m) => m.classList.remove('drop-into'));
      });
    }
    li.append(row);
    if (exp) {
      const ul = document.createElement('ul');
      for (const c of a.children(t)) ul.append(this.renderNode(c, depth + 1));
      li.append(ul);
    }
    return li;
  }

  /** Klíče viditelných řádků v pořadí shora dolů. */
  visibleKeys(): string[] {
    return [...this.el.querySelectorAll('.row[data-key]')].map((r) => (r as HTMLElement).dataset.key!);
  }

  scrollToKey(key: string) {
    const row = this.el.querySelector(`.row[data-key="${CSS.escape(key)}"]`) as HTMLElement | null;
    row?.scrollIntoView({ block: 'nearest' });
  }

  startRenameByKey(key: string, explicit = false) {
    const t = this.byKey.get(key);
    const lab = this.el.querySelector(`.row[data-key="${CSS.escape(key)}"] .lab`) as HTMLElement | null;
    if (t && lab) this.startRename(t, lab, explicit);
  }

  private startRename(t: T, lab: HTMLElement, explicit = false) {
    const text = this.a.rename?.(t, explicit);
    if (text == null) return;
    const inp = document.createElement('input');
    inp.className = 'rename';
    inp.value = text;
    lab.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      if (ok) this.a.commitRename?.(t, inp.value);
      this.render();
      this.el.focus();
    };
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
    inp.addEventListener('dblclick', (e) => e.stopPropagation());
  }

  private onKey(e: KeyboardEvent) {
    const key = this.a.selectedKey?.();
    if (!key) return;
    const t = this.byKey.get(key);
    if (!t) return;
    if (e.key === 'Delete' && this.a.remove) {
      e.preventDefault();
      this.a.remove(t);
    } else if (e.key === 'F2') {
      e.preventDefault();
      this.startRenameByKey(key);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.a.activate?.(t);
    }
  }

  private target(e: DragEvent): { t: T | null; pos: DropPos; row: HTMLElement | null } {
    const row = (e.target as HTMLElement).closest('.row') as HTMLElement | null;
    if (!row || !this.el.contains(row)) return { t: null, pos: 'inside', row: null };
    const t = this.byKey.get(row.dataset.key!) ?? null;
    const r = row.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const pos: DropPos = y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside';
    return { t, pos, row };
  }

  private resolve(p: DragPayload, e: DragEvent) {
    const { t, pos, row } = this.target(e);
    const can = this.a.canDrop;
    if (!can) return null;
    if (t) {
      const order: DropPos[] = pos === 'inside' ? ['inside', 'after', 'before'] : [pos, 'inside'];
      for (const o of order) if (can(p, t, o)) return { t, pos: o, row };
      return null;
    }
    return can(p, null, 'inside') ? { t: null, pos: 'inside' as DropPos, row: null } : null;
  }

  private onDragOver(e: DragEvent) {
    const p = drag.payload;
    if (!p) return;
    const r = this.resolve(p, e);
    this.clearMarker();
    if (!r) {
      e.dataTransfer!.dropEffect = 'none';
      return;
    }
    e.preventDefault();
    e.dataTransfer!.dropEffect = p.type === 'node' && !e.ctrlKey ? 'move' : 'copy';
    if (r.row) {
      if (r.pos === 'inside') r.row.classList.add('drop-into');
      else {
        const m = document.createElement('div');
        m.className = 'drop-marker';
        const rr = r.row.getBoundingClientRect();
        const er = this.el.getBoundingClientRect();
        const lab = r.row.querySelector('.ico, img') as HTMLElement | null;
        const left = (lab?.getBoundingClientRect().left ?? rr.left) - er.left + this.el.scrollLeft;
        m.style.left = left + 'px';
        m.style.top = (r.pos === 'before' ? rr.top : rr.bottom) - er.top + this.el.scrollTop - 1 + 'px';
        this.el.append(m);
        this.marker = m;
      }
    } else {
      this.el.classList.add('drop-root');
    }
  }

  private clearMarker() {
    this.marker?.remove();
    this.marker = null;
    this.el.classList.remove('drop-root');
    this.el.querySelectorAll('.drop-into').forEach((x) => x.classList.remove('drop-into'));
  }

  private onDrop(e: DragEvent) {
    const p = drag.payload;
    this.clearMarker();
    if (!p) return;
    const r = this.resolve(p, e);
    if (!r) return;
    e.preventDefault();
    drag.payload = null;
    this.a.drop?.(p, r.t, r.pos, e.ctrlKey);
  }
}
