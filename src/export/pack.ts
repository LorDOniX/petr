// Příprava programu pro samostatnou webovou hru: vše z knihovny se vloží přímo do programu.
import { CLS, ID, atlasDataUrl } from '../elements';
import { libBuffer, libIconPng, libSprite, libUrl, loadImage, rgbaToCanvas } from '../lib';
import type { FncValue, PNode, Program } from '../model';

function b64(buf: ArrayBuffer): string {
  const u8 = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

async function imgPng(src: string): Promise<string> {
  const img = await loadImage(src);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  c.getContext('2d')!.drawImage(img, 0, 0);
  return c.toDataURL();
}

/** Kopie programu, ve které žádná definice neodkazuje do knihovny (assets). Vrací i seznam problémů. */
export async function packProgram(prog: Program): Promise<{ prog: Program; problems: string[] }> {
  const p: Program = JSON.parse(JSON.stringify(prog));
  const problems: string[] = [];
  const defs: PNode[] = [];
  const rec = (l: PNode[]) =>
    l.forEach((n) => {
      if (!n.ref) defs.push(n);
      if (n.fn === CLS.FNC && !n.ref && n.value) {
        rec((n.value as FncValue).locals);
        rec((n.value as FncValue).body);
      }
      rec(n.children);
    });
  rec(p.global);
  for (const d of defs) {
    try {
      if (d.role === 'empty' && !d.value?.png) d.value = { png: await atlasDataUrl(ID('NONE')) };
      if (!d.src) continue;
      if (d.fn === CLS.ICON && !d.value?.png) d.value = { png: await libIconPng(d.src) };
      else if (d.fn === CLS.PIC && !d.value?.png) d.value = { png: await imgPng(libUrl(d.src)) };
      else if (d.fn === CLS.SPRITE && !d.value?.frames) {
        const s = await libSprite(d.src);
        d.value = { faze: s.faze, klid: s.klid, smer: s.smer, w: s.w, h: s.h, delay: s.delay, kroku: s.kroku, level: s.level, frames: s.frames.map((f) => rgbaToCanvas(f).toDataURL()) };
      } else if (d.fn === CLS.SND && !d.value?.wav) d.value = { wav: 'data:audio/wav;base64,' + b64(await libBuffer(d.src)) };
      else if (d.fn === CLS.MUS && !d.value?.mid) d.value = { mid: 'data:audio/midi;base64,' + b64(await libBuffer(d.src)) };
      else continue;
      delete d.src;
    } catch (e) {
      problems.push(`${d.name ?? d.src}: ${(e as Error).message}`);
    }
  }
  return { prog: p, problems };
}

/** Samostatný HTML soubor s hrou (přehrávač + program). */
export async function exportHtml(prog: Program): Promise<{ html: string; problems: string[] }> {
  const r = await fetch('petr-player.js');
  if (!r.ok) throw new Error('Chybí přehrávač petr-player.js (spusťte „npm run build:player“).');
  const player = await r.text();
  const { prog: packed, problems } = await packProgram(prog);
  const json = JSON.stringify(packed).replace(/</g, '\\u003c');
  const title = (prog.name || 'Petr').replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'));
  const html = `<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title}</title>
<style>html,body{margin:0;height:100%;background:#3a6ea5;font:13px Tahoma,Verdana,sans-serif}</style>
</head>
<body>
<script type="application/json" id="petr-program">${json}</script>
<script>${player.replace(/<\/script/gi, '<\\/script')}</script>
</body>
</html>
`;
  return { html, problems };
}
