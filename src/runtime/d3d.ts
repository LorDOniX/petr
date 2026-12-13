// 3D grafika Petra (prvky DIRECT3D_*): rámy, objekty, materiály, světla, textury.
// Převod BufD3D.cpp a obsluhy z ExecNum/ExecCom.cpp; vykreslování zajišťuje d3dgl.ts (WebGL2).
import { bgrFloat, m1, mmul, vxm, type M4, PI2, U45, U90, U135, U180, U225, U270 } from './d3dmath';
import { parseX, type XNode } from './d3dx';

export const MAXDW = 0xffffffff;
export const T_GROUP = 0, T_CAMERA = 1, T_OBJECT = 2, T_DECAL = 3, T_PICTURE = 4, T_LIGHT = 5, T_LENSFLARE = 7;
export const MS_OBJECT = 0, MS_PARENT = 1, MS_FRAME = 2;
export const STAGES = 8;
export const RENDNORM = 4, RENDTRANS = 10, RENDPIC = 14;
// D3DTOP / D3DTA / D3DTADDRESS / D3DCMP
export const TOP_DISABLE = 1, TOP_SELECTARG1 = 2, TOP_SELECTARG2 = 3, TOP_MODULATE = 4, TOP_BLENDTEXTUREALPHA = 13, TOP_BLENDTEXTUREALPHAPM = 15;
export const TA_DIFFUSE = 0, TA_CURRENT = 1, TA_TEXTURE = 2;
export const ADR_WRAP = 1, ADR_MIRROR = 2, ADR_CLAMP = 3;
export const CMP_LESSEQUAL = 4, CMP_ALWAYS = 8;
export const L_POINT = 1, L_SPOT = 2, L_DIRECTIONAL = 3;

/** Geometrie objektu (sdílená klony, dokud se objekt nezmění). */
export class Geo {
  users = 1;
  ver = 1;
  v: Float32Array;
  n: Float32Array;
  uv: (Float32Array | null)[] = new Array(STAGES).fill(null);
  col: Float32Array | null = null; // RGBA 0..1
  autoCol = MAXDW; // automatická barva vrcholů (MAXDW = barvy jsou skutečné nebo nejsou)
  f: Uint32Array;
  ter: { w: number; h: number; map: Float32Array } | null = null;
  gl: any = null; // data vykreslování (d3dgl.ts)
  constructor(public vn: number, v: ArrayLike<number>, public fn: number, f: ArrayLike<number>) {
    this.v = Float32Array.from(v as ArrayLike<number>).subarray(0, vn * 3);
    this.n = new Float32Array(vn * 3);
    this.f = Uint32Array.from(f as ArrayLike<number>).subarray(0, fn * 3);
  }
  clone(): Geo {
    const g = new Geo(this.vn, this.v, this.fn, this.f);
    g.n = this.n.slice();
    g.uv = this.uv.map((u) => (u ? u.slice() : null));
    g.col = this.col ? this.col.slice() : null;
    g.autoCol = this.autoCol;
    g.ter = this.ter ? { ...this.ter, map: this.ter.map.slice() } : null;
    return g;
  }
  touch() {
    this.ver++;
  }
}

export interface Mat {
  dif: number[];
  amb: number[];
  spec: number[];
  emi: number[];
  power: number;
}
const MAT0: Mat = { dif: [1, 1, 1, 1], amb: [1, 1, 1, 1], spec: [0, 0, 0, 1], emi: [0, 0, 0, 1], power: 0 };

export interface Tex {
  canvas: HTMLCanvasElement;
  refs: number;
  mipMaps: number;
  gl: any;
}

export interface Light {
  type: number;
  diffuse: number;
  range: number;
  intens: number;
  att1: number;
  att2: number;
  theta: number;
  phi: number;
  enable: boolean;
}

export interface AutoMap {
  method: number;
  type: number;
  ox: number;
  oy: number;
  oz: number;
  rz: number;
  rx: number;
  ry: number;
  ou: number;
  ov: number;
  su: number;
  sv: number;
  m: number[]; // poslední matice a vektor k pozorovateli
}

export interface Morph {
  max: number;
  stage: number;
  vert: Float32Array[];
  norm: Float32Array[];
  uv: (Float32Array | null)[][];
}

export class Frame {
  type = T_GROUP;
  parent = -1;
  child = -1;
  prev = -1;
  next = -1;
  visible = true;
  wire = true; // true = vyplňování ploch
  lighton = true;
  shades = true;
  mag = new Array(STAGES).fill(true);
  min = new Array(STAGES).fill(true);
  mip = new Array(STAGES).fill(true);
  culling = 1;
  lodPrev = -1;
  lodNext = -1;
  lodMax = 1e15;
  lodMin2 = 0;
  lodMax2 = 1e30;
  colorOp = [TOP_MODULATE, ...new Array(STAGES - 1).fill(TOP_DISABLE)];
  colorArg1 = new Array(STAGES).fill(TA_TEXTURE);
  colorArg2 = new Array(STAGES).fill(TA_CURRENT);
  alphaOp = [TOP_MODULATE, ...new Array(STAGES - 1).fill(TOP_DISABLE)];
  alphaArg1 = new Array(STAGES).fill(TA_TEXTURE);
  alphaArg2 = new Array(STAGES).fill(TA_CURRENT);
  addrU = new Array(STAGES).fill(ADR_WRAP);
  addrV = new Array(STAGES).fill(ADR_WRAP);
  bias = new Array(STAGES).fill(0);
  useText = [true, ...new Array(STAGES - 1).fill(false)];
  tfactor = 0xffffff;
  boundR0 = 0.001;
  light: Light | null = null;
  order = 0;
  sx = 1;
  sy = 1;
  sz = 1;
  rx = 0;
  ry = 0;
  rz = 0;
  ry2d = 0;
  rx2d = 0;
  rz2d = 0;
  tx = 0;
  ty = 0;
  tz = 0;
  aktOwn = true;
  own: M4 = m1();
  world: M4 = m1();
  autoMap: AutoMap | null = null;
  isTerrain = false;
  geo: Geo | null = null;
  matSource = MS_OBJECT;
  diffuse = 0xffffff;
  ambient = MAXDW;
  emissive = 0;
  specular = 0;
  power = 0;
  mat: Mat = MAT0;
  texture: (Tex | null)[] = new Array(STAGES).fill(null);
  srcBlend = 1;
  dstBlend = 0;
  srcDst = 1;
  isBlend = false;
  blendRend = false;
  alphaRef = 0;
  alphaRef2 = 0;
  rendGroup = RENDNORM;
  zwrite = true;
  ztest = CMP_LESSEQUAL;
  shadowRange = 0;
  shadowParent = false; // vektor dopadu stínu od rodiče
  morph: Morph | null = null;
  // přechodné údaje vykreslování
  parMat: Mat = MAT0;
  parDif = 0xffffff;
  parText: Tex | null = null;
  dist = 0;
  constructor(public index: number) {}
}

function copyFrame(src: Frame, dst: Frame) {
  for (const k of Object.keys(src) as (keyof Frame)[]) {
    const v = (src as any)[k];
    (dst as any)[k] = Array.isArray(v) ? v.slice() : v;
  }
  dst.own = src.own.slice() as M4;
  dst.world = src.world.slice() as M4;
}

/** Načtení obrázku textury z jména souboru (pro soubory X). */
export type PicLoader = (path: string) => Promise<HTMLCanvasElement | null>;

export class D3D {
  frames: (Frame | null)[] = [];
  private free: number[] = [];
  id = 1; // aktivní objekt (D3D_ID)
  terenID = -1;
  aktStage = 0;
  level = 4;
  upper = true;
  lower = true;
  smooth = 1;
  rightHand = false;
  projection = 0;
  front = 1;
  back = 100;
  backCol = 0; // MAXDW = nemazat, MAXDW-1 = neinicializovat
  backText: Tex | null = null;
  ambient = 0x404040;
  fogColor = MAXDW;
  fogType = 1;
  fogKorig = false;
  fogStart = 0;
  fogEnd = 20;
  fogDens = 0.1;
  wireGlobal = true;
  lightGlobal = true;
  shadesGlobal = true;
  magGlobal = true;
  minGlobal = true;
  mipGlobal = true;
  rendSort: boolean[] = new Array(16).fill(false).map((_, i) => i >= 8 && i <= 11);
  driverUser = 0;
  interfaceUser = 0;
  textures = new Set<Tex>();
  // okno 3D (zadáno programem, body)
  viewX0 = 0;
  viewY0 = 0;
  viewW0 = 0;
  viewH0 = 0;
  /** Skutečná šířka a výška okna 3D v bodech (D3DWidth/Height). */
  width = 0;
  height = 0;
  // čas
  elapsed = 0;
  avgTime = 0;
  lastTime = 0;
  viewMatrix: M4 = m1();

  constructor() {
    const scene = this.frameNew();
    void scene;
    const cam = this.F(this.frameNew());
    cam.type = T_CAMERA;
    cam.tz = -2;
    const l = this.F(this.frameNew());
    l.type = T_LIGHT;
    l.light = this.newLight();
    l.light.type = L_DIRECTIONAL;
    l.rx = U45;
    l.ry = U45;
    l.tx = -10;
    l.ty = 10;
    l.tz = -10;
  }

  // ------------------------------------------------------------ buffer rámů

  valid(i: number): boolean {
    return Number.isInteger(i) && i >= 0 && i < this.frames.length && !!this.frames[i];
  }
  F(i: number): Frame {
    return this.frames[i]!;
  }
  /** Aktivní objekt (IsValidID). */
  cur(): Frame | null {
    return this.valid(this.id) ? this.F(this.id) : null;
  }

  newLight(): Light {
    return { type: L_POINT, diffuse: 0xffffff, range: 100, intens: 1, att1: 0, att2: 0, theta: U45, phi: 0, enable: true };
  }

  frameNew(): number {
    if (!this.free.length) {
      const max = this.frames.length;
      const cnt = max || 64;
      for (let i = max + cnt - 1; i >= max; i--) this.free.push(i);
      this.frames.length = max + cnt;
      this.frames.fill(null, max);
    }
    const i = this.free.pop()!;
    const it = new Frame(i);
    this.frames[i] = it;
    if (i !== 0) {
      it.parent = 0;
      const sc = this.F(0);
      const c = sc.child;
      it.next = c;
      sc.child = i;
      if (c >= 0) this.F(c).prev = i;
    }
    return i;
  }

  /** Odpojení geometrie od klonů (D3DF_Modi). */
  modi(it: Frame) {
    const g = it.geo;
    if (g && g.users > 1) {
      g.users--;
      it.geo = g.clone();
    }
  }

