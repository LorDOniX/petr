// Zvuk Petra: data zvuku (PCM), konverze podle CSound (BufSnd.cpp) a přehrávání kanálů podle ExecSnd.cpp.

/** Zvuk jako vzorky: kmitočet, počet bitů a kanály s hodnotami -1 až 1. */
export interface Pcm {
  rate: number;
  bits: number;
  ch: Float32Array[];
}

/** Hodnota proměnné typu zvuk. Shodné zvuky mají stejný klíč. */
export interface SoundVal {
  key: string;
  url?: string;
  pcm?: Pcm;
}

let keyCounter = 0;
export const newSoundKey = () => `snd#${++keyCounter}`;
export const soundOf = (pcm: Pcm): SoundVal => ({ key: newSoundKey(), pcm });
export const EMPTY_SOUND: SoundVal = { key: 'snd-empty', pcm: { rate: 22050, bits: 16, ch: [new Float32Array(0)] } };

export const pcmLen = (p: Pcm) => p.ch[0]?.length ?? 0;

// ------------------------------------------------------------ WAV

function str4(d: DataView, o: number) {
  return String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
}

/** Rozbor WAV s daty PCM (8/16/24/32 bitů). Jiné formáty vrátí null. */
export function parseWav(buf: ArrayBuffer): Pcm | null {
  const d = new DataView(buf);
  if (buf.byteLength < 12 || str4(d, 0) !== 'RIFF' || str4(d, 8) !== 'WAVE') return null;
  let o = 12;
  let fmt: { tag: number; ch: number; rate: number; bits: number; align: number; body: number; size: number } | null = null;
  while (o + 8 <= buf.byteLength) {
    const id = str4(d, o);
    const size = d.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ') {
      fmt = {
        tag: d.getUint16(body, true),
        ch: d.getUint16(body + 2, true),
        rate: d.getUint32(body + 4, true),
        align: d.getUint16(body + 12, true),
        bits: d.getUint16(body + 14, true),
        body,
        size,
      };
      if (fmt.tag === 0xfffe && size >= 40) fmt.tag = d.getUint16(body + 24, true);
    } else if (id === 'data' && fmt) {
      const end = Math.min(body + size, buf.byteLength);
      if (fmt.tag === 2) return decodeMsAdpcm(d, fmt, body, end);
      if (fmt.tag === 0x11) return decodeImaAdpcm(d, fmt, body, end);
      if (fmt.tag !== 1 && fmt.tag !== 3) return null;
      const nch = Math.max(1, Math.min(2, fmt.ch));
      const bps = fmt.bits >> 3;
      const frame = bps * fmt.ch;
      const len = Math.floor(Math.min(size, buf.byteLength - body) / frame);
      const ch = Array.from({ length: nch }, () => new Float32Array(len));
      for (let i = 0; i < len; i++)
        for (let c = 0; c < nch; c++) {
          const p = body + i * frame + c * bps;
          let v: number;
          if (fmt.tag === 3) v = bps === 8 ? d.getFloat64(p, true) : d.getFloat32(p, true);
          else if (bps === 1) v = (d.getUint8(p) - 128) / 128;
          else if (bps === 2) v = d.getInt16(p, true) / 32768;
          else if (bps === 3) v = ((d.getUint8(p) | (d.getUint8(p + 1) << 8) | (d.getInt8(p + 2) << 16)) / 8388608);
          else v = d.getInt32(p, true) / 2147483648;
          ch[c][i] = v;
        }
      return { rate: fmt.rate, bits: fmt.bits === 8 ? 8 : 16, ch };
    }
    o = body + size + (size & 1);
  }
  return null;
}

type Fmt = { ch: number; rate: number; align: number; body: number; size: number };
const clamp16 = (v: number) => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);

