import { waveKernel } from "./waveKernel";
import { DataUtils } from "three";

// Integrate the damped wave equation on a grid of square cells. Keeping the
// grid independent of display density bounds the cost on high-DPI screens.
export function createWaves(width: number, height: number, useWasm = true) {
  const kernel = useWasm ? waveKernel(width, height) : undefined;
  const size = width * height;
  const potential = kernel?.potential ?? new Float32Array(size);
  const rate = kernel?.rate ?? new Float32Array(size);
  const curvature = kernel?.curvature ?? new Float32Array(size);
  const damping = kernel?.damping ?? new Float32Array(size);
  // Leave a weak reflected wave when a front reaches the boundary.
  for (let i = 0; i < size; i++) {
    const x = i % width, y = Math.floor(i / width);
    const edge = Math.min(x, y, width - 1 - x, height - 1 - y);
    damping[i] = .986 - .038 * Math.max(0, 1 - edge / 7) ** 2;
  }
  // The same wave potential drives vertical displacement and horizontal flow.
  const integrated = kernel?.integrated ?? new Float32Array(size);
  const surface = kernel?.surface ?? new Uint16Array(size * 2);

  // Block flux across any link touching a solid letter footprint cell.
  // Correct both ends equally so reflections don't add energy to the surface.
  const barriers: { a: number; b: number; weight: number }[] = [];
  const solid = kernel?.solid ?? new Uint8Array(size);
  function setWaterline(y: number, strokes: Uint8Array, depthRows = 0) {
    barriers.length = 0;
    solid.fill(0);
    const row = Math.round(y * height) - 1;
    if (row < 1 || row >= height - 2) return;
    if (depthRows <= 0) {
      for (let x = 1; x < width - 1; x++) {
        const a = row * width + x;
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 1 || x + dx >= width - 1) continue;
          if (!strokes[x] && !strokes[x + dx]) continue;
          const weight = (dx === 0 ? 4 : 1) / 6;
          barriers.push({ a, b: a + width + dx, weight });
        }
      }
      return;
    }
    // Mark the 2D footprint of the extruded letters starting at row + 1 (y >= 0)
    // and block every 8-neighbor link crossing between liquid and solid.
    const y0 = row + 1;
    const y1 = Math.min(height - 2, y0 + depthRows - 1);
    for (let r = y0; r <= y1; r++) {
      for (let x = 1; x < width - 1; x++) {
        if (strokes[x]) solid[r * width + x] = 1;
      }
    }
    const offsets: [number, number, number][] = [
      [1, 0, 4 / 6],
      [0, 1, 4 / 6],
      [1, 1, 1 / 6],
      [-1, 1, 1 / 6],
    ];
    for (let r = Math.max(1, y0 - 1); r <= Math.min(height - 2, y1); r++) {
      for (let x = 1; x < width - 1; x++) {
        const a = r * width + x;
        for (const [dx, dy, weight] of offsets) {
          const nx = x + dx, ny = r + dy;
          if (nx < 1 || nx >= width - 1 || ny < 1 || ny >= height - 1) continue;
          const b = ny * width + nx;
          if (solid[a] !== solid[b]) barriers.push({ a, b, weight });
        }
      }
    }
  }

  function disturb(x: number, y: number, strength: number) {
    const cx = x * (width - 1);
    const cy = y * (height - 1);
    for (let row = Math.max(1, Math.floor(cy) - 8); row <= Math.min(height - 2, cy + 8); row++) {
      for (let col = Math.max(1, Math.floor(cx) - 8); col <= Math.min(width - 2, cx + 8); col++) {
        if (solid[row * width + col]) continue;
        const r = ((col - cx) ** 2 + (row - cy) ** 2) / 9;
        // A negative potential pushes the surface outward from the tap.
        potential[row * width + col] -= strength * Math.exp(-r);
      }
    }
  }

  // Nine-point Laplacian reduces directional bias in expanding wavefronts.
  function laplace(a: Float32Array, i: number) {
    const up = i + width, down = i - width;
    const axial = a[i-1] + a[i+1] + a[up] + a[down];
    const diagonal = a[up-1] + a[up+1] + a[down-1] + a[down+1];
    return (4 * axial + diagonal - 20 * a[i]) / 6;
  }

  function applyLaplacian(input: Float32Array, output: Float32Array) {
    if (kernel) kernel.laplace(input, output);
    else for (let row = 1; row < height - 1; row++) {
      for (let i = row * width + 1; i < (row + 1) * width - 1; i++) {
        output[i] = laplace(input, i);
      }
    }
    for (const { a, b, weight } of barriers) {
      const blocked = weight * (input[b] - input[a]);
      output[a] -= blocked;
      output[b] += blocked;
    }
  }

  const tension = kernel?.tension ?? new Float32Array(size);
  // Fixed-rate step. Surface tension acts on curvature, so short
  // capillary waves travel faster than the broad gravity wave.
  function step() {
    applyLaplacian(potential, curvature);
    applyLaplacian(curvature, tension);
    if (kernel) return kernel.advance();
    for (let row = 1; row < height - 1; row++) {
      for (let i = row * width + 1; i < (row + 1) * width - 1; i++) {
        if (solid[i]) {
          rate[i] = potential[i] = integrated[i] = 0;
          continue;
        }
        const acceleration = .16 * curvature[i] - .045 * tension[i];
        rate[i] = (rate[i] + acceleration) * damping[i];
        integrated[i] += potential[i];
        potential[i] += rate[i];
      }
    }
  }

  function updateSurface() {
    if (kernel) return kernel.pack();
    let peak = 0;
    for (let i = 0; i < size; i++) {
      const h = -5 * rate[i];
      const absH = h < 0 ? -h : h;
      if (absH > peak) peak = absH;
      surface[2*i] = DataUtils.toHalfFloat(h);
      surface[2*i+1] = DataUtils.toHalfFloat(integrated[i]);
      integrated[i] = 0;
    }
    return peak;
  }

  return { accelerated: !!kernel, setWaterline, surface, disturb, step, updateSurface };
}
