// Síťová komunikace webové verze Petra (etapa 7).
//
// Přenos: okna jednoho prohlížeče si posílají zprávy přes BroadcastChannel, počítače v síti
// přes vývojový server Vite (relay po websocketu HMR, viz plugin petrNet ve vite.config.ts).
// Nad přenosem běží náhrada DirectPlay (síťová hra: hry, hráči, parametry hry, pakety)
// a UDP (pakety na IP adresu a port; adresy jsou adresy počítačů, jak je vidí server).

export interface NetMsg {
  t: string;
  from?: string; // odesílatel (id okna)
  mid?: string; // id zprávy (kvůli zdvojení BroadcastChannel + server)
  [k: string]: any;
}
type Listener = (m: NetMsg) => void;

const rnd = () => Math.random().toString(36).slice(2, 10);

/** Spojení okna s ostatními okny a počítači (jedno pro celou stránku). */
class Bus {
  readonly id = rnd() + rnd();
  /** IP adresa tohoto počítače (od serveru; bez serveru 127.0.0.1). */
  ip = '127.0.0.1';
  /** Je k dispozici server (zprávy jdou i na jiné počítače). */
  server = false;
  ready: Promise<void> = Promise.resolve();
  private bc: BroadcastChannel | null = null;
  private started = false;
  private seen = new Set<string>();
  private seenQ: string[] = [];
  private seq = 0;
  private ls = new Set<Listener>();
  private unload = new Set<() => void>();

  start() {
    if (this.started) return;
    this.started = true;
    try {
      this.bc = new BroadcastChannel('petr-net');
      this.bc.onmessage = (e) => this.recv(e.data);
    } catch {
      this.bc = null;
    }
    const hot = import.meta.hot;
    if (hot) {
      this.ready = new Promise<void>((res) => {
        const t = setTimeout(res, 600);
        hot.on('petr:net', (m: NetMsg) => {
          if (m.t === 'welcome') {
            if (m.to === this.id) {
              this.ip = m.ip || '127.0.0.1';
              this.server = true;
              clearTimeout(t);
              res();
            }
            return;
          }
          this.recv(m);
        });
        hot.send('petr:net', { t: 'hello', from: this.id });
      });
    }
    if (typeof window !== 'undefined')
      window.addEventListener('pagehide', () => {
        for (const f of [...this.unload]) f();
      });
  }

  on(l: Listener) {
    this.start();
    this.ls.add(l);
    return () => this.ls.delete(l);
  }
  onUnload(f: () => void) {
    this.unload.add(f);
    return () => this.unload.delete(f);
  }

  /** Odeslání zprávy všem oknům (i tomuto – místní příjemci dostanou zprávu asynchronně). */
  send(m: NetMsg) {
    this.start();
    m.from = this.id;
    m.mid = this.id + ':' + this.seq++;
    this.mark(m.mid);
    try {
      this.bc?.postMessage(m);
    } catch {
      /* zavřený kanál */
    }
    import.meta.hot?.send('petr:net', m);
    queueMicrotask(() => this.dispatch(m));
  }

  private mark(mid: string) {
    this.seen.add(mid);
    this.seenQ.push(mid);
    if (this.seenQ.length > 4000) this.seen.delete(this.seenQ.shift()!);
  }
  private recv(m: NetMsg) {
    if (!m || typeof m !== 'object' || !m.mid || this.seen.has(m.mid)) return;
    this.mark(m.mid);
    this.dispatch(m);
  }
  private dispatch(m: NetMsg) {
    for (const l of [...this.ls]) {
      try {
        l(m);
      } catch (e) {
        console.error(e);
      }
    }
  }
}

export const bus = new Bus();

// ======================================================================= DirectPlay

/** Popis hry, jak ho rozesílá hostitel. */
export interface Sess {
  sid: string;
  app: string; // identifikace programu (jméno programu)
  name: string;
  host: string; // id okna hostitele
  ver: number;
  par: number[]; // 8 slov: 15 bitů číslo + 0x4000, 16. bit přepínač
  max: number; // max. hráčů (0 = neomezeno)
  members: string[]; // připojená okna
  players: { i: number; name: string; cid: string }[];
}

/** Jediné spojení, které webová verze nabízí (obsahuje „TCP“ kvůli výběru spojení podle typu). */
export const CONNECTIONS = ['Internet TCP/IP Connection For DirectPlay'];

const ANNOUNCE = 500; // ms mezi oznámeními hostitele
const EXPIRE = 2500; // ms bez oznámení → hra zmizí ze seznamu
const MIGRATE = 3000; // ms bez hostitele → převzetí hry

