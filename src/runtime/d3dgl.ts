// Vykreslování 3D scény Petra přes WebGL2: napodobení pevné řetězce Direct3D 8
// (osvětlení po vrcholech, stupně textur, průhlednost, alfa test, mlha), jak ho používá D3DX8.CPP.
import {
  CMP_ALWAYS, D3D, MAXDW, MS_FRAME, MS_OBJECT, MS_PARENT, T_DECAL, T_GROUP, T_LENSFLARE, T_LIGHT, T_OBJECT, T_PICTURE,
  TOP_DISABLE, TOP_SELECTARG1, TA_TEXTURE, TA_CURRENT, ADR_WRAP,
  type Frame, type Geo, type Mat, type Tex,
} from './d3d';
import { bgrFloat, mmul, normalMat, vxm, type M4 } from './d3dmath';
import { ShadowPass } from './d3dshadow';

/** Počet podporovaných stupňů textur (Petr umí až 8, ukázky používají nejvýš 2). */
const NST = 4;
const NL = 8;

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_nrm;
layout(location=2) in vec4 a_col;
layout(location=3) in vec2 a_uv0;
layout(location=4) in vec2 a_uv1;
layout(location=5) in vec2 a_uv2;
layout(location=6) in vec2 a_uv3;
uniform mat4 u_wv;
uniform mat4 u_proj;
uniform mat3 u_nm;
uniform bool u_screen;
uniform vec2 u_vp;
uniform bool u_light;
uniform bool u_vcol;
uniform vec4 u_mdif;
uniform vec4 u_mamb;
uniform vec4 u_mspec;
uniform vec4 u_memi;
uniform float u_mpow;
uniform vec4 u_gamb;
uniform int u_nl;
uniform int u_ltype[${NL}];
uniform vec3 u_lpos[${NL}];
uniform vec3 u_ldir[${NL}];
uniform vec4 u_ldif[${NL}];
uniform vec3 u_latt[${NL}];
uniform vec2 u_lspot[${NL}];
uniform bool u_fogRange;
out vec4 v_dif;
out vec4 v_spec;
flat out vec4 v_difF;
flat out vec4 v_specF;
out vec2 v_uv0;
out vec2 v_uv1;
out vec2 v_uv2;
out vec2 v_uv3;
out float v_fogd;
void main() {
  v_uv0 = a_uv0; v_uv1 = a_uv1; v_uv2 = a_uv2; v_uv3 = a_uv3;
  vec4 dif;
  vec4 spec = vec4(0.0);
  if (u_screen) {
    gl_Position = vec4((a_pos.x + 0.5) / u_vp.x * 2.0 - 1.0, 1.0 - (a_pos.y + 0.5) / u_vp.y * 2.0, -1.0, 1.0);
    dif = u_vcol ? a_col : vec4(1.0);
    v_fogd = 0.0;
  } else {
    vec4 vp = u_wv * vec4(a_pos, 1.0);
    vec4 cp = u_proj * vp;
    cp.z = 2.0 * cp.z - cp.w;
    gl_Position = cp;
    vec3 P = vp.xyz;
    v_fogd = u_fogRange ? length(P) : abs(P.z);
    if (u_light) {
      vec3 N = normalize(u_nm * a_nrm);
      vec4 md = u_vcol ? a_col : u_mdif;
      vec4 ma = u_vcol ? a_col : u_mamb;
      vec3 V = -normalize(P);
      vec3 dsum = vec3(0.0);
      vec3 ssum = vec3(0.0);
      for (int i = 0; i < ${NL}; i++) {
        if (i >= u_nl) break;
        vec3 L;
        float att = 1.0;
        if (u_ltype[i] == 3) {
          L = -normalize(u_ldir[i]);
        } else {
          vec3 d = u_lpos[i] - P;
          float dist = length(d);
          if (dist > u_latt[i].x) continue;
          L = d / max(dist, 1e-7);
          att = 1.0 / (1.0 + u_latt[i].y * dist + u_latt[i].z * dist * dist);
          if (u_ltype[i] == 2) {
            float rho = dot(normalize(u_ldir[i]), -L);
            float ct = u_lspot[i].x;
            float cph = u_lspot[i].y;
            float s = rho > ct ? 1.0 : (rho <= cph ? 0.0 : (rho - cph) / max(ct - cph, 1e-7));
            att *= s;
          }
        }
        float nl = dot(N, L);
        if (nl > 0.0) {
          dsum += u_ldif[i].rgb * nl * att;
          if (u_mpow > 0.0) {
            vec3 H = normalize(L + V);
            ssum += u_ldif[i].rgb * pow(max(dot(N, H), 0.0), u_mpow) * att;
          }
        }
      }
      dif = vec4(clamp(u_memi.rgb + ma.rgb * u_gamb.rgb + md.rgb * dsum, 0.0, 1.0), clamp(md.a, 0.0, 1.0));
      spec = vec4(clamp(u_mspec.rgb * ssum, 0.0, 1.0), 0.0);
    } else {
      dif = u_vcol ? a_col : vec4(1.0);
    }
  }
  v_dif = dif;
  v_difF = dif;
  v_spec = spec;
  v_specF = spec;
}`;

const FS = `#version 300 es
precision highp float;
in vec4 v_dif;
in vec4 v_spec;
flat in vec4 v_difF;
flat in vec4 v_specF;
in vec2 v_uv0;
in vec2 v_uv1;
in vec2 v_uv2;
in vec2 v_uv3;
in float v_fogd;
uniform sampler2D u_t0;
uniform sampler2D u_t1;
uniform sampler2D u_t2;
uniform sampler2D u_t3;
uniform int u_nst;
uniform int u_cop[${NST}];
uniform int u_ca1[${NST}];
uniform int u_ca2[${NST}];
uniform int u_aop[${NST}];
uniform int u_aa1[${NST}];
uniform int u_aa2[${NST}];
uniform float u_bias[${NST}];
uniform vec4 u_tf;
uniform bool u_flat;
uniform int u_aref;
uniform bool u_fog;
uniform int u_fogType;
uniform vec3 u_fogP;
uniform vec3 u_fogCol;
out vec4 o_col;

