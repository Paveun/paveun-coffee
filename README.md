# paveun.coffee

Interactive WebGL2 coffee landing page for **paveun.coffee**. Click, tap, or drag across the coffee surface to stir crema swirls and send capillary ripples around the submerged wordmark.

## Architecture

- **Fluid & wave simulation** (`src/flow.ts`, `src/waves.ts`, [Blood kernels](kernels/blood/README.md), `src/dye.frag`): Semi-Lagrangian velocity advection with Neumann solid-letter obstacles, coupled to a fixed-step 105 Hz capillary-gravity wave solver with 2D letter barriers.
- **Infinite coffee surface & reflections** (`src/coffee.ts`, `src/coffee.frag`, `src/scene.glsl`): Analytical ray-plane intersection receding to the true optical horizon, heightfield raymarching inside the local simulation patch, glossy Fresnel reflections, cast shadows, and submerged refraction.
- **SDF lettering & volumetric steam** (`src/distance.ts`, `src/shadow.ts`, `src/fog.ts`, `src/fog.frag`): Exact Euclidean signed distance field extruded into glazed porcelain letters with foreground wave-crest occlusion, layered between back and front volumetric mist passes.
- **HDR bloom & tone mapping** (`src/post.ts`, `src/tone.glsl`): Half-float mip-chain bloom, PBR Neutral highlight roll-off, sRGB encoding, and temporal dithering (with automatic non-HDR fallback).

## Development

```bash
bun install
bun run dev
```

## Checks & Build

```bash
bun test
bun run check
bun run build
```

For [Blood kernel development](kernels/blood/README.md), run `bun run blood:build` to regenerate the embedded WebAssembly or `bun run blood:check` to verify it. Ordinary builds use the checked-in module.
