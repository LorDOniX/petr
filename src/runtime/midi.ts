// Hudba Petra (MID, RMI): rozbor souboru MIDI a jednoduchý syntezátor ve Web Audio (bez externích zvukových bank).

import { unlockOnGesture } from './audio';

export interface MidiEvent {
  t: number; // čas v sekundách
  type: number; // 0x80 … 0xE0 (stav bez kanálu)
  ch: number;
  a: number;
  b: number;
}

export interface MidiSong {
  events: MidiEvent[];
  duration: number;
}

function vlq(d: Uint8Array, p: { o: number }): number {
  let v = 0;
  for (let i = 0; i < 4 && p.o < d.length; i++) {
    const b = d[p.o++];
    v = (v << 7) | (b & 0x7f);
    if (!(b & 0x80)) break;
  }
  return v;
}

const str = (d: Uint8Array, o: number) => String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]);
const u32 = (d: Uint8Array, o: number) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const u16 = (d: Uint8Array, o: number) => (d[o] << 8) | d[o + 1];

/** Rozbor standardního souboru MIDI (formát 0/1, i zabalený v RIFF RMID). */
export function parseMidi(bytes: Uint8Array): MidiSong | null {
  let d = bytes;
  if (d.length > 20 && str(d, 0) === 'RIFF' && str(d, 8) === 'RMID') {
    let o = 12;
    let found: Uint8Array | null = null;
    while (o + 8 <= d.length) {
      const size = d[o + 4] | (d[o + 5] << 8) | (d[o + 6] << 16) | (d[o + 7] << 24);
      if (str(d, o) === 'data') {
        found = d.subarray(o + 8, o + 8 + size);
        break;
      }
      o += 8 + size + (size & 1);
    }
    if (!found) return null;
    d = found;
  }
  if (d.length < 14 || str(d, 0) !== 'MThd') return null;
  const hlen = u32(d, 4);
  const ntrk = u16(d, 10);
  const div = u16(d, 12);
  // události v tikách
  type Raw = { tick: number; ord: number; type: number; ch: number; a: number; b: number; tempo?: number };
  const raw: Raw[] = [];
  let o = 8 + hlen;
  let ord = 0;
  for (let t = 0; t < ntrk && o + 8 <= d.length; t++) {
    if (str(d, o) !== 'MTrk') break;
    const end = Math.min(d.length, o + 8 + u32(d, o + 4));
    const p = { o: o + 8 };
    let tick = 0;
    let status = 0;
    while (p.o < end) {
      tick += vlq(d, p);
      let s = d[p.o];
      if (s & 0x80) p.o++;
      else s = status;
      if (s === 0xff) {
        const mt = d[p.o++];
        const len = vlq(d, p);
        if (mt === 0x51 && len === 3) raw.push({ tick, ord: ord++, type: 0xff, ch: 0, a: 0, b: 0, tempo: (d[p.o] << 16) | (d[p.o + 1] << 8) | d[p.o + 2] });
        if (mt === 0x2f) {
          p.o += len;
          break;
        }
        p.o += len;
      } else if (s === 0xf0 || s === 0xf7) {
        p.o += vlq(d, p);
      } else if (s >= 0x80) {
        status = s;
        const type = s & 0xf0;
        const a = d[p.o++] ?? 0;
        const b = type === 0xc0 || type === 0xd0 ? 0 : (d[p.o++] ?? 0);
        raw.push({ tick, ord: ord++, type, ch: s & 15, a, b });
      } else p.o++;
    }
    o = end;
  }
  raw.sort((x, y) => x.tick - y.tick || x.ord - y.ord);
  const events: MidiEvent[] = [];
  let tempo = 500000;
  let lastTick = 0;
  let time = 0;
  const smpte = div & 0x8000;
  const secPerTick = () => (smpte ? 1 / (((256 - (div >> 8)) & 0xff) * (div & 0xff)) : tempo / 1e6 / (div || 96));
  for (const r of raw) {
    time += (r.tick - lastTick) * secPerTick();
    lastTick = r.tick;
    if (r.type === 0xff) tempo = r.tempo || 500000;
    else events.push({ t: time, type: r.type, ch: r.ch, a: r.a, b: r.b });
  }
  return { events, duration: time };
}

// ------------------------------------------------------------ syntezátor

