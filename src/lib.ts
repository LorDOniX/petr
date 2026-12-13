// Přístup ke knihovně Petra (složka assets servírovaná jako /lib/).
import { decodeMap, decodeSpr, type MapData, type RgbaImage, type SpriteData } from './formats/peter';

export interface LibNode {
  n: string;
  p: string;
  d?: 1;
  i?: string;
  c?: LibNode[];
}

export type LibIndex = Record<string, LibNode[]>;

let indexP: Promise<LibIndex> | null = null;
export function libIndex(): Promise<LibIndex> {
  indexP ??= fetch('lib-index.json')
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  return indexP;
}

export function libUrl(path: string): string {
  return 'lib/' + path.split('/').map(encodeURIComponent).join('/');
}

const cp1250 = new TextDecoder('windows-1250');

export async function libText(path: string): Promise<string> {
  const r = await fetch(libUrl(path));
  if (!r.ok) throw new Error('Soubor ' + path + ' nenalezen');
  return cp1250.decode(await r.arrayBuffer());
}

export async function libBuffer(path: string): Promise<ArrayBuffer> {
  const r = await fetch(libUrl(path));
  if (!r.ok) throw new Error('Soubor ' + path + ' nenalezen');
  return r.arrayBuffer();
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Nelze načíst ' + src));
    img.src = src;
  });
}

/** Ikona (ICO) z knihovny jako data URL PNG 32×32. */
export async function libIconPng(path: string): Promise<string> {
  const img = await loadImage(libUrl(path));
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  c.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0, 32, 32);
  return c.toDataURL();
}

export function rgbaToCanvas(img: RgbaImage): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.w;
  c.height = img.h;
  c.getContext('2d', { willReadFrequently: true })!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
  return c;
}

const sprCache = new Map<string, Promise<SpriteData>>();
export function libSprite(path: string): Promise<SpriteData> {
  let p = sprCache.get(path);
  if (!p) {
    p = libBuffer(path).then(decodeSpr);
    sprCache.set(path, p);
  }
  return p;
}

export async function libMap(path: string): Promise<MapData> {
  return decodeMap(await libBuffer(path));
}
