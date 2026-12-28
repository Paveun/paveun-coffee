import { DataUtils } from "three";
import { createFlow } from "../../src/flow";
import { signedDistance, distanceTexture } from "../../src/distance";
import { distanceKernel } from "../../src/kernels";
import { createWaves } from "../../src/waves";
function run(width: number, height: number) {
  const pair = [createWaves(width,height,false), createWaves(width,height)];
  if (!pair[1].accelerated) throw Error("Wasm unavailable");
  const strokes = Uint8Array.from({length:width}, (_,i) => +(i%13 < 5));
  for (const solver of pair) solver.setWaterline(.45, strokes, 3);
  function frame(s: typeof pair[number], i: number) {
    if (i%8 === 0) s.disturb(.5+.38*Math.sin(i), .52, .12);
    s.step();
    if (i%4 !== 0) s.step();
    return s.updateSurface();
  }
  for (let i=0; i<120; i++) {
    const [a,b] = pair;
    if (frame(a,i)!==frame(b,i) || a.surface.some((x,j)=>x!==b.surface[j]))
      throw Error("Mismatch at frame "+i);
  }
  const timings: number[][] = [[],[]];
  for (let r=0; r<12; r++) {
    for (const k of (r%2 ? [1,0] : [0,1])) {
      const start = performance.now();
      for (let i=0; i<60; i++) frame(pair[k],i);
      timings[k].push((performance.now()-start)/60);
    }
  }
  return {width,height,medianMs:timings.map(t=>{
    t.sort((a,b)=>a-b);
    return (t[5]+t[6])/2;
  })};
}
function compare(count: number, work: (useWasm: boolean, i: number) => void) {
  const times: number[][] = [[], []];
  for (let round=0; round<11; round++) {
    for (const k of (round%2 ? [1,0] : [0,1])) {
      const start = performance.now();
      for (let i=0; i<count; i++) work(!!k,i);
      if (round) times[k].push((performance.now()-start)/count);
    }
  }
  return times.map(t => {
    t.sort((a,b)=>a-b);
    return (t[4]+t[5])/2;
  });
}

function extra() {
  const flow = [createFlow(96,54,false), createFlow(96,54)];
  if (!flow[1].accelerated) throw Error("Flow unavailable");
  for (const s of flow) s.setObstacles(.45, new Uint8Array(192).fill(1,60,120), 3);
  const flowMs = compare(120, (use,i) => {
    const s = flow[+use];
    if (i%10===0) s.stir(.5,.56,2);
    s.step(.033,i*.033);
  });
  if (flow[0].pixels.some((x,i)=>x!==flow[1].pixels[i])) throw Error("Flow mismatch");
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.canvas.width = 960;
  ctx.canvas.height = 384;
  ctx.font = "bold 192px sans-serif";
  ctx.fillText("Paveun", 70, 260);
  const mask = ctx.getImageData(0,0,960,384).data;
  const field = distanceKernel(mask,960,384,.02,.02);
  const ref = signedDistance(mask,960,384,.02,.02,false);
  if (!field || field.some((x,i)=>x!==ref[i])) throw Error("Distance mismatch");
  const distanceMs = compare(3, use => { signedDistance(mask,960,384,.02,.02,use); });
  const texture = distanceTexture(mask,960,384,.02,.02);
  const expected = distanceTexture(mask,960,384,.02,.02,false);
  if (texture.some((x,i)=>x!==expected[i])) throw Error("Texture mismatch");
  const textureMs = compare(3, use => { distanceTexture(mask,960,384,.02,.02,use); });
  const packingComparisonMs = compare(3, use => {
    if (use) { distanceTexture(mask,960,384,.02,.02); return; }
    const values = distanceKernel(mask,960,384,.02,.02)!;
    const half = new Uint16Array(values.length);
    for (let i=0; i<values.length; i++) half[i] = DataUtils.toHalfFloat(values[i]);
  });
  return {flowMs, distanceMs, textureMs, packingComparisonMs};
}

try {
  document.body.textContent = JSON.stringify([run(192,108),run(192,192),run(108,192),extra()]);
} catch (error) { document.body.textContent = String(error); }
