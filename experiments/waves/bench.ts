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
try {
  document.body.textContent = JSON.stringify([run(192,108),run(192,192),run(108,192)]);
} catch (error) { document.body.textContent = String(error); }
