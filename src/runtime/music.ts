// Hodnota proměnné typu hudba a její načtení.
import { parseMidi, type MidiSong } from './midi';

export interface MusicVal {
  key: string;
  url?: string;
  bytes?: Uint8Array;
}

let counter = 0;
export const musicOf = (bytes: Uint8Array): MusicVal => ({ key: `mus#${++counter}`, bytes });

const cache = new Map<string, Promise<Uint8Array | null>>();

export async function musicBytes(v: MusicVal): Promise<Uint8Array | null> {
  if (v.bytes) return v.bytes;
  if (!v.url) return null;
  let p = cache.get(v.url);
  if (!p) {
    p = fetch(v.url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then((b) => new Uint8Array(b))
      .catch(() => null);
    cache.set(v.url, p);
  }
  return p;
}

const songs = new WeakMap<Uint8Array, MidiSong | null>();

export async function loadSong(v: MusicVal): Promise<MidiSong | null> {
  const b = await musicBytes(v);
  if (!b) return null;
  if (!songs.has(b)) songs.set(b, parseMidi(b));
  return songs.get(b)!;
}