interface Voice {
  ch: number;
  note: number;
  oscs: (OscillatorNode | AudioBufferSourceNode)[];
  env: GainNode;
  release: number;
  sustained: boolean;
  held: boolean;
}

interface ChanState {
  program: number;
  volume: number;
  expr: number;
  pan: number;
  bend: number; // v půltónech
  bendRange: number;
  sustain: boolean;
  rpn: number;
}

const newChan = (): ChanState => ({ program: 0, volume: 100 / 127, expr: 1, pan: 0, bend: 0, bendRange: 2, sustain: false, rpn: -1 });

/** Zvukový „nástroj“ podle skupiny programu General MIDI. */
function patch(program: number): { wave: OscillatorType; a: number; d: number; s: number; r: number; cut: number; gain: number; detune: number } {
  const fam = program >> 3;
  const P = (wave: OscillatorType, a: number, d: number, s: number, r: number, cut: number, gain: number, detune = 6) => ({ wave, a, d, s, r, cut, gain, detune });
  switch (fam) {
    case 0: return P('triangle', 0.005, 1.2, 0.15, 0.3, 5000, 0.5); // klavíry
    case 1: return P('sine', 0.002, 0.6, 0, 0.3, 8000, 0.5, 0); // zvonkohra, marimba
    case 2: return P('square', 0.01, 0.1, 0.8, 0.08, 3000, 0.22, 4); // varhany
    case 3: return P('sawtooth', 0.004, 0.9, 0.1, 0.2, 2500, 0.3); // kytary
    case 4: return P('triangle', 0.005, 0.5, 0.5, 0.1, 1200, 0.6, 0); // basy
    case 5: case 6: return P('sawtooth', 0.08, 0.3, 0.8, 0.35, 2500, 0.22); // smyčce, soubory
    case 7: return P('sawtooth', 0.03, 0.2, 0.75, 0.15, 3000, 0.25); // žestě
    case 8: return P('square', 0.03, 0.2, 0.7, 0.12, 2200, 0.2); // plátky
    case 9: return P('sine', 0.04, 0.2, 0.8, 0.15, 6000, 0.45, 0); // flétny
    case 10: return P('square', 0.01, 0.2, 0.7, 0.12, 4000, 0.2); // syntetické melodie
    case 11: return P('sawtooth', 0.25, 0.5, 0.8, 0.6, 1800, 0.2); // plochy
    case 12: return P('sawtooth', 0.1, 0.5, 0.6, 0.5, 2500, 0.2);
    case 13: return P('sawtooth', 0.003, 0.6, 0.1, 0.2, 3000, 0.3); // etnické drnkací
    case 14: return P('sine', 0.002, 0.4, 0, 0.2, 6000, 0.5, 0); // perkuse
    default: return P('triangle', 0.01, 0.3, 0.5, 0.2, 3000, 0.3);
  }
}

const LOOKAHEAD = 0.25;