vec4 argv(int a, vec4 cur, vec4 dif, vec4 tex, vec4 spec) {
  int s = a & 15;
  vec4 r = s == 0 ? dif : s == 1 ? cur : s == 2 ? tex : s == 3 ? u_tf : s == 4 ? spec : cur;
  if ((a & 16) != 0) r = vec4(1.0) - r;
  if ((a & 32) != 0) r = vec4(r.a);
  return r;
}

vec3 opc(int op, vec4 A, vec4 B, vec4 dif, vec4 tex, vec4 cur) {
  vec3 a = A.rgb;
  vec3 b = B.rgb;
  if (op == 2) return a;
  if (op == 3) return b;
  if (op == 4) return a * b;
  if (op == 5) return a * b * 2.0;
  if (op == 6) return a * b * 4.0;
  if (op == 7) return a + b;
  if (op == 8) return a + b - 0.5;
  if (op == 9) return (a + b - 0.5) * 2.0;
  if (op == 10) return a - b;
  if (op == 11) return a + b - a * b;
  if (op == 12) return mix(b, a, dif.a);
  if (op == 13) return mix(b, a, tex.a);
  if (op == 14) return mix(b, a, u_tf.a);
  if (op == 15) return a + b * (1.0 - tex.a);
  if (op == 16) return mix(b, a, cur.a);
  if (op == 18) return a + A.a * b;
  if (op == 19) return a * b + A.a;
  if (op == 20) return (1.0 - A.a) * b + a;
  if (op == 21) return (1.0 - a) * b + A.a;
  if (op == 24) return vec3(clamp(4.0 * dot(a - 0.5, b - 0.5), 0.0, 1.0));
  if (op == 25 || op == 26) return a * b;
  return a;
}

float opa(int op, float a, float b, vec4 dif, vec4 tex, vec4 cur) {
  if (op == 2) return a;
  if (op == 3) return b;
  if (op == 4) return a * b;
  if (op == 5) return a * b * 2.0;
  if (op == 6) return a * b * 4.0;
  if (op == 7) return a + b;
  if (op == 8) return a + b - 0.5;
  if (op == 9) return (a + b - 0.5) * 2.0;
  if (op == 10) return a - b;
  if (op == 11) return a + b - a * b;
  if (op == 12) return mix(b, a, dif.a);
  if (op == 13) return mix(b, a, tex.a);
  if (op == 14) return mix(b, a, u_tf.a);
  if (op == 15) return a + b * (1.0 - tex.a);
  if (op == 16) return mix(b, a, cur.a);
  if (op >= 18 && op <= 21) return a * b;
  if (op == 25 || op == 26) return a * b;
  return a;
}

