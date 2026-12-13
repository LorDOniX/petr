// Matice a vektory ve stylu Direct3D (řádkové vektory, matice po řádcích: m[r*4+c], _11 = m[0], _41 = m[12]).

export type M4 = Float64Array;

export function m1(): M4 {
  const m = new Float64Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

/** m = a × b (řádkové vektory: nejdřív a, potom b). */
export function mmul(a: M4, b: M4, out: M4 = new Float64Array(16)): M4 {
  for (let r = 0; r < 4; r++) {
    const a0 = a[r * 4], a1 = a[r * 4 + 1], a2 = a[r * 4 + 2], a3 = a[r * 4 + 3];
    for (let c = 0; c < 4; c++) out[r * 4 + c] = a0 * b[c] + a1 * b[4 + c] + a2 * b[8 + c] + a3 * b[12 + c];
  }
  return out;
}

/** Vektor × matice (bod, w = 1). */
export function vxm(x: number, y: number, z: number, m: M4): [number, number, number] {
  return [x * m[0] + y * m[4] + z * m[8] + m[12], x * m[1] + y * m[5] + z * m[9] + m[13], x * m[2] + y * m[6] + z * m[10] + m[14]];
}

/** Inverzní transpozice horní 3×3 části (pro normály), výsledek 3×3 po řádcích. */
export function normalMat(m: M4): Float32Array {
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  let det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-30) det = 1e-30;
  const k = 1 / det;
  // inverze (adjugát / det) a transpozice: řádky = kofaktory
  return new Float32Array([
    A * k, B * k, C * k,
    -(b * i - c * h) * k, (a * i - c * g) * k, -(a * h - b * g) * k,
    (b * f - c * e) * k, -(a * f - c * d) * k, (a * e - b * d) * k,
  ]);
}

/** Barva Petra (BGR, horní bajt = průhlednost) → RGBA 0..1 (BGRFloat). */
export function bgrFloat(c: number): [number, number, number, number] {
  const v = c >>> 0;
  return [(v & 255) / 255, ((v >>> 8) & 255) / 255, ((v >>> 16) & 255) / 255, (((v >>> 24) & 255) ^ 255) / 255];
}

export const PI2 = Math.PI * 2;
export const U45 = Math.PI / 4;
export const U90 = Math.PI / 2;
export const U135 = (Math.PI * 3) / 4;
export const U180 = Math.PI;
export const U225 = (Math.PI * 5) / 4;
export const U270 = (Math.PI * 3) / 2;
