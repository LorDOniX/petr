// Virtuální disk pro soubory, které programy Petra čtou a zapisují.
// Soubory se drží v paměti a ukládají do IndexedDB prohlížeče, takže vydrží i po zavření stránky.

const DB = 'petr-files';
const STORE = 'files';

export interface VFile {
  name: string; // jméno, jak ho zadal program (pro výpis)
  data: Uint8Array;
  dir?: boolean;
  time: number;
  attr?: number; // atributy Windows (R/O, skrytý…)
}

/** Normalizovaná cesta: zpětná lomítka, malá písmena, bez „.\“ a koncového lomítka. */
export function normPath(p: string, cwd = ''): string {
  let s = p.trim().replace(/\//g, '\\');
  if (!/^[a-z]:\\|^\\/i.test(s) && cwd) s = cwd.replace(/\\+$/, '') + '\\' + s;
  const parts: string[] = [];
  for (const x of s.split('\\')) {
    if (x === '' || x === '.') continue;
    if (x === '..') parts.pop();
    else parts.push(x);
  }
  return parts.join('\\').toLowerCase();
}

class Vfs {
  files = new Map<string, VFile>();
  private loaded: Promise<void> | null = null;
  private dirty = new Set<string>();
  private removed = new Set<string>();
  private timer = 0;

  private db(): Promise<IDBDatabase> {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }

  /** Načte obsah disku z IndexedDB (jednou). */
  load(): Promise<void> {
    if (!this.loaded)
      this.loaded = (async () => {
        if (typeof indexedDB === 'undefined') return;
        try {
          const db = await this.db();
          await new Promise<void>((res) => {
            const tx = db.transaction(STORE, 'readonly');
            const cur = tx.objectStore(STORE).openCursor();
            cur.onsuccess = () => {
              const c = cur.result;
              if (!c) return res();
              this.files.set(String(c.key), c.value as VFile);
              c.continue();
            };
            cur.onerror = () => res();
          });
          db.close();
        } catch {
          /* bez IndexedDB jen v paměti */
        }
      })();
    return this.loaded;
  }

  private schedule() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 300);
  }

  async flush() {
    if (typeof indexedDB === 'undefined' || (!this.dirty.size && !this.removed.size)) return;
    const dirty = [...this.dirty];
    const removed = [...this.removed];
    this.dirty.clear();
    this.removed.clear();
    try {
      const db = await this.db();
      const tx = db.transaction(STORE, 'readwrite');
      const st = tx.objectStore(STORE);
      for (const k of removed) st.delete(k);
      for (const k of dirty) {
        const f = this.files.get(k);
        if (f) st.put(f, k);
      }
      await new Promise((res) => (tx.oncomplete = res));
      db.close();
    } catch {
      /* ignorovat */
    }
  }

  get(path: string): VFile | undefined {
    return this.files.get(path);
  }

  put(path: string, name: string, data: Uint8Array, dir = false) {
    this.files.set(path, { name, data, dir, time: Date.now() });
    this.removed.delete(path);
    this.dirty.add(path);
    this.schedule();
  }

  touch(path: string) {
    const f = this.files.get(path);
    if (!f) return;
    f.time = Date.now();
    this.dirty.add(path);
    this.schedule();
  }

  remove(path: string): boolean {
    if (!this.files.delete(path)) return false;
    this.dirty.delete(path);
    this.removed.add(path);
    this.schedule();
    return true;
  }

  /** Soubory a podadresáře přímo v adresáři. */
  list(dir: string): VFile[] {
    const pre = dir ? dir + '\\' : '';
    const out: VFile[] = [];
    for (const [k, f] of this.files) if (k.startsWith(pre) && !k.slice(pre.length).includes('\\')) out.push(f);
    return out;
  }
}

export const vfs = new Vfs();

// ------------------------------------------------------------ kódování textu Windows-1250

let enc1250: Map<string, number> | null = null;
export function encodeCp1250(t: string): Uint8Array {
  if (!enc1250) {
    enc1250 = new Map();
    const dec = new TextDecoder('windows-1250');
    for (let i = 0; i < 256; i++) enc1250.set(dec.decode(new Uint8Array([i])), i);
  }
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = enc1250.get(t[i]) ?? 0x3f;
  return out;
}
export const decodeCp1250 = (b: Uint8Array) => new TextDecoder('windows-1250').decode(b);
