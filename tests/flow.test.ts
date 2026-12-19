import { expect, test } from "bun:test";
import { DataUtils } from "three";
import { createFlow } from "../src/flow";
import { createWaves } from "../src/waves";

test("drag momentum follows the pointer", () => {
  const right = createFlow(96, 64);
  const left = createFlow(96, 64);
  right.stir(.5, .5, 1, .05, 0);
  left.stir(.5, .5, 1, -.05, 0);
  right.step(1/60, 0);
  left.step(1/60, 0);
  const center = 2 * (32 * 96 + 48);
  expect(right.pixels[center]).toBeGreaterThan(0);
  expect(left.pixels[center]).toBeLessThan(0);
});

test("rapid taps move the surface and transport color, then settle", () => {
  const waves = createWaves(96, 64);
  const peak = (channel: number) => {
    let value = 0;
    for (let i = channel; i < waves.surface.length; i += 2) {
      value = Math.max(value, Math.abs(DataUtils.fromHalfFloat(waves.surface[i])));
    }
    return value;
  };
  for (let tap = 0; tap < 100; tap++) {
    waves.disturb(.5, .5, 2.5);
    for (let i = 0; i < 4; i++) waves.step();
    waves.updateSurface();
  }
  expect(peak(0)).toBeGreaterThan(.1);
  expect(peak(1)).toBeGreaterThan(.1);
  for (let i = 0; i < 6 * 135; i++) waves.step();
  waves.updateSurface();
  expect(peak(0)).toBeLessThan(.001);
});
