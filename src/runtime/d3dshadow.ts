// Stíny ve 3D jako v Petrovi (BufD3D.cpp: PrepShadowPoint, D3DF_RendShadow; D3DX8.CPP: D3DX8Shadow, D3DX8Shadows):
// stínové těleso = kužel z obrysu objektu (hrany mezi osvícenou a neosvícenou ploškou) do bodu dopadu stínu,
// vykreslí se do stencil bufferu (přední strany +1, zadní −1) a místa s nenulovým stencilem se ztmaví na polovinu.
import { L_DIRECTIONAL, type D3D, type Frame, type Geo } from './d3d';
import { mmul, type M4 } from './d3dmath';

/** Hrany objektu pro hledání obrysu (podle ShadeVert/ShadeFace/ShadeEdge* v Petrovi). */
interface Edges {
  ver: number;
  vert: Float32Array; // svařené vrcholy (stejná poloha = jeden vrchol)
  face: Int32Array; // plošky nad svařenými vrcholy
  norm: Float32Array; // normály plošek
  ev: Int32Array; // hrana i: ev[2i] → ev[2i+1]
  en: Int32Array; // protilehlá hrana sousední plošky (−1 = není)
}

const edgeCache = new WeakMap<Geo, Edges>();

function edgesOf(g: Geo): Edges {
  const old = edgeCache.get(g);
  if (old && old.ver === g.ver) return old;
  const fn = g.fn;
  const map = new Map<string, number>();
  const vl: number[] = [];
  const face = new Int32Array(fn * 3);
  for (let i = 0; i < fn * 3; i++) {
    const s = g.f[i] * 3;
    const x = g.v[s], y = g.v[s + 1], z = g.v[s + 2];
    const k = x + ',' + y + ',' + z;
    let n = map.get(k);
    if (n === undefined) {
      n = vl.length / 3;
      vl.push(x, y, z);
      map.set(k, n);
    }
    face[i] = n;
  }
  const vert = Float32Array.from(vl);
  const norm = new Float32Array(fn * 3);
  for (let i = 0; i < fn; i++) {
    const a = face[i * 3] * 3, b = face[i * 3 + 1] * 3, c = face[i * 3 + 2] * 3;
    const ax = vert[b] - vert[a], ay = vert[b + 1] - vert[a + 1], az = vert[b + 2] - vert[a + 2];
    const bx = vert[c] - vert[b], by = vert[c + 1] - vert[b + 1], bz = vert[c + 2] - vert[b + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    let r = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (r === 0) {
      r = 1;
      ny = 1;
    }
    norm[i * 3] = nx / r;
    norm[i * 3 + 1] = ny / r;
    norm[i * 3 + 2] = nz / r;
  }
  // hrany plošky (v1,v2,v3): v1→v3, v3→v2, v2→v1 (pořadí jako v Petrovi)
  const ev = new Int32Array(fn * 6);
  for (let i = 0; i < fn; i++) {
    const v1 = face[i * 3], v2 = face[i * 3 + 1], v3 = face[i * 3 + 2];
    ev.set([v1, v3, v3, v2, v2, v1], i * 6);
  }
  // protilehlé hrany: společnou hranu mohou mít jen 2 plošky
  const n = fn * 3;
  const en = new Int32Array(n).fill(-1);
  const open = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const a = ev[2 * i], b = ev[2 * i + 1];
    const back = open.get(b + ',' + a);
    if (back && back.length) {
      const j = back.pop()!;
      en[i] = j;
      en[j] = i;
    } else {
      const k = a + ',' + b;
      const l = open.get(k);
      if (l) l.push(i);
      else open.set(k, [i]);
    }
  }
  const e = { ver: g.ver, vert, face, norm, ev, en };
  edgeCache.set(g, e);
  return e;
}

