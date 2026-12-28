import binary from "./waveBinary";

type Kernel = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(bytes: number, alignment: number): number;
  pack(...args: number[]): number;
  laplace(...args: (number | bigint)[]): void;
  advance(...args: (number | bigint)[]): void;
};

let compiled: WebAssembly.Module | undefined;
let unavailable = false;

export function waveKernel(width: number, height: number) {
  if (unavailable) return;
  try {
    compiled ??= new WebAssembly.Module(Uint8Array.from(atob(binary), c => c.charCodeAt(0)));
    // Each grid owns its instance. Resizing releases the entire old heap to GC.
    const e = new WebAssembly.Instance(compiled).exports as Kernel;
    e.__wasm_call_ctors();
    const size = width * height;
    const w = BigInt(width), h = BigInt(height);
    // Allocate all six float fields and the obstacle mask before taking views.
    const base = e.blood_alloc(size * 29, 16);
    if (!base) throw new Error("Wave allocation failed");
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
  } catch {
    // WebAssembly can be disabled by browser policy.
    unavailable = true;
    return;
  }
}
