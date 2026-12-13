// Komunikační porty COM přes Web Serial API (Chrome/Edge, jen https nebo localhost).
// Prohlížeč smí port otevřít jen po výběru uživatelem: při prvním COM_OPEN se ukáže dialog
// s tlačítkem pro výběr portu, přiřazení názvu (COM1…) k portu si stránka pamatuje.

interface SerialSignals {
  clearToSend: boolean;
  dataSetReady: boolean;
}
interface SPort {
  open(o: { baudRate: number; dataBits?: number; stopBits?: number; parity?: string; bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  setSignals(s: { requestToSend?: boolean; dataTerminalReady?: boolean }): Promise<void>;
  getSignals(): Promise<SerialSignals>;
  getInfo(): { usbVendorId?: number; usbProductId?: number };
}
interface SerialApi {
  requestPort(o?: object): Promise<SPort>;
  getPorts(): Promise<SPort[]>;
}

const api = (): SerialApi | null => (typeof navigator !== 'undefined' && (navigator as any).serial) || null;
export const serialAvailable = () => !!api();

const COMSMAX = 64;
const STORE = 'petr-serial-ports';

/** Porty vybrané v této stránce podle názvu (COM1 → port). */
const chosen = new Map<string, SPort>();

function remembered(): Record<string, { v?: number; p?: number; n: number }> {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}');
  } catch {
    return {};
  }
}
async function remember(name: string, port: SPort) {
  const i = port.getInfo();
  const all = (await api()?.getPorts()) ?? [];
  const same = all.filter((p) => p.getInfo().usbVendorId === i.usbVendorId && p.getInfo().usbProductId === i.usbProductId);
  const r = remembered();
  r[name] = { v: i.usbVendorId, p: i.usbProductId, n: Math.max(0, same.indexOf(port)) };
  try {
    localStorage.setItem(STORE, JSON.stringify(r));
  } catch {
    /* plné úložiště */
  }
}
/** Port, který už uživatel dřív tomuto názvu přiřadil (bez dialogu). */
async function known(name: string): Promise<SPort | null> {
  const c = chosen.get(name);
  if (c) return c;
  const r = remembered()[name];
  const s = api();
  if (!r || !s) return null;
  const same = (await s.getPorts()).filter((p) => p.getInfo().usbVendorId === r.v && p.getInfo().usbProductId === r.p);
  return same[r.n] ?? same[0] ?? null;
}

class ComItem {
  port: SPort | null = null;
  baud = 9600;
  bits = 8;
  parity = 0; // 0 není, 1 lichá, 2 sudá, 3 mark, 4 space
  stop2 = false;
  rts = false;
  dtr = false;
  rx: number[] = [];
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private loop: Promise<void> | null = null;

  constructor(public name: string) {}

  async start(port: SPort): Promise<boolean> {
    this.port = port;
    try {
      await port.open(this.opts());
    } catch {
      this.port = null;
      return false;
    }
    await this.attach();
    return true;
  }
  private opts() {
    return {
      baudRate: Math.max(1, this.baud),
      dataBits: this.bits >= 8 ? 8 : 7,
      stopBits: this.stop2 ? 2 : 1,
      parity: this.parity === 1 ? 'odd' : this.parity === 2 ? 'even' : 'none',
      bufferSize: 4096,
    };
  }
  private async attach() {
    const p = this.port!;
    try {
      await p.setSignals({ requestToSend: this.rts, dataTerminalReady: this.dtr });
    } catch {
      /* port signály nepodporuje */
    }
    this.writer = p.writable?.getWriter() ?? null;
    const reader = p.readable?.getReader() ?? null;
    this.reader = reader;
    if (reader)
      this.loop = (async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) for (const b of value) if (this.rx.length < 65536) this.rx.push(b);
          }
        } catch {
          /* port odpojen */
        }
        try {
          reader.releaseLock();
        } catch {
          /* už uvolněno */
        }
      })();
  }
  private async detach() {
    try {
      await this.reader?.cancel();
    } catch {
      /* nic */
    }
    await this.loop;
    this.loop = null;
    this.reader = null;
    try {
      this.writer?.releaseLock();
    } catch {
      /* nic */
    }
    this.writer = null;
  }
  async close() {
    if (!this.port) return;
    await this.detach();
    try {
      await this.port.close();
    } catch {
      /* nic */
    }
    this.port = null;
  }
  /** Změna parametrů přenosu: port se otevře znovu (Web Serial jinak neumí). */
  async reconfigure() {
    if (!this.port) return;
    await this.detach();
    try {
      await this.port.close();
      await this.port.open(this.opts());
    } catch {
      return;
    }
    this.rx = [];
    await this.attach();
  }
  async write(bytes: number[]) {
    if (!this.writer) return;
    try {
      await this.writer.write(new Uint8Array(bytes));
    } catch {
      /* chyba zápisu */
    }
  }
  receive(): number {
    if (!this.port) return 0;
    const b = this.rx.shift() ?? 0;
    const mask = this.bits >= 8 ? 0xff : (1 << this.bits) - 1;
    return b & mask;
  }
  async signals(): Promise<SerialSignals> {
    try {
      return (await this.port?.getSignals()) ?? { clearToSend: false, dataSetReady: false };
    } catch {
      return { clearToSend: false, dataSetReady: false };
    }
  }
  async setSignal(rts: boolean | null, dtr: boolean | null) {
    if (rts !== null) this.rts = rts;
    if (dtr !== null) this.dtr = dtr;
    try {
      await this.port?.setSignals(rts !== null ? { requestToSend: rts } : { dataTerminalReady: dtr! });
    } catch {
      /* nic */
    }
  }
}