function inv4(m: M4): M4 {
  const r = new Float64Array(16);
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return r;
  det = 1 / det;
  r[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  r[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  r[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  r[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  r[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  r[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  r[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  r[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  r[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  r[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  r[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  r[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  r[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  r[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  r[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  r[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return r;
}

/** Stínové těleso objektu v jeho souřadnicích (trojúhelníky vrchol dopadu + hrana obrysu). */
interface Volume {
  key: string;
  tri: Float32Array;
  n: number;
  buf: WebGLBuffer | null;
  dirty: boolean;
}
const volCache = new WeakMap<Frame, Volume>();

/** Vektor dopadu stínu (PrepShadowPoint) – světové souřadnice, relativně k počátku objektu. */
function shadowPoint(d: D3D, it: Frame, pts: Map<Frame, [number, number, number]>): [number, number, number] {
  if (it.shadowParent && it.parent >= 0) {
    const par = d.F(it.parent);
    const pp = pts.get(par);
    if (pp && (pp[0] || pp[1] || pp[2])) {
      return [pp[0] - it.world[12] + par.world[12], pp[1] - it.world[13] + par.world[13], pp[2] - it.world[14] + par.world[14]];
    }
  }
  const l = d.F(2);
  let x = 0, y = -1, z = 0;
  if (l?.light) {
    if (l.light.type === L_DIRECTIONAL) {
      x = l.world[8];
      y = l.world[9];
      z = l.world[10];
    } else {
      x = it.world[12] - l.world[12];
      y = it.world[13] - l.world[13];
      z = it.world[14] - l.world[14];
    }
  }
  const k = it.shadowRange;
  return [x * k, y * k, z * k];
}

function volumeOf(it: Frame, g: Geo, posun: [number, number, number]): Volume {
  const w = it.world;
  const key = posun.join(',') + '|' + Array.prototype.join.call(w, ',') + '|' + g.ver + '|' + it.culling;
  const old = volCache.get(it);
  if (old && old.key === key) return old;
  // bod dopadu v souřadnicích objektu
  const iw = inv4(w);
  const wx = w[12] + posun[0], wy = w[13] + posun[1], wz = w[14] + posun[2];
  const px = wx * iw[0] + wy * iw[4] + wz * iw[8] + iw[12];
  const py = wx * iw[1] + wy * iw[5] + wz * iw[9] + iw[13];
  const pz = wx * iw[2] + wy * iw[6] + wz * iw[10] + iw[14];
  let sx = it.culling === 2 ? px : -px, sy = it.culling === 2 ? py : -py, sz = it.culling === 2 ? pz : -pz;
  const dd = Math.sqrt(sx * sx + sy * sy + sz * sz);
  if (dd) {
    sx /= dd;
    sy /= dd;
    sz /= dd;
  } else sy = -1;
  const e = edgesOf(g);
  const n = g.fn * 3;
  const s = new Uint8Array(n);
  for (let i = 0; i < g.fn; i++) {
    if (e.norm[i * 3] * sx + e.norm[i * 3 + 1] * sy + e.norm[i * 3 + 2] * sz >= 0) {
      for (let j = 0; j < 3; j++) {
        s[i * 3 + j] |= 1;
        const k = e.en[i * 3 + j];
        if (k >= 0) s[k] |= 2;
      }
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (s[i] !== 1) continue;
    const a = e.ev[2 * i] * 3, b = e.ev[2 * i + 1] * 3;
    out.push(px, py, pz, e.vert[a], e.vert[a + 1], e.vert[a + 2], e.vert[b], e.vert[b + 1], e.vert[b + 2]);
  }
  const v: Volume = { key, tri: Float32Array.from(out), n: out.length / 3, buf: old?.buf ?? null, dirty: true };
  if (old) old.buf = null;
  volCache.set(it, v);
  return v;
}

const VS = `#version 300 es
layout(location=0) in vec3 a_pos;
uniform mat4 u_m;
uniform int u_full;
void main() {
  if (u_full == 1) { gl_Position = vec4(a_pos.xy, 0.0, 1.0); return; }
  vec4 c = u_m * vec4(a_pos, 1.0);
  c.z = 2.0 * c.z - c.w;
  gl_Position = c;
}`;
const FS = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0.5, 0.5, 0.5, 0.5); }`;

export class ShadowPass {
  private prog: WebGLProgram;
  private uM: WebGLUniformLocation;
  private uFull: WebGLUniformLocation;
  private vao: WebGLVertexArrayObject;
  private quad: WebGLBuffer;
  private bufs: WebGLBuffer[] = [];

  destroy() {
    for (const b of this.bufs) this.gl.deleteBuffer(b);
    this.bufs = [];
  }

  constructor(private gl: WebGL2RenderingContext) {
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    this.prog = p;
    this.uM = gl.getUniformLocation(p, 'u_m')!;
    this.uFull = gl.getUniformLocation(p, 'u_full')!;
    this.vao = gl.createVertexArray()!;
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), gl.STATIC_DRAW);
  }

  /** Vykreslení stínů objektů (po skupině 7, před průhlednými objekty). */
  draw(d: D3D, items: Frame[], view: M4, proj: Float32Array, camInvert: boolean) {
    const gl = this.gl;
    if (!d.F(2)?.light) return; // stíny jen se světlem 0 (D3DL_IsValid(0))
    const pts = new Map<Frame, [number, number, number]>();
    const vols: [Frame, Volume][] = [];
    // rodič se obslouží před potomkem (vektor dopadu od rodiče)
    const set = new Set(items);
    const pointOf = (it: Frame): [number, number, number] => {
      let p = pts.get(it);
      if (p) return p;
      if (it.shadowParent && it.parent >= 0 && set.has(d.F(it.parent))) pointOf(d.F(it.parent));
      p = shadowPoint(d, it, pts);
      pts.set(it, p);
      return p;
    };
    for (const it of items) {
      const g = it.geo;
      if (!g || !g.fn) continue;
      const p = pointOf(it);
      const v = volumeOf(it, g, p);
      if (v.n) vols.push([it, v]);
    }
    if (!vols.length) return;
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0);
    gl.disable(gl.BLEND);
    gl.colorMask(false, false, false, false);
    gl.depthMask(false);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.STENCIL_TEST);
    gl.clearStencil(0);
    gl.stencilMask(0xff);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.stencilFunc(gl.ALWAYS, 1, 0xff);
    gl.enable(gl.CULL_FACE);
    gl.frontFace(gl.CW);
    gl.uniform1i(this.uFull, 0);
    const P = new Float64Array(proj);
    for (const [it, v] of vols) {
      if (!v.buf) {
        v.buf = gl.createBuffer()!;
        this.bufs.push(v.buf);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, v.buf);
      if (v.dirty) {
        gl.bufferData(gl.ARRAY_BUFFER, v.tri, gl.DYNAMIC_DRAW);
        v.dirty = false;
      }
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(this.uM, false, new Float32Array(mmul(mmul(it.world, view), P)));
      // přední strany +1, zadní strany −1 (SetD3DCullingKorig 1 a 2)
      gl.cullFace(camInvert ? gl.FRONT : gl.BACK);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR_WRAP);
      gl.drawArrays(gl.TRIANGLES, 0, v.n);
      gl.cullFace(camInvert ? gl.BACK : gl.FRONT);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.DECR_WRAP);
      gl.drawArrays(gl.TRIANGLES, 0, v.n);
    }
    // ztmavení míst ve stínu (barva × 0.5)
    gl.colorMask(true, true, true, true);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
    gl.uniform1i(this.uFull, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.disableVertexAttribArray(0);
    gl.bindVertexArray(null);
  }
}
