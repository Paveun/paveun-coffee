import { expect, test } from "bun:test";
import { createWaves } from "../src/waves";

for (const [width, height] of [[4, 4], [63, 47], [192, 192]]) {
  test(`Blood and TypeScript agree on a ${width} by ${height} grid`, () => {
    const wasm = createWaves(width, height);
    const reference = createWaves(width, height, false);
    expect(wasm.accelerated).toBe(true);
    expect(reference.accelerated).toBe(false);
    const strokes = Uint8Array.from({ length: width }, (_, i) => +(i % 7 < 3));
    for (const depth of [0, 3, 1]) {
      for (const solver of [wasm, reference]) {
        solver.setWaterline(.5, strokes, depth);
        solver.disturb(.47, .65, 2.5);
        for (let i = 0; i < 12; i++) solver.step();
      }
      expect(wasm.updateSurface()).toBe(reference.updateSurface());
      expect(wasm.surface).toEqual(reference.surface);
    }
  });
}