/** Porty COM jednoho běžícího programu (pole jako Coms[] v Petrovi). */
export class Coms {
  items: (ComItem | null)[] = new Array(COMSMAX).fill(null);
  akt = 0;
  private declined = false; // uživatel odmítl výběr portu: další se už neptá

  constructor(private ask: (name: string, pick: () => Promise<boolean>) => Promise<boolean>) {}

  get cur(): ComItem | null {
    return this.items[this.akt];
  }

  /** COM_OPEN: vrací číslo portu nebo -1. */
  async open(text: string): Promise<number> {
    const name = text.toUpperCase().replace(/\s+/g, '');
    const id = this.items.findIndex((x) => !x);
    if (id < 0 || !name) return -1;
    const s = api();
    if (!s) return -1;
    // port už otevřený jinou položkou nelze otevřít znovu (sdílení není povoleno)
    if (this.items.some((x) => x?.name === name)) return -1;
    let port = await known(name);
    if (!port) {
      if (this.declined) return -1;
      const ok = await this.ask(name, async () => {
        try {
          port = await s.requestPort();
          return true;
        } catch {
          return false;
        }
      });
      if (!ok || !port) {
        this.declined = true;
        return -1;
      }
    }
    const item = new ComItem(name);
    if (!(await item.start(port))) {
      chosen.delete(name);
      return -1;
    }
    if (!chosen.has(name)) {
      chosen.set(name, port);
      void remember(name, port);
    }
    this.items[id] = item;
    this.akt = id;
    return id;
  }

  async close(id: number) {
    const it = this.items[id];
    if (!it) return;
    this.items[id] = null;
    await it.close();
  }

  async closeAll() {
    for (let i = 0; i < COMSMAX; i++) await this.close(i);
  }

  setId(id: number) {
    if (id >= 0 && id < COMSMAX && this.items[id]) this.akt = id;
  }

  baud(): number {
    return this.cur?.baud ?? 1200;
  }
  bits(): number {
    return this.cur?.bits ?? 8;
  }
  parity(): number {
    const c = this.cur;
    return c && c.parity ? c.parity : 0;
  }
  stop2(): boolean {
    return this.cur?.stop2 ?? false;
  }
  async setBaud(n: number) {
    const c = this.cur;
    if (!c || n === c.baud) return;
    c.baud = n;
    await c.reconfigure();
  }
  async setBits(n: number) {
    const c = this.cur;
    n = Math.max(5, Math.min(8, n));
    if (!c || n === c.bits) return;
    c.bits = n;
    await c.reconfigure();
  }
  async setParity(n: number) {
    const c = this.cur;
    if (n < 0 || n > 4) n = 0;
    if (!c || n === c.parity) return;
    c.parity = n;
    await c.reconfigure();
  }
  async setStop2(b: boolean) {
    const c = this.cur;
    if (!c || b === c.stop2) return;
    c.stop2 = b;
    await c.reconfigure();
  }

  async sendByte(b: number) {
    await this.cur?.write([b & 0xff]);
  }
  async sendText(t: Uint8Array) {
    if (t.length) await this.cur?.write(Array.from(t));
  }
  receiveByte(): number {
    return this.cur?.receive() ?? 0;
  }
  hasData(): boolean {
    return (this.cur?.rx.length ?? 0) > 0;
  }
  async cts(): Promise<boolean> {
    const c = this.cur;
    return c?.port ? (await c.signals()).clearToSend : false;
  }
  async dsr(): Promise<boolean> {
    const c = this.cur;
    return c?.port ? (await c.signals()).dataSetReady : false;
  }
  async setRts(b: boolean) {
    await this.cur?.setSignal(b, null);
  }
  async setDtr(b: boolean) {
    await this.cur?.setSignal(null, b);
  }
}
