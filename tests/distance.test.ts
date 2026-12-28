import { distanceKernel, packedDistanceKernel } from "../src/kernels";
import { expect, test } from "bun:test";
import { signedDistance, distanceTexture } from "../src/distance";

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


test("Blood matches the reference for subpixel masks and anisotropic spacing", () => {
  for (const [w,h] of [[1,1],[1,19],[31,1],[127,45],[32,64]]) {
    const mask = new Uint8ClampedArray(4*w*h);
    for (const alpha of [0,255,-1]) {
      for (let i=0; i<w*h; i++) mask[4*i+3] = alpha < 0 ? (i*137)%256 : alpha;
      expect(distanceKernel(mask,w,h,.027,.043)).toEqual(signedDistance(mask,w,h,.027,.043,false));
    }
  }
});

test("packed lettering matches Three.js across texture scales", () => {
  const rgba = square(95, 63, 10, 5, 80, 43);
  for (let i = 0; i < 95; i++) rgba[4*i+3] = i*2;
  for (const spacing of [.012, .000003, 2]) {
    const expected = distanceTexture(rgba,95,63,spacing,spacing*2,false);
    const actual = packedDistanceKernel(rgba,95,63,spacing,spacing*2);
    expect(actual).toEqual(expected);
    expect(distanceTexture(rgba,95,63,spacing,spacing*2)).toEqual(expected);
  }
});