/** Dekomprese Microsoft ADPCM (formát 2), jak ji v Petrovi dělá Windows (DeComp). */
function decodeMsAdpcm(d: DataView, f: Fmt, start: number, end: number): Pcm | null {
  const nch = f.ch === 2 ? 2 : 1;
  if (f.size < 22 || f.align < 7 * nch) return null;
  const spb = d.getUint16(f.body + 18, true);
  const ncoef = d.getUint16(f.body + 20, true);
  const c1: number[] = [];
  const c2: number[] = [];
  for (let i = 0; i < ncoef; i++) {
    c1.push(d.getInt16(f.body + 22 + i * 4, true));
    c2.push(d.getInt16(f.body + 24 + i * 4, true));
  }
  const ADAPT = [230, 230, 230, 230, 307, 409, 512, 614, 768, 614, 512, 409, 307, 230, 230, 230];
  const out: number[][] = Array.from({ length: nch }, () => []);
  for (let b = start; b + 7 * nch <= end; b += f.align) {
    const be = Math.min(end, b + f.align);
    let o = b;
    const pred: number[] = [], delta: number[] = [], s1: number[] = [], s2: number[] = [];
    for (let c = 0; c < nch; c++) pred.push(Math.min(ncoef - 1, d.getUint8(o++)));
    for (let c = 0; c < nch; c++, o += 2) delta.push(d.getInt16(o, true));
    for (let c = 0; c < nch; c++, o += 2) s1.push(d.getInt16(o, true));
    for (let c = 0; c < nch; c++, o += 2) s2.push(d.getInt16(o, true));
    for (let c = 0; c < nch; c++) out[c].push(s2[c], s1[c]);
    let left = Math.max(0, spb - 2) * nch;
    const nib = (c: number, n: number) => {
      const sn = n & 8 ? n - 16 : n;
      const p = clamp16(Math.trunc((s1[c] * c1[pred[c]] + s2[c] * c2[pred[c]]) / 256) + sn * delta[c]);
      s2[c] = s1[c];
      s1[c] = p;
      delta[c] = Math.max(16, (ADAPT[n] * delta[c]) >> 8);
      out[c].push(p);
    };
    for (; o < be && left > 0; o++) {
      const v = d.getUint8(o);
      nib(0, v >> 4);
      nib(nch - 1, v & 15);
      left -= 2;
    }
  }
  return { rate: f.rate, bits: 16, ch: out.map((a) => Float32Array.from(a, (x) => x / 32768)) };
}

const IMA_INDEX = [-1, -1, -1, -1, 2, 4, 6, 8];
const IMA_STEP = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
  157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552,
  1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
  12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

/** Dekomprese IMA ADPCM (formát 0x11). */
function decodeImaAdpcm(d: DataView, f: Fmt, start: number, end: number): Pcm | null {
  const nch = f.ch === 2 ? 2 : 1;
  if (f.align < 4 * nch) return null;
  const out: number[][] = Array.from({ length: nch }, () => []);
  for (let b = start; b + 4 * nch <= end; b += f.align) {
    const be = Math.min(end, b + f.align);
    const pred: number[] = [], idx: number[] = [];
    let o = b;
    for (let c = 0; c < nch; c++, o += 4) {
      pred.push(d.getInt16(o, true));
      idx.push(Math.min(88, d.getUint8(o + 2)));
      out[c].push(pred[c]);
    }
    const nib = (c: number, n: number) => {
      const st = IMA_STEP[idx[c]];
      let diff = st >> 3;
      if (n & 1) diff += st >> 2;
      if (n & 2) diff += st >> 1;
      if (n & 4) diff += st;
      pred[c] = clamp16(n & 8 ? pred[c] - diff : pred[c] + diff);
      idx[c] = Math.max(0, Math.min(88, idx[c] + IMA_INDEX[n & 7]));
      out[c].push(pred[c]);
    };
    while (o + 4 * nch <= be)
      for (let c = 0; c < nch; c++)
        for (let k = 0; k < 4; k++, o++) {
          const v = d.getUint8(o);
          nib(c, v & 15);
          nib(c, v >> 4);
        }
  }
  return { rate: f.rate, bits: 16, ch: out.map((a) => Float32Array.from(a, (x) => x / 32768)) };
}

/** Zvuk jako soubor WAV (PCM 8 nebo 16 bitů). */
export function encodeWav(p: Pcm): Uint8Array {
  const nch = p.ch.length;
  const bps = p.bits === 8 ? 1 : 2;
  const len = pcmLen(p);
  const size = len * nch * bps;
  const out = new Uint8Array(44 + size);
  const d = new DataView(out.buffer);
  const w4 = (o: number, s: string) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  w4(0, 'RIFF');
  d.setUint32(4, 36 + size, true);
  w4(8, 'WAVE');
  w4(12, 'fmt ');
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, nch, true);
  d.setUint32(24, p.rate, true);
  d.setUint32(28, p.rate * nch * bps, true);
  d.setUint16(32, nch * bps, true);
  d.setUint16(34, bps * 8, true);
  w4(36, 'data');
  d.setUint32(40, size, true);
  let o = 44;
  for (let i = 0; i < len; i++)
    for (let c = 0; c < nch; c++) {
      const v = Math.max(-1, Math.min(1, p.ch[c][i]));
      if (bps === 1) d.setUint8(o, Math.max(0, Math.min(255, Math.round(v * 128 + 128))));
      else d.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(v * 32768))), true);
      o += bps;
    }
  return out;
}