  private copy1(index: number): number {
    if (index <= 1) return this.frameNew();
    const ni = this.frameNew();
    const o = this.F(index);
    const n = this.F(ni);
    const { parent, child, prev, next } = n;
    copyFrame(o, n);
    Object.assign(n, { index: ni, parent, child, prev, next });
    n.lodPrev = -1;
    n.lodNext = -1;
    n.lodMin2 = 0;
    n.autoMap = o.autoMap ? { ...o.autoMap, m: o.autoMap.m.slice() } : null;
    if (n.geo) n.geo.users++;
    if (o.light) n.light = { ...o.light };
    n.aktOwn = true;
    for (const t of n.texture) if (t) t.refs++;
    if (o.morph) n.morph = { ...o.morph, vert: o.morph.vert.map((a) => a.slice()), norm: o.morph.norm.map((a) => a.slice()), uv: o.morph.uv.map((l) => l.map((a) => (a ? a.slice() : null))) };
    if (n.type === T_PICTURE || n.type === T_LENSFLARE) this.modi(n);
    return ni;
  }

  /** Kopie objektu s potomky (D3DF_Copy). */
  copy(oldindex: number): number {
    if (oldindex <= 1 || !this.valid(oldindex)) return this.frameNew();
    const newindex = this.copy1(oldindex);
    const rec = (oi: number, np: number) => {
      // potomci v pořadí jako Petr (první potomek se připojuje jako první → výsledné pořadí se obrátí stejně)
      let c = this.F(oi).child;
      while (c >= 0) {
        const ni = this.copy1(c);
        this.link(np, ni);
        rec(c, ni);
        c = this.F(c).next;
      }
    };
    rec(oldindex, newindex);
    const o = this.F(oldindex);
    if (o.lodNext >= 0 && this.valid(o.lodNext)) {
      const lodmax2 = o.lodMax2;
      const ln = this.copy(o.lodNext);
      this.F(newindex).lodNext = ln;
      const l = this.F(ln);
      l.lodPrev = newindex;
      l.lodMin2 = lodmax2;
    }
    return newindex;
  }

  del(index: number) {
    if (!this.valid(index) || index === 0) return;
    const it = this.F(index);
    this.del(it.lodNext);
    if (it.lodPrev >= 0 && this.valid(it.lodPrev)) this.F(it.lodPrev).lodNext = -1;
    it.lodPrev = -1;
    for (let j = 0; j < STAGES; j++) {
      this.texDel(it.texture[j]);
      it.texture[j] = null;
    }
    it.light = null;
    if (it.geo) it.geo.users--;
    it.geo = null;
    while (it.child >= 0) {
      if (it.child === 1) this.link(0, 1);
      else this.del(it.child);
    }
    if (it.prev >= 0) this.F(it.prev).next = it.next;
    if (it.next >= 0) this.F(it.next).prev = it.prev;
    if (it.parent >= 0 && this.valid(it.parent)) {
      const p = this.F(it.parent);
      if (p.child === index) p.child = it.next;
    }
    if (this.terenID === index) this.terenID = -1;
    this.frames[index] = null;
    this.free.push(index);
  }

  link(parent: number, child: number) {
    if (!this.valid(parent) || !this.valid(child) || parent === child || child === 0 || this.F(child).parent === parent) return;
    // cyklické propojení?
    for (let p = parent; p >= 0; p = this.F(p).parent) if (p === child) return;
    const c = this.F(child);
    if (c.prev >= 0) this.F(c.prev).next = c.next;
    if (c.next >= 0) this.F(c.next).prev = c.prev;
    if (c.parent >= 0) {
      const op = this.F(c.parent);
      if (op.child === child) op.child = c.next;
    }
    const p = this.F(parent);
    const nx = p.child;
    p.child = child;
    c.parent = parent;
    c.next = nx;
    c.prev = -1;
    if (nx >= 0) this.F(nx).prev = child;
    if (c.lodPrev >= 0) this.link(parent, c.lodPrev);
    if (c.lodNext >= 0) this.link(parent, c.lodNext);
  }

  // ------------------------------------------------------------ textury

  texAdd(canvas: HTMLCanvasElement): Tex {
    for (const t of this.textures)
      if (t.canvas === canvas) {
        t.refs++;
        return t;
      }
    const t: Tex = { canvas, refs: 1, mipMaps: 0, gl: null };
    this.textures.add(t);
    return t;
  }
  texDel(t: Tex | null) {
    if (!t) return;
    if (--t.refs <= 0) {
      this.textures.delete(t);
      this.onTexFree?.(t);
    }
  }
  onTexFree: ((t: Tex) => void) | null = null;

  // ------------------------------------------------------------ vytváření objektů