/** Seznam her viditelných v síti (společný pro stránku). */
const games = new Map<string, { s: Sess; seen: number }>();
let gamesHooked = false;
function hookGames() {
  if (gamesHooked) return;
  gamesHooked = true;
  bus.on((m) => {
    if (m.t === 'sess' && m.s && m.from === m.s.host) games.set(m.s.sid, { s: m.s, seen: performance.now() });
    else if (m.t === 'end' && m.sid) games.delete(m.sid);
    else if (m.t === 'gone' && m.cid) for (const [k, g] of games) if (g.s.host === m.cid) games.delete(k);
  });
}

/** Úprava jména na jedinečné (CString::SetNumObj): bez číslic a mezer na konci + „ n“. */
function numObj(t: string, n: number): string {
  t = t.replace(/[\s0-9]+$/, '');
  if (!t) t = 'Objekt';
  return n > 1 ? `${t} ${n}` : t;
}
function unique(name: string, taken: string[], own = ''): string {
  let n = 2;
  for (let i = 0; i < taken.length; i++)
    if (taken[i] === name && name !== own) {
      name = numObj(name, n++);
      i = -1;
    }
  return name;
}

interface Waiter {
  res: (m: NetMsg | null) => void;
  t: ReturnType<typeof setTimeout>;
}

/** Síťová hra jednoho běžícího programu (náhrada DirectPlay). */
export class Play {
  connect = ''; // aktivní spojení
  act: Sess | null = null; // aktivní hra
  host = false;
  par = new Array(8).fill(0); // parametry hry (uchovávají se i po zavření hry)
  max = 0;
  me: { i: number; name: string } | null = null; // vlastní hráč
  out: number[] = []; // výstupní buffer (bez záhlaví)
  inbox: { src: number; d: number[] }[] = [];
  inData: number[] = [];
  inOff = 0;
  private hostSeen = 0;
  private waiters = new Map<string, Waiter>();
  private off: (() => void) | null = null;
  private offUnload: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(public app: string) {}

  private attach() {
    if (this.off) return;
    hookGames();
    this.off = bus.on((m) => this.onMsg(m));
    this.offUnload = bus.onUnload(() => this.close());
    this.timer = setInterval(() => this.tick(), ANNOUNCE);
  }

