// Semi-Lagrangian velocity advection followed by pressure projection.
// Distances and velocities are measured in grid cells and cells/second.
export function createFlow(w: number, h: number) {
  const field = () => new Float32Array(w * h);
  const u = field(), v = field(), nextU = field(), nextV = field();
  const pressure = field(), divergence = field();
  const pixels = new Float32Array(w * h * 4);
  const scale = Math.min(w, h);
  let angle = 0;

  function stir(x: number, y: number, strength: number) {
    // Offset each impulse so repeated taps exchange liquid with their surroundings.
    angle += 2.4;
    const radius = scale * .12;
    const cx = x * w + Math.cos(angle) * radius * .46;
    const cy = y * h + Math.sin(angle) * radius * .46;
    for (let j = 1; j < h - 1; j++) {
      for (let i = 1; i < w - 1; i++) {
        const dx = i - cx, dy = j - cy;
        const force = strength * Math.exp(-(dx * dx + dy * dy) / (radius * radius));
        u[j*w+i] -= dy * force;
        v[j*w+i] += dx * force;
      }
    }
  }

  function sample(a: Float32Array, k: number, x: number, y: number) {
    return (1-y) * (a[k] * (1-x) + a[k+1] * x)
         + y * (a[k+w] * (1-x) + a[k+w+1] * x);
  }

  function step(dt: number, time: number) {
    const decay = Math.exp(-dt * .85);
    for (let j = 1; j < h-1; j++) {
      for (let i = 1; i < w-1; i++) {
        const k = j*w+i;
        const x = Math.max(0, Math.min(w-1.001, i - dt*u[k]));
        const y = Math.max(0, Math.min(h-1.001, j - dt*v[k]));
        const from = Math.floor(y)*w + Math.floor(x);
        const fx = x % 1, fy = y % 1;
        // Perpendicular gradients of travelling waves drive slow convection.
        const a = (i*4 + j*6)/scale + time*.29;
        const b = (i*7 - j*3)/scale - time*.21;
        const c = (i*11 + j*2)/scale + time*.37;
        const f = dt*scale*.0038;
        nextU[k] = decay*sample(u, from, fx, fy) + f*(6*Math.sin(a) - 3*Math.sin(b) + Math.sin(c));
        nextV[k] = decay*sample(v, from, fx, fy) - f*(4*Math.sin(a) + 7*Math.sin(b) + 5.5*Math.sin(c));
      }
    }

    for (let k = w; k < w*(h-1); k++) {
      divergence[k] = .5*(nextU[k+1]-nextU[k-1] + nextV[k+w]-nextV[k-w]);
    }
    // Warm-start Gauss-Seidel with the previous frame's pressure.
    for (let pass = 0; pass < 12; pass++) {
      for (let j = 1; j < h-1; j++) {
        for (let k = j*w+1; k < (j+1)*w-1; k++) {
          pressure[k] = .25*(pressure[k-1]+pressure[k+1]+pressure[k-w]+pressure[k+w]-divergence[k]);
        }
      }
    }
    for (let j = 1; j < h-1; j++) {
      for (let k = j*w+1; k < (j+1)*w-1; k++) {
        u[k] = nextU[k] - .5*(pressure[k+1]-pressure[k-1]);
        v[k] = nextV[k] - .5*(pressure[k+w]-pressure[k-w]);
        pixels[4*k] = u[k]/w;
        pixels[4*k+1] = v[k]/h;
      }
    }
  }
  return { pixels, step, stir };
}
