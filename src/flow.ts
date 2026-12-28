import { flowKernel } from "./kernels";

// Semi-Lagrangian velocity advection followed by pressure projection.
// Distances and velocities are measured in grid cells and cells/second.
export function createFlow(w: number, h: number, useWasm = true) {
  const kernel = useWasm ? flowKernel(w,h) : undefined;
  const field = () => new Float32Array(w * h);
  const u = kernel?.u ?? field(), v = kernel?.v ?? field();
  const scratch = () => kernel ? new Float32Array(0) : field();
  const nextU = scratch(), nextV = scratch();
  const pressure = scratch(), divergence = scratch();
  const pixels = kernel?.pixels ?? new Float32Array(w * h * 2);
  const solid = kernel?.solid ?? new Uint8Array(w * h);
  const scale = Math.min(w, h);
  let angle = 0;

  function setObstacles(y: number, strokes: Uint8Array, depthRows: number, visible = 1) {
    solid.fill(0);
    const fy = .5 + (y - .5) * visible;
    const y0 = Math.max(1, Math.round(fy * h));
    const y1 = Math.min(h - 2, y0 + Math.max(1, depthRows) - 1);
    for (let j = y0; j <= y1; j++) {
      for (let i = 1; i < w - 1; i++) {
        const waveX = .5 + ((i + .5) / w - .5) / visible;
        if (waveX < 0 || waveX >= 1) continue;
        const sx = Math.floor(waveX * strokes.length);
        if (strokes[sx]) solid[j * w + i] = 1;
      }
    }
  }

  function stir(x: number, y: number, strength: number, travelX = 0, travelY = 0) {
    // Offset each impulse so repeated taps exchange liquid with their surroundings.
    const dragging = travelX !== 0 || travelY !== 0;
    if (!dragging) angle += 2.4;
    const radius = scale * .065;
    const offset = dragging ? 0 : radius * .5;
    const cx = x * w + Math.cos(angle) * offset;
    const cy = y * h + Math.sin(angle) * offset;
    const reach = Math.ceil(3 * radius);
    for (let j = Math.max(1, Math.floor(cy)-reach); j < Math.min(h-1, cy+reach); j++) {
      for (let i = Math.max(1, Math.floor(cx)-reach); i < Math.min(w-1, cx+reach); i++) {
        if (solid[j*w+i]) continue;
        const dx = i - cx, dy = j - cy;
        const weight = Math.exp(-(dx * dx + dy * dy) / (radius * radius));
        u[j*w+i] += weight * (dragging ? travelX*w*6.2 : -dy*strength*1.35);
        v[j*w+i] += weight * (dragging ? travelY*h*6.2 : dx*strength*1.35);
      }
    }
  }

  function sample(a: Float32Array, k: number, x: number, y: number) {
    return (1-y) * (a[k] * (1-x) + a[k+1] * x)
         + y * (a[k+w] * (1-x) + a[k+w+1] * x);
  }

  function step(dt: number, time: number) {
    if (kernel) return kernel.step(dt, time);
    const decay = Math.exp(-dt * .85);
    for (let j = 1; j < h-1; j++) {
      for (let i = 1; i < w-1; i++) {
        const k = j*w+i;
        if (solid[k]) {
          nextU[k] = nextV[k] = 0;
          continue;
        }
        const x = Math.max(0, Math.min(w-1.001, i - dt*u[k]));
        const y = Math.max(0, Math.min(h-1.001, j - dt*v[k]));
        const from = Math.floor(y)*w + Math.floor(x);
        const fx = x % 1, fy = y % 1;
        // Perpendicular gradients of travelling waves drive slow convection.
        const a = Math.sin((i*4 + j*6)/scale + time*.14);
        const b = Math.sin((i*7 - j*3)/scale - time*.10);
        const c = Math.sin((i*11 + j*2)/scale + time*.18);
        const f = dt*scale*.0012;
        nextU[k] = decay*sample(u, from, fx, fy) + f*(6*a - 3*b + c);
        nextV[k] = decay*sample(v, from, fx, fy) - f*(4*a + 7*b + 5.5*c);
      }
    }

    for (let j = 1; j < h-1; j++) {
      for (let k = j*w+1; k < (j+1)*w-1; k++) {
        divergence[k] = solid[k] ? 0 : .5*(nextU[k+1]-nextU[k-1] + nextV[k+w]-nextV[k-w]);
      }
    }
    // Warm-start Gauss-Seidel with Neumann (zero-flux) boundaries on solid cells
    // so pressure builds against the letters and deflects crema around them.
    for (let pass = 0; pass < 8; pass++) {
      for (let j = 1; j < h-1; j++) {
        for (let k = j*w+1; k < (j+1)*w-1; k++) {
          if (solid[k]) continue;
          let sum = 0, count = 0;
          if (!solid[k-1]) { sum += pressure[k-1]; count++; }
          if (!solid[k+1]) { sum += pressure[k+1]; count++; }
          if (!solid[k-w]) { sum += pressure[k-w]; count++; }
          if (!solid[k+w]) { sum += pressure[k+w]; count++; }
          if (count > 0) pressure[k] = (sum - divergence[k]) / count;
        }
      }
    }
    for (let j = 1; j < h-1; j++) {
      for (let k = j*w+1; k < (j+1)*w-1; k++) {
        if (solid[k]) {
          u[k] = v[k] = pixels[2*k] = pixels[2*k+1] = 0;
          continue;
        }
        const pk = pressure[k];
        const pL = solid[k-1] ? pk : pressure[k-1];
        const pR = solid[k+1] ? pk : pressure[k+1];
        const pD = solid[k-w] ? pk : pressure[k-w];
        const pU = solid[k+w] ? pk : pressure[k+w];
        u[k] = nextU[k] - .5*(pR - pL);
        v[k] = nextV[k] - .5*(pU - pD);
        pixels[2*k] = u[k]/w;
        pixels[2*k+1] = v[k]/h;
      }
    }
  }
  return { accelerated: !!kernel, pixels, step, stir, setObstacles };
}
