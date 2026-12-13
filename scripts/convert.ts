// Hromadný převod programů Petra (.exe) do formátu webové verze (.petr.json).
// Použití: npm run convert -- <složka s programy> [výstupní složka]
// Prochází složku i podsložky; originály nemění, výsledky zapisuje do výstupní složky se stejnou strukturou.
// Názvy složek i souborů ve výstupu jsou malými písmeny a bez diakritiky (Čáp.exe → cap.petr.json).
import { deflateSync } from 'node:zlib';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { importPetExe } from '../src/formats/petexe';
import type { RgbaImage } from '../src/formats/peter';

// ---------------------------------------------------------------- PNG (stejně jako canvas.toDataURL v prohlížeči)
const crcTab = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(b: Uint8Array): number {
  let c = -1;
  for (const x of b) c = crcTab[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function pngDataUrl(img: RgbaImage): string {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0);
  ihdr.writeUInt32BE(img.h, 4);
  ihdr[8] = 8; // 8 bitů
  ihdr[9] = 6; // RGBA
  const row = img.w * 4;
  const raw = Buffer.alloc((row + 1) * img.h);
  for (let y = 0; y < img.h; y++) raw.set(img.data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]);
  return 'data:image/png;base64,' + png.toString('base64');
}

// ---------------------------------------------------------------- převod
const [src, dst0] = process.argv.slice(2);
if (!src) {
  console.log('Použití: npm run convert -- <složka s programy> [výstupní složka]');
  process.exit(1);
}
const srcDir = path.resolve(src);
const dstDir = path.resolve(dst0 ?? srcDir.replace(/[\\/]+$/, '') + '-web');
if (dstDir === srcDir || dstDir.startsWith(srcDir + path.sep)) {
  console.log('Výstupní složka musí být mimo zdrojovou složku (originály se nemění).');
  process.exit(1);
}

/** Název ve výstupu: malá písmena, bez diakritiky (č → c), mezery a jiné znaky zachovány. */
const plain = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.exe$/i.test(name)) files.push(p);
  }
};
walk(srcDir);
console.log(`Složka: ${srcDir}\nVýstup: ${dstDir}\nNalezeno programů .exe: ${files.length}\n`);

let ok = 0, skip = 0;
for (const f of files) {
  const rel = path.relative(srcDir, f);
  try {
    const b = readFileSync(f);
    const r = importPetExe(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), path.basename(f), pngDataUrl);
    const out = path.join(dstDir, ...rel.replace(/\.exe$/i, '.petr.json').split(path.sep).map(plain));
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(r.prog, null, 1));
    ok++;
    console.log(`OK     ${rel}  →  ${path.relative(dstDir, out)}` + (r.warnings.length ? `  (upozornění: ${r.warnings.join('; ')})` : ''));
  } catch (e) {
    skip++;
    console.log(`CHYBA  ${rel}: ${(e as Error).message}`);
  }
}
console.log(`\nHotovo: převedeno ${ok}, přeskočeno ${skip}.`);
