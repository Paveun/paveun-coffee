import { DataUtils } from "three";
import { distanceKernel, packedDistanceKernel } from "./kernels";

const INF = 1e20;

// Exact squared Euclidean distance transform along one row or column
// (Felzenszwalb & Huttenlocher). `scale` is the squared spacing of samples.
function transform1d(grid: Float64Array, offset: number, stride: number, length: number,
  scale: number, f: Float64Array, v: Int32Array, z: Float64Array) {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  f[0] = grid[offset];
  for (let q = 1, k = 0; q < length; q++) {
    f[q] = grid[offset + q * stride];
    let s: number;
    do {
      const r = v[k];
      s = (f[q] - f[r] + scale * (q * q - r * r)) / (2 * scale * (q - r));
    } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    grid[offset + q * stride] = f[r] + scale * (q - r) * (q - r);
  }
}

function transform(grid: Float64Array, w: number, h: number, sx: number, sy: number) {
  const n = Math.max(w, h);
  const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) transform1d(grid, x, w, h, sy * sy, f, v, z);
  for (let y = 0; y < h; y++) transform1d(grid, y * w, 1, w, sx * sx, f, v, z);
}

// Signed distance to the edge of an RGBA alpha mask, negative inside, in the
// units of the given texel spacing. Rows are flipped so row 0 is the bottom.
// Partially covered pixels place the edge with subpixel accuracy.
export function signedDistance(rgba: Uint8ClampedArray, w: number, h: number, sx: number, sy: number, useWasm = true) {
  const result = useWasm && distanceKernel(rgba, w, h, sx, sy);
  if (result) return result;
  const outer = new Float64Array(w * h), inner = new Float64Array(w * h);
  const spacing = ((sx + sy) / 2) ** 2;
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255;
    if (a >= 1) {
      outer[i] = 0;
      inner[i] = INF;
    } else if (a <= 0) {
      outer[i] = INF;
      inner[i] = 0;
    } else {
      const d = .5 - a;
      outer[i] = d > 0 ? d * d * spacing : 0;
      inner[i] = d < 0 ? d * d * spacing : 0;
    }
  }
  transform(outer, w, h, sx, sy);
  transform(inner, w, h, sx, sy);
  const field = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      field[(h - 1 - y) * w + x] = Math.sqrt(outer[i]) - Math.sqrt(inner[i]);
    }
  }
  // Smooth the staircase that partially covered pixels leave along diagonal
  // edges. Normals come from this field, so steps would show as stripes.
  // Blurring a distance field keeps it a close approximation away from corners.
  // One pass keeps the corners crisp.
  blur(field, w, h, 1, w);
  blur(field, h, w, w, 1);
  return field;
}

// Binomial [1 4 6 4 1] filter along rows (step 1) or columns (step w).
function blur(field: Float32Array, length: number, lines: number, step: number, stride: number) {
  const line = new Float32Array(length);
  for (let l = 0; l < lines; l++) {
    const o = l * stride;
    for (let i = 0; i < length; i++) line[i] = field[o + i * step];
    for (let i = 0; i < length; i++) {
      const at = (k: number) => line[Math.min(length - 1, Math.max(0, i + k))];
      field[o + i * step] = (at(-2) + 4 * at(-1) + 6 * at(0) + 4 * at(1) + at(2)) / 16;
    }
  }
}

export function distanceTexture(rgba: Uint8ClampedArray, w: number, h: number,
  sx: number, sy: number, useWasm = true) {
  const packed = useWasm && packedDistanceKernel(rgba, w, h, sx, sy);
  if (packed) return packed;
  const field = signedDistance(rgba, w, h, sx, sy, false);
  const half = new Uint16Array(field.length);
  for (let i = 0; i < field.length; i++) half[i] = DataUtils.toHalfFloat(field[i]);
  return half;
}
