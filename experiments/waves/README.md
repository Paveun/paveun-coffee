# Blood wave kernels

The lazy-loaded coffee chunk includes a precompiled module in src/waveBinary.ts. Ordinary builds need only Bun. The browser compiles it once, allocates a fresh instance per grid and uses TypeScript if initialization fails. Both paths share barrier correction, disturbances and texture packing. The two Laplacian passes and integration run directly on Wasm memory.

## Rebuild after changing kernels.blood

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

| Grid | TypeScript ms | Blood ms |
| --- | ---: | ---: |
| 192 × 108 | 0.430 | 0.331 |
| 192 × 192 | 1.033 | 0.583 |
| 108 × 192 | 0.582 | 0.322 |

Local headless Chrome on Apple Silicon. Each grid passed 120 warmup frames with identical peak and every packed texture element. Then 12 alternating-order batches of 60 frames per implementation, averaging 1.75 steps per frame (105 Hz at 60 fps), with synthetic letter obstacles and a disturbance every eight frames. Timings include surface packing and exclude loading, allocation, GPU work and other page activity.

The compressed coffee chunk grew by 3.39 KB. Short production preview checks after stirring measured 58–60 animation callbacks per second with either backend at 960×540 and 390×844. This measures browser scheduling, not presented frames or physical phone performance.
