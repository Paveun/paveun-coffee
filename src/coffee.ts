import dyeShader from "./dye.frag?raw";
import { createLettering } from "./shadow";
import { createFlow } from "./flow";
import fragmentShader from "./coffee.frag?raw";
import * as THREE from "three";
import { createWaves } from "./waves";

export function coffee(
  canvas: HTMLCanvasElement,
  heading: HTMLElement,
  context: WebGL2RenderingContext,
  setReady: (ready: boolean) => void,
) {

  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);
  const dyeScene = new THREE.Scene();
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let flow: ReturnType<typeof createFlow>;
  let current = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  let next = current.clone();
  const letters = createLettering(heading);
  scene.add(letters.mesh);
  const tilt = THREE.MathUtils.degToRad(48);
  const distance = 480;
  const extent = new THREE.Vector2();
  let unitsPerPixel = 1;
  const uniforms = {
    letterMap: { value: letters.texture },
    letterSize: { value: letters.size },
    letterCenter: { value: letters.mesh.position },
    cellSize: { value: 1 },
    // Keep the simulation boundaries outside the visible area.
    visible: { value: .90 },
    velocity: { value: new THREE.DataTexture() },
    previousDye: { value: current.texture },
    dyeMap: { value: current.texture },
    dt: { value: 0 },
    reset: { value: true },
    refreshSource: { value: true },
    wavesActive: { value: false },
    heightMap: { value: new THREE.DataTexture() },
    aspect: { value: 1 },
    time: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform sampler2D heightMap;
      uniform float cellSize;
      varying vec2 coord;
      varying vec3 viewRay;
      void main() {
        coord = uv;
        vec3 surface = vec3(position.xy, cellSize * texture2D(heightMap, uv).r);
        viewRay = surface - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(surface, 1.);
      }
    `,
    fragmentShader,
  });
  const dyeMaterial = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: dyeShader,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), dyeMaterial);
  quad.frustumCulled = false;
  dyeScene.add(quad);
  let resting = new THREE.PlaneGeometry();
  let rippling = new THREE.PlaneGeometry();
  const plane = new THREE.Mesh(resting, material);
  plane.frustumCulled = false;
  scene.add(plane);

  let waves: ReturnType<typeof createWaves>;
  let frame = 0;
  let ready = false;
  let previous = 0;
  let elapsed = 0;
  let remaining = 0;
  let slowFrames = 0;
  let pixelRatio = 1;
  let flowElapsed = 0;
  let nextSource = 0;
  let flowDirty = false;

  function wake() {
    if (!frame && !document.hidden && !context.isContextLost()) {
      previous = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }

  function draw(now: number) {
    frame = 0;
    const dt = Math.min(0.08, Math.max(0, (now - previous) / 1000));
    // Avoid doing a full physics and lighting pass at 120/144 Hz.
    const interval = remaining > 0 ? .015 : .031;
    if (!uniforms.reset.value && !motion.matches && dt < interval && !flowDirty) {
      frame = requestAnimationFrame(draw);
      return;
    }
    previous = now;
    // On high density displays, shed supersampling only after persistent
    // misses. Keep at least one sample per CSS pixel on ordinary screens.
    if (remaining > 0 && pixelRatio > 1) {
      slowFrames = dt > .025 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      if (slowFrames >= 12) {
        pixelRatio = Math.max(1, pixelRatio * .8);
        renderer.setPixelRatio(pixelRatio);
        slowFrames = 0;
      }
    }
    if (remaining > 0) {
      elapsed += dt;
      while (elapsed >= 1 / 135) {
        waves.step();
        elapsed -= 1 / 135;
      }
      remaining -= dt;
      if (remaining <= 0) waves.surface.fill(0);
      else waves.updateSurface();
      uniforms.heightMap.value.needsUpdate = true;
    }
    uniforms.wavesActive.value = remaining > 0;
    if (uniforms.reset.value || !motion.matches) {
      uniforms.dt.value = motion.matches ? 0 : dt;
      uniforms.time.value += uniforms.dt.value;
      // Keep transport at display rate, but solve the slower currents at
      // 30 Hz. Always apply new inputs on the first frame after a gesture.
      flowElapsed += uniforms.dt.value;
      if (uniforms.reset.value || flowDirty || flowElapsed >= .031) {
        flow.step(flowElapsed, uniforms.time.value);
        flowElapsed = 0;
        flowDirty = false;
        uniforms.velocity.value.needsUpdate = true;
      }
      uniforms.refreshSource.value = uniforms.reset.value || uniforms.time.value >= nextSource;
      if (uniforms.refreshSource.value) nextSource = uniforms.time.value + .25;
      uniforms.previousDye.value = current.texture;
      renderer.setRenderTarget(next);
      renderer.render(dyeScene, camera);
      renderer.setRenderTarget(null);
      [current, next] = [next, current];
      uniforms.dyeMap.value = current.texture;
      uniforms.reset.value = false;
    }
    // When the height field is flat, two triangles give the same projection.
    plane.geometry = remaining > 0 ? rippling : resting;
    renderer.render(scene, camera);
    if (!ready && !context.isContextLost()) {
      ready = true;
      setReady(true);
    }
    if (!motion.matches || remaining > 0) frame = requestAnimationFrame(draw);
  }

  function contextLost(event: Event) {
    event.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
    ready = false;
    setReady(false);
  }

  function visibilityChanged() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else wake();
  }

  function updateLetters() {
    if (!waves) return;
    const strokes = letters.update(unitsPerPixel, tilt, extent, uniforms.heightMap.value.image.width);
    waves.setWaterline(.5 + letters.mesh.position.y / extent.y, strokes);
    wake();
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h || context.isContextLost()) return;
    pixelRatio = Math.min(devicePixelRatio, 2, Math.sqrt(1_500_000 / (w*h)));
    slowFrames = 0;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    unitsPerPixel = 180 / Math.max(w, h);
    const viewHeight = h * unitsPerPixel;
    camera.position.set(0, -distance * Math.sin(tilt), distance * Math.cos(tilt));
    camera.lookAt(0, 0, 0);
    camera.aspect = w / h;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(viewHeight / (2 * distance)));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    // Enclose the far corners of the tilted frustum, leaving space for waves.
    const overscan = 1.04 / (1 - viewHeight * Math.tan(tilt) / (2 * distance));
    extent.set(w * unitsPerPixel, viewHeight / Math.cos(tilt)).multiplyScalar(overscan);
    uniforms.aspect.value = extent.x / extent.y;
    const spacing = Math.max(extent.x, extent.y) / 192;
    uniforms.cellSize.value = spacing;
    const cols = Math.max(4, Math.round(extent.x / spacing));
    const rows = Math.max(4, Math.round(extent.y / spacing));
    resting.dispose();
    rippling.dispose();
    resting = new THREE.PlaneGeometry(extent.x, extent.y);
    rippling = new THREE.PlaneGeometry(extent.x, extent.y, Math.ceil(cols/2), Math.ceil(rows/2));
    const fw = Math.max(4, Math.round(cols/2));
    const fh = Math.max(4, Math.round(rows/2));
    flow = createFlow(fw, fh);
    const velocity = new THREE.DataTexture(flow.pixels, fw, fh, THREE.RGFormat, THREE.FloatType);
    if (context.getExtension("OES_texture_float_linear")) {
      velocity.magFilter = velocity.minFilter = THREE.LinearFilter;
    }
    uniforms.velocity.value.dispose();
    uniforms.velocity.value = velocity;
    current.setSize(Math.ceil(cols*1.5), Math.ceil(rows*1.5));
    next.setSize(current.width, current.height);
    elapsed = remaining = flowElapsed = 0;
    flowDirty = false;
    uniforms.reset.value = true;
    waves = createWaves(cols, rows);
    waves.updateSurface();
    const map = new THREE.DataTexture(waves.surface, cols, rows, THREE.RGFormat, THREE.HalfFloatType);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    uniforms.heightMap.value.dispose();
    uniforms.heightMap.value = map;
    updateLetters();
  }

  function project(x: number, y: number) {
    const point = new THREE.Vector3(2*x - 1, 2*y - 1, .5).unproject(camera);
    const ray = point.sub(camera.position);
    ray.multiplyScalar(-camera.position.z / ray.z).add(camera.position);
    return new THREE.Vector2(.5 + ray.x / extent.x, .5 + ray.y / extent.y);
  }

  function stir(x: number, y: number, strength: number, dx = 0, dy = 0) {
    // Intersect the pointer rays with the resting coffee plane.
    const end = project(x, y);
    const start = project(x - dx, y - dy);
    x = end.x;
    y = end.y;
    dx = x - start.x;
    dy = y - start.y;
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
    flowDirty = !motion.matches;
    remaining = 6;
    wake();
  }

  // Three.js restores the renderer first. Rebuild and reseed the lost
  // simulation textures before swapping the HTML heading back to WebGL.
  canvas.addEventListener("webglcontextlost", contextLost);
  canvas.addEventListener("webglcontextrestored", resize);
  resize();
  document.fonts.addEventListener("loadingdone", updateLetters);
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", visibilityChanged);
  motion.addEventListener("change", wake);
  return {
    stir,
    dispose() {
      document.fonts.removeEventListener("loadingdone", updateLetters);
      canvas.removeEventListener("webglcontextlost", contextLost);
      canvas.removeEventListener("webglcontextrestored", resize);
      letters.dispose();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibilityChanged);
      motion.removeEventListener("change", wake);
      cancelAnimationFrame(frame);
      uniforms.heightMap.value.dispose();
      uniforms.velocity.value.dispose();
      current.dispose();
      next.dispose();
      dyeMaterial.dispose();
      resting.dispose();
      rippling.dispose();
      quad.geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