  createMesh(vn: number, v: ArrayLike<number>, fn: number, f: ArrayLike<number>): number {
    const i = this.frameNew();
    if (vn < 3 || fn < 1) return i;
    const it = this.F(i);
    it.geo = new Geo(vn, v, fn, f);
    it.type = T_OBJECT;
    this.mapBound(it);
    return i;
  }
  mapBound(it: Frame) {
    const g = it.geo;
    if (!g) return;
    let r = 0;
    for (let i = 0; i < g.vn; i++) {
      const x = g.v[i * 3], y = g.v[i * 3 + 1], z = g.v[i * 3 + 2];
      r = Math.max(r, x * x + y * y + z * z);
    }
    it.boundR0 = Math.sqrt(r);
  }
  setNormal(it: Frame, n: ArrayLike<number>) {
    const g = it.geo!;
    for (let i = 0; i < g.vn; i++) {
      let x = n[i * 3], y = n[i * 3 + 1], z = n[i * 3 + 2];
      let l = Math.sqrt(x * x + y * y + z * z);
      if (l === 0) ((z = 1), (l = 1));
      g.n[i * 3] = x / l;
      g.n[i * 3 + 1] = y / l;
      g.n[i * 3 + 2] = z / l;
    }
    g.touch();
  }
  setTextUV(it: Frame, t: ArrayLike<number>, stage = 0) {
    const g = it.geo!;
    const a = new Float32Array(g.vn * 2);
    for (let i = 0; i < a.length; i++) a[i] = t[i] ?? 0;
    g.uv[stage] = a;
    g.touch();
  }
  setVertCol(it: Frame, c: ArrayLike<number>) {
    const g = it.geo!;
    const a = new Float32Array(g.vn * 4);
    for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, c[i] ?? 0));
    g.col = a;
    g.autoCol = MAXDW;
    g.touch();
  }
  /** Korekce pro pravoruký systém (D3DF_KorRightHand). */
  korRightHand() {
    const it = this.cur();
    if (!this.rightHand || !it?.geo) return;
    const g = it.geo;
    for (let i = 0; i < g.vn; i++) {
      g.v[i * 3 + 2] = -g.v[i * 3 + 2];
      g.n[i * 3 + 2] = -g.n[i * 3 + 2];
    }
    g.touch();
  }
  private simple(v: number[], f: number[], n: number[], t: number[], adr: number, vn = v.length / 3, fn = f.length / 3): number {
    const i = this.createMesh(vn, v, fn, f);
    const it = this.F(i);
    this.setNormal(it, n);
    this.setTextUV(it, t);
    this.id = i;
    it.addrU[0] = it.addrV[0] = adr;
    this.korRightHand();
    return i;
  }

  wall(): number {
    return this.simple(WALL_V, WALL_F, WALL_N, WALL_T, ADR_WRAP);
  }
  triangle(): number {
    return this.simple([-0.5, -0.5, 0, 0, 0.5, 0, 0.5, -0.5, 0], [0, 1, 2], [0, 0, -1, 0, 0, -1, 0, 0, -1], [0, 1, 0.5, 0, 1, 1], ADR_CLAMP);
  }
  static2D(pic: HTMLCanvasElement | null): number {
    const i = this.simple(S2D_V, S2D_F, S2D_N, S2D_T, ADR_CLAMP);
    const it = this.F(i);
    it.matSource = MS_FRAME;
    if (pic) it.texture[0] = this.texAdd(pic);
    it.alphaRef = 0.5;
    it.alphaRef2 = 0x80;
    return i;
  }
  cube(): number {
    let v = CUBE_V, n = CUBE_N, t = CUBE_T;
    let vn = 24, fn = 12;
    if (!this.upper) {
      v = v.slice(12);
      n = n.slice(12);
      t = t.slice(8);
      vn -= 4;
      fn -= 2;
    }
    if (!this.lower) {
      vn -= 4;
      fn -= 2;
    }
    return this.simple(v, CUBE_F, n, t, ADR_WRAP, vn, fn);
  }
  picture2D(pic: HTMLCanvasElement | null, type: number): number {
    // 2D objekt (DECAL), 2D obrázek (PICTURE), čočkový odlesk (LENSFLARE)
    const i = this.createMesh(4, WALL_V, 2, WALL_F);
    const it = this.F(i);
    this.setNormal(it, WALL_N);
    this.setTextUV(it, WALL_T);
    this.id = i;
    it.type = type;
    it.matSource = MS_FRAME;
    it.addrU[0] = it.addrV[0] = ADR_CLAMP;
    this.korRightHand();
    if (pic) it.texture[0] = this.texAdd(pic);
    if (type === T_DECAL) {
      it.alphaRef = 0.5;
      it.alphaRef2 = 0x80;
      return i;
    }
    if (this.width && this.height && pic) {
      it.sx = pic.width / this.width / this.smooth;
      it.sy = pic.height / this.height / this.smooth;
      it.aktOwn = true;
    }
    it.lighton = false;
    it.shades = false;
    it.rendGroup = RENDPIC;
    it.ztest = CMP_ALWAYS;
    it.zwrite = false;
    if (type === T_PICTURE) {
      it.mag[0] = it.min[0] = it.mip[0] = false;
      it.alphaRef = 0.5;
      it.alphaRef2 = 0x80;
      this.link(1, i);
    } else {
      it.isBlend = true;
      it.blendRend = true;
      it.srcBlend = 1;
      it.dstBlend = 1;
      it.srcDst = 11;
    }
    return i;
  }

  // generátor rotačních objektů (GenRot)
  genRot(genY: number[], genR: number[], sm: boolean): number {
    const genRows = genY.length;
    if (genRows <= 1) return (this.id = this.frameNew());
    const level = this.level;
    const level2 = level * 2;
    const alfa = Math.PI / level;
    const alfa2 = alfa / 2;
    interface GR {
      dy: number; dr: number; length: number; angle: number; norm1: number; norm2: number;
      vn: number; r0: boolean; smooth: boolean; close: boolean; prev: boolean; next: boolean; use2: boolean;
    }
    const gr: GR[] = [];
    let delka = 0, vN = 0, fN = 0;
    let firstrow = true;
    for (let i = 0; i < genRows; i++) {
      const lastrow = i === genRows - 1;
      const r00 = genR[i] === 0;
      let dy0 = 0, dr0 = 0;
      if (!lastrow) {
        dy0 = genY[i + 1] - genY[i];
        dr0 = genR[i + 1] - genR[i];
      }
      const d0 = Math.sqrt(dy0 * dy0 + dr0 * dr0);
      delka += d0;
      let a0 = 0;
      if (d0 !== 0) a0 = Math.atan2(dy0, dr0);
      else if (!firstrow) a0 = gr[i - 1].angle;
      let close = false;
      let da = U90;
      if (firstrow || lastrow) {
        if (Math.abs(genR[0] - genR[genRows - 1]) + Math.abs(genY[0] - genY[genRows - 1]) < 0.0001) close = true;
        else if (r00) da = Math.abs(2 * a0);
      } else da = Math.abs(a0 - gr[i - 1].angle);
      if (da > Math.PI) da = PI2 - da;
      let smooth0: boolean;
      if (level === 2) smooth0 = genRows === 3 && genR[0] === 0 && genR[2] === 0 ? true : da < 1.4;
      else if (level === 3) smooth0 = da < 1.1;
      else smooth0 = da < 0.8;
      if (close || sm) smooth0 = true;
      const prev0 = !r00 && !firstrow;
      if (prev0) fN += level2;
      const next0 = !r00 && !lastrow;
      if (next0) fN += level2;
      const use20 = prev0 && next0 && !smooth0;
      let vn00 = level2;
      if (!r00) vn00++;
      vN += use20 ? vn00 * 2 : vn00;
      let n2 = a0 + U90;
      let n1 = n2;
      const endN = (base: number) => {
        let q = base;
        if (close) {
          if (n2 > -U45 && n2 < U45) q = 0;
          else if (n2 >= U45 && n2 < U135) q = U90;
          else if (n2 <= -U45 || n2 >= U225) q = U270;
          else q = U180;
          if (sm) q = U180;
        }
        return q;
      };
      if (firstrow) {
        if (smooth0) {
          n1 = endN(U90);
          n2 = n1;
        }
      } else if (lastrow) {
        if (smooth0) {
          n1 = endN(-U90);
          n2 = n1;
        }
      } else n1 = gr[i - 1].angle + U90;
      if (n1 > Math.PI) n1 -= PI2;
      if (n1 < -Math.PI) n1 += PI2;
      if (n2 > Math.PI) n2 -= PI2;
      if (n2 < -Math.PI) n2 += PI2;
      if (smooth0) {
        n1 = (n1 + n2) / 2;
        n2 = n1;
      }
      gr.push({ dy: dy0, dr: dr0, length: d0, angle: a0, norm1: n1, norm2: n2, vn: vn00, r0: r00, smooth: smooth0, close, prev: prev0, next: next0, use2: use20 });
      firstrow = false;
    }
    if (delka === 0) return (this.id = this.frameNew());
    const v = new Float32Array(vN * 3), n = new Float32Array(vN * 3), t = new Float32Array(vN * 2);
    const f: number[] = [];
    let even = false, vp = 0, inx = 0, del = 0;
    const dk = 1 / delka;
    for (let i = 0; i < genRows; i++) {
      const item = gr[i];
      const r = genR[i], y = genY[i], vn = item.vn, use2 = item.use2;
      const nn1 = Math.fround(Math.sin(item.norm1));
      let nn2 = nn1;
      const rr1 = Math.cos(item.norm1);
      let rr2 = rr1;
      if (use2) {
        nn2 = Math.fround(Math.sin(item.norm2));
        rr2 = Math.cos(item.norm2);
      }
      let gama = even ? alfa2 : item.r0 ? alfa : 0;
      for (let j = 0; j < vn; j++) {
        const cg = Math.cos(gama), sg = Math.sin(gama);
        const k = vp + j;
        v[k * 3] = -r * sg;
        v[k * 3 + 1] = y;
        v[k * 3 + 2] = r * cg;
        n[k * 3] = -rr1 * sg;
        n[k * 3 + 1] = nn1;
        n[k * 3 + 2] = rr1 * cg;
        t[k * 2] = gama / PI2;
        t[k * 2 + 1] = del;
        if (use2) {
          const k2 = k + vn;
          v[k2 * 3] = v[k * 3];
          v[k2 * 3 + 1] = v[k * 3 + 1];
          v[k2 * 3 + 2] = v[k * 3 + 2];
          n[k2 * 3] = -rr2 * sg;
          n[k2 * 3 + 1] = nn2;
          n[k2 * 3 + 2] = rr2 * cg;
          t[k2 * 2] = t[k * 2];
          t[k2 * 2 + 1] = t[k * 2 + 1];
        }
        gama += alfa;
      }
      vp += use2 ? vn * 2 : vn;
      if (item.prev) {
        let inx2 = inx;
        for (let j = 0; j < level2; j++) {
          let k = inx2 - gr[i - 1].vn;
          if (even && !gr[i - 1].r0) k++;
          f.push(inx2, k, inx2 + 1);
          inx2++;
        }
      }
      if (item.next) {
        let inx2 = use2 ? inx + vn : inx;
        for (let j = 0; j < level2; j++) {
          let k = inx2 + vn;
          if (even && !gr[i + 1].r0) k++;
          f.push(inx2, inx2 + 1, k);
          inx2++;
        }
      }
      del += item.length * dk;
      inx += use2 ? vn * 2 : vn;
      even = !even;
    }
    const index = this.createMesh(vN, v, fN, f);
    const it = this.F(index);
    this.setNormal(it, n);
    this.setTextUV(it, t);
    this.id = index;
    it.addrU[0] = ADR_WRAP;
    it.addrV[0] = ADR_CLAMP;
    this.korRightHand();
    return index;
  }

  circle(): number {
    let rows = Math.trunc(this.level / 16) + 2;
    const gy: number[] = [], gr: number[] = [];
    let r = 0;
    const dr = 0.5 / (rows - 1);
    for (rows--; rows > 0; rows--) {
      gy.push(0);
      gr.push(r);
      r += dr;
    }
    gy.push(0);
    gr.push(0.5);
    this.genRot(gy, gr, false);
    const it = this.cur();
    if (it?.geo) {
      it.addrU[0] = it.addrV[0] = ADR_CLAMP;
      const g = it.geo;
      const uv = g.uv[0]!;
      for (let i = 0; i < g.vn; i++) {
        const z = g.v[i * 3 + 2];
        g.v[i * 3 + 1] = z;
        g.v[i * 3 + 2] = 0;
        uv[i * 2] = g.v[i * 3] + 0.5;
        uv[i * 2 + 1] = 0.5 - z;
        g.n[i * 3] = 0;
        g.n[i * 3 + 1] = 0;
        g.n[i * 3 + 2] = -1;
      }
      g.touch();
    }
    return this.id;
  }
  sphere(): number {
    let rows = this.level + 1;
    const gy = [0.5], gr = [0];
    let a = U90;
    const da = Math.PI / this.level;
    for (rows -= 2; rows > 0; rows--) {
      a -= da;
      gy.push(0.5 * Math.sin(a));
      gr.push(0.5 * Math.cos(a));
    }
    gy.push(-0.5);
    gr.push(0);
    return this.genRot(gy, gr, true);
  }
  hemisphere(): number {
    let rows = Math.trunc((this.level + 1) / 2) + 1;
    const gy = [0.5], gr = [0];
    let a = U90;
    rows--;
    const da = a / rows;
    for (; rows > 0; rows--) {
      a -= da;
      gy.push(0.5 * Math.sin(a));
      gr.push(0.5 * Math.cos(a));
    }
    if (this.lower) {
      gy.push(0);
      gr.push(0);
    }
    return this.genRot(gy, gr, false);
  }
  torus(d: number): number {
    const r = d / 2;
    if (r < 0.0001) return (this.id = this.frameNew());
    let rows = 2 * this.level + 1;
    const gy = [0], gr = [0.5 - r];
    let a = U180;
    const da = Math.PI / this.level;
    for (rows -= 2; rows > 0; rows--) {
      a -= da;
      gy.push(r * Math.sin(a));
      gr.push(0.5 + r * Math.cos(a));
    }
    gy.push(0);
    gr.push(0.5 - r);
    const old = this.level;
    let ii = Math.round(this.level / r / 10);
    if (ii > 2 * this.level) ii = 2 * this.level;
    this.level += ii;
    this.genRot(gy, gr, true);
    this.level = old;
    return this.id;
  }
  cylinder(): number {
    let rows = Math.trunc(this.level / 8) + 2;
    const extra = Math.trunc(this.level / 20);
    const gy: number[] = [], gr: number[] = [];
    const dd = 0.5 / (extra + 1);
    if (this.upper) for (let i = extra + 1, d = 0; i > 0; i--, d += dd) (gy.push(0.5), gr.push(d));
    let h = 0.5;
    const dh = 1 / (rows - 1);
    for (rows--; rows > 0; rows--, h -= dh) (gy.push(h), gr.push(0.5));
    gy.push(-0.5);
    gr.push(0.5);
    if (this.lower) {
      let d = 0.5;
      for (let i = extra; i > 0; i--) {
        d -= dd;
        gy.push(-0.5);
        gr.push(d);
      }
      gy.push(-0.5);
      gr.push(0);
    }
    return this.genRot(gy, gr, false);
  }
  cone(): number {
    let rows = Math.trunc(this.level / 8) + 2;
    const extra = Math.trunc(this.level / 20);
    const gy: number[] = [], gr: number[] = [];
    let r = 0, y = 0.5;
    const dr = 0.5 / (rows - 1), dy = 1 / (rows - 1);
    for (rows--; rows > 0; rows--, r += dr, y -= dy) (gy.push(y), gr.push(r));
    gy.push(-0.5);
    gr.push(0.5);
    if (this.lower) {
      r = 0.5;
      const dr2 = 0.5 / (extra + 1);
      for (let i = extra; i > 0; i--) {
        r -= dr2;
        gy.push(-0.5);
        gr.push(r);
      }
      gy.push(-0.5);
      gr.push(0);
    }
    return this.genRot(gy, gr, false);
  }
  cone2(d: number): number {
    let r = d / 2;
    if (r < 0.001) return this.cone();
    let rows = Math.trunc(this.level / 8) + 2;
    const extra1 = Math.trunc(Math.round(2 * r * this.level) / 20);
    const extra2 = Math.trunc(this.level / 20);
    const gy: number[] = [], gr: number[] = [];
    const dd = r / (extra1 + 1);
    if (this.upper) for (let i = extra1 + 1, q = 0; i > 0; i--, q += dd) (gy.push(0.5), gr.push(q));
    let y = 0.5;
    const dr = (0.5 - r) / (rows - 1), dy = 1 / (rows - 1);
    for (rows--; rows > 0; rows--, r += dr, y -= dy) (gy.push(y), gr.push(r));
    gy.push(-0.5);
    gr.push(0.5);
    if (this.lower) {
      r = 0.5;
      const dr2 = 0.5 / (extra2 + 1);
      for (let i = extra2; i > 0; i--) {
        r -= dr2;
        gy.push(-0.5);
        gr.push(r);
      }
      gy.push(-0.5);
      gr.push(0);
    }
    return this.genRot(gy, gr, false);
  }
  rotary(text: string): number {
    const gy: number[] = [], gr: number[] = [];
    for (let line of text.split(/\r\n|\n|\r/)) {
      line = line.trim();
      if (!line) continue;
      gy.push(parseNum(line));
      let pos = line.indexOf(' ');
      if (pos < 0) pos = line.indexOf(';');
      if (pos < 0) pos = line.indexOf('\t');
      let r = 0;
      if (pos >= 0) {
        const rest = line.slice(pos + 1).trim();
        if (rest) r = parseNum(rest);
      }
      gr.push(r);
      if (gy.length === 10000) break;
    }
    return this.genRot(gy, gr, false);
  }
  light(): number {
    this.id = this.frameNew();
    const it = this.F(this.id);
    it.type = T_LIGHT;
    it.light = this.newLight();
    return this.id;
  }
  empty(): number {
    return (this.id = this.frameNew());
  }

  // terén z výškové mapy (GenTerrain); map: šířka × výška hodnot 0..1 zdola nahoru
  genTerrain(w: number, h: number, src: Float32Array): number {
    const ww = w + 1;
    const tm = new Float32Array(ww * (h + 1));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) tm[(y + 1) * ww + x] = src[y * w + x];
      tm[(y + 1) * ww + w] = src[y * w];
    }
    for (let x = 0; x <= w; x++) tm[x] = tm[h * ww + x];
    const vn = w * h * 4;
    const v = new Float32Array(vn * 3);
    let k = 0, ti = 0;
    let z = -0.5;
    const dz = 1 / h, dx = 1 / w;
    for (let i = 0; i < h; i++) {
      let x = -0.5;
      const z2 = z + dz;
      for (let j = 0; j < w; j++) {
        v.set([x, tm[ti], z, x, tm[ti + ww], z2], k);
        x += dx;
        v.set([x, tm[ti + ww + 1], z2, x, tm[ti + 1], z], k + 6);
        k += 12;
        ti++;
      }
      ti++;
      z = z2;
    }
    const n = new Float32Array(vn * 3);
    const dy = Math.fround(dz * dx);
    for (let q = 0; q < w * h; q++) {
      const b = q * 12;
      const y0 = v[b + 1], y1 = v[b + 4], y2 = v[b + 7], y3 = v[b + 10];
      const dx1 = y0 - y3, dx2 = y1 - y2, dz1 = y0 - y1, dz2 = y3 - y2;
      n.set([dz * dx1, dy, dz1 * dx, dz * dx2, dy, dz1 * dx, dz * dx2, dy, dz2 * dx, dz * dx1, dy, dz2 * dx], b);
    }
    // vyhlazení normál (n[] po vrcholech: index vrcholu * 3)
    let p = 0;
    let down = (h - 1) * w * 4;
    for (let i = 0; i < h; i++) {
      let left = 4 * (w - 1);
      for (let j = 0; j < w; j++) {
        const N = (o: number) => (p + o) * 3;
        const x = Math.fround((n[N(0)] + n[N(left + 3)]) / 2);
        n[N(0)] = x;
        n[N(left + 3)] = x;
        n[N(down + 1)] = x;
        n[N(left + down + 2)] = x;
        const zz = Math.fround((n[N(0) + 2] + n[N(down + 1) + 2]) / 2);
        n[N(0) + 2] = zz;
        n[N(left + 3) + 2] = zz;
        n[N(down + 1) + 2] = zz;
        n[N(left + down + 2) + 2] = zz;
        p += 4;
        left = -4;
      }
      down = -4 * w;
    }
    const t = new Float32Array(vn * 2);
    let tp = 0, v1 = 1, vi = 4;
    for (let i = 0; i < h; i++) {
      const v2 = vi === 1 ? 0 : v1 - 0.25;
      let u = 0, ui = 4;
      for (let j = 0; j < w; j++) {
        t.set([u, v1, u, v2], tp);
        u += 0.25;
        t.set([u, v2, u, v1], tp + 4);
        tp += 8;
        if (--ui === 0) ((u = 0), (ui = 4));
      }
      v1 = v2;
      if (--vi === 0) ((v1 = 1), (vi = 4));
    }
    const fn = w * h * 2;
    const f = new Uint32Array(fn * 3);
    for (let q = 0, b = 0; q < w * h; q++, b += 4) f.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6);
    const index = this.createMesh(vn, v, fn, f);
    const it = this.F(index);
    this.setNormal(it, n);
    this.setTextUV(it, t);
    this.id = index;
    this.terenID = index;
    it.isTerrain = true;
    it.geo!.ter = { w, h, map: tm };
    it.addrU[0] = it.addrV[0] = ADR_WRAP;
    this.korRightHand();
    return index;
  }

  /** Terén z obrázku (FD3D2DTerrain): jas bodů = výška. */
  terrainPic(pic: HTMLCanvasElement | null): number {
    if (!pic) return this.empty();
    const w = pic.width, h = pic.height;
    const OK = 4;
    const wn = w + 2 * OK, hn = h + 2 * OK;
    const src = pic.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
    // obrázek s duplikovanými okraji (řádky zdola nahoru jako Petr)
    const big = new Float32Array(wn * hn * 3);
    for (let y = 0; y < hn; y++)
      for (let x = 0; x < wn; x++) {
        const sx = (x - OK + w) % w, sy = (y - OK + h) % h;
        const o = ((h - 1 - sy) * w + sx) * 4; // Petr: řádek 0 = dolní
        const a = src[o + 3] / 255;
        const b = (y * wn + x) * 3;
        big[b] = src[o] * a;
        big[b + 1] = src[o + 1] * a;
        big[b + 2] = src[o + 2] * a;
      }
    // vyhlazení zmenšením a zvětšením (ZoomTrueColor) – přibližně průměrem
    let w2 = Math.round(wn / this.smooth), h2 = Math.round(hn / this.smooth);
    if (w2 < 2) w2 = 2;
    if (h2 < 2) h2 = 2;
    const sm = this.smooth > 1 ? zoomRGB(zoomRGB(big, wn, hn, w2, h2), w2, h2, wn, hn) : big;
    const ter = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const b = ((y + OK) * wn + x + OK) * 3;
        ter[y * w + x] = (sm[b] + sm[b + 1] + sm[b + 2]) / (3 * 255);
      }
    const i = this.genTerrain(w, h, ter);
    const it = this.F(i);
    it.addrU[0] = it.addrV[0] = ADR_WRAP;
    return i;
  }

  /** Terén z plochy (FD3DTerrainMap): ikony jako textura, výška z parametru políček. */
  terrainMap(mw: number, mh: number, icons: HTMLCanvasElement[], params: number[]): number {
    const size = mw * mh;
    const uniq: HTMLCanvasElement[] = [];
    const icomap = new Array(size);
    for (let i = 0; i < size; i++) {
      let j = uniq.indexOf(icons[i]);
      if (j < 0) {
        j = uniq.length;
        uniq.push(icons[i]);
      }
      icomap[i] = j;
    }
    // nejčastější sousedé ikon (kvůli okrajům textury)
    const SX = [1, 1, 0, -1, -1, -1, 0, 1], SY = [0, -1, -1, -1, 0, 1, 1, 1];
    const cnt = new Map<string, number>();
    for (let y = 0; y < mh; y++)
      for (let x = 0; x < mw; x++)
        for (let j = 0; j < 8; j++) {
          let x2 = x + SX[j], y2 = y + SY[j];
          if (x2 < 0) x2 = mw - 1;
          if (x2 >= mw) x2 = 0;
          if (y2 < 0) y2 = mh - 1;
          if (y2 >= mh) y2 = 0;
          const key = icomap[x + y * mw] + ',' + j + ',' + icomap[x2 + y2 * mw];
          cnt.set(key, (cnt.get(key) ?? 0) + 1);
        }
    const neigh: number[] = [];
    for (let i = 0; i < uniq.length; i++)
      for (let j = 0; j < 8; j++) {
        let best = 0, bn = i;
        for (const [k, c] of cnt) {
          const [a, s, b] = k.split(',').map(Number);
          if (a === i && s === j && c > best) ((best = c), (bn = b));
        }
        neigh.push(bn);
      }
    const IB = 16, IW = 32, ISB = IW + 2 * IB;
    let wh = 32, icoWH = 0;
    do {
      wh <<= 1;
      icoWH = Math.floor(wh / ISB);
    } while (icoWH * icoWH < uniq.length);
    const tex = document.createElement('canvas');
    tex.width = tex.height = wh;
    const g = tex.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, wh, wh);
    for (let i = 0; i < uniq.length; i++) {
      // políčko i: sloupec i % icoWH, řada shora i / icoWH
      const px = (i % icoWH) * ISB + IB, py = Math.floor(i / icoWH) * ISB + IB;
      for (let j = 0; j < 8; j++) {
        const nb = uniq[neigh[8 * i + j]];
        // soused ve směru j: Petr má řádky zdola, na plátně je „nahoru“ = -y
        const ox = SX[j] * IW, oy = -SY[j] * IW;
        g.save();
        g.beginPath();
        g.rect(px - IB, py - IB, ISB, ISB);
        g.clip();
        g.drawImage(nb, px + ox, py + oy);
        g.restore();
      }
      g.drawImage(uniq[i], px, py);
    }
    const ter = new Float32Array(size);
    for (let i = 0; i < size; i++) ter[i] = (params[i] & 0x3ff) / 1000;
    this.genTerrain(mw, mh, ter);
    const it = this.cur()!;
    const t = new Float32Array(mw * mh * 8);
    let tp = 0;
    for (let i = 0; i < size; i++) {
      const j = icomap[i];
      const u = ((j % icoWH) * ISB + IB) / wh;
      const u2 = ((j % icoWH + 1) * ISB - IB) / wh;
      const v = (Math.floor(j / icoWH) * ISB + IB) / wh;
      const v2 = ((Math.floor(j / icoWH) + 1) * ISB - IB) / wh;
      t.set([u, v2, u, v, u2, v, u2, v2], tp);
      tp += 8;
    }
    this.setTextUV(it, t);
    it.addrU[0] = it.addrV[0] = ADR_WRAP;
    it.matSource = MS_FRAME;
    const tx = this.texAdd(tex);
    tx.mipMaps = 4;
    it.texture[0] = tx;
    return this.id;
  }

  /** Výška terénu v bodě (FD3DLevel). */
  levelAt(x: number, y: number): number {
    if (x === 0x1000000) x = this.F(1).tx;
    if (y === 0x1000000) y = this.F(1).tz;
    if (!this.valid(this.terenID)) return 0;
    const fr = this.F(this.terenID);
    const ter = fr.geo?.ter;
    if (!fr.isTerrain || !ter) return 0;
    x = (x - fr.tx) / fr.sx + 0.5;
    y = (y - fr.tz) / fr.sz + 0.5;
    const wrap = (q: number) => {
      if (q < 0) q = 1 + (q + Math.floor(-q));
      else if (q > 1) q -= Math.ceil(q) - 1 === q ? q - 1 : Math.floor(q);
      return Math.max(0, q);
    };
    x = wrap(x) * ter.w;
    y = wrap(y) * ter.h;
    let x0 = Math.floor(x), dx = x - x0;
    if (x0 >= ter.w) ((x0 = ter.w - 1), (dx = 1));
    let y0 = Math.floor(y), dy = y - y0;
    if (y0 >= ter.h) ((y0 = ter.h - 1), (dy = 1));
    const ww = ter.w + 1;
    const o = y0 * ww + x0;
    const n1 = ter.map[o], n2 = ter.map[o + 1], n3 = ter.map[o + ww], n4 = ter.map[o + ww + 1];
    let h = dx > dy ? n1 + (n2 - n1) * dx + (n4 - n2) * dy : n1 + (n3 - n1) * dy + (n4 - n3) * dx;
    return h * fr.sy + fr.ty;
  }

  /** 3D objekt z paměťových bloků (FMemory3D). */
  memory3D(vn: number, vert: Float32Array, norm: Float32Array | null, text: Float32Array | null, col: Float32Array | null, fn: number, face: Uint32Array): number {
    for (let i = 0; i < face.length; i++) if (face[i] >= vn) face[i] = 0;
    const i = this.createMesh(vn, vert, fn, face);
    const it = this.F(i);
    if (it.geo) {
      if (norm) this.setNormal(it, norm);
      else this.autoNormals(i, 0.5);
      if (text) this.setTextUV(it, text);
      if (col) this.setVertCol(it, col);
    }
    this.id = i;
    it.addrU[0] = it.addrV[0] = ADR_WRAP;
    this.korRightHand();
    return i;
  }

  // ------------------------------------------------------------ úpravy geometrie

  /** Výpočet normál (D3DF_AutoNormals), rekurzivně i pro potomky. */
  autoNormals(index: number, angle: number) {
    if (!this.valid(index)) return;
    const it = this.F(index);
    this.modi(it);
    const g = it.geo;
    if (g && g.vn > 0 && g.fn > 0) {
      if (it.autoMap) it.autoMap.m = [];
      const um = new Used(g);
      for (let i = 0; i < g.fn * 3; i += 3) {
        const j1 = g.f[i], j2 = g.f[i + 1], j3 = g.f[i + 2];
        const ax = g.v[j2 * 3] - g.v[j1 * 3], ay = g.v[j2 * 3 + 1] - g.v[j1 * 3 + 1], az = g.v[j2 * 3 + 2] - g.v[j1 * 3 + 2];
        const bx = g.v[j3 * 3] - g.v[j2 * 3], by = g.v[j3 * 3 + 1] - g.v[j2 * 3 + 1], bz = g.v[j3 * 3 + 2] - g.v[j2 * 3 + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        let r = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (r === 0) ((r = 1), (ny = 1));
        nx = Math.fround(nx / r);
        ny = Math.fround(ny / r);
        nz = Math.fround(nz / r);
        um.normal(i, nx, ny, nz);
        um.normal(i + 1, nx, ny, nz);
        um.normal(i + 2, nx, ny, nz);
      }
      um.finish();
      while (angle >= PI2) angle -= PI2;
      while (angle < 0) angle += PI2;
      if (angle >= Math.PI) angle = PI2 - angle;
      if (angle !== 0) {
        const cosa = Math.cos(angle);
        const vN = g.vn;
        const n0 = g.n.slice();
        // stejné vrcholy (přesně stejné souřadnice)
        const groups = new Map<string, number[]>();
        for (let i = 0; i < vN; i++) {
          const key = g.v[i * 3] + ',' + g.v[i * 3 + 1] + ',' + g.v[i * 3 + 2];
          let l = groups.get(key);
          if (!l) groups.set(key, (l = []));
          l.push(i);
        }
        for (const l of groups.values()) {
          if (l.length < 2) continue;
          for (const i of l) {
            let x = n0[i * 3], y = n0[i * 3 + 1], z = n0[i * 3 + 2];
            let sm = false;
            for (const i2 of l) {
              if (i2 === i) continue;
              const a = n0[i * 3] * n0[i2 * 3] + n0[i * 3 + 1] * n0[i2 * 3 + 1] + n0[i * 3 + 2] * n0[i2 * 3 + 2];
              if (a >= cosa) {
                x += n0[i2 * 3];
                y += n0[i2 * 3 + 1];
                z += n0[i2 * 3 + 2];
                sm = true;
              }
            }
            if (sm) {
              let r = Math.sqrt(x * x + y * y + z * z);
              if (r === 0) ((r = 1), (y = 1));
              g.n[i * 3] = x / r;
              g.n[i * 3 + 1] = y / r;
              g.n[i * 3 + 2] = z / r;
            }
          }
        }
      }
      g.touch();
    }
    for (let c = it.child; c >= 0; c = this.F(c).next) this.autoNormals(c, angle);
  }

  invert() {
    const it = this.cur();
    if (!it?.geo) return;
    this.modi(it);
    const g = it.geo!;
    for (let i = 0; i < g.n.length; i++) g.n[i] = -g.n[i];
    for (let i = 0; i < g.fn; i++) {
      const t = g.f[i * 3 + 1];
      g.f[i * 3 + 1] = g.f[i * 3 + 2];
      g.f[i * 3 + 2] = t;
    }
    g.touch();
  }

  norm() {
    const it = this.cur();
    if (!it?.geo) return;
    this.modi(it);
    const g = it.geo!;
    if (g.vn <= 0) return;
    let minx = 0, maxx = 0, miny = 0, maxy = 0, minz = 0, maxz = 0;
    for (let i = 0; i < g.vn; i++) {
      const x = g.v[i * 3], y = g.v[i * 3 + 1], z = g.v[i * 3 + 2];
      minx = Math.min(minx, x);
      maxx = Math.max(maxx, x);
      miny = Math.min(miny, y);
      maxy = Math.max(maxy, y);
      minz = Math.min(minz, z);
      maxz = Math.max(maxz, z);
    }
    let d = Math.max(maxx - minx, maxy - miny, maxz - minz);
    if (d === 0) d = 1;
    d = 1 / d;
    const sx = -(minx + maxx) / 2, sy = -(miny + maxy) / 2, sz = -(minz + maxz) / 2;
    if (d < 0.9999 || d > 1.0001 || Math.abs(sx) > 0.0001 || Math.abs(sy) > 0.0001 || Math.abs(sz) > 0.0001) {
      for (let i = 0; i < g.vn; i++) {
        g.v[i * 3] = (g.v[i * 3] + sx) * d;
        g.v[i * 3 + 1] = (g.v[i * 3 + 1] + sy) * d;
        g.v[i * 3 + 2] = (g.v[i * 3 + 2] + sz) * d;
      }
      g.touch();
      for (let c = it.child; c >= 0; c = this.F(c).next) {
        const ch = this.F(c);
        ch.tx = (ch.tx + sx) * d;
        ch.ty = (ch.ty + sy) * d;
        ch.tz = (ch.tz + sz) * d;
        ch.sx *= d;
        ch.sy *= d;
        ch.sz *= d;
        ch.aktOwn = true;
      }
      this.mapBound(it);
    }
  }

  /** Mapování textury (D3DTextMap); am = parametry, it = objekt (pro automatické mapování z vykreslování). */
  textMap(p: Omit<AutoMap, 'm'>, auto: Frame | null = null) {
    let { method, type, ox, oy, oz, rz, rx, ry, ou, ov, su, sv } = p;
    let it: Frame;
    const stage = this.aktStage;
    if (!auto) {
      if (method < 0 || method > 2) method = 0;
      if (type < 0 || type > 4) type = 0;
      if (su > -0.001 && su < 0.001) su = 1;
      if (sv > -0.001 && sv < 0.001) sv = 1;
      const c = this.cur();
      if (!c) return;
      this.modi(c);
      it = c;
      const g = it.geo;
      if (!g || g.vn <= 0 || g.fn <= 0 || it.type === T_PICTURE || (method > 0 && !it.texture[stage])) return;
      if (type === 3 || type === 4) {
        if (type === 3) {
          su *= -2;
          ou += 0.5;
        } else su *= 2;
        ov++;
        it.addrU[stage] = ADR_WRAP;
        it.addrV[stage] = ADR_MIRROR;
        if (method === 0) {
          it.autoMap = { method, type, ox, oy, oz, rz, rx, ry, ou, ov, su, sv, m: [] };
          return;
        }
      }
      it.autoMap = null;
    } else it = auto;
    const g = it.geo!;
    const m0 = it.world;
    if (type === 3 || type === 4) {
      const cam = this.F(1).world;
      const px = cam[12] - m0[12], py = cam[13] - m0[13], pz = cam[14] - m0[14];
      if (auto) {
        const key = [m0[0], m0[1], m0[2], m0[4], m0[5], m0[6], m0[8], m0[9], m0[10], px, py, pz];
        const old = it.autoMap!.m;
        if (old.length === 12 && old.every((v, i) => v === key[i])) return;
        it.autoMap!.m = key;
      }
      if (type === 3) ry += Math.atan2(-px, -pz) / 2;
      else {
        ry += Math.atan2(-px, -pz) * 1.5;
        ox -= px / 8;
        oz -= pz / 8;
      }
    }
    let data: Uint8ClampedArray | null = null;
    let width = 0, height = 0;
    if (method > 0) {
      const c = it.texture[stage]!.canvas;
      width = c.width;
      height = c.height;
      data = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height).data;
    } else if (!g.uv[stage]) g.uv[stage] = new Float32Array(g.vn * 2);
    if (method > 0 && !g.col) {
      g.col = new Float32Array(g.vn * 4).fill(1);
    }
    if (method > 0) g.autoCol = MAXDW;
    const um = new Used(g);
    const siny = Math.sin(-ry), cosy = Math.cos(ry), sinx = Math.sin(-rx), cosx = Math.cos(rx), sinz = Math.sin(-rz), cosz = Math.cos(rz);
    const mA = m1();
    mA[0] = cosy;
    mA[2] = -siny;
    mA[8] = siny;
    mA[10] = cosy;
    const mB = m1();
    mB[5] = cosx;
    mB[6] = sinx;
    mB[9] = -sinx;
    mB[10] = cosx;
    const mC = m1();
    mC[0] = cosz;
    mC[1] = sinz;
    mC[4] = -sinz;
    mC[5] = cosz;
    const m = mmul(mmul(mA, mB), mC);
    let kx = 0, ky = 0, kz = 0;
    const chrome = type === 3 || type === 4;
    if (chrome) {
      const br = this.boundR(it);
      kx = (it.sx * 0.25) / br;
      ky = (it.sy * 0.25) / br;
      kz = (it.sz * 0.25) / br;
    }
    const pt = (vi: number): [number, number, number] => {
      let dx: number, dy: number, dz: number;
      if (chrome) {
        dx = g.n[vi * 3] + g.v[vi * 3] * kx;
        dy = g.n[vi * 3 + 1] + g.v[vi * 3 + 1] * ky;
        dz = g.n[vi * 3 + 2] + g.v[vi * 3 + 2] * kz;
        const x2 = dx * m0[0] + dy * m0[4] + dz * m0[8];
        const y2 = dx * m0[1] + dy * m0[5] + dz * m0[9];
        const z2 = dx * m0[2] + dy * m0[6] + dz * m0[10];
        dx = x2;
        dy = y2;
        dz = z2;
      } else {
        dx = g.v[vi * 3];
        dy = g.v[vi * 3 + 1];
        dz = g.v[vi * 3 + 2];
      }
      dx -= ox;
      dy -= oy;
      dz -= oz;
      return [dx * m[0] + dy * m[4] + dz * m[8], dx * m[1] + dy * m[5] + dz * m[9], dx * m[2] + dy * m[6] + dz * m[10]];
    };
    const EPS = 0.001, EPS2 = 0.499;
    const clampE = (q: number) => Math.min(EPS2, Math.max(-EPS2, q));
    const sample = (tu: number, tv: number): [number, number, number, number] => {
      while (tu > 1) tu--;
      while (tu < 0) tu++;
      while (tv > 1) tv--;
      while (tv < 0) tv++;
      let xx = Math.floor(tu * width);
      if (xx >= width) xx = width - 1;
      let yy = Math.floor(tv * height);
      if (yy >= height) yy = height - 1;
      const o = 4 * (xx + yy * width);
      return [data![o] / 255, data![o + 1] / 255, data![o + 2] / 255, data![o + 3] / 255];
    };
    const fn = g.fn;
    for (let fi = 0; fi < fn; fi++) {
      const b = fi * 3;
      const [x1, y1, z1] = pt(g.f[b]);
      const [x2, y2, z2] = pt(g.f[b + 1]);
      const [x3, y3, z3] = pt(g.f[b + 2]);
      let tu1 = x1, tv1 = y1, tu2 = x2, tv2 = y2, tu3 = x3, tv3 = y3;
      if (type >= 1) {
        if (type >= 2) {
          tv1 = clampE(Math.atan2(y1, Math.sqrt(z1 * z1 + x1 * x1)) / Math.PI);
          tv2 = clampE(Math.atan2(y2, Math.sqrt(z2 * z2 + x2 * x2)) / Math.PI);
          tv3 = clampE(Math.atan2(y3, Math.sqrt(z3 * z3 + x3 * x3)) / Math.PI);
        }
        tu1 = clampE(Math.atan2(x1, -z1) / PI2);
        tu2 = clampE(Math.atan2(x2, -z2) / PI2);
        tu3 = clampE(Math.atan2(x3, -z3) / PI2);
        const fix = () => {
          if (Math.abs(x1) + Math.abs(z1) < EPS) tu1 = (tu2 + tu3) / 2;
          if (Math.abs(x2) + Math.abs(z2) < EPS) tu2 = (tu1 + tu3) / 2;
          if (Math.abs(x3) + Math.abs(z3) < EPS) tu3 = (tu1 + tu2) / 2;
        };
        fix();
        if (Math.abs(tu2 - tu1) > 0.5) {
          if (tu2 < 0.5) tu2 += 1;
          else tu1 += 1;
        }
        if (Math.abs(tu3 - tu1) > 0.5) {
          if (tu3 < 0.5) tu3 += 1;
          else tu1 += 1;
        }
        if (Math.abs(tu3 - tu2) > 0.5) {
          if (tu3 < 0.5) tu3 += 1;
          else tu2 += 1;
        }
        fix();
      }
      tu1 = tu1 * su - ou;
      tv1 = ov - tv1 * sv;
      tu2 = tu2 * su - ou;
      tv2 = ov - tv2 * sv;
      tu3 = tu3 * su - ou;
      tv3 = ov - tv3 * sv;
      if (method === 1) {
        um.color(b, sample(tu1, tv1));
        um.color(b + 1, sample(tu2, tv2));
        um.color(b + 2, sample(tu3, tv3));
      } else if (method === 2) {
        const c = sample((tu1 + tu2 + tu3) / 3, (tv1 + tv2 + tv3) / 3);
        um.color(b, c);
        um.color(b + 1, c);
        um.color(b + 2, c);
      } else {
        um.uv(b, tu1, tv1, stage);
        um.uv(b + 1, tu2, tv2, stage);
        um.uv(b + 2, tu3, tv3, stage);
      }
    }
    um.finish();
    g.touch();
    if (method > 0) {
      this.texDel(it.texture[stage]);
      it.texture[stage] = null;
      it.matSource = MS_OBJECT;
    } else if (!auto) {
      if (it.addrU[stage] === ADR_CLAMP) it.addrU[stage] = ADR_WRAP;
      if (it.addrV[stage] === ADR_CLAMP) it.addrV[stage] = ADR_WRAP;
    }
  }

  /** Poloměr hranice s potomky (pro chromové mapování). */
  boundR(it: Frame): number {
    let r = it.boundR0;
    for (let c = it.child; c >= 0; c = this.F(c).next) {
      const ch = this.F(c);
      const s = Math.max(Math.abs(ch.sx), Math.abs(ch.sy), Math.abs(ch.sz));
      r = Math.max(r, this.boundR(ch) * s + Math.hypot(ch.tx, ch.ty, ch.tz));
    }
    return r || 0.001;
  }

  // ------------------------------------------------------------ materiál

  setMaterial(it: Frame) {
    const d = bgrFloat(it.diffuse);
    it.mat = {
      dif: d,
      amb: it.ambient === MAXDW ? d : bgrFloat(it.ambient),
      emi: bgrFloat(it.emissive),
      spec: bgrFloat(it.specular),
      power: it.power,
    };
  }

  setBlend(it: Frame, mode: number) {
    if (mode < 0 || mode > 99) mode = 1;
    it.srcDst = mode;
    it.dstBlend = Math.floor(mode / 10);
    it.srcBlend = mode % 10;
    it.isBlend = mode !== 1;
    it.blendRend = it.dstBlend !== 0 || it.srcBlend >= 6;
  }

  korStages(it: Frame) {
    let stages = STAGES;
    for (let i = 0; i < STAGES; i++) {
      let colorop = it.colorOp[i];
      if (i >= stages) it.colorOp[i] = colorop = TOP_DISABLE;
      else if (colorop === TOP_DISABLE) stages = i;
      let alphaop = it.alphaOp[i];
      if (colorop !== TOP_DISABLE && alphaop === TOP_DISABLE) {
        it.alphaOp[i] = alphaop = TOP_MODULATE;
        it.alphaArg1[i] = TA_TEXTURE;
        it.alphaArg2[i] = TA_CURRENT;
      }
      if (colorop === TOP_DISABLE) {
        it.colorArg1[i] = TA_TEXTURE;
        it.colorArg2[i] = TA_CURRENT;
        it.alphaOp[i] = alphaop = TOP_DISABLE;
        it.alphaArg1[i] = TA_TEXTURE;
        it.alphaArg2[i] = TA_CURRENT;
      }
      const c1 = it.colorArg1[i] & 0xf, c2 = it.colorArg2[i] & 0xf, a1 = it.alphaArg1[i] & 0xf, a2 = it.alphaArg2[i] & 0xf;
      it.useText[i] =
        colorop !== TOP_DISABLE &&
        ((c1 === TA_TEXTURE && colorop !== TOP_SELECTARG2) ||
          (c2 === TA_TEXTURE && colorop !== TOP_SELECTARG1) ||
          (a1 === TA_TEXTURE && alphaop !== TOP_SELECTARG2) ||
          (a2 === TA_TEXTURE && alphaop !== TOP_SELECTARG1) ||
          colorop === TOP_BLENDTEXTUREALPHA ||
          colorop === TOP_BLENDTEXTUREALPHAPM ||
          alphaop === TOP_BLENDTEXTUREALPHA ||
          alphaop === TOP_BLENDTEXTUREALPHAPM);
    }
  }

  // ------------------------------------------------------------ transformace

  setTransMatrix(it: Frame, m: number[]) {
    it.tx = m[12];
    it.ty = m[13];
    it.tz = m[14];
    const m11 = m[0], m12 = m[1];
    it.sx = Math.hypot(m[0], m[1], m[2]);
    it.sy = Math.hypot(m[4], m[5], m[6]);
    it.sz = Math.hypot(m[8], m[9], m[10]);
    let rx = 0, ry = 0, rz = 0;
    const EPS = 0.000001;
    if (m11 > EPS || m11 < -EPS || m12 > EPS || m12 < -EPS) {
      rz = Math.atan2(m12, m11);
      rx = Math.atan2(m[6] / it.sy, m[10] / it.sz);
      // Petr zde používá ještě starý sinus Z (chyba původního kódu se neprojeví: sinus se počítá z rz)
      const sz = Math.sin(rz);
      ry = Math.atan2(-m[2], Math.abs(sz) > EPS ? m12 / sz : m11 / Math.cos(rz));
    } else if (m[2] >= 0) {
      ry = U270;
      rx = Math.atan2(m[9], m[8]);
    } else {
      ry = U90;
      rx = Math.atan2(-m[9], m[8]);
    }
    it.order = 0;
    it.rx = rx;
    it.ry = ry;
    it.rz = rz;
    it.aktOwn = true;
  }

  /** Vlastní matice rámu (měřítko, rotace v pořadí, posun). */
  ownMatrix(it: Frame) {
    const m = it.own;
    m.fill(0);
    m[0] = it.sx;
    m[5] = it.sy;
    m[10] = it.sz;
    m[15] = 1;
    const rX = () => {
      if (it.rx === 0) return;
      const s = Math.sin(it.rx), c = Math.cos(it.rx);
      for (let r = 0; r < 4; r++) {
        const t1 = m[r * 4 + 1], t2 = m[r * 4 + 2];
        m[r * 4 + 1] = t1 * c - t2 * s;
        m[r * 4 + 2] = t1 * s + t2 * c;
      }
    };
    const yAng = it.ry + it.ry2d;
    const rY = () => {
      if (yAng === 0 && it.type !== T_DECAL) return;
      const s = Math.sin(yAng), c = Math.cos(yAng);
      for (let r = 0; r < 4; r++) {
        const t1 = m[r * 4], t2 = m[r * 4 + 2];
        m[r * 4] = t1 * c + t2 * s;
        m[r * 4 + 2] = t2 * c - t1 * s;
      }
    };
    const rZ = () => {
      if (it.rz === 0) return;
      const s = Math.sin(it.rz), c = Math.cos(it.rz);
      for (let r = 0; r < 4; r++) {
        const t1 = m[r * 4], t2 = m[r * 4 + 1];
        m[r * 4] = t1 * c - t2 * s;
        m[r * 4 + 1] = t1 * s + t2 * c;
      }
    };
    const ord = [
      [rX, rY, rZ],
      [rX, rZ, rY],
      [rY, rX, rZ],
      [rY, rZ, rX],
      [rZ, rX, rY],
      [rZ, rY, rX],
    ][it.order] ?? [rX, rY, rZ];
    for (const f of ord) f();
    m[12] += it.tx;
    m[13] += it.ty;
    m[14] += it.tz;
    it.aktOwn = false;
  }

  /** Aktualizace výsledných matic celé scény. */
  updateMatrices() {
    const rec = (i: number, pw: M4 | null) => {
      const it = this.F(i);
      if (it.aktOwn) this.ownMatrix(it);
      if (pw) mmul(it.own, pw, it.world);
      else it.world.set(it.own);
      for (let c = it.child; c >= 0; c = this.F(c).next) rec(c, i === 0 ? null : it.world);
    };
    const sc = this.F(0);
    for (let c = sc.child; c >= 0; c = this.F(c).next) rec(c, null);
    // natočení 2D objektů ke kameře
    const cam = this.F(1).world;
    for (const it of this.frames) {
      if (!it || it.type !== T_DECAL) continue;
      const x = it.world[12] - cam[12], z = it.world[14] - cam[14];
      if (Math.abs(x) < 1 || Math.abs(z) < 1 || Math.abs((it.rx2d - x) / x) >= 0.0625 || Math.abs((it.rz2d - z) / z) >= 0.0625) {
        it.rx2d = x;
        it.rz2d = z;
        const alpha = it.parent === 1 ? 0 : U90 - Math.atan2(z, x);
        if (alpha !== it.ry2d) {
          it.ry2d = alpha;
          this.ownMatrix(it);
          const pw = it.parent > 0 ? this.F(it.parent).world : null;
          if (pw) mmul(it.own, pw, it.world);
          else it.world.set(it.own);
          for (let c = it.child; c >= 0; c = this.F(c).next) rec(c, it.world);
        }
      }
    }
    // pohledová matice z kamery (GenViewMat)
    const vm = m1();
    const gen = (i: number) => {
      const it = this.F(i);
      if (it.parent > 0) gen(it.parent);
      vm[12] -= it.tx;
      vm[13] -= it.ty;
      vm[14] -= it.tz;
      const vX = () => {
        if (it.rx === 0) return;
        const s = Math.sin(it.rx), c = Math.cos(it.rx);
        for (let r = 0; r < 4; r++) {
          const t1 = vm[r * 4 + 1], t2 = vm[r * 4 + 2];
          vm[r * 4 + 1] = t1 * c + t2 * s;
          vm[r * 4 + 2] = t2 * c - t1 * s;
        }
      };
      const ya = it.ry + it.ry2d;
      const vY = () => {
        if (ya === 0) return;
        const s = Math.sin(ya), c = Math.cos(ya);
        for (let r = 0; r < 4; r++) {
          const t1 = vm[r * 4], t2 = vm[r * 4 + 2];
          vm[r * 4] = t1 * c - t2 * s;
          vm[r * 4 + 2] = t2 * c + t1 * s;
        }
      };
      const vZ = () => {
        if (it.rz === 0) return;
        const s = Math.sin(it.rz), c = Math.cos(it.rz);
        for (let r = 0; r < 4; r++) {
          const t1 = vm[r * 4], t2 = vm[r * 4 + 1];
          vm[r * 4] = t1 * c + t2 * s;
          vm[r * 4 + 1] = t2 * c - t1 * s;
        }
      };
      const ord = [
        [vZ, vY, vX],
        [vY, vZ, vZ], // (sic) chyba Petra pro pořadí XZY
        [vZ, vX, vY],
        [vX, vZ, vY],
        [vY, vX, vZ],
        [vX, vY, vZ],
      ][it.order] ?? [vZ, vY, vX];
      for (const f of ord) f();
      const sc2 = (col: number, s: number) => {
        if (s === 1) return;
        const k = 1 / s;
        for (let r = 0; r < 4; r++) vm[r * 4 + col] *= k;
      };
      sc2(0, it.sx);
      sc2(1, it.sy);
      sc2(2, it.sz);
    };
    gen(1);
    this.viewMatrix = vm;
  }

  // ------------------------------------------------------------ soubory X

  /** Načtení objektu ze souboru X (ReadMesh); vrací ID kořenového objektu. */
  async readMesh(data: Uint8Array, path: string, loadPic: PicLoader): Promise<number> {
    const tree = parseX(data) ?? [];
    this.id = this.frameNew();
    await this.addMeshes(0, tree, path, loadPic);
    return this.id;
  }

  private async addMeshes(parent: number, list: XNode[], path: string, loadPic: PicLoader) {
    for (const fr of list.filter((x) => x.type === 'FRAME')) {
      if (parent === 0) {
        if (fr.kids.some((k) => k.type === 'FRAMETRANSFORMMATRIX')) {
          parent = this.id;
          const inx = this.frameNew();
          await this.setFrame(inx, fr, path, loadPic);
          this.link(parent, inx);
        } else {
          await this.setFrame(this.id, fr, path, loadPic);
          parent = this.id;
        }
      } else {
        const inx = this.frameNew();
        await this.setFrame(inx, fr, path, loadPic);
        this.link(parent, inx);
      }
    }
    if (parent === 0) {
      for (const me of list.filter((x) => x.type === 'MESH')) {
        if (parent === 0) {
          await this.setMesh(this.id, me, path, loadPic);
          parent = this.id;
        } else {
          const inx = this.frameNew();
          await this.setMesh(inx, me, path, loadPic);
          this.link(parent, inx);
        }
      }
    }
  }

  private async setFrame(index: number, x: XNode, path: string, loadPic: PicLoader) {
    const mt = x.kids.find((k) => k.type === 'FRAMETRANSFORMMATRIX');
    if (mt) this.setTransMatrix(this.F(index), mt.nums.slice(0, 16));
    const me = x.kids.find((k) => k.type === 'MESH');
    if (me) await this.setMesh(index, me, path, loadPic);
    await this.addMeshes(index, x.kids, path, loadPic);
  }

  private async setMesh(index: number, x: XNode, path: string, loadPic: PicLoader) {
    // vrcholy a plošky (mnohoúhelníky se rozloží na trojúhelníky)
    const a = x.nums;
    let p = 0;
    const vertices = Math.max(0, Math.trunc(a[p++] ?? 0));
    const V = a.slice(p, p + vertices * 3);
    p += vertices * 3;
    const faceOld: number[] = [];
    const F: number[] = [];
    const fOldN = Math.trunc(a[p++] ?? 0);
    for (let i = 0; i < fOldN && p < a.length; i++) {
      const cnt = Math.trunc(a[p++]);
      const idx = a.slice(p, p + cnt).map((q) => (q >= vertices ? 0 : q));
      p += cnt;
      const n = cnt - 2;
      if (n > 0) {
        faceOld.push(n);
        F.push(idx[0], idx[1], idx[2]);
        for (let k = 3; k < cnt; k++) F.push(idx[0], F[F.length - 1], idx[k]);
      } else faceOld.push(0);
    }
    const faces = F.length / 3;
    if (vertices <= 0 || faces <= 0) return;
    const it = this.F(index);
    it.type = T_OBJECT;
    const g = new Geo(vertices, V, faces, F);
    if (it.geo) it.geo.users--;
    it.geo = g;
    const uv = new Float32Array(vertices * 2);
    for (let i = 0; i < vertices; i++) {
      uv[i * 2] = g.v[i * 3] + 0.5;
      uv[i * 2 + 1] = 0.5 - g.v[i * 3 + 1];
    }
    g.uv[0] = uv;
    g.n = g.v.slice();
    this.mapBound(it);
    const find = (t: string) => x.kids.find((k) => k.type === t);
    // dynamická pole kvůli duplikaci vrcholů
    let vv = Array.from(g.v), nn = Array.from(g.n), tt = Array.from(uv);
    let cc: number[] | null = null;
    const ff = Array.from(g.f);
    const dup = (k: number) => {
      const nv = vv.length / 3;
      vv.push(vv[k * 3], vv[k * 3 + 1], vv[k * 3 + 2]);
      nn.push(nn[k * 3], nn[k * 3 + 1], nn[k * 3 + 2]);
      tt.push(tt[k * 2], tt[k * 2 + 1]);
      if (cc) cc.push(cc[k * 4], cc[k * 4 + 1], cc[k * 4 + 2], cc[k * 4 + 3]);
      return nv;
    };
    const tc = find('MESHTEXTURECOORDS');
    if (tc) {
      const n = Math.trunc(tc.nums[0] ?? 0);
      const vals = tc.nums.slice(1, 1 + n * 2);
      if (vals.some((q) => q !== 0)) for (let i = 0; i < Math.min(n, vertices) * 2; i++) tt[i] = vals[i];
    }
    const vc = find('MESHVERTEXCOLORS');
    if (vc) {
      const n = Math.trunc(vc.nums[0] ?? 0);
      if (n > 0) {
        cc = new Array(vertices * 4).fill(1);
        for (let i = 0; i < n; i++) {
          const q = 1 + i * 5;
          const k = vc.nums[q];
          if (k < vertices) for (let j = 0; j < 4; j++) cc[k * 4 + j] = vc.nums[q + 1 + j];
        }
      }
    }
    const ml = find('MESHMATERIALLIST');
    if (ml) {
      const matnum = Math.trunc(ml.nums[0] ?? 0);
      const facenum0 = Math.trunc(ml.nums[1] ?? 0);
      const mf = ml.nums.slice(2, 2 + facenum0);
      const mats = ml.kids.filter((k) => k.type === 'MATERIAL');
      const matCol = (m: XNode) => m.nums.slice(0, 4);
      if (mats[0]) {
        const m = mats[0].nums;
        const c255 = (v: number) => Math.round(v * 255) & 0xff;
        const bgr = (r: number, gg: number, b: number, al: number) => (c255(r) | (c255(gg) << 8) | (c255(b) << 16) | ((c255(al) ^ 0xff) << 24)) >>> 0;
        const dif = [m[0] ?? 1, m[1] ?? 1, m[2] ?? 1, m[3] ?? 1];
        const power = Math.min(128, m[4] ?? 0);
        const spec = [m[5] ?? 0, m[6] ?? 0, m[7] ?? 0, 1];
        const emi = [m[8] ?? 0, m[9] ?? 0, m[10] ?? 0, 1];
        it.mat = { dif, amb: dif, spec, emi, power };
        it.diffuse = bgr(dif[0], dif[1], dif[2], dif[3]);
        it.emissive = bgr(emi[0], emi[1], emi[2], 1);
        it.specular = bgr(spec[0], spec[1], spec[2], 1);
        it.power = power;
        it.matSource = MS_FRAME;
        const tf = mats[0].kids.find((k) => k.type === 'TEXTUREFILENAME');
        let fname = (tf?.strs[0] ?? '').trim();
        if (fname) {
          if (!fname.includes('\\') && path) fname = path + '\\' + fname;
          const pic = await loadPic(fname);
          if (pic) it.texture[0] = this.texAdd(pic);
        }
      }
      const facenum = Math.min(mf.length, faceOld.length);
      if (matnum > 0 && facenum > 0) {
        const cols: number[][] = [];
        for (let j = 0; j < matnum; j++) cols.push(mats[j] ? matCol(mats[j]) : [1, 1, 1, 1]);
        it.matSource = MS_OBJECT;
        if (!cc) {
          cc = [];
          for (let j = 0; j < vertices; j++) cc.push(...cols[0]);
        }
        const used = new Array(vertices).fill(false);
        let pp = 0;
        for (let j = 0; j < facenum; j++) {
          let k = mf[j];
          if (k > matnum || k >= cols.length) k = 0;
          const col = cols[k];
          for (let l = faceOld[j] * 3; l > 0; l--) {
            const p2 = ff[pp];
            if (used[p2]) {
              if (cc[p2 * 4] !== col[0] || cc[p2 * 4 + 1] !== col[1] || cc[p2 * 4 + 2] !== col[2] || cc[p2 * 4 + 3] !== col[3]) {
                const nv = dup(p2);
                ff[pp] = nv;
                used[nv] = true;
                cc.splice(nv * 4, 4, ...col);
              }
            } else {
              used[p2] = true;
              cc.splice(p2 * 4, 4, ...col);
            }
            pp++;
          }
        }
      }
    }
    const mn = find('MESHNORMALS');
    if (mn) {
      const cnt = Math.trunc(mn.nums[0] ?? 0);
      const N = mn.nums.slice(1, 1 + cnt * 3);
      let q = 1 + cnt * 3;
      const nfOld = Math.trunc(mn.nums[q++] ?? 0);
      const NF: number[] = [];
      for (let i = 0; i < nfOld && q < mn.nums.length; i++) {
        const n0 = Math.trunc(mn.nums[q++]);
        if (n0 <= 0) continue;
        const idx = mn.nums.slice(q, q + n0).map((z) => (z >= cnt ? 0 : z));
        q += n0;
        let n = n0 - 2;
        if (n <= 0) n = 1;
        const m0 = idx[0];
        const m1v = n0 > 1 ? idx[1] : m0;
        const m2v = n0 > 2 ? idx[2] : m1v;
        NF.push(m0, m1v, m2v);
        for (let k = 3; k < n0; k++) NF.push(m0, NF[NF.length - 1], idx[k]);
      }
      const used = new Array(vv.length / 3).fill(false);
      const nf = Math.min(NF.length, ff.length);
      for (let i = 0; i < nf; i++) {
        const j = NF[i], k = ff[i];
        const nx = N[j * 3] ?? 0, ny = N[j * 3 + 1] ?? 0, nz = N[j * 3 + 2] ?? 1;
        if (used[k]) {
          if (Math.fround(nn[k * 3]) !== Math.fround(nx) || Math.fround(nn[k * 3 + 1]) !== Math.fround(ny) || Math.fround(nn[k * 3 + 2]) !== Math.fround(nz)) {
            const nv = dup(k);
            ff[i] = nv;
            nn[nv * 3] = nx;
            nn[nv * 3 + 1] = ny;
            nn[nv * 3 + 2] = nz;
            used[nv] = true;
          }
        } else {
          used[k] = true;
          nn[k * 3] = nx;
          nn[k * 3 + 1] = ny;
          nn[k * 3 + 2] = nz;
        }
      }
    }
    const g2 = new Geo(vv.length / 3, vv, faces, ff);
    g2.n = Float32Array.from(nn);
    g2.uv[0] = Float32Array.from(tt);
    if (cc) g2.col = Float32Array.from(cc);
    it.geo = g2;
    if (!mn) this.autoNormals(index, 0.5);
  }
}