// ------------------------------------------------------------ načtení zvuku

let decodeCtx: AudioContext | null = null;
const pcmCache = new Map<string, Promise<Pcm | null>>();

/** Data zvuku z bajtů souboru (WAV, jinak dekódování prohlížečem, např. MP3). */
export async function pcmFromBytes(buf: ArrayBuffer): Promise<Pcm | null> {
  const p = parseWav(buf);
  if (p) return p;
  try {
    decodeCtx ??= new AudioContext();
    const ab = await decodeCtx.decodeAudioData(buf.slice(0));
    const ch = [];
    for (let c = 0; c < Math.min(2, ab.numberOfChannels); c++) ch.push(ab.getChannelData(c).slice());
    return { rate: ab.sampleRate, bits: 16, ch };
  } catch {
    return null;
  }
}

/** Data zvuku (z knihovny se načtou jednou a pamatují se). */
export async function loadPcm(v: SoundVal | null | undefined): Promise<Pcm | null> {
  if (!v) return null;
  if (v.pcm) return v.pcm;
  if (!v.url) return null;
  let pr = pcmCache.get(v.url);
  if (!pr) {
    pr = fetch(v.url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then(pcmFromBytes)
      .catch(() => null);
    pcmCache.set(v.url, pr);
  }
  const p = await pr;
  if (p) v.pcm = p;
  return p;
}

// ------------------------------------------------------------ konverze (jako CSound)

const q8 = (x: number) => Math.max(-128, Math.min(127, Math.round(x * 128))) / 128;
const q16 = (x: number) => Math.max(-32768, Math.min(32767, Math.round(x * 32768))) / 32768;

export function conv8Bit(p: Pcm): Pcm {
  return { rate: p.rate, bits: 8, ch: p.ch.map((c) => c.map(q8)) };
}
export function conv16Bit(p: Pcm): Pcm {
  return { rate: p.rate, bits: 16, ch: p.ch.map((c) => c.slice()) };
}
export function convStereo(p: Pcm): Pcm {
  return { rate: p.rate, bits: p.bits, ch: p.ch.length === 2 ? p.ch.map((c) => c.slice()) : [p.ch[0].slice(), p.ch[0].slice()] };
}
export function convMono(p: Pcm): Pcm {
  if (p.ch.length === 1) return { rate: p.rate, bits: p.bits, ch: [p.ch[0].slice()] };
  const q = p.bits === 8 ? q8 : q16;
  const [l, r] = p.ch;
  return { rate: p.rate, bits: p.bits, ch: [l.map((v, i) => q((v + r[i]) / 2))] };
}
/** Změna rychlosti (koeficient 1 = beze změny, záporný = pozpátku), lineární interpolace. */
export function convSpeed(p: Pcm, koef: number): Pcm {
  let ch = p.ch;
  if (koef < 0) {
    ch = ch.map((c) => c.slice().reverse());
    koef = -koef;
  }
  if (koef === 1) return { rate: p.rate, bits: p.bits, ch: ch.map((c) => c.slice()) };
  koef = Math.max(0.00001, Math.min(100000, koef));
  const old = ch[0].length;
  if (old <= 0) return { rate: p.rate, bits: p.bits, ch: ch.map((c) => c.slice()) };
  const n = Math.round(old / koef);
  const q = p.bits === 8 ? q8 : q16;
  return {
    rate: p.rate,
    bits: p.bits,
    ch: ch.map((src) => {
      const dst = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        const oi = k * koef;
        let i = Math.floor(oi);
        if (i >= old) i = old - 1;
        const j = Math.min(i + 1, old - 1);
        dst[k] = q(src[i] + (src[j] - src[i]) * (oi - i));
      }
      return dst;
    }),
  };
}
export function convRate(p: Pcm, rate: number): Pcm {
  rate = Math.max(10, Math.min(1000000, Math.round(rate)));
  if (p.rate === rate) return { rate, bits: p.bits, ch: p.ch.map((c) => c.slice()) };
  const r = convSpeed(p, p.rate / rate);
  r.rate = rate;
  return r;
}
/** Sloučení zvuků (druhý se připojí za první), formáty se sjednotí jako v Petrovi. */
export function addSounds(a: Pcm, b: Pcm): Pcm {
  if (b.bits === 16 && a.bits !== 16) a = conv16Bit(a);
  if (a.bits === 16 && b.bits !== 16) b = conv16Bit(b);
  if (b.ch.length === 2) a = convStereo(a);
  if (a.ch.length === 2) b = convStereo(b);
  if (a.rate !== b.rate) {
    let rate = Math.max(a.rate, b.rate);
    rate = rate <= 11025 + 25 ? 11025 : rate <= 22050 + 50 ? 22050 : 44100;
    a = convRate(a, rate);
    b = convRate(b, rate);
  }
  return {
    rate: a.rate,
    bits: a.bits,
    ch: a.ch.map((c, i) => {
      const d = new Float32Array(c.length + b.ch[i].length);
      d.set(c);
      d.set(b.ch[i], c.length);
      return d;
    }),
  };
}
/** Tónový generátor: sinus, 22050 Hz, 16 bitů, celý počet vln. */
export function tonGen(freq: number, len: number): Pcm {
  len = Math.max(0, Math.min(3600, len));
  freq = Math.max(1, Math.min(11025, Math.abs(freq)));
  let i = Math.max(1, Math.round(len * freq));
  i = Math.round((i / freq) * 22050);
  const d = new Float32Array(i);
  const koef = (2 * Math.PI * freq) / 22050;
  for (let k = 0; k < i; k++) d[k] = Math.round(32767 * Math.sin((i - k) * koef)) / 32768;
  return { rate: 22050, bits: 16, ch: [d] };
}

