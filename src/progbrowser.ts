// Okno „Otevřít program“ jako v Petrovi: mřížka složek a programů s ikonami a českými názvy.
// Programy se čtou ze složky převedených programů (programs-web) přes vývojový server (/programs-list).
import { atlasDataUrl, CLS } from './elements';
import type { Program } from './model';

interface Item {
  n: string; // zobrazovaný název
  p: string; // cesta ve složce programů
  d?: 1; // složka
  i?: string; // ikona programu (data URL)
}

const FOLDER_ICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
      <path d="M2 7h10l3 3h15v17H2z" fill="#c8a000" stroke="#6b5200"/>
      <path d="M2 12h28v15H2z" fill="#f2d24b" stroke="#6b5200"/>
      <path d="M3 13h26" stroke="#fff6b8"/></svg>`,
  );

/** Otevře okno a vrátí vybraný program (null = zrušeno). Poslední složka se pamatuje. */
export function browsePrograms(): Promise<{ prog: Program; path: string } | null> {
  return new Promise((resolve) => {
    let dir = localStorage.getItem('petr-programs-dir') ?? '';
    let items: Item[] = [];
    let sel = -1;
    let first = true;
    const back = document.createElement('div');
    back.className = 'pb-back';
    back.innerHTML = `<div class="pb-win" role="dialog" aria-label="Otevřít program">
        <div class="pb-title"><span>Otevřít program</span><button class="pb-x" title="Zavřít (Esc)">✕</button></div>
        <div class="pb-bar"><button class="pb-up" title="O složku výš (Backspace)">⬑ Nahoru</button><span class="pb-path"></span></div>
        <div class="pb-grid" tabindex="0"></div>
        <div class="pb-foot"><span class="pb-info"></span><button class="pb-open">Otevřít</button><button class="pb-cancel">Zrušit</button></div>
      </div>`;
    document.body.append(back);
    const grid = back.querySelector('.pb-grid') as HTMLElement;
    const pathEl = back.querySelector('.pb-path') as HTMLElement;
    const info = back.querySelector('.pb-info') as HTMLElement;
    const upBtn = back.querySelector('.pb-up') as HTMLButtonElement;
    let defIcon = '';
    void atlasDataUrl(CLS.FNC).then((u) => {
      defIcon = u;
      grid.querySelectorAll<HTMLImageElement>('img[data-def]').forEach((im) => (im.src = u));
    });
    const names: string[] = []; // české názvy složek na cestě

    const done = (v: { prog: Program; path: string } | null) => {
      back.remove();
      window.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const select = (i: number) => {
      sel = Math.max(-1, Math.min(items.length - 1, i));
      grid.querySelectorAll('.pb-item').forEach((e, k) => e.classList.toggle('sel', k === sel));
      const it = items[sel];
      if (it) (grid.children[sel] as HTMLElement).scrollIntoView({ block: 'nearest' });
      info.textContent = it ? (it.d ? 'Složka ' : 'Program ') + it.p : '';
    };
    const load = async (d: string) => {
      grid.innerHTML = '<div class="pb-msg">Načítám…</div>';
      let r: { exists: boolean; root: string; items: Item[] };
      try {
        const res = await fetch('/programs-list?dir=' + encodeURIComponent(d));
        if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) throw new Error();
        r = await res.json();
      } catch {
        grid.innerHTML =
          '<div class="pb-msg">Seznam programů nabízí jen vývojový server (<code>npm run dev</code>). Program otevřete tlačítkem Otevřít v liště.</div>';
        return;
      }
      if (!r.exists) {
        grid.innerHTML = `<div class="pb-msg">Složka s programy <code></code> neexistuje. Převeďte programy příkazem <code>npm run convert -- &lt;složka s .exe&gt; programs-web</code>.</div>`;
        grid.querySelector('code')!.textContent = r.root;
        return;
      }
      if (d && !r.items.length && first) {
        // zapamatovaná složka už neexistuje: zpět na všechny programy
        first = false;
        return load('');
      }
      first = false;
      dir = d;
      localStorage.setItem('petr-programs-dir', dir);
      items = r.items;
      upBtn.disabled = !dir;
      pathEl.textContent = 'Programy' + (dir ? ' › ' + (names.length ? names : dir.split('/')).join(' › ') : '');
      grid.innerHTML = '';
      items.forEach((it, i) => {
        const e = document.createElement('div');
        e.className = 'pb-item';
        e.title = it.n;
        const im = document.createElement('img');
        im.width = im.height = 32;
        if (it.d) im.src = FOLDER_ICON;
        else if (it.i) im.src = it.i;
        else {
          im.dataset.def = '1';
          if (defIcon) im.src = defIcon;
        }
        const t = document.createElement('span');
        t.textContent = it.n;
        e.append(im, t);
        e.addEventListener('click', () => select(i));
        e.addEventListener('dblclick', () => open(i));
        grid.append(e);
      });
      if (!items.length) grid.innerHTML = '<div class="pb-msg">Složka je prázdná.</div>';
      select(items.length ? 0 : -1);
      grid.focus();
    };
    const open = async (i: number) => {
      const it = items[i];
      if (!it) return;
      if (it.d) {
        names.push(it.n);
        return load(it.p);
      }
      info.textContent = 'Otevírám ' + it.n + '…';
      try {
        const res = await fetch('/programs/' + it.p.split('/').map(encodeURIComponent).join('/'));
        const prog = (await res.json()) as Program;
        if (prog.version !== 1 || !Array.isArray(prog.global)) throw new Error('neznámý formát');
        done({ prog, path: it.p });
      } catch (e) {
        info.textContent = 'Program nelze otevřít: ' + (e as Error).message;
      }
    };
    const up = () => {
      if (!dir) return;
      names.pop();
      void load(dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '');
    };
    const cols = () => {
      const first = grid.querySelector('.pb-item') as HTMLElement | null;
      return first ? Math.max(1, Math.floor(grid.clientWidth / first.offsetWidth)) : 1;
    };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === 'Escape') done(null);
      else if (k === 'Enter') void open(sel);
      else if (k === 'Backspace') up();
      else if (k === 'ArrowRight') select(sel + 1);
      else if (k === 'ArrowLeft') select(sel - 1);
      else if (k === 'ArrowDown') select(sel + cols());
      else if (k === 'ArrowUp') select(sel - cols());
      else if (k === 'Home') select(0);
      else if (k === 'End') select(items.length - 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    back.querySelector('.pb-x')!.addEventListener('click', () => done(null));
    back.querySelector('.pb-cancel')!.addEventListener('click', () => done(null));
    back.querySelector('.pb-open')!.addEventListener('click', () => void open(sel));
    upBtn.addEventListener('click', up);
    back.addEventListener('mousedown', (e) => {
      if (e.target === back) done(null);
    });
    void load(dir);
  });
}