void main() {
  vec4 dif = u_flat ? v_difF : v_dif;
  vec4 spec = u_flat ? v_specF : v_spec;
  vec4 cur = dif;
  for (int i = 0; i < ${NST}; i++) {
    if (i >= u_nst) break;
    vec4 tex = i == 0 ? texture(u_t0, v_uv0, u_bias[0]) : i == 1 ? texture(u_t1, v_uv1, u_bias[1]) : i == 2 ? texture(u_t2, v_uv2, u_bias[2]) : texture(u_t3, v_uv3, u_bias[3]);
    vec4 c1 = argv(u_ca1[i], cur, dif, tex, spec);
    vec4 c2 = argv(u_ca2[i], cur, dif, tex, spec);
    vec4 a1 = argv(u_aa1[i], cur, dif, tex, spec);
    vec4 a2 = argv(u_aa2[i], cur, dif, tex, spec);
    vec3 rc = opc(u_cop[i], c1, c2, dif, tex, cur);
    float ra = u_aop[i] == 1 ? cur.a : opa(u_aop[i], a1.a, a2.a, dif, tex, cur);
    cur = clamp(vec4(rc, ra), 0.0, 1.0);
  }
  vec4 col = vec4(clamp(cur.rgb + spec.rgb, 0.0, 1.0), cur.a);
  if (u_aref > 0 && floor(col.a * 255.0 + 0.5) < float(u_aref)) discard;
  if (u_fog) {
    float d = v_fogd;
    float f;
    if (u_fogType == 0) f = (u_fogP.y - d) / max(u_fogP.y - u_fogP.x, 1e-7);
    else if (u_fogType == 1) f = exp(-u_fogP.z * d);
    else f = exp(-(u_fogP.z * d) * (u_fogP.z * d));
    f = clamp(f, 0.0, 1.0);
    col.rgb = mix(u_fogCol, col.rgb, f);
  }
  o_col = col;
}`;

interface GeoGL {
  ver: number;
  vao: WebGLVertexArrayObject;
  bufs: WebGLBuffer[];
  uv: (WebGLBuffer | null)[];
  hasCol: boolean;
  idx: WebGLBuffer;
  idxFlat: WebGLBuffer;
  idxLine: WebGLBuffer;
  nIdx: number;
  nLine: number;
}

interface TexGL {
  tex: WebGLTexture;
  smooth: number;
  canvas: HTMLCanvasElement;
  maxLevel: number;
}

/** Příprava obrázku na texturu jako CPicture::InitTexture: stín = černá, rozměry na mocninu 2 (zjemnění). */
function textureImage(src: HTMLCanvasElement, smooth: number): HTMLCanvasElement {
  const trueTex = (src as any).__trueTex === true;
  const w0 = src.width, h0 = src.height;
  let nw = trueTex ? w0 : Math.max(1, Math.round(w0 / smooth));
  let nh = trueTex ? h0 : Math.max(1, Math.round(h0 / smooth));
  const pow2 = (n: number) => {
    const k = Math.floor((n * 3 + 2) / 4);
    let r = 1;
    while (r < k) r <<= 1;
    return r;
  };
  nw = Math.min(4096, pow2(nw));
  nh = Math.min(4096, pow2(nh));
  let base: HTMLCanvasElement = src;
  if (!trueTex) {
    // stín (průhlednost 80 u černé) → neprůhledná černá, průhledné body černé
    const c = document.createElement('canvas');
    c.width = w0;
    c.height = h0;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(src, 0, 0);
    const im = x.getImageData(0, 0, w0, h0);
    const d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a === 255) continue;
      if (a === 0) {
        d[i] = d[i + 1] = d[i + 2] = 0;
      } else if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 0) d[i + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    base = c;
  }
  if (nw === w0 && nh === h0) return base;
  const c2 = document.createElement('canvas');
  c2.width = nw;
  c2.height = nh;
  const x2 = c2.getContext('2d')!;
  x2.imageSmoothingEnabled = true;
  x2.imageSmoothingQuality = 'high';
  x2.drawImage(base, 0, 0, nw, nh);
  return c2;
}

const BLEND = (gl: WebGL2RenderingContext) => [
  gl.ZERO, gl.ONE, gl.SRC_COLOR, gl.ONE_MINUS_SRC_COLOR, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA,
  gl.DST_COLOR, gl.ONE_MINUS_DST_COLOR, gl.DST_ALPHA, gl.ONE_MINUS_DST_ALPHA, gl.SRC_ALPHA_SATURATE,
];

export class D3DRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private samplers = new Map<string, WebGLSampler>();
  private white: WebGLTexture;
  private picVao: WebGLVertexArrayObject;
  private picBuf: WebGLBuffer[];
  private picIdx: WebGLBuffer;
  private blend: number[];
  private geos = new Set<Geo>();
  private lost = false;
  /** Velikost renderovací plochy v bodech okna (D3DWidth/D3DHeight). */
  w = 0;
  h = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'stage-3d';
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true, stencil: true, preserveDrawingBuffer: true, premultipliedAlpha: false });
    if (!gl) throw new Error('Prohlížeč nepodporuje WebGL2 (3D grafika)');
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('3D shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('3D shader: ' + gl.getProgramInfoLog(p));
    this.prog = p;
    gl.useProgram(p);
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i)!;
      const name = info.name.replace(/\[0\]$/, '');
      this.u[name] = gl.getUniformLocation(p, info.name);
    }
    for (let i = 0; i < NST; i++) gl.uniform1i(this.u['u_t' + i], i);
    this.white = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.white);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.blend = BLEND(gl);
    // buffer pro obrázky v souřadnicích obrazovky
    this.picVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.picVao);
    this.picBuf = [];
    const mk = (loc: number, size: number) => {
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      this.picBuf.push(b);
    };
    mk(0, 3);
    mk(2, 4);
    for (let s = 0; s < NST; s++) mk(3 + s, 2);
    this.picIdx = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.picIdx);
    gl.bindVertexArray(null);
    gl.vertexAttrib3f(1, 0, 0, -1);
    this.shadow = new ShadowPass(gl);
  }
  private shadow: ShadowPass;

  destroy() {
    this.shadow.destroy();
    for (const g of this.geos) this.freeGeo(g);
    this.geos.clear();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }

  /** Uvolnění textury (volá se při zrušení textury ve scéně). */
  freeTex(t: Tex) {
    const tg = t.gl as TexGL | null;
    if (tg) this.gl.deleteTexture(tg.tex);
    t.gl = null;
  }

  private freeGeo(g: Geo) {
    const gg = g.gl as GeoGL | null;
    if (!gg) return;
    const gl = this.gl;
    for (const b of gg.bufs) gl.deleteBuffer(b);
    gl.deleteBuffer(gg.idx);
    gl.deleteBuffer(gg.idxFlat);
    gl.deleteBuffer(gg.idxLine);
    gl.deleteVertexArray(gg.vao);
    g.gl = null;
  }

  // ------------------------------------------------------------ buffery

  private geoGL(g: Geo): GeoGL {
    let gg = g.gl as GeoGL | null;
    if (gg && gg.ver === g.ver) return gg;
    if (gg) this.freeGeo(g);
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const bufs: WebGLBuffer[] = [];
    const attr = (loc: number, size: number, data: Float32Array) => {
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      bufs.push(b);
      return b;
    };
    attr(0, 3, g.v.length >= g.vn * 3 ? g.v : padded(g.v, g.vn * 3));
    attr(1, 3, g.n.length >= g.vn * 3 ? g.n : padded(g.n, g.vn * 3));
    const hasCol = !!g.col;
    if (g.col) attr(2, 4, g.col.length >= g.vn * 4 ? g.col : padded(g.col, g.vn * 4));
    else gl.disableVertexAttribArray(2);
    const uv: (WebGLBuffer | null)[] = [];
    let last: Float32Array | null = null;
    for (let s = 0; s < NST; s++) {
      const u: Float32Array | null = g.uv[s] ?? last;
      if (u) {
        last = u;
        uv.push(attr(3 + s, 2, u.length >= g.vn * 2 ? u : padded(u, g.vn * 2)));
      } else {
        gl.disableVertexAttribArray(3 + s);
        uv.push(null);
      }
    }
    const nIdx = g.fn * 3;
    const f = new Uint32Array(nIdx);
    const ff = new Uint32Array(nIdx);
    const lines = new Uint32Array(nIdx * 2);
    for (let i = 0; i < nIdx; i += 3) {
      const a = Math.min(g.f[i], g.vn - 1), b = Math.min(g.f[i + 1], g.vn - 1), c = Math.min(g.f[i + 2], g.vn - 1);
      f[i] = a;
      f[i + 1] = b;
      f[i + 2] = c;
      // plošné stínování: barva podle prvního vrcholu (jako Direct3D) → v OpenGL rozhoduje poslední
      ff[i] = b;
      ff[i + 1] = c;
      ff[i + 2] = a;
      lines.set([b, c, c, a, a, b], i * 2);
    }
    const ib = (d: Uint32Array) => {
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d, gl.STATIC_DRAW);
      return b;
    };
    const idxLine = ib(lines);
    const idxFlat = ib(ff);
    const idx = ib(f);
    gl.bindVertexArray(null);
    gg = { ver: g.ver, vao, bufs, uv, hasCol, idx, idxFlat, idxLine, nIdx, nLine: nIdx * 2 };
    g.gl = gg;
    this.geos.add(g);
    return gg;
  }

  private texGL(t: Tex, smooth: number): WebGLTexture {
    const gl = this.gl;
    let tg = t.gl as TexGL | null;
    if (tg && tg.canvas === t.canvas && tg.smooth === smooth) {
      const ml = t.mipMaps > 0 ? t.mipMaps - 1 : 1000;
      if (ml !== tg.maxLevel) {
        gl.bindTexture(gl.TEXTURE_2D, tg.tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, ml);
        tg.maxLevel = ml;
      }
      return tg.tex;
    }
    if (tg) gl.deleteTexture(tg.tex);
    const img = textureImage(t.canvas, smooth);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    const ml = t.mipMaps > 0 ? t.mipMaps - 1 : 1000;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, ml);
    tg = { tex, smooth, canvas: t.canvas, maxLevel: ml };
    t.gl = tg;
    return tex;
  }

  private sampler(adrU: number, adrV: number, mag: boolean, min: boolean, mip: boolean): WebGLSampler {
    const key = adrU + ',' + adrV + ',' + +mag + +min + +mip;
    let s = this.samplers.get(key);
    if (s) return s;
    const gl = this.gl;
    s = gl.createSampler()!;
    const adr = (a: number) => (a === 2 || a === 5 ? gl.MIRRORED_REPEAT : a === 3 || a === 4 ? gl.CLAMP_TO_EDGE : gl.REPEAT);
    gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, adr(adrU));
    gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, adr(adrV));
    gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, mag ? gl.LINEAR : gl.NEAREST);
    gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, min ? (mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR) : mip ? gl.NEAREST_MIPMAP_LINEAR : gl.NEAREST);
    this.samplers.set(key, s);
    return s;
  }

  // ------------------------------------------------------------ vykreslení scény

  /** Velikost renderovací plochy: logické body (w × h) a rozlišení plátna (násobek k). */
  setSize(w: number, h: number, k: number) {
    this.w = w;
    this.h = h;
    const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
  }

  render(d: D3D) {
    if (this.lost || this.w <= 0 || this.h <= 0) return;
    const gl = this.gl;
    const W = this.w, H = this.h;
    d.updateMatrices();
    const view = d.viewMatrix;
    const cam = d.F(1);
    const camInvert = (cam.sx < 0) !== (cam.sy < 0);
    const proj = this.projMatrix(d, W, H);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    const U = this.u;
    gl.uniformMatrix4fv(U.u_proj, false, proj);
    gl.uniform2f(U.u_vp, W, H);
    const amb = bgrFloat(d.ambient);
    gl.uniform4f(U.u_gamb, amb[0], amb[1], amb[2], amb[3]);
    // světla (pohledové souřadnice)
    const lt: number[] = [], lpos: number[] = [], ldir: number[] = [], ldif: number[] = [], latt: number[] = [], lspot: number[] = [];
    for (const it of d.frames) {
      if (!it || it.type !== T_LIGHT || !it.light || !it.visible || lt.length >= NL) continue;
      const l = it.light;
      const w = it.world;
      const p = vxm(w[12], w[13], w[14], view);
      const dx = w[8] * view[0] + w[9] * view[4] + w[10] * view[8];
      const dy = w[8] * view[1] + w[9] * view[5] + w[10] * view[9];
      const dz = w[8] * view[2] + w[9] * view[6] + w[10] * view[10];
      const c = bgrFloat(l.diffuse);
      const k = l.intens;
      lt.push(l.type);
      lpos.push(...p);
      ldir.push(dx, dy, dz);
      ldif.push(c[0] * k, c[1] * k, c[2] * k, c[3] * k);
      latt.push(l.range, l.att1, l.att2);
      const phi = Math.max(l.theta, l.phi);
      lspot.push(Math.cos(l.theta / 2), Math.cos(phi / 2));
    }
    gl.uniform1i(U.u_nl, lt.length);
    if (lt.length) {
      gl.uniform1iv(U.u_ltype, lt);
      gl.uniform3fv(U.u_lpos, lpos);
      gl.uniform3fv(U.u_ldir, ldir);
      gl.uniform4fv(U.u_ldif, ldif);
      gl.uniform3fv(U.u_latt, latt);
      gl.uniform2fv(U.u_lspot, lspot);
    }
    // mlha
    const fogOn = d.fogColor !== MAXDW;
    const fc = bgrFloat(d.fogColor === MAXDW ? 0 : d.fogColor);
    gl.uniform3f(U.u_fogCol, fc[0], fc[1], fc[2]);
    gl.uniform1i(U.u_fogType, d.fogType);
    gl.uniform3f(U.u_fogP, d.fogStart, d.fogEnd, d.fogDens);
    gl.uniform1i(U.u_fogRange, d.fogKorig ? 1 : 0);

    // vymazání pozadí
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);
    if (d.backText) {
      this.drawBack(d, d.backText, W, H);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    } else if (d.backCol !== MAXDW - 1) {
      if (d.backCol !== MAXDW) {
        const b = bgrFloat(d.backCol);
        gl.clearColor(b[0], b[1], b[2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      } else gl.clear(gl.DEPTH_BUFFER_BIT);
    }

    // seznamy objektů k renderování (D3DF_Render)
    const groups: Frame[][] = Array.from({ length: 16 }, () => []);
    const cw = cam.world;
    const visit = (i: number, parMat: Mat, parDif: number, parText: Tex | null) => {
      const it = d.F(i);
      if (!it.visible) return;
      const sx = it.world[12] - cw[12], sy = it.world[13] - cw[13], sz = it.world[14] - cw[14];
      const r = Math.fround(sx * sx + sy * sy + sz * sz);
      if (it.type !== T_PICTURE && !(r >= it.lodMin2 && r < it.lodMax2)) return;
      if (it.type === T_DECAL || it.type === T_OBJECT || it.type === T_GROUP || it.type === T_LENSFLARE) {
        it.parMat = parMat;
        it.parDif = parDif;
        it.parText = parText;
        if (it.type !== T_GROUP && it.geo && it.geo.vn > 0 && it.geo.fn > 0) {
          if (it.autoMap) d.textMap(it.autoMap, it);
          groups[Math.max(0, Math.min(15, it.rendGroup))].push(it);
        }
      } else if (it.type === T_PICTURE && it.geo) {
        it.parMat = parMat;
        it.parDif = parDif;
        it.parText = parText;
        groups[Math.max(0, Math.min(15, it.rendGroup))].push(it);
      }
      if (it.child >= 0) {
        if (it.matSource === MS_FRAME) {
          parMat = it.mat;
          parDif = it.diffuse;
        }
        if (it.matSource !== MS_PARENT || it.texture[0]) parText = it.texture[0];
        for (let c = it.child; c >= 0; c = d.F(c).next) visit(c, parMat, parDif, parText);
      }
    };
    const sc = d.F(0);
    {
      let parMat = sc.mat, parDif = sc.diffuse, parText = sc.texture[0];
      if (sc.matSource === MS_FRAME) {
        parMat = sc.mat;
        parDif = sc.diffuse;
      }
      for (let c = sc.child; c >= 0; c = d.F(c).next) visit(c, parMat, parDif, parText);
    }

    const dr = d.back - d.front;
    for (let g = 0; g < 16; g++) {
      const list = groups[g];
      if (list.length > 1 && d.rendSort[g]) {
        for (const it of list) {
          let dx = 0, dy = 0, dz = 0;
          if (it.type === T_PICTURE || it.type === T_LENSFLARE) dz = it.tz;
          else {
            dx = it.world[12] - cw[12];
            dy = it.world[13] - cw[13];
            dz = it.world[14] - cw[14];
          }
          it.dist = Math.round(((dx * dx + dy * dy + dz * dz) / (dr * dr)) * 0x04000000);
        }
        list.sort((a, b) => b.dist - a.dist);
      }
      for (const it of list) this.render1(d, it, view, camInvert, fogOn, W, H);
      // stíny po poslední skupině neprůhledných objektů (RENDTRANS−1)
      if (g === 7) {
        const sh: Frame[] = [];
        for (let k = 0; k <= 7; k++) for (const it of groups[k]) if (it.shadowRange > 0 && it.type !== T_PICTURE && it.type !== T_LENSFLARE) sh.push(it);
        if (sh.length) {
          this.shadow.draw(d, sh, view, proj, camInvert);
          gl.useProgram(this.prog);
        }
      }
    }
    gl.bindVertexArray(null);
  }

  /** Projekční matice (AktProjMatrix pro DirectX). */
  private projMatrix(d: D3D, W: number, H: number): Float32Array {
    let front = Math.abs(d.front), back = Math.abs(d.back);
    if (back < front) [front, back] = [back, front];
    const eps = 0.0078125;
    if (front < eps) front = eps;
    if (back - front < eps) back = front + eps;
    const front2 = front / 4;
    const m = new Float32Array(16);
    if (d.projection === 1 || d.projection === 3) {
      const q = 1 / (back - front2);
      m[10] = q;
      m[14] = -q * front2;
      m[15] = 1;
      m[11] = 0;
      front = 1;
    } else {
      const q = back / (back - front2);
      m[10] = q;
      m[14] = -q * front2;
      m[15] = 0;
      m[11] = 1;
    }
    const k = H / W;
    m[0] = front * (1 + k);
    m[5] = front * (1 + 1 / k);
    if (d.projection >= 2) {
      m[10] = -m[10];
      m[11] = -m[11];
    }
    return m;
  }

  private drawBack(d: D3D, t: Tex, W: number, H: number) {
    const gl = this.gl;
    const U = this.u;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.uniform1i(U.u_screen, 1);
    gl.uniform1i(U.u_light, 0);
    gl.uniform1i(U.u_vcol, 0);
    gl.uniform1i(U.u_fog, 0);
    gl.uniform1i(U.u_aref, 0);
    gl.uniform1i(U.u_flat, 0);
    gl.uniform1i(U.u_nst, 1);
    gl.uniform1iv(U.u_cop, [TOP_SELECTARG1, 1, 1, 1]);
    gl.uniform1iv(U.u_ca1, [TA_TEXTURE, 2, 2, 2]);
    gl.uniform1iv(U.u_ca2, [TA_CURRENT, 1, 1, 1]);
    gl.uniform1iv(U.u_aop, [TOP_SELECTARG1, 1, 1, 1]);
    gl.uniform1iv(U.u_aa1, [TA_TEXTURE, 2, 2, 2]);
    gl.uniform1iv(U.u_aa2, [TA_CURRENT, 1, 1, 1]);
    gl.uniform1fv(U.u_bias, [0, 0, 0, 0]);
    const filt = d.F(0).mag[0] && d.magGlobal;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texGL(t, d.smooth));
    gl.bindSampler(0, this.sampler(ADR_WRAP, ADR_WRAP, filt, filt, false));
    const x0 = -0.5, y0 = -0.5, x1 = W - 0.5, y1 = H - 0.5;
    this.drawScreen([x0, y0, 0, x1, y0, 0, x0, y1, 0, x1, y1, 0], null, [0, 0, 1, 0, 0, 1, 1, 1], [0, 1, 2, 2, 1, 3]);
  }

  private drawScreen(pos: number[], col: Float32Array | null, uv: ArrayLike<number> | (Float32Array | null)[], idx: ArrayLike<number>, lines = false) {
    const gl = this.gl;
    gl.bindVertexArray(this.picVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.picBuf[0]);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.DYNAMIC_DRAW);
    if (col) {
      gl.enableVertexAttribArray(2);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.picBuf[1]);
      gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);
    } else {
      gl.disableVertexAttribArray(2);
      gl.vertexAttrib4f(2, 1, 1, 1, 1);
    }
    const uvs = Array.isArray(uv) && (uv.length === 0 || uv[0] === null || uv[0] instanceof Float32Array) ? (uv as (Float32Array | null)[]) : [uv as ArrayLike<number>];
    let last: ArrayLike<number> | null = null;
    for (let s = 0; s < NST; s++) {
      const u: ArrayLike<number> | null = (uvs[s] as ArrayLike<number> | null | undefined) ?? last;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.picBuf[2 + s]);
      if (u) {
        last = u;
        gl.bufferData(gl.ARRAY_BUFFER, u instanceof Float32Array ? u : new Float32Array(u), gl.DYNAMIC_DRAW);
      } else gl.bufferData(gl.ARRAY_BUFFER, new Float32Array((pos.length / 3) * 2), gl.DYNAMIC_DRAW);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.picIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.DYNAMIC_DRAW);
    gl.drawElements(lines ? gl.LINES : gl.TRIANGLES, idx.length, gl.UNSIGNED_INT, 0);
  }

  /** Vykreslení jednoho objektu (D3DF_Render1 + D3DX8Render). */
  private render1(d: D3D, it: Frame, view: M4, camInvert: boolean, fogOn: boolean, W: number, H: number) {
    const gl = this.gl;
    const U = this.u;
    const g = it.geo!;
    const isFlare = it.type === T_LENSFLARE;
    const isPic = it.type === T_PICTURE || isFlare;
    const mat = it.matSource === MS_PARENT ? it.parMat : it.mat;

    // stupně textur
    const cop: number[] = [], ca1: number[] = [], ca2: number[] = [], aop: number[] = [], aa1: number[] = [], aa2: number[] = [], bias: number[] = [];
    let nst = 0;
    for (let i = 0; i < NST; i++) {
      let colorop = it.colorOp[i];
      let tex: Tex | null = it.texture[i];
      if (colorop !== TOP_DISABLE) {
        if (!it.useText[i]) tex = null;
        else if (i === 0 && it.matSource === MS_PARENT && !tex) tex = it.parText;
        if (!tex && it.useText[i]) colorop = TOP_DISABLE;
      } else tex = null;
      if (colorop === TOP_DISABLE) break;
      gl.activeTexture(gl.TEXTURE0 + i);
      if (tex) {
        gl.bindTexture(gl.TEXTURE_2D, this.texGL(tex, d.smooth));
        gl.bindSampler(i, this.sampler(it.addrU[i], it.addrV[i], it.mag[i] && d.magGlobal, it.min[i] && d.minGlobal, it.mip[i] && d.mipGlobal));
      } else {
        gl.bindTexture(gl.TEXTURE_2D, this.white);
        gl.bindSampler(i, null);
      }
      cop.push(colorop);
      ca1.push(it.colorArg1[i]);
      ca2.push(it.colorArg2[i]);
      aop.push(it.alphaOp[i]);
      aa1.push(it.alphaArg1[i]);
      aa2.push(it.alphaArg2[i]);
      bias.push(it.bias[i]);
      nst++;
    }
    while (cop.length < NST) {
      cop.push(1);
      ca1.push(2);
      ca2.push(1);
      aop.push(1);
      aa1.push(2);
      aa2.push(1);
      bias.push(0);
    }
    gl.uniform1i(U.u_nst, nst);
    gl.uniform1iv(U.u_cop, cop);
    gl.uniform1iv(U.u_ca1, ca1);
    gl.uniform1iv(U.u_ca2, ca2);
    gl.uniform1iv(U.u_aop, aop);
    gl.uniform1iv(U.u_aa1, aa1);
    gl.uniform1iv(U.u_aa2, aa2);
    gl.uniform1fv(U.u_bias, bias);
    const tf = bgrFloat(it.tfactor);
    gl.uniform4f(U.u_tf, tf[0], tf[1], tf[2], tf[3]);

    // hloubka
    const zwrite = it.zwrite;
    let ztest = it.ztest;
    if (ztest === CMP_ALWAYS && !zwrite) ztest = 0;
    gl.depthMask(zwrite);
    if (ztest === 0) gl.disable(gl.DEPTH_TEST);
    else {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc([gl.NEVER, gl.NEVER, gl.LESS, gl.EQUAL, gl.LEQUAL, gl.GREATER, gl.NOTEQUAL, gl.GEQUAL, gl.ALWAYS][ztest] ?? gl.LEQUAL);
    }

    // přepínače
    const fill = isPic ? true : it.wire && d.wireGlobal;
    const lighting = it.lighton && d.lightGlobal;
    const shades = it.shades && d.shadesGlobal;
    let culling = it.culling;
    if (!isPic && camInvert && culling !== 0) culling ^= 3;
    if (culling === 0) gl.disable(gl.CULL_FACE);
    else {
      gl.enable(gl.CULL_FACE);
      gl.frontFace(gl.CW);
      gl.cullFace(culling === 1 ? gl.BACK : gl.FRONT);
    }
    gl.uniform1i(U.u_fog, fogOn && !isPic ? 1 : 0);
    gl.uniform1i(U.u_light, lighting && !isPic ? 1 : 0);
    gl.uniform1i(U.u_flat, shades ? 0 : 1);

    // automatická barva při vypnutém osvětlení (D3DF_GenAutoCol)
    if (!lighting) {
      let dif = it.matSource === MS_PARENT ? it.parDif : it.diffuse;
      if ((g.autoCol !== MAXDW && g.autoCol !== dif) || (g.autoCol === MAXDW && !g.col)) {
        if (dif === MAXDW) dif--;
        g.autoCol = dif;
        const c = bgrFloat(dif);
        const a = new Float32Array(g.vn * 4);
        for (let i = 0; i < g.vn; i++) a.set(c, i * 4);
        g.col = a;
        g.touch();
      }
    }
    const vcol = !!g.col && (it.matSource === MS_OBJECT || !lighting);
    gl.uniform1i(U.u_vcol, vcol ? 1 : 0);
    gl.uniform4fv(U.u_mdif, mat.dif);
    gl.uniform4fv(U.u_mamb, mat.amb);
    gl.uniform4fv(U.u_mspec, mat.spec);
    gl.uniform4fv(U.u_memi, mat.emi);
    gl.uniform1f(U.u_mpow, mat.power);

    // průhlednost a alfa test
    if (it.isBlend) {
      gl.enable(gl.BLEND);
      gl.blendFunc(this.blend[it.srcBlend] ?? gl.ONE, this.blend[it.dstBlend] ?? gl.ZERO);
    } else gl.disable(gl.BLEND);
    gl.uniform1i(U.u_aref, it.alphaRef2);

    if (isPic) {
      // vrcholy v souřadnicích obrazovky
      const sinZ = Math.sin(it.rz), cosZ = Math.cos(it.rz);
      const sinz1 = (sinZ * H) / W, sinz2 = (sinZ * W) / H;
      let sx = it.tx, sy = it.ty;
      if (isFlare) {
        const w = it.world;
        const vv = vxm(w[12], w[13], w[14], view);
        const wh2 = Math.sqrt(W / H);
        if (vv[2] > 0.001) {
          sx = ((vv[0] / vv[2]) * it.sz) / wh2;
          sy = (vv[1] / vv[2]) * it.sz * wh2;
        } else sx = sy = -1;
      }
      const pos: number[] = [];
      for (let i = 0; i < g.vn; i++) {
        const x = g.v[i * 3] * it.sx, y = g.v[i * 3 + 1] * it.sy;
        pos.push((x * cosZ - y * sinz1 + sx + 0.5) * W - 0.5, (0.5 - (x * sinz2 + y * cosZ) - sy) * H - 0.5, 0);
      }
      gl.uniform1i(U.u_screen, 1);
      const idx = Array.from(shades ? g.f.subarray(0, g.fn * 3) : rotTri(g.f, g.fn));
      this.drawScreen(pos, vcol ? g.col : null, g.uv.slice(0, NST), idx);
      return;
    }

    gl.uniform1i(U.u_screen, 0);
    const wv = mmul(it.world, view);
    gl.uniformMatrix4fv(U.u_wv, false, new Float32Array(wv));
    gl.uniformMatrix3fv(U.u_nm, false, normalMat(wv));
    const gg = this.geoGL(g);
    gl.bindVertexArray(gg.vao);
    if (!gg.hasCol) gl.vertexAttrib4f(2, 1, 1, 1, 1);
    if (fill) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, shades ? gg.idx : gg.idxFlat);
      gl.drawElements(gl.TRIANGLES, gg.nIdx, gl.UNSIGNED_INT, 0);
    } else {
      gl.disable(gl.CULL_FACE);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gg.idxLine);
      gl.drawElements(gl.LINES, gg.nLine, gl.UNSIGNED_INT, 0);
    }
  }
}

function padded(a: Float32Array, n: number): Float32Array {
  const r = new Float32Array(n);
  r.set(a.subarray(0, Math.min(a.length, n)));
  return r;
}

function rotTri(f: Uint32Array, fn: number): Uint32Array {
  const r = new Uint32Array(fn * 3);
  for (let i = 0; i < fn * 3; i += 3) {
    r[i] = f[i + 1];
    r[i + 1] = f[i + 2];
    r[i + 2] = f[i];
  }
  return r;
}
