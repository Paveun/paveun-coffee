import binary from "./waveBinary";

type Kernel = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(bytes: number, alignment: number): number;
  distance(...args: (number | bigint)[]): void;
  flow(...args: (number | bigint)[]): void;
  pack_field(...args: number[]): void;
  pack(...args: number[]): number;
  laplace(...args: (number | bigint)[]): void;
  advance(...args: (number | bigint)[]): void;
};

let compiled: WebAssembly.Module | undefined;
let unavailable = false;

function allocate(bytes: number) {
  if (unavailable) return;
  try {
    compiled ??= new WebAssembly.Module(Uint8Array.from(atob(binary), c => c.charCodeAt(0)));
    // Each grid owns its instance. Resizing releases the entire old heap to GC.
    const e = new WebAssembly.Instance(compiled).exports as Kernel;
    e.__wasm_call_ctors();
    const base = e.blood_alloc(bytes, 16);
    if (!base) return;
    return { e, base, buffer: e.memory.buffer };
  } catch {
    // WebAssembly can be disabled by browser policy.
    unavailable = true;
    return;
  }
}

export function waveKernel(width: number, height: number) {
  const size = width * height;
  const heap = allocate(size * 29);
  if (!heap) return;
  const { e, base } = heap;
  const w = BigInt(width), h = BigInt(height);
  const field = (index: number) => new Float32Array(e.memory.buffer, base + index * size * 4, size);
  const potential = field(0), rate = field(1), integrated = field(2);
  const curvature = field(3), tension = field(4), damping = field(5);
  const surface = new Uint16Array(e.memory.buffer, base + size * 24, size * 2);
  const solid = new Uint8Array(e.memory.buffer, base + size * 28, size);
  return {
    potential, rate, integrated, curvature, tension, damping, solid, surface,
    pack() {
      return e.pack(rate.byteOffset, size, integrated.byteOffset, size, surface.byteOffset, size * 2);
    },
    laplace(input: Float32Array, output: Float32Array) {
      e.laplace(input.byteOffset, size, output.byteOffset, size, w, h);
    },
    advance() {
      e.advance(potential.byteOffset, size, rate.byteOffset, size, integrated.byteOffset, size,
        curvature.byteOffset, size, tension.byteOffset, size, damping.byteOffset, size,
        solid.byteOffset, size, w, h);
    },
  };
}

export function flowKernel(w: number, h: number) {
  const n = w*h, scale = Math.min(w,h);
  const second = 4*w + 6*h, third = second + 7*w + 3*h;
  const length = third + 11*w + 2*h;
  const heap = allocate(33*n + 8*length);
  if (!heap) return;
  const { e, base, buffer } = heap;
  const phases = new Float64Array(buffer, base, length);
  const start = base + length*8;
  const field = (i: number) => new Float32Array(buffer, start + i*n*4, n);
  const u = field(0), v = field(1);
  const pixels = new Float32Array(buffer, start + 24*n, 2*n);
  const solid = new Uint8Array(buffer, start + 32*n, n);
  const width = BigInt(w), height = BigInt(h);
  return {
    u, v, pixels, solid,
    step(dt: number, time: number) {
      // Cells on the same phase line share one exact Math.sin evaluation.
      for (let i=0; i<second; i++) phases[i] = Math.sin(i/scale + time*.14);
      for (let i=second; i<third; i++) phases[i] = Math.sin((i-second-3*h)/scale - time*.10);
      for (let i=third; i<length; i++) phases[i] = Math.sin((i-third)/scale + time*.18);
      e.flow(start,n, start+4*n,n, start+8*n,n, start+12*n,n, start+16*n,n, start+20*n,n,
        pixels.byteOffset,2*n, solid.byteOffset,n, base,length, width,height, dt,Math.exp(-dt*.85),dt*scale*.0012);
    },
  };
}

// Copy the field out so the much larger scratch heap can be collected.
type MaskArgs = [rgba: Uint8ClampedArray, w: number, h: number, sx: number, sy: number];

export function distanceKernel(...args: MaskArgs) {
  return transformMask(...args)?.values.slice();
}

export function packedDistanceKernel(...args: MaskArgs) {
  const result = transformMask(...args);
  if (!result) return;
  const { e, mask, values } = result;
  // Reuse the consumed RGBA input as output. Only the compact texture escapes.
  e.pack_field(values.byteOffset, values.length, mask, values.length);
  return new Uint16Array(values.buffer, mask, values.length).slice();
}

function transformMask(rgba: Uint8ClampedArray, w: number, h: number, sx: number, sy: number) {
  const n = w*h, m = Math.max(w,h);
  if (!n || rgba.length !== n*4 || sx <= 0 || sy <= 0) return;
  const bytes = 24*n + 20*m + 8;
  const scratch = allocate(bytes);
  if (!scratch) return;
  const { e, base, buffer } = scratch;
  const outer = base, inner = outer + n*8;
  const f = inner + n*8, z = f + m*8, v = z + (m+1)*8;
  const mask = v + m*4, field = mask + n*4;
  new Uint8Array(buffer, mask, n*4).set(rgba);
  e.distance(mask,n*4, outer,n, inner,n, f,m, v,m, z,m+1, field,n, BigInt(w),BigInt(h), sx,sy);
  return { e, mask, values: new Float32Array(buffer, field, n) };
}
