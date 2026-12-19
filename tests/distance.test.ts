import { expect, test } from "bun:test";
import { signedDistance } from "../src/distance";

function square(w: number, h: number, x0: number, y0: number, x1: number, y1: number) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgba[(y * w + x) * 4 + 3] = 255;
  return rgba;
}

test("distances are signed and measured in world units on each axis", () => {
  const w = 64, h = 64;
  // Solid block covering columns and rows 24..40, texels 0.5 wide and 2 tall.
  const field = signedDistance(square(w, h, 24, 24, 40, 40), w, h, .5, 2);
  const at = (x: number, y: number) => field[(h - 1 - y) * w + x];
  expect(at(32, 32)).toBeLessThan(0);
  // Pixel centers 8.5 texels right of and 7.5 texels below the block's
  // edges. Hard edges are measured between centers, so allow half a texel.
  expect(Math.abs(at(48, 32) - 4.25)).toBeLessThanOrEqual(.26);
  expect(Math.abs(at(32, 16) - 15)).toBeLessThanOrEqual(1.01);
});

test("rows are flipped so the first row is the bottom of the mask", () => {
  const w = 16, h = 16;
  const field = signedDistance(square(w, h, 0, 0, 16, 4), w, h, 1, 1);
  expect(field[(h - 1) * w + 8]).toBeLessThan(0);
  expect(field[8]).toBeGreaterThan(0);
});
