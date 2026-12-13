// Čtení 3D objektů ve formátu DirectX .X (textový i binární tvar), podle BufXFile.cpp Petra.
// Soubor se převede na strom šablon s čísly a texty; význam šablon řeší d3d.ts (SetMesh/SetFrame).

export interface XNode {
  type: string; // jméno šablony velkými písmeny (MESH, FRAME, MATERIAL…)
  name: string;
  nums: number[];
  strs: string[];
  kids: XNode[];
}

type Tok =
  | { t: 'id'; v: string }
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'p'; v: string }; // { } ; , ( ) [ ] < >

function textTokens(s: string, from: number): Tok[] {
  const out: Tok[] = [];
  let i = from;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    if (c <= ' ') {
      i++;
      continue;
    }
    if (c === '#' || (c === '/' && s[i + 1] === '/')) {
      while (i < n && s[i] !== '\n' && s[i] !== '\r') i++;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < n && s[j] !== '"') j++;
      out.push({ t: 'str', v: s.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (c === '<') {
      // GUID se přeskočí
      const j = s.indexOf('>', i);
      i = j < 0 ? n : j + 1;
      continue;
    }
    if ((c >= '0' && c <= '9') || c === '-' || c === '+' || (c === '.' && s[i + 1] >= '0' && s[i + 1] <= '9')) {
      const m = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(s.slice(i, i + 40));
      if (m) {
        out.push({ t: 'num', v: parseFloat(m[0]) });
        i += m[0].length;
        continue;
      }
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w\-.]/.test(s[j])) j++;
      out.push({ t: 'id', v: s.slice(i, j) });
      i = j;
      continue;
    }
    out.push({ t: 'p', v: c });
    i++;
  }
  return out;
}

function binTokens(b: Uint8Array, from: number, float64: boolean): Tok[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Tok[] = [];
  let i = from;
  const n = b.length;
  const str = (o: number, len: number) => {
    let r = '';
    for (let k = 0; k < len && o + k < n; k++) r += String.fromCharCode(b[o + k]);
    return r;
  };
  const P: Record<number, string> = { 10: '{', 11: '}', 12: '(', 13: ')', 14: '[', 15: ']', 16: '<', 17: '>', 18: '.', 19: ',', 20: ';' };
  while (i + 2 <= n) {
    const tok = dv.getUint16(i, true);
    i += 2;
    if (tok === 1) {
      const len = dv.getUint32(i, true);
      out.push({ t: 'id', v: str(i + 4, len) });
      i += 4 + len;
    } else if (tok === 2) {
      const len = dv.getUint32(i, true);
      out.push({ t: 'str', v: str(i + 4, len) });
      i += 4 + len + 2;
    } else if (tok === 3) {
      out.push({ t: 'num', v: dv.getUint32(i, true) });
      i += 4;
    } else if (tok === 5) i += 16;
    else if (tok === 6) {
      const cnt = dv.getUint32(i, true);
      i += 4;
      for (let k = 0; k < cnt && i + 4 <= n; k++, i += 4) out.push({ t: 'num', v: dv.getUint32(i, true) });
    } else if (tok === 7) {
      const cnt = dv.getUint32(i, true);
      i += 4;
      for (let k = 0; k < cnt && i + 4 <= n; k++) {
        if (float64) {
          out.push({ t: 'num', v: dv.getFloat64(i, true) });
          i += 8;
        } else {
          out.push({ t: 'num', v: dv.getFloat32(i, true) });
          i += 4;
        }
      }
    } else if (tok === 31) out.push({ t: 'id', v: 'template' });
    else if (P[tok]) out.push({ t: 'p', v: P[tok] });
    else if (tok >= 40 && tok <= 52) out.push({ t: 'id', v: '_type' });
    else break;
  }
  return out;
}

/** Načtení stromu šablon z dat souboru (null = není soubor X). */
export function parseX(data: Uint8Array): XNode[] | null {
  if (data.length < 16) return null;
  const head = String.fromCharCode(...data.subarray(0, 16));
  if (!/^xof /i.test(head)) return null;
  const fmt = head.slice(8, 12).toLowerCase();
  const f64 = head.slice(12, 16) === '0064';
  let toks: Tok[];
  if (fmt === 'txt ') toks = textTokens(new TextDecoder('windows-1250').decode(data), 16);
  else if (fmt === 'bin ') toks = binTokens(data, 16, f64);
  else return null; // komprimované soubory nejsou podporovány
  const named = new Map<string, XNode>();
  let p = 0;
  const clone = (x: XNode): XNode => ({ ...x, kids: x.kids.map(clone) });
  const body = (into: XNode) => {
    // obsah mezi { } : čísla, texty, vnořené šablony a odkazy { jméno }
    while (p < toks.length) {
      const t = toks[p];
      if (t.t === 'p' && t.v === '}') {
        p++;
        return;
      }
      if (t.t === 'num') {
        into.nums.push(t.v);
        p++;
        continue;
      }
      if (t.t === 'str') {
        into.strs.push(t.v);
        p++;
        continue;
      }
      if (t.t === 'p' && t.v === '{') {
        // odkaz na pojmenovaný objekt
        p++;
        let ref = '';
        while (p < toks.length && !(toks[p].t === 'p' && toks[p].v === '}')) {
          if (toks[p].t === 'id' && !ref) ref = String(toks[p].v);
          p++;
        }
        p++;
        const r = named.get(ref);
        if (r) into.kids.push(clone(r));
        continue;
      }
      if (t.t === 'id') {
        const x = template();
        if (x) into.kids.push(x);
        continue;
      }
      p++;
    }
  };
  const template = (): XNode | null => {
    const t = toks[p++] as { t: 'id'; v: string };
    let name = '';
    if (p < toks.length && toks[p].t === 'id') name = String(toks[p++].v);
    if (!(p < toks.length && toks[p].t === 'p' && toks[p].v === '{')) return null;
    p++;
    const x: XNode = { type: t.v.toUpperCase(), name, nums: [], strs: [], kids: [] };
    if (t.v === 'template') {
      // definice šablony se přeskočí
      let depth = 1;
      while (p < toks.length && depth > 0) {
        if (toks[p].t === 'p' && toks[p].v === '{') depth++;
        if (toks[p].t === 'p' && toks[p].v === '}') depth--;
        p++;
      }
      return null;
    }
    body(x);
    if (name) named.set(name, x);
    return x;
  };
  const root: XNode = { type: '', name: '', nums: [], strs: [], kids: [] };
  while (p < toks.length) {
    if (toks[p].t === 'id') {
      const x = template();
      if (x) root.kids.push(x);
    } else p++;
  }
  return root.kids;
}