// ------------------------------------------------------------ manažer vrcholů (D3DF_Used*)

class Used {
  private map: boolean[];
  private v: number[];
  private n: number[];
  private uvs: (number[] | null)[];
  private col: number[] | null;
  private f: Uint32Array;
  constructor(private g: Geo) {
    this.map = new Array(g.vn).fill(false);
    this.v = Array.from(g.v);
    this.n = Array.from(g.n);
    this.uvs = g.uv.map((u) => (u ? Array.from(u) : null));
    this.col = g.col ? Array.from(g.col) : null;
    this.f = g.f;
  }
  private dup(fi: number): number {
    const k = this.f[fi];
    const nv = this.v.length / 3;
    if (nv >= 0x10000) return -1;
    this.f[fi] = nv;
    this.v.push(this.v[k * 3], this.v[k * 3 + 1], this.v[k * 3 + 2]);
    this.n.push(this.n[k * 3], this.n[k * 3 + 1], this.n[k * 3 + 2]);
    for (const u of this.uvs) if (u) u.push(u[k * 2], u[k * 2 + 1]);
    if (this.col) this.col.push(this.col[k * 4], this.col[k * 4 + 1], this.col[k * 4 + 2], this.col[k * 4 + 3]);
    this.map.push(true);
    return nv;
  }
  normal(fi: number, x: number, y: number, z: number) {
    let k = this.f[fi];
    if (this.map[k]) {
      if (this.n[k * 3] === x && this.n[k * 3 + 1] === y && this.n[k * 3 + 2] === z) return;
      k = this.dup(fi);
      if (k < 0) return;
    }
    this.map[k] = true;
    this.n[k * 3] = x;
    this.n[k * 3 + 1] = y;
    this.n[k * 3 + 2] = z;
  }
  color(fi: number, c: number[]) {
    if (!this.col) this.col = new Array((this.v.length / 3) * 4).fill(1);
    let k = this.f[fi];
    const q = this.col;
    if (this.map[k]) {
      if (q[k * 4] === c[0] && q[k * 4 + 1] === c[1] && q[k * 4 + 2] === c[2] && q[k * 4 + 3] === c[3]) return;
      k = this.dup(fi);
      if (k < 0) return;
    }
    this.map[k] = true;
    for (let j = 0; j < 4; j++) this.col![k * 4 + j] = c[j];
  }
  uv(fi: number, u: number, v: number, stage: number) {
    if (!this.uvs[stage]) this.uvs[stage] = new Array((this.v.length / 3) * 2).fill(0);
    const t = this.uvs[stage]!;
    let k = this.f[fi];
    u = Math.fround(u);
    v = Math.fround(v);
    if (this.map[k]) {
      if (t[k * 2] === u && t[k * 2 + 1] === v) return;
      k = this.dup(fi);
      if (k < 0) return;
    }
    this.map[k] = true;
    this.uvs[stage]![k * 2] = u;
    this.uvs[stage]![k * 2 + 1] = v;
  }
  finish() {
    const g = this.g;
    g.vn = this.v.length / 3;
    g.v = Float32Array.from(this.v);
    g.n = Float32Array.from(this.n);
    g.uv = this.uvs.map((u) => (u ? Float32Array.from(u) : null));
    g.col = this.col ? Float32Array.from(this.col) : null;
    g.touch();
  }
}

