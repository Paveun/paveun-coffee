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
  waves.setWaterline(.5, new Uint8Array(96).fill(1, 46, 50));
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

test("submerged strokes reflect waves and gaps let them through", () => {
  function probe(stroke: boolean) {
    const waves = createWaves(96, 64);
    const strokes = new Uint8Array(96);
    if (stroke) strokes.fill(1, 38, 58);
    waves.setWaterline(.5, strokes);
    waves.disturb(.5, .35, 2.5);
    let behind = 0, front = 0;
    for (let i = 0; i < 42; i++) {
      waves.step();
      waves.updateSurface();
      const height = (y: number) => DataUtils.fromHalfFloat(waves.surface[2 * (96 * y + 48)]);
      behind += height(35) ** 2;
      if (i >= 23) front += height(28) ** 2;
    }
    return { behind, front };
  }
  const gap = probe(false);
  const stroke = probe(true);
  expect(stroke.behind).toBeLessThan(gap.behind);
  expect(stroke.front).toBeGreaterThan(gap.front);
});

test("a solid waterline blocks transmission from either side", () => {
  for (const y of [.25, .75]) {
    const waves = createWaves(96, 64);
    waves.setWaterline(.5, new Uint8Array(96).fill(1));
    waves.disturb(.5, y, 2.5);
    for (let i = 0; i < 60; i++) waves.step();
    waves.updateSurface();
    const start = y < .5 ? 32 * 96 : 0;
    let peak = 0;
    for (let i = start; i < start + 32 * 96; i++) {
      peak = Math.max(peak, Math.abs(DataUtils.fromHalfFloat(waves.surface[2 * i])));
    }
    expect(peak).toBeLessThan(.00001);
  }
});

test("2D solid letter footprints keep interior still and reflect waves", () => {
  const waves = createWaves(96, 64);
  const strokes = new Uint8Array(96);
  strokes.fill(1, 42, 54);
  waves.setWaterline(.5, strokes, 2);
  waves.disturb(.5, .38, 2.5);
  for (let i = 0; i < 50; i++) waves.step();
  waves.updateSurface();
  // Interior solid rows (32 and 33 across cols 42..53) must stay completely still.
  let interior = 0;
  for (let row = 32; row <= 33; row++) {
    for (let col = 42; col < 54; col++) {
      interior = Math.max(interior, Math.abs(DataUtils.fromHalfFloat(waves.surface[2 * (row * 96 + col)])));
    }
  }
  expect(interior).toBe(0);
});

test("flow obstacles stay still and deflect approaching currents sideways", () => {
  const flow = createFlow(64, 64);
  const strokes = new Uint8Array(64);
  strokes.fill(1, 24, 40);
  flow.setObstacles(.5, strokes, 2, 1);
  // Push fluid straight upward into the middle of the solid barrier.
  flow.stir(.5, .44, 2, 0, .08);
  for (let i = 0; i < 6; i++) flow.step(1 / 30, 0);
  const solidCell = 2 * (32 * 64 + 32);
  expect(flow.pixels[solidCell]).toBe(0);
  expect(flow.pixels[solidCell + 1]).toBe(0);
  // Pressure built against the obstacle must deflect flow outward left and right.
  const leftDeflect = flow.pixels[2 * (31 * 64 + 27)];
  const rightDeflect = flow.pixels[2 * (31 * 64 + 37)];
  expect(leftDeflect).toBeLessThan(0);
  expect(rightDeflect).toBeGreaterThan(0);
});

test("Blood preserves velocity pixels through taps, drags and obstacle changes", () => {
  for (const [w,h] of [[4,4],[51,96],[96,54]]) {
    const a = createFlow(w,h), b = createFlow(w,h,false);
    expect(a.accelerated).toBe(true);
    for (let i=0; i<40; i++) {
      for (const s of [a,b]) {
        if (i%10 === 0) s.setObstacles(.4, Uint8Array.from({length:w*2}, (_,x)=>+(x%7<4)), 3, 1-i/100);
        if (i%5 === 0) s.stir(.4,.55,2,i%2 ? .12 : 0);
        s.step(i%2 ? .033 : .016, i*.025);
      }
      expect(a.pixels).toEqual(b.pixels);
    }
  }
});
