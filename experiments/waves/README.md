# Blood simulation and lettering kernels

The lazy-loaded coffee chunk includes a precompiled module in src/waveBinary.ts. Ordinary builds need only Bun. The browser compiles it once, allocates a fresh instance per grid and uses TypeScript if initialization fails. Both paths share wave barrier correction, disturbances, flow impulses and obstacle setup. Blood handles wave integration, half-float packing, flow advection, pressure projection and lettering distance fields. Lettering uses a temporary instance and returns a copy so its scratch heap can be collected.

## Rebuild after changing Blood sources

Use Blood 0.0.25 and wasm-ld (tested with 22.1.8). Set BLOOD_WASM_LD to the absolute linker path if needed. From the repository root:

```sh
cd experiments/waves
blood test && blood check && blood lint &&
  blood build waves --target wasm32-unknown-unknown --emit cdylib --release -o waves.wasm &&
  bun embed.ts
cd ../..
bun test
```

Include the regenerated src/waveBinary.ts with kernel changes.

## Benchmark

After bun install, run `cd experiments/waves && bun prepare.ts` and open bench.html in a browser. Output is median milliseconds per simulated frame in [TypeScript, Blood] order. Regenerate after edits.

| Workload | TypeScript ms | Blood ms |
| --- | ---: | ---: |
| Waves 192 × 108 | 0.428 | 0.225 |
| Waves 192 × 192 | 1.026 | 0.403 |
| Waves 108 × 192 | 0.577 | 0.223 |
| Flow step 96 × 54 | 0.410 | 0.273 |
| Lettering 960 × 384 | 10.433 | 9.167 |

Local headless Chrome on Apple Silicon. Each wave grid passed 120 warmup frames with identical peaks and packed textures. The benchmark alternates backend order over 12 batches of 60 frames, averaging 1.75 steps per frame (105 Hz at 60 fps), including packing, synthetic obstacles and a disturbance every eight frames.

Flow and lettering use ten alternating batches after one warmup batch. Flow runs 120 steps per batch with obstacles and taps. Lettering runs three transforms per batch on a canvas text mask, including fresh instance allocation and input/output copies. The benchmark compares final flow pixels and the entire distance field. Times exclude initial module compilation, text rasterization and GPU rendering.

The lazy coffee chunk grew from 18.05 to 32.38 KB gzip. Short production preview checks after stirring measured 60 animation callbacks per second with either backend at 960×540 and 390×844. This measures browser scheduling, not presented frames or physical phone performance.