function parseNum(s: string): number {
  const m = /^[-+]?(\d+[.,]?\d*|[.,]\d+)([eE][-+]?\d+)?/.exec(s.trim());
  return m ? parseFloat(m[0].replace(',', '.')) : 0;
}

function zoomRGB(src: Float32Array, w: number, h: number, w2: number, h2: number): Float32Array {
  const out = new Float32Array(w2 * h2 * 3);
  for (let y = 0; y < h2; y++)
    for (let x = 0; x < w2; x++) {
      const fx = ((x + 0.5) * w) / w2 - 0.5, fy = ((y + 0.5) * h) / h2 - 0.5;
      const x0 = Math.max(0, Math.min(w - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(h - 1, Math.floor(fy)));
      const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
      const ax = Math.min(1, Math.max(0, fx - x0)), ay = Math.min(1, Math.max(0, fy - y0));
      for (let c = 0; c < 3; c++) {
        const a = src[(y0 * w + x0) * 3 + c] * (1 - ax) + src[(y0 * w + x1) * 3 + c] * ax;
        const b = src[(y1 * w + x0) * 3 + c] * (1 - ax) + src[(y1 * w + x1) * 3 + c] * ax;
        out[(y * w2 + x) * 3 + c] = a * (1 - ay) + b * ay;
      }
    }
  return out;
}

// ------------------------------------------------------------ tabulky základních objektů

export const WALL_V = [-0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0];
export const WALL_F = [0, 1, 2, 2, 1, 3];
export const WALL_N = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];
export const WALL_T = [0, 0, 1, 0, 0, 1, 1, 1];
const S2D_V = [
  -0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0,
  0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5, 0.5,
  0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, -0.5, -0.5, 0,
  0, 0.5, 0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, -0.5, -0.5,
];
const S2D_F = [0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7, 8, 9, 10, 10, 9, 11, 12, 13, 14, 14, 13, 15];
const S2D_N = [
  0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
  1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
  0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
  -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
];
const S2D_T = [0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1];
const CUBE_V = [
  -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5,
  -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, -0.5,
  0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, -0.5, 0.5, -0.5, -0.5, 0.5,
  -0.5, 0.5, 0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5,
  0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5,
  -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5,
];
const CUBE_F = [0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7, 8, 9, 10, 10, 9, 11, 12, 13, 14, 14, 13, 15, 16, 17, 18, 18, 17, 19, 20, 21, 22, 22, 21, 23];
const CUBE_N = [
  0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
  0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
  0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
  -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
  1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
  0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
];
const T3 = 1 / 3, T23 = 2 / 3;
const CUBE_T = [
  T23, 0.5, 1, 0.5, T23, 1, 1, 1,
  0, 0.5, T3, 0.5, 0, 1, T3, 1,
  0, 0, T3, 0, 0, 0.5, T3, 0.5,
  T3, 0, T23, 0, T3, 0.5, T23, 0.5,
  T3, 0.5, T23, 0.5, T3, 1, T23, 1,
  T23, 0, 1, 0, T23, 0.5, 1, 0.5,
];

export { vxm };
