import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Knihovna Petra (složka assets) se neservíruje kopií, ale přímo z disku.
 * Cesta se dá změnit proměnnou prostředí PETR_ASSETS, výchozí je ./assets (složka assets v kořeni projektu).
 *
 *  /lib/<cesta>        soubor z knihovny (ICO, BMP, JPG, SPR, MAP, NUM, LOG, TXT, WAV, MID)
 *  /lib-index.json     strom knihovny s českými názvy z ALIASES.INI
 */
const ASSETS = path.resolve(process.env.PETR_ASSETS ?? path.join(__dirname, 'assets'));

const cp1250 = new TextDecoder('windows-1250');

interface LibNode {
  n: string; // zobrazovaný název
  p: string; // cesta relativně k assets
  d?: 1; // složka
  i?: string; // ikona (cesta k .ICO)
  c?: LibNode[];
}

/** Načte ALIASES.INI (sekce [LANGID 5] = čeština, fallback angličtina). */
function readAliases(dir: string): Record<string, string> {
  const file = fs.readdirSync(dir).find((f) => f.toUpperCase() === 'ALIASES.INI');
  if (!file) return {};
  const text = cp1250.decode(fs.readFileSync(path.join(dir, file)));
  const sections: Record<string, Record<string, string>> = {};
  let cur = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';')) continue;
    const sec = /^\[(.+)\]$/.exec(line);
    if (sec) {
      cur = sec[1].toUpperCase();
      sections[cur] ??= {};
      continue;
    }
    const eq = line.indexOf('=');
    if (eq > 0 && cur) sections[cur][line.slice(0, eq).trim().toUpperCase()] = line.slice(eq + 1).trim();
  }
  return { ...(sections['LANGID 9'] ?? {}), ...(sections['LANGID 5'] ?? {}) };
}

const DATA_EXT: Record<string, string[]> = {
  NUMBER: ['.NUM'],
  BOOL: ['.LOG'],
  TEXT: ['.TXT'],
  ICON: ['.ICO'],
  MAP: ['.MAP'],
  PICTURE: ['.BMP', '.JPG', '.GIF'],
  SOUND: ['.WAV', '.MP3'],
  MUSIC: ['.MID', '.RMI'],
  SPRITE: ['.SPR'],
};

function scan(dir: string, rel: string, exts: string[], isIcon: boolean): LibNode[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const aliases = readAliases(dir);
  const files = new Map(entries.filter((e) => e.isFile()).map((e) => [e.name.toUpperCase(), e.name]));
  const folders: LibNode[] = [];
  const items: LibNode[] = [];
  for (const e of entries) {
    const up = e.name.toUpperCase();
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      const c = scan(path.join(dir, e.name), p, exts, isIcon);
      if (c.length) folders.push({ n: aliases[up] ?? e.name, p, d: 1, c });
      continue;
    }
    const ext = path.extname(up);
    if (!exts.includes(ext)) continue;
    const base = up.slice(0, -ext.length);
    const ico = isIcon ? p : files.get(base + '.ICO');
    items.push({ n: aliases[up] ?? base.toLowerCase(), p, i: ico ? (isIcon ? p : `${rel ? rel + '/' : ''}${ico}`) : undefined });
  }
  const sort = (a: LibNode, b: LibNode) => a.n.localeCompare(b.n, 'cs');
  return [...folders.sort(sort), ...items.sort(sort)];
}

function buildIndex() {
  const out: Record<string, LibNode[]> = {};
  for (const [folder, exts] of Object.entries(DATA_EXT)) {
    out[folder] = scan(path.join(ASSETS, folder), folder, exts, folder === 'ICON');
  }
  return out;
}

function petrLibrary(): Plugin {
  let index: string | null = null;
  return {
    name: 'petr-library',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    // při buildu se vygeneruje index do dist; složku assets je pak potřeba nasadit jako dist/lib
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'lib-index.json', source: JSON.stringify(buildIndex()) });
    },
  };

  function middleware(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) {
    const url = decodeURIComponent((req.url ?? '').split('?')[0]);
    if (url === '/lib-index.json') {
      index ??= JSON.stringify(buildIndex());
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(index);
      return;
    }
    if (url.startsWith('/lib/')) {
      const file = path.resolve(ASSETS, url.slice(5));
      if (!file.startsWith(ASSETS) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.statusCode = 404;
        res.end('not found');
        return;
      }
      const ext = path.extname(file).toLowerCase();
      const types: Record<string, string> = {
        '.ico': 'image/x-icon', '.bmp': 'image/bmp', '.jpg': 'image/jpeg', '.gif': 'image/gif',
        '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mid': 'audio/midi',
      };
      res.setHeader('Content-Type', types[ext] ?? 'application/octet-stream');
      res.setHeader('Cache-Control', 'max-age=3600');
      fs.createReadStream(file).pipe(res);
      return;
    }
    next();
  }
}

/**
 * Převedené programy (výstup `npm run convert`, výchozí složka ./programs-web, jiná: PETR_PROGRAMS)
 * pro okno „Otevřít program“ jako v Petrovi: složky a programy s ikonami a českými názvy.
 *
 *  /programs-list?dir=<cesta>   obsah složky: [{ n: název, p: cesta, d?: 1, i?: ikona (data URL) }]
 *  /programs/<cesta>            soubor programu (.petr.json)
 *
 * Názvy: aliases.ini ve složce ([LANGID 5], jinak 9), jinak jméno programu (hlavní funkce), jinak jméno souboru.
 */
const PROGRAMS = path.resolve(process.env.PETR_PROGRAMS ?? path.join(__dirname, 'programs-web'));

