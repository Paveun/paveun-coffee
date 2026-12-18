import dyeShader from "./dye.frag?raw";
import { createShadow } from "./shadow";
import { createFlow } from "./flow";
import fragmentShader from "./coffee.frag?raw";
import * as THREE from "three";
import { createWaves } from "./waves";

export function coffee(canvas: HTMLCanvasElement, heading: HTMLElement) {
  const context = canvas.getContext("webgl2", { alpha: true });
  if (!context) return;

  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true });
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const geometry = new THREE.PlaneGeometry(2, 2);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let flow: ReturnType<typeof createFlow>;
  let current = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  let next = current.clone();
  const shadow = createShadow(heading);
  const uniforms = {
    shadowMap: { value: shadow.texture },
    shadowSize: { value: shadow.size },
    // Keep the simulation boundaries outside the visible area.
    visible: { value: .90 },
    velocity: { value: new THREE.DataTexture() },
    previousDye: { value: current.texture },
    dyeMap: { value: current.texture },
    dt: { value: 0 },
    reset: { value: true },
    heightMap: { value: new THREE.DataTexture() },
    aspect: { value: 1 },
    time: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader,
  });
  const dyeMaterial = new THREE.ShaderMaterial({
    uniforms, vertexShader: material.vertexShader, fragmentShader: dyeShader,
  });
  const plane = new THREE.Mesh(geometry, material);
  plane.frustumCulled = false;
  scene.add(plane);

  let waves: ReturnType<typeof createWaves>;
  let frame = 0;
  let previous = 0;
  let elapsed = 0;
  let remaining = 0;

  function wake() {
    if (!frame && !document.hidden) {
      previous = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }

  function draw(now: number) {
    frame = 0;
    const dt = Math.min(0.08, Math.max(0, (now - previous) / 1000));
    // Slow convection needs fewer frames than active wave fronts.
    if (!uniforms.reset.value && !motion.matches && remaining <= 0 && dt < .031) {
      frame = requestAnimationFrame(draw);
      return;
    }
    previous = now;
    if (remaining > 0) {
      elapsed += dt;
      while (elapsed >= 1 / 180) {
        waves.step();
        elapsed -= 1 / 180;
      }
      remaining -= dt;
      if (remaining <= 0) waves.surface.fill(0);
      else waves.updateSurface();
      uniforms.heightMap.value.needsUpdate = true;
    }
    if (uniforms.reset.value || !motion.matches) {
      uniforms.dt.value = motion.matches ? 0 : dt;
      uniforms.time.value += uniforms.dt.value;
      flow.step(uniforms.dt.value, uniforms.time.value);
      uniforms.velocity.value.needsUpdate = true;
      uniforms.previousDye.value = current.texture;
      plane.material = dyeMaterial;
      renderer.setRenderTarget(next);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      plane.material = material;
      [current, next] = [next, current];
      uniforms.dyeMap.value = current.texture;
      uniforms.reset.value = false;
    }
    renderer.render(scene, camera);
    if (!motion.matches || remaining > 0) frame = requestAnimationFrame(draw);
  }

  function visibilityChanged() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else wake();
  }

  function updateShadow() {
    shadow.update(canvas.clientWidth, canvas.clientHeight);
    wake();
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, 2048 / Math.max(w, h)));
    renderer.setSize(w, h, false);
    uniforms.aspect.value = w / h;
    shadow.update(w, h);
    const spacing = Math.max(w, h) / 256;
    const cols = Math.max(3, Math.round(w / spacing));
    const rows = Math.max(3, Math.round(h / spacing));
    const fw = Math.max(4, Math.round(cols/2));
    const fh = Math.max(4, Math.round(rows/2));
    flow = createFlow(fw, fh);
    const velocity = new THREE.DataTexture(flow.pixels, fw, fh, THREE.RGFormat, THREE.FloatType);
    if (context?.getExtension("OES_texture_float_linear")) {
      velocity.magFilter = velocity.minFilter = THREE.LinearFilter;
    }
    uniforms.velocity.value.dispose();
    uniforms.velocity.value = velocity;
    current.setSize(cols*2, rows*2);
    next.setSize(cols*2, rows*2);
    uniforms.reset.value = true;
    waves = createWaves(cols, rows);
    waves.updateSurface();
    const map = new THREE.DataTexture(waves.surface, cols, rows, THREE.RGFormat, THREE.HalfFloatType);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    uniforms.heightMap.value.dispose();
    uniforms.heightMap.value = map;
    wake();
  }

  function stir(x: number, y: number, strength: number, dx = 0, dy = 0) {
    // Fill gaps between pointer events, sharing one impulse across the path.
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 32));
    const scale = uniforms.visible.value;
    for (let i = 0; i < steps; i++) {
      const px = x - dx * i / steps, py = y - dy * i / steps;
      waves.disturb(px, py, strength * (motion.matches ? .2 : 1) / steps);
      if (!motion.matches) {
        flow.stir(.5 + (px - .5) * scale, .5 + (py - .5) * scale,
          strength * 1.7 / steps, dx * scale / steps, dy * scale / steps);
      }
    }
    remaining = 6;
    wake();
  }

  resize();
  document.fonts.addEventListener("loadingdone", updateShadow);
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", visibilityChanged);
  motion.addEventListener("change", wake);
  return {
    stir,
    dispose() {
      document.fonts.removeEventListener("loadingdone", updateShadow);
      shadow.texture.dispose();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibilityChanged);
      motion.removeEventListener("change", wake);
      cancelAnimationFrame(frame);
      uniforms.heightMap.value.dispose();
      uniforms.velocity.value.dispose();
      current.dispose();
      next.dispose();
      dyeMaterial.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