// ------------------------------------------------------------ přehrávání

/** Prohlížeč povolí zvuk až po akci uživatele: kontext se spustí při prvním kliknutí nebo klávese. */
export function unlockOnGesture(ctx: AudioContext, mayResume: () => boolean = () => true) {
  if (ctx.state !== 'suspended') return;
  const go = () => {
    window.removeEventListener('pointerdown', go, true);
    window.removeEventListener('keydown', go, true);
    if (ctx.state === 'suspended' && mayResume()) ctx.resume().catch(() => {});
  };
  window.addEventListener('pointerdown', go, true);
  window.addEventListener('keydown', go, true);
}

interface Chan {
  sound: SoundVal;
  id: number;
  pcm: Pcm;
  buf: AudioBuffer;
  src: AudioBufferSourceNode | null;
  gl: GainNode;
  gr: GainNode;
  out: AudioNode[];
  speed: number;
  loops: number; // zbývající přehrání, Infinity = trvale
  t0: number;
  off0: number;
}

const MIN_RATE = 3000;
const MAX_RATE = 384000;

/** Zvukové kanály programu (jako SoundChan v Petrovi). */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private chans: Chan[] = [];
  /** Rozlišovací kód (SoundID). */
  id = 0;
  paused = false;
  /** Naposledy zadaný zvuk (Sound2) – k němu se vztahuje pozice. */
  private last: SoundVal | null = null;
  private bufs = new WeakMap<Pcm, AudioBuffer>();

  private audio(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      unlockOnGesture(this.ctx, () => !this.paused);
    }
    return this.ctx;
  }

  private buffer(p: Pcm): AudioBuffer {
    let b = this.bufs.get(p);
    if (!b) {
      const q = p.rate < MIN_RATE || p.rate > MAX_RATE ? convRate(p, 22050) : p;
      b = this.audio().createBuffer(q.ch.length, Math.max(1, pcmLen(q)), q.rate);
      q.ch.forEach((c, i) => b!.copyToChannel(c as Float32Array<ArrayBuffer>, i));
      this.bufs.set(p, b);
    }
    return b;
  }

  private find(s: SoundVal | null) {
    return s ? this.chans.find((c) => c.sound.key === s.key && c.id === this.id) : undefined;
  }

  private dur(c: Chan) {
    return c.buf.duration;
  }

  /** Pozice kanálu v sekundách zvuku. */
  private posOf(c: Chan): number {
    if (!this.ctx || !c.src) return c.off0;
    let p = c.off0 + (this.ctx.currentTime - c.t0) * c.speed;
    const d = this.dur(c);
    if (c.loops === Infinity && d > 0) p %= d;
    return Math.max(0, Math.min(d, p));
  }

  private startAt(c: Chan, off: number) {
    const ctx = this.audio();
    if (c.src) {
      c.src.onended = null;
      try {
        c.src.stop();
      } catch {
        /* už skončil */
      }
      c.src.disconnect();
    }
    const src = ctx.createBufferSource();
    src.buffer = c.buf;
    src.loop = c.loops === Infinity;
    src.playbackRate.value = Math.max(0.0001, c.speed);
    src.connect(c.out[0]);
    src.onended = () => {
      if (c.src !== src) return;
      if (c.loops !== Infinity && --c.loops > 0) this.startAt(c, 0);
      else this.drop(c);
    };
    c.src = src;
    c.t0 = ctx.currentTime;
    c.off0 = off;
    src.start(0, Math.min(off, this.dur(c)));
  }

  private drop(c: Chan) {
    const i = this.chans.indexOf(c);
    if (i >= 0) this.chans.splice(i, 1);
    if (c.src) {
      c.src.onended = null;
      try {
        c.src.stop();
      } catch {
        /* už skončil */
      }
      c.src.disconnect();
      c.src = null;
    }
    c.out.forEach((n) => n.disconnect());
  }

  private setLevels(c: Chan, volume: number, balance: number) {
    balance = Math.max(-1, Math.min(1, balance));
    volume = Math.min(1, Math.abs(volume));
    const left = (balance > 0 ? 1 - balance : 1) * volume;
    const right = (balance < 0 ? 1 + balance : 1) * volume;
    c.gl.gain.value = left;
    c.gr.gain.value = right;
  }

  async play(sound: SoundVal, loop: number, stop: boolean, volume: number, balance: number, speed: number) {
    const pcm = await loadPcm(sound);
    if (!pcm || pcmLen(pcm) <= 0) return;
    const ctx = this.audio();
    this.pause(false);
    this.last = sound;
    const loops = loop < 1 || loop > 100000 ? Infinity : Math.round(loop);
    speed = Math.abs(speed);
    let c = this.find(sound);
    if (c) {
      const pos = stop ? 0 : this.posOf(c);
      this.setLevels(c, volume, balance);
      const restart = stop || c.speed !== speed || (c.loops === Infinity) !== (loops === Infinity);
      c.speed = speed;
      c.loops = loops;
      if (restart) this.startAt(c, pos);
      return;
    }
    // kanál: zdroj → rozšíření na stereo → rozdělení → hlasitost vlevo/vpravo → spojení → výstup
    const up = ctx.createGain();
    up.channelCount = 2;
    up.channelCountMode = 'explicit';
    up.channelInterpretation = 'speakers';
    const split = ctx.createChannelSplitter(2);
    const merge = ctx.createChannelMerger(2);
    const gl = ctx.createGain();
    const gr = ctx.createGain();
    up.connect(split);
    split.connect(gl, 0);
    split.connect(gr, 1);
    gl.connect(merge, 0, 0);
    gr.connect(merge, 0, 1);
    merge.connect(ctx.destination);
    c = { sound, id: this.id, pcm, buf: this.buffer(pcm), src: null, gl, gr, out: [up, split, gl, gr, merge], speed, loops, t0: 0, off0: 0 };
    this.setLevels(c, volume, balance);
    this.chans.push(c);
    this.startAt(c, 0);
  }

  stop(sound?: SoundVal | null) {
    if (!sound) {
      [...this.chans].forEach((c) => this.drop(c));
      return;
    }
    const c = this.find(sound);
    if (c) this.drop(c);
  }

  test(sound?: SoundVal | null): boolean {
    return sound ? !!this.find(sound) : this.chans.length > 0;
  }

  pause(p: boolean) {
    if (p === this.paused) return;
    this.paused = p;
    if (!this.ctx) return;
    if (p) this.ctx.suspend().catch(() => {});
    else this.ctx.resume().catch(() => {});
  }

  getPos(): number {
    const c = this.find(this.last);
    return c ? this.posOf(c) : 0;
  }

  setPos(pos: number) {
    if (this.paused) return;
    const c = this.find(this.last);
    if (!c) return;
    this.startAt(c, Math.max(0, Math.min(this.dur(c), pos)));
  }

  destroy() {
    this.stop();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