function readIniAliases(dir: string): Record<string, string> {
  const file = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.toLowerCase() === 'aliases.ini') : undefined;
  if (!file) return {};
  const buf = fs.readFileSync(path.join(dir, file));
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\ufeff/, '');
  } catch {
    text = cp1250.decode(buf);
  }
  const secs: Record<string, Record<string, string>> = {};
  let cur: Record<string, string> | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) {
      cur = secs[m[1].toUpperCase().replace(/\s+/g, ' ')] ??= {};
      continue;
    }
    const eq = line.indexOf('=');
    if (cur && eq > 0 && !line.startsWith(';')) cur[line.slice(0, eq).trim().toLowerCase()] = line.slice(eq + 1).trim();
  }
  return { ...(secs['LANGID 9'] ?? {}), ...(secs['LANGID 5'] ?? {}) };
}

/** Jméno a ikona programu z .petr.json (hlavní funkce), s mezipamětí podle času změny. */
const progInfo = new Map<string, { t: number; name: string; ico?: string }>();
function programInfo(file: string): { name: string; ico?: string } {
  const t = fs.statSync(file).mtimeMs;
  const c = progInfo.get(file);
  if (c && c.t === t) return c;
  let name = '', ico: string | undefined;
  try {
    const p = JSON.parse(fs.readFileSync(file, 'utf8'));
    name = String(p.name ?? '');
    const find = (l: any[]): any => {
      for (const n of l ?? []) {
        if (n.role === 'main') return n;
        const r = find(n.children);
        if (r) return r;
      }
      return null;
    };
    const main = find(p.global);
    if (main?.ico) ico = main.ico;
  } catch {
    /* poškozený soubor */
  }
  const r = { t, name, ico };
  progInfo.set(file, r);
  return r;
}

function petrPrograms(): Plugin {
  const middleware = (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => {
    const u = new URL(req.url ?? '/', 'http://x');
    if (u.pathname === '/programs-list') {
      const rel = (u.searchParams.get('dir') ?? '').replace(/^[\\/]+|[\\/]+$/g, '');
      const dir = path.resolve(PROGRAMS, rel);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (!dir.startsWith(PROGRAMS) || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
        res.end(JSON.stringify({ root: PROGRAMS, exists: fs.existsSync(PROGRAMS), items: [] }));
        return;
      }
      const al = readIniAliases(dir);
      const folders: { n: string; p: string; d: 1 }[] = [];
      const progs: { n: string; p: string; i?: string }[] = [];
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = rel ? `${rel}/${e.name}` : e.name;
        const key = e.name.toLowerCase();
        if (e.isDirectory()) folders.push({ n: al[key] ?? e.name, p, d: 1 });
        else if (/\.(petr\.json|petr|json)$/i.test(e.name) && key !== 'aliases.json') {
          const info = programInfo(path.join(dir, e.name));
          progs.push({ n: al[key] ?? (info.name || e.name.replace(/\.petr\.json$|\.json$|\.petr$/i, '')), p, i: info.ico });
        }
      }
      // stejné jméno programu u dvou souborů (např. kopie programu): rozliší je jméno souboru
      const count = new Map<string, number>();
      for (const x of progs) count.set(x.n, (count.get(x.n) ?? 0) + 1);
      for (const x of progs)
        if ((count.get(x.n) ?? 0) > 1 && !al[x.p.split('/').pop()!.toLowerCase()]) {
          const f = x.p.split('/').pop()!.replace(/\.petr\.json$|\.json$|\.petr$/i, '');
          x.n = f.charAt(0).toUpperCase() + f.slice(1);
        }
      const sort = (a: { n: string }, b: { n: string }) => a.n.localeCompare(b.n, 'cs');
      res.end(JSON.stringify({ root: PROGRAMS, exists: true, items: [...folders.sort(sort), ...progs.sort(sort)] }));
      return;
    }
    if (u.pathname.startsWith('/programs/')) {
      const file = path.resolve(PROGRAMS, decodeURIComponent(u.pathname.slice(10)));
      if (!file.startsWith(PROGRAMS) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.statusCode = 404;
        res.end('not found');
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      fs.createReadStream(file).pipe(res);
      return;
    }
    next();
  };
  return {
    name: 'petr-programs',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

/**
 * Síť pro komunikační prvky Petra (etapa 7): zprávy z okna (import.meta.hot.send('petr:net'))
 * server rozešle ostatním oknům, i na jiných počítačích v síti (npm run dev -- --host).
 * Každé okno dostane IP adresu, pod kterou ho server vidí (GAME_IP, adresy UDP).
 */
function petrNet(): Plugin {
  return {
    name: 'petr-net',
    configureServer(server) {
      const ips = new WeakMap<object, string>();
      const ids = new WeakMap<object, string>();
      const norm = (a = '') => (a === '::1' ? '127.0.0.1' : a.replace(/^::ffff:/, '')) || '127.0.0.1';
      server.ws.on('connection', (socket: any, req: import('node:http').IncomingMessage) => {
        ips.set(socket, norm(req.socket.remoteAddress));
        socket.on('close', () => {
          const cid = ids.get(socket);
          if (!cid) return;
          const m = { t: 'gone', cid, from: 'server', mid: 'gone:' + cid };
          for (const c of server.ws.clients) if (c.socket !== socket) c.send('petr:net', m);
        });
      });
      server.ws.on('petr:net', (m: any, client) => {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'hello') {
          ids.set(client.socket, String(m.from));
          client.send('petr:net', { t: 'welcome', to: m.from, ip: ips.get(client.socket) ?? '127.0.0.1' });
          return;
        }
        for (const c of server.ws.clients) if (c !== client) c.send('petr:net', m);
      });
    },
  };
}

export default defineConfig({
  plugins: [petrLibrary(), petrPrograms(), petrNet()],
  server: { port: 5173 },
  build: { chunkSizeWarningLimit: 1000 },
});