  /** Ukončení (konec programu): zrušení hráče, odpojení ze hry. */
  close() {
    this.leave();
    this.connect = '';
    this.off?.();
    this.off = null;
    this.offUnload?.();
    this.offUnload = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const w of this.waiters.values()) {
      clearTimeout(w.t);
      w.res(null);
    }
    this.waiters.clear();
  }

  // --------------------------------------------------------------- spojení

  setConnect(txt: string) {
    txt = txt.trim();
    if (!txt) {
      this.leave();
      this.connect = '';
      return;
    }
    const up = txt.toUpperCase();
    let i = CONNECTIONS.indexOf(txt);
    if (i < 0) i = CONNECTIONS.findIndex((c) => c.toUpperCase() === up);
    for (const sub of ['IPX', 'TCP', 'MODEM'])
      if (i < 0 && up.includes(sub)) i = CONNECTIONS.findIndex((c) => c.toUpperCase().includes(sub));
    if (i < 0) {
      this.leave();
      this.connect = '';
      return;
    }
    this.attach();
    this.connect = CONNECTIONS[i];
  }

  // --------------------------------------------------------------- hry

  /** Seznam her stejného programu (jména jedinečná, aktivní hra vždy v seznamu). */
  private gameList(): { name: string; s: Sess }[] {
    const now = performance.now();
    const out: { name: string; s: Sess }[] = [];
    for (const [k, g] of games) {
      if (now - g.seen > EXPIRE) {
        games.delete(k);
        continue;
      }
      if (g.s.app !== this.app) continue;
      let name = g.s.name.trim();
      if (!name) name = numObj(name, 1);
      name = unique(name, out.map((o) => o.name));
      out.push({ name, s: g.s });
    }
    if (this.act && !out.some((o) => o.s.sid === this.act!.sid)) out.push({ name: this.act.name, s: this.act });
    return out;
  }
  gameListText(): string {
    if (!this.connect) return '';
    return this.gameList()
      .map((g) => g.name + '\r\n')
      .join('');
  }

  async setGame(txt: string) {
    txt = txt.trim();
    if (this.act && txt === this.act.name) return;
    this.leave();
    if (!txt || !this.connect) return;
    await bus.ready;
    const g = this.gameList().find((o) => o.name === txt);
    if (!g) {
      // založení nové hry
      const s: Sess = {
        sid: bus.id + ':' + rnd(),
        app: this.app,
        name: txt,
        host: bus.id,
        ver: 1,
        par: this.par.slice(),
        max: this.max,
        members: [bus.id],
        players: [],
      };
      this.act = s;
      this.host = true;
      this.announce(s);
      return;
    }
    // připojení k existující hře
    const rep = await this.ask(g.s.sid, { op: 'join' });
    if (!rep || !rep.ok || !rep.s) return;
    this.act = rep.s;
    this.act!.name = txt;
    this.adopt(rep.s);
    this.hostSeen = performance.now();
  }

  /** Odchod z aktivní hry (bez čekání). */
  private leave() {
    const s = this.act;
    if (s) {
      this.dropPlayer();
      if (this.host) {
        // hostitel odchází: hru převezme další okno
        const rest = s.members.filter((c) => c !== bus.id);
        const players = s.players.filter((p) => p.cid !== bus.id);
        if (rest.length) bus.send({ t: 'sess', handover: true, s: { ...s, host: rest[0], members: rest, players, ver: s.ver + 1 } });
        else bus.send({ t: 'end', sid: s.sid });
      } else bus.send({ t: 'req', op: 'leave', sid: s.sid, cid: bus.id, rid: rnd() });
      this.act = null;
      this.inbox = [];
    }
    this.host = false;
  }

  // --------------------------------------------------------------- hráči

  playerListText(): string {
    if (!this.act) return '';
    const n = this.act.players.reduce((a, p) => Math.max(a, p.i + 1), 0);
    const names = new Array(n).fill('');
    for (const p of this.act.players) names[p.i] = p.name;
    return names.map((x) => x + '\r\n').join('');
  }

  async setPlayer(txt: string) {
    txt = txt.trim();
    if (txt === (this.me?.name ?? '')) return;
    if (!txt) return this.dropPlayer();
    if (!this.act) return;
    if (this.host) {
      const r = this.hostOp({ op: 'padd', cid: bus.id, name: txt });
      if (r.ok) this.me = { i: r.i, name: r.name };
      return;
    }
    const rep = await this.ask(this.act.sid, { op: 'padd', name: txt });
    if (rep?.ok) {
      this.me = { i: rep.i, name: rep.name };
      if (rep.s) this.adopt(rep.s);
    }
  }

  private dropPlayer() {
    if (this.me && this.act) {
      if (this.host) this.hostOp({ op: 'pdel', cid: bus.id });
      else bus.send({ t: 'req', op: 'pdel', sid: this.act.sid, cid: bus.id, rid: rnd() });
    }
    this.me = null;
    this.out = [];
    this.inbox = [];
    this.inData = [];
    this.inOff = 0;
  }

  // --------------------------------------------------------------- parametry hry

  setPar(i: number, word: number) {
    if (!this.act) return;
    this.setDesc(this.par.map((w, k) => (k === i ? word : w)), this.max);
  }
  setMax(n: number) {
    if (!this.act) return;
    if (n < 0 || n > 0xfffff) n = 0;
    this.setDesc(this.par, n);
  }
  private setDesc(par: number[], max: number) {
    if (!this.host || !this.act) return;
    const num = this.act.players.length;
    if (max !== 0 && max < num) max = num;
    if (par.every((w, k) => w === this.par[k]) && max === this.max) return;
    this.par = par.slice();
    this.max = max;
    this.announce({ ...this.act, par: this.par.slice(), max, ver: this.act.ver + 1 });
  }

  // --------------------------------------------------------------- pakety

  sendData(bytes: ArrayLike<number>) {
    if (!this.me) return;
    for (let i = 0; i < bytes.length; i++) this.out.push(bytes[i] & 255);
  }
  send(id: number) {
    if (!this.out.length) return;
    if (!this.me || !this.act) return;
    if (id === this.me.i) {
      this.out = [];
      return;
    }
    const to = this.act.players.some((p) => p.i === id) ? id : -1;
    bus.send({ t: 'pkt', sid: this.act.sid, src: this.me.i, to, d: this.out });
    this.out = [];
  }
  /** Příjem paketu: vrací číslo odesílatele nebo -1. */
  receive(): number {
    if (!this.me) return -1;
    const p = this.inbox.shift();
    if (!p) {
      this.inData = [];
      this.inOff = 0;
      return -1;
    }
    this.inData = p.d;
    this.inOff = 0;
    return p.src;
  }
  read(n: number): number[] {
    const r = this.inData.slice(this.inOff, this.inOff + n);
    this.inOff = Math.min(this.inData.length, this.inOff + n);
    while (r.length < n) r.push(0);
    return r;
  }
  readText(): string {
    if (this.inOff >= this.inData.length) return '';
    let e = this.inOff;
    while (e < this.inData.length && this.inData[e] !== 0) e++;
    const r = this.inData.slice(this.inOff, e);
    this.inOff = Math.min(this.inData.length, e + 1);
    return new TextDecoder('windows-1250').decode(new Uint8Array(r));
  }

  // --------------------------------------------------------------- vnitřní obsluha

  private announce(s: Sess) {
    this.act = s;
    bus.send({ t: 'sess', s });
  }

  /** Převzetí popisu hry od hostitele (parametry, vlastní hráč). */
  private adopt(s: Sess) {
    if (!this.act || s.sid !== this.act.sid) return;
    const name = this.act.name;
    this.act = { ...s, name };
    this.par = s.par.slice();
    this.max = s.max;
    if (s.host === bus.id) this.host = true;
    if (this.me) {
      const p = s.players.find((q) => q.cid === bus.id);
      if (p) this.me = { i: p.i, name: p.name };
      else {
        // hráč byl ze hry zrušen
        this.me = null;
        this.out = [];
        this.inbox = [];
      }
    }
  }

  private ask(sid: string, req: Record<string, any>): Promise<NetMsg | null> {
    const rid = rnd() + rnd();
    return new Promise((res) => {
      const t = setTimeout(() => {
        this.waiters.delete(rid);
        res(null);
      }, 1500);
      this.waiters.set(rid, { res, t });
      bus.send({ t: 'req', sid, rid, cid: bus.id, ...req });
    });
  }

  /** Obsluha požadavku hostitelem (vrací odpověď; popis hry rozešle). */
  private hostOp(m: Record<string, any>): Record<string, any> {
    const s = this.act!;
    const cid = m.cid as string;
    let ns: Sess = { ...s, members: s.members.slice(), players: s.players.slice() };
    let rep: Record<string, any> = { ok: true };
    switch (m.op) {
      case 'join':
        if (ns.max > 0 && ns.players.length >= ns.max) return { ok: false };
        if (!ns.members.includes(cid)) ns.members.push(cid);
        break;
      case 'leave':
        ns.members = ns.members.filter((c) => c !== cid);
        ns.players = ns.players.filter((p) => p.cid !== cid);
        break;
      case 'pdel':
        ns.players = ns.players.filter((p) => p.cid !== cid);
        break;
      case 'padd': {
        if (ns.max > 0 && ns.players.length >= ns.max && !ns.players.some((p) => p.cid === cid)) return { ok: false };
        const old = ns.players.find((p) => p.cid === cid);
        const name = unique(String(m.name), ns.players.map((p) => p.name), old?.name ?? '');
        if (old) {
          ns.players = ns.players.map((p) => (p.cid === cid ? { ...p, name } : p));
          rep = { ok: true, i: old.i, name };
        } else {
          let i = 0;
          while (ns.players.some((p) => p.i === i)) i++;
          ns.players.push({ i, name, cid });
          ns.players.sort((a, b) => a.i - b.i);
          rep = { ok: true, i, name };
        }
        if (!ns.members.includes(cid)) ns.members.push(cid);
        break;
      }
      default:
        return { ok: false };
    }
    ns = { ...ns, ver: s.ver + 1 };
    this.announce(ns);
    if (cid === bus.id) this.adopt(ns);
    return { ...rep, s: ns };
  }

  private onMsg(m: NetMsg) {
    const s = this.act;
    switch (m.t) {
      case 'rep': {
        if (m.to !== bus.id) return;
        const w = this.waiters.get(m.rid);
        if (w) {
          clearTimeout(w.t);
          this.waiters.delete(m.rid);
          w.res(m);
        }
        return;
      }
      case 'req':
        if (!s || !this.host || m.sid !== s.sid || m.from === bus.id) return;
        {
          const r = this.hostOp(m);
          if (m.op !== 'leave' && m.op !== 'pdel') bus.send({ t: 'rep', to: m.from, rid: m.rid, ...r });
        }
        return;
      case 'sess':
        if (!s || m.s?.sid !== s.sid || m.from === bus.id) return;
        if (m.s.host !== m.from && !(m.handover && m.from === s.host)) return;
        if (this.host && m.s.host !== bus.id) {
          // hra má jiného hostitele (předání): přijmout jen novější
          if (m.s.ver <= s.ver) return;
          this.host = false;
        }
        this.hostSeen = performance.now();
        this.adopt(m.s);
        return;
      case 'pkt':
        if (!s || !this.me || m.sid !== s.sid || m.src === this.me.i) return;
        if (m.to !== -1 && m.to !== this.me.i) return;
        if (this.inbox.length < 2000) this.inbox.push({ src: m.src, d: m.d });
        return;
      case 'end':
        if (s && m.sid === s.sid && !this.host) this.lost();
        return;
      case 'gone':
        if (s && !this.host && s.host === m.cid) this.hostSeen = 0;
        else if (s && this.host && s.members.includes(m.cid)) this.hostOp({ op: 'leave', cid: m.cid });
        return;
    }
  }

  /** Hra skončila (hostitel ji zrušil a nikdo ji nepřevzal). */
  private lost() {
    this.me = null;
    this.act = null;
    this.host = false;
    this.inbox = [];
  }

  private tick() {
    const s = this.act;
    if (!s) return;
    if (this.host) {
      bus.send({ t: 'sess', s });
      return;
    }
    if (performance.now() - this.hostSeen < MIGRATE) return;
    // hostitel se odmlčel: hru převezme první zbývající okno
    const rest = s.members.filter((c) => c !== s.host);
    if (!rest.length) return this.lost();
    if (rest[0] !== bus.id) {
      // čeká se na nového hostitele; když se neozve ani on, předá se dál
      if (performance.now() - this.hostSeen > MIGRATE * 2) {
        this.act = { ...s, host: rest[0], members: rest, players: s.players.filter((p) => p.cid !== s.host) };
        this.hostSeen = performance.now() - MIGRATE;
      }
      return;
    }
    this.host = true;
    this.announce({ ...s, host: bus.id, members: rest, players: s.players.filter((p) => p.cid !== s.host), ver: s.ver + 1 });
  }
}

