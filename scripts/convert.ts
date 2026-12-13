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
const converted: string[] = [];
for (const f of files) {
  const rel = path.relative(srcDir, f);
  try {
    const b = readFileSync(f);
    const r = importPetExe(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), path.basename(f), pngDataUrl);
    const out = path.join(dstDir, ...rel.replace(/\.exe$/i, '.petr.json').split(path.sep).map(plain));
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(r.prog, null, 1));
    converted.push(f);
    ok++;
    console.log(`OK     ${rel}  →  ${path.relative(dstDir, out)}` + (r.warnings.length ? `  (upozornění: ${r.warnings.join('; ')})` : ''));
  } catch (e) {
    skip++;
    console.log(`CHYBA  ${rel}: ${(e as Error).message}`);
  }
}
// ---------------------------------------------------------------- české názvy (ALIASES.INI → aliases.ini)
// Petr ukazuje programy a složky pod názvy ze souboru ALIASES.INI ve složce ([LANGID 5] = čeština).
// Výstup dostane v každé složce aliases.ini se stejnými názvy, ale klíči podle převedených jmen.
const cp1250 = new TextDecoder('windows-1250');
const aliasCache = new Map<string, Map<string, Map<string, string>>>();
/** Sekce LANGID n → (klíč velkými písmeny → název) ze souboru ALIASES.INI ve složce. */
function aliasesOf(dir: string): Map<string, Map<string, string>> {
  let a = aliasCache.get(dir);
  if (a) return a;
  a = new Map();
  aliasCache.set(dir, a);
  const file = readdirSync(dir).find((x) => x.toUpperCase() === 'ALIASES.INI');
  if (!file) return a;
  let sec: Map<string, string> | null = null;
  for (const raw of cp1250.decode(readFileSync(path.join(dir, file))).split(/\r?\n/)) {
    const line = raw.trim();
    const m = /^\[LANGID\s*(\d+)\]$/i.exec(line);
    if (m) {
      a.set(m[1], (sec = a.get(m[1]) ?? new Map()));
      continue;
    }
    const eq = line.indexOf('=');
    if (sec && eq > 0 && !line.startsWith(';')) sec.set(line.slice(0, eq).trim().toUpperCase(), line.slice(eq + 1).trim());
  }
  return a;
}
const outAliases = new Map<string, Map<string, Map<string, string>>>(); // výstupní složka → jazyk → klíč → název
function addAlias(srcDir: string, srcName: string, outDir: string, outName: string) {
  let o = outAliases.get(outDir);
  if (!o) outAliases.set(outDir, (o = new Map()));
  const set = (lang: string, v: string) => {
    let l = o!.get(lang);
    if (!l) o!.set(lang, (l = new Map()));
    l.set(outName, v);
  };
  for (const [lang, sec] of aliasesOf(srcDir)) {
    const v = sec.get(srcName.toUpperCase());
    if (v) set(lang, v);
  }
  // bez přezdívky ukazuje Petr jméno souboru – zachová se původní podoba (velká písmena, diakritika)
  if (!o.get('5')?.has(outName)) set('5', srcName.replace(/\.exe$/i, ''));
}
for (const f of converted) {
  // program i všechny složky na cestě k němu
  const parts = path.relative(srcDir, f).split(path.sep);
  let sDir = srcDir, oDir = dstDir;
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1;
    const outName = last ? plain(parts[i].replace(/\.exe$/i, '.petr.json')) : plain(parts[i]);
    addAlias(sDir, parts[i], oDir, outName);
    sDir = path.join(sDir, parts[i]);
    oDir = path.join(oDir, outName);
  }
}
let aliasFiles = 0;
for (const [dir, langs] of outAliases) {
  const order = [...langs.keys()].sort((a, b) => (a === '5' ? -1 : b === '5' ? 1 : Number(a) - Number(b)));
  const text = order
    .map((l) => `[LANGID ${l}]\r\n` + [...langs.get(l)!].sort().map(([k, v]) => `${k}=${v}\r\n`).join(''))
    .join('\r\n');
  writeFileSync(path.join(dir, 'aliases.ini'), '\ufeff' + text);
  aliasFiles++;
}

console.log(`\nHotovo: převedeno ${ok}, přeskočeno ${skip}` + (aliasFiles ? `, české názvy programů a složek v ${aliasFiles} souborech aliases.ini.` : '.'));