/** Přehrávač hudby: jedna skladba, pozice, pauza, opakování. */
export class MusicPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private song: MidiSong | null = null;
  private loop = false;
  private idx = 0;
  /** Čas kontextu, který odpovídá začátku skladby. */
  private base = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private voices: Voice[] = [];
  private chans: ChanState[] = [];
  private pausePos = 0;
  playing = false;
  paused = false;
  /** Zavolá se, když skladba dohraje (bez opakování). */
  onEnd: (() => void) | null = null;

  private audio() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      unlockOnGesture(this.ctx);
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const n = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const c = n.getChannelData(0);
      for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1;
      this.noise = n;
    }
    return this.ctx;
  }

  get length(): number {
    return this.song ? this.song.duration : 24 * 60 * 60;
  }

  get position(): number {
    if (!this.playing || !this.song) return 0;
    if (this.paused || !this.ctx) return this.pausePos;
    return Math.max(0, Math.min(this.song.duration, this.ctx.currentTime - this.base));
  }

  play(song: MidiSong, loop: boolean) {
    this.stop();
    this.audio();
    this.song = song;
    this.loop = loop;
    this.playing = true;
    if (this.paused) {
      this.pausePos = 0;
      return;
    }
    this.startFrom(0);
  }

  stop() {
    this.halt();
    this.song = null;
    this.playing = false;
    this.paused = false;
    this.pausePos = 0;
  }

  /** Pauza: true = pozastavit, false = pokračovat. */
  setPause(p: boolean) {
    if (p === this.paused) return;
    if (p) {
      this.pausePos = this.position;
      this.halt();
      this.paused = true;
    } else {
      this.paused = false;
      if (this.playing) this.startFrom(this.pausePos);
    }
  }

  setPosition(sec: number) {
    if (!this.song) return;
    sec = Math.max(0, Math.min(this.song.duration, sec));
    if (this.paused) {
      this.pausePos = sec;
      return;
    }
    if (this.playing) this.startFrom(sec);
  }

  destroy() {
    this.stop();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  // -------------------------------------------------------------- vnitřek

  private halt() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const now = this.ctx?.currentTime ?? 0;
    for (const v of this.voices) this.kill(v, now, 0.02);
    this.voices = [];
  }

  private startFrom(pos: number) {
    const song = this.song!;
    const ctx = this.audio();
    this.halt();
    this.chans = Array.from({ length: 16 }, newChan);
    // stav kanálů (nástroje, hlasitost) až do zvolené pozice
    let i = 0;
    for (; i < song.events.length && song.events[i].t < pos; i++) {
      const e = song.events[i];
      if (e.type !== 0x90 && e.type !== 0x80) this.control(e, 0, false);
    }
    this.idx = i;
    this.base = ctx.currentTime + 0.05 - pos;
    this.timer = setInterval(() => this.pump(), 50);
    this.pump();
  }

  private pump() {
    const song = this.song;
    const ctx = this.ctx;
    if (!song || !ctx) return;
    const until = ctx.currentTime + LOOKAHEAD;
    while (this.idx < song.events.length && this.base + song.events[this.idx].t <= until) {
      const e = song.events[this.idx++];
      this.control(e, Math.max(ctx.currentTime, this.base + e.t), true);
    }
    // odklizení dohraných hlasů
    this.voices = this.voices.filter((v) => !(v.release && v.release < ctx.currentTime));
    if (this.idx >= song.events.length && ctx.currentTime >= this.base + song.duration) {
      if (this.loop) this.startFrom(0);
      else {
        this.halt();
        this.playing = false;
        this.song = null;
        this.onEnd?.();
      }
    }
  }

  private control(e: MidiEvent, at: number, sound: boolean) {
    const c = this.chans[e.ch];
    switch (e.type) {
      case 0x90:
        if (e.b > 0) {
          if (sound) this.noteOn(e.ch, e.a, e.b, at);
          break;
        }
      // eslint-disable-next-line no-fallthrough
      case 0x80:
        if (sound) this.noteOff(e.ch, e.a, at);
        break;
      case 0xb0:
        switch (e.a) {
          case 7: c.volume = e.b / 127; break;
          case 11: c.expr = e.b / 127; break;
          case 10: c.pan = (e.b - 64) / 64; break;
          case 64:
            c.sustain = e.b >= 64;
            if (!c.sustain && sound) for (const v of this.voices) if (v.ch === e.ch && v.sustained && !v.held) this.kill(v, at);
            break;
          case 101: c.rpn = (c.rpn & 0x7f) | (e.b << 7); break;
          case 100: c.rpn = (c.rpn & 0x3f80) | e.b; break;
          case 6: if (c.rpn === 0) c.bendRange = e.b; break;
          case 120: case 123: if (sound) for (const v of this.voices) if (v.ch === e.ch) this.kill(v, at); break;
          case 121: Object.assign(c, { volume: 100 / 127, expr: 1, pan: 0, bend: 0, sustain: false }); break;
        }
        break;
      case 0xc0:
        c.program = e.a;
        break;
      case 0xe0:
        c.bend = (((e.b << 7) | e.a) - 8192) / 8192 * c.bendRange;
        if (sound)
          for (const v of this.voices)
            if (v.ch === e.ch) for (const o of v.oscs) if (o instanceof OscillatorNode) o.detune.setValueAtTime(c.bend * 100 + ((o as any)._det ?? 0), at);
        break;
    }
  }

  private noteOn(ch: number, note: number, vel: number, at: number) {
    const ctx = this.ctx!;
    const c = this.chans[ch];
    // stejná nota na stejném kanálu se nejdřív ukončí
    for (const v of this.voices) if (v.ch === ch && v.note === note && !v.release) this.kill(v, at);
    const level = (vel / 127) ** 1.5 * c.volume * c.expr;
    const pan = ctx.createStereoPanner();
    pan.pan.value = c.pan;
    pan.connect(this.master!);
    const env = ctx.createGain();
    if (ch === 9) {
      this.drum(note, level, at, env, pan);
      return;
    }
    const p = patch(c.program);
    const freq = 440 * 2 ** ((note - 69) / 12);
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = Math.min(18000, p.cut + freq * 2);
    filt.connect(env);
    env.connect(pan);
    const oscs: OscillatorNode[] = [];
    for (const det of p.detune ? [-p.detune, p.detune] : [0]) {
      const o = ctx.createOscillator();
      o.type = p.wave;
      o.frequency.value = freq;
      (o as any)._det = det;
      o.detune.value = c.bend * 100 + det;
      o.connect(filt);
      o.start(at);
      oscs.push(o);
    }
    const g = level * p.gain * (p.detune ? 0.7 : 1);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(g, at + p.a);
    env.gain.setTargetAtTime(g * p.s, at + p.a, p.d / 3);
    const v: Voice = { ch, note, oscs, env, release: 0, sustained: false, held: true };
    (v as any).r = p.r;
    if (p.s === 0) {
      v.release = at + p.a + p.d * 2;
      oscs.forEach((o) => o.stop(v.release + 0.05));
    }
    this.voices.push(v);
  }

  private noteOff(ch: number, note: number, at: number) {
    const c = this.chans[ch];
    for (const v of this.voices)
      if (v.ch === ch && v.note === note && v.held) {
        v.held = false;
        if (c.sustain) v.sustained = true;
        else this.kill(v, at);
      }
  }

  private kill(v: Voice, at: number, r?: number) {
    if (v.release && v.release <= at) return;
    const rel = r ?? (v as any).r ?? 0.1;
    v.env.gain.cancelScheduledValues(at);
    v.env.gain.setTargetAtTime(0, at, rel / 3);
    v.release = at + rel;
    for (const o of v.oscs)
      try {
        o.stop(at + rel + 0.05);
      } catch {
        /* už zastaven */
      }
  }

  /** Bicí (kanál 10) – syntéza podle čísla noty. */
  private drum(note: number, level: number, at: number, env: GainNode, out: AudioNode) {
    const ctx = this.ctx!;
    env.connect(out);
    const oscs: (OscillatorNode | AudioBufferSourceNode)[] = [];
    const noise = (type: BiquadFilterType, f: number, len: number, g: number) => {
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const fl = ctx.createBiquadFilter();
      fl.type = type;
      fl.frequency.value = f;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(g * level, at);
      ng.gain.exponentialRampToValueAtTime(0.001, at + len);
      n.connect(fl);
      fl.connect(ng);
      ng.connect(env);
      n.start(at);
      n.stop(at + len + 0.05);
      oscs.push(n);
    };
    const tone = (f0: number, f1: number, len: number, g: number) => {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f0, at);
      o.frequency.exponentialRampToValueAtTime(f1, at + len);
      const og = ctx.createGain();
      og.gain.setValueAtTime(g * level, at);
      og.gain.exponentialRampToValueAtTime(0.001, at + len);
      o.connect(og);
      og.connect(env);
      o.start(at);
      o.stop(at + len + 0.05);
      oscs.push(o);
    };
    if (note === 35 || note === 36) tone(150, 40, 0.35, 1.4);
    else if (note === 38 || note === 40 || note === 37 || note === 39) {
      tone(220, 120, 0.12, 0.6);
      noise('highpass', 1500, 0.2, 0.7);
    } else if (note === 42 || note === 44) noise('highpass', 7000, 0.06, 0.45);
    else if (note === 46) noise('highpass', 7000, 0.35, 0.45);
    else if (note === 49 || note === 57 || note === 52 || note === 55) noise('highpass', 5000, 1.2, 0.5);
    else if (note === 51 || note === 59 || note === 53) noise('bandpass', 8000, 0.5, 0.4);
    else if (note >= 41 && note <= 50) tone(80 + (note - 41) * 25, 50 + (note - 41) * 15, 0.3, 0.9);
    else noise('bandpass', 2000 + (note % 12) * 300, 0.12, 0.5);
    env.gain.value = 1;
    this.voices.push({ ch: 9, note, oscs, env, release: at + 1.3, sustained: false, held: false });
  }
}