// ======================================================================= UDP

const isBroadcast = (ip: string) => ip === '255.255.255.255' || /\.255$/.test(ip);

/** Převod textu na IP adresu jako inet_addr (neplatná adresa = 255.255.255.255). */
export function inetAddr(t: string): string {
  const m = t.trim().match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return '255.255.255.255';
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return '255.255.255.255';
  return p.join('.');
}

/** UDP soket jednoho běžícího programu. */
export class Udp {
  sendIp = '127.0.0.1';
  sendPort = 5000;
  recIp = '0.0.0.0';
  recPort = 5000;
  recSize = 512;
  gotIp = '255.255.255.255';
  gotPort = 0;
  private open = false;
  private q: { d: number[]; ip: string; port: number }[] = [];
  private off: (() => void) | null = null;

  private ensure() {
    if (this.open) return;
    this.open = true;
    this.off = bus.on((m) => {
      if (m.t !== 'udp' || m.port !== this.recPort) return;
      const local = m.from === bus.id || m.sip === bus.ip;
      const ok =
        isBroadcast(m.ip) ||
        m.ip === bus.ip ||
        (m.ip.startsWith('127.') && local) ||
        (this.recIp !== '0.0.0.0' && m.ip === this.recIp && local);
      if (ok && this.q.length < 1000) this.q.push({ d: m.d, ip: m.sip, port: m.sport });
    });
  }
  close() {
    this.open = false;
    this.off?.();
    this.off = null;
    this.q = [];
  }
  setRecPort(n: number) {
    if (n < 0) return this.close();
    n = Math.min(0xffff, n);
    if (n !== this.recPort) {
      this.recPort = n;
      this.q = [];
    }
  }
  setSendPort(n: number) {
    if (n < 0) return this.close();
    this.sendPort = Math.min(0xffff, n);
  }
  async send(bytes: ArrayLike<number>) {
    this.ensure();
    await bus.ready;
    const d = Array.from(bytes, (b) => b & 255);
    bus.send({ t: 'udp', ip: this.sendIp, port: this.sendPort, sip: bus.ip, sport: this.recPort, d });
  }
  /** Příjem paketu (bez čekání); vrací data (prázdná = nic nepřišlo). */
  receive(): number[] {
    this.ensure();
    const p = this.q.shift();
    if (!p) return [];
    this.gotIp = p.ip;
    this.gotPort = p.port;
    return p.d.slice(0, Math.max(0, this.recSize));
  }
}
