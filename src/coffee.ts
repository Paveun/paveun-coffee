import { createFog } from "./fog";
import dyeShader from "./dye.frag?raw";
import { createLettering } from "./shadow";
import { createFlow } from "./flow";
import fragmentShader from "./coffee.frag?raw";
import sceneShader from "./scene.glsl?raw";
import toneShader from "./tone.glsl?raw";
import { createPost } from "./post";
import * as THREE from "three";
import { createWaves } from "./waves";

export function coffee(
  canvas: HTMLCanvasElement,
  heading: HTMLElement,
  context: WebGL2RenderingContext,
  setReady: (ready: boolean) => void,
) {

  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true });
  // Every pass covers the whole frame or adds to it deliberately.
  renderer.autoClear = false;
  // Bloom needs a linear frame with highlights above white, which needs
  // floating point render targets. Without them, passes tone map directly.
  const hdr = !!(context.getExtension("EXT_color_buffer_float") ||
    context.getExtension("EXT_color_buffer_half_float"));
  const post = hdr ? createPost() : null;
  const defines: Record<string, string> = hdr ? { LINEAR_OUTPUT: "" } : {};
  // The smooth coffee renders at an adaptive resolution and is scaled up.
  // Around the letters, a second pass sharpens their reflection and shadow,
  // and the letters and their silhouettes always render at full resolution.
  const scene = new THREE.Scene();
  const blitScene = new THREE.Scene();
  const letterScene = new THREE.Scene();
  const surface = new THREE.WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
  });
  // Screen rectangle around the letters, their reflection and their shadow,
  // in device pixels from the bottom left.
  const band = new THREE.Vector4();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);
  const dyeScene = new THREE.Scene();
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let flow: ReturnType<typeof createFlow>;
  let current = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  let next = current.clone();
  // Look across the surface from 13 degrees above it so the wordmark rises
  // above the distant horizon into the dark sky.
  const tilt = THREE.MathUtils.degToRad(77);
  const horizon = .585; // Fraction of the layout height from the bottom.
  const distance = 480;
  const extent = new THREE.Vector2();
  let unitsPerPixel = 1;
  const uniforms = {
    surfaceSize: { value: extent },
    farEdge: { value: 1 },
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
  const letters = createLettering(heading, uniforms, toneShader + sceneShader, defines);
  const blit = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { image: { value: surface.texture } },
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D image;
      varying vec2 coord;
      void main() {
        gl_FragColor = texture2D(image, coord);
      }
    `,
  }));
  blit.frustumCulled = false;
  blitScene.add(blit);
  const fog = createFog(camera, uniforms.time, uniforms.farEdge, defines);
  letterScene.add(letters.mesh);
  const material = new THREE.ShaderMaterial({
    uniforms,
    defines,
    depthTest: false,
    depthWrite: false,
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
    fragmentShader: toneShader + sceneShader + fragmentShader,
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
  let surfaceRatio = 1;
  // The page's layout size, and the part of it on screen. Pinch zoom shows
  // a smaller part, which the canvas follows and renders at the zoomed
  // density, so the letters stay as sharp as vector text at any zoom.
  const layout = new THREE.Vector2(1, 1);
  const view = { left: 0, top: 0, width: 1, height: 1 };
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
    // On high density displays, shed supersampling of the coffee only after
    // persistent misses. Keep one sample per CSS pixel on ordinary screens.
    if (surfaceRatio > 1) {
      slowFrames = dt > interval * 1.6 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      if (slowFrames >= 12) {
        surfaceRatio = Math.max(1, surfaceRatio * .8);
        sizeSurface();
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
    fog.integrate(renderer);
    renderer.setRenderTarget(surface);
    renderer.clear();
    renderer.render(scene, camera);
    const target = post ? post.frame : null;
    renderer.setRenderTarget(target);
    renderer.render(blitScene, camera);
    if (surfaceRatio < pixelRatio && band.z > 0 && band.w > 0) {
      if (target) {
        target.scissor.copy(band);
        target.scissorTest = true;
      } else {
        renderer.setScissor(band.clone().divideScalar(pixelRatio));
        renderer.setScissorTest(true);
      }
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      if (target) target.scissorTest = false;
      renderer.setScissorTest(false);
      renderer.setRenderTarget(target);
    }
    fog.renderLayer(renderer, false);
    renderer.render(letterScene, camera);
    fog.renderLayer(renderer, true);
    post?.render(renderer);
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
    const strokes = letters.update(unitsPerPixel, extent, uniforms.heightMap.value.image.width);
    waves.setWaterline(.5 + letters.mesh.position.y / extent.y, strokes);
    measureBand();
    wake();
  }

  // Project a box enclosing the letters, their mirror image and the reach of
  // their shadow behind and to the right of them.
  function measureBand() {
    const { width: w, height: h } = view;
    const { position: center, scale } = letters.mesh;
    const top = center.z + scale.y / 2;
    const reach = 1.2 * top;
    const min = new THREE.Vector2(Infinity, Infinity), max = min.clone().negate();
    for (const x of [center.x - scale.x / 2 - .5 * top, center.x + scale.x / 2 + reach])
      for (const y of [center.y - top, center.y + scale.z + reach])
        for (const z of [-top, top]) {
          const p = new THREE.Vector3(x, y, z).project(camera);
          min.min(new THREE.Vector2(p.x, p.y));
          max.max(new THREE.Vector2(p.x, p.y));
        }
    min.clampScalar(-1, 1);
    max.clampScalar(-1, 1);
    const sx = w * pixelRatio / 2, sy = h * pixelRatio / 2;
    const x0 = Math.floor((min.x + 1) * sx), y0 = Math.floor((min.y + 1) * sy);
    band.set(x0, y0, Math.ceil((max.x + 1) * sx) - x0, Math.ceil((max.y + 1) * sy) - y0);
  }

  function sizeSurface() {
    const { width: w, height: h } = view;
    // Match the canvas exactly when the budget allows, to avoid resampling.
    const ratio = Math.min(pixelRatio, surfaceRatio);
    surface.setSize(Math.round(w * ratio), Math.round(h * ratio));
    surface.texture.minFilter = surface.texture.magFilter =
      ratio < pixelRatio ? THREE.LinearFilter : THREE.NearestFilter;
  }

  // Place the canvas over the visible part of the page and render only that
  // part of the scene. The pixel count stays the same at any zoom.
  function fit() {
    const w = layout.x, h = layout.y;
    const zoom = visualViewport;
    const scale = zoom?.scale ?? 1;
    if (zoom && scale > 1.001) {
      view.left = Math.max(0, zoom.offsetLeft);
      view.top = Math.max(0, zoom.offsetTop);
      view.width = Math.min(w - view.left, zoom.width);
      view.height = Math.min(h - view.top, zoom.height);
    } else Object.assign(view, { left: 0, top: 0, width: w, height: h });
    Object.assign(canvas.style, {
      left: `${view.left}px`, top: `${view.top}px`,
      width: `${view.width}px`, height: `${view.height}px`,
    });
    const area = view.width * view.height;
    pixelRatio = Math.min(devicePixelRatio * scale, Math.sqrt(8_300_000 / area));
    surfaceRatio = Math.min(pixelRatio, Math.sqrt(1_500_000 / area));
    slowFrames = 0;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(view.width, view.height, false);
    post?.setSize(Math.round(view.width * pixelRatio), Math.round(view.height * pixelRatio));
    sizeSurface();
    fog.setSize(view.width * pixelRatio, view.height * pixelRatio);
    letters.setPixelRatio(pixelRatio);
    camera.setViewOffset(w, h, view.left, view.top, view.width, view.height);
    camera.updateProjectionMatrix();
    measureBand();
    wake();
  }

  function resize() {
    const main = canvas.parentElement!;
    const { clientWidth: w, clientHeight: h } = main;
    if (!w || !h || context.isContextLost()) return;
    layout.set(w, h);
    unitsPerPixel = 180 / Math.max(w, h);
    const viewHeight = h * unitsPerPixel;
    camera.position.set(0, -distance * Math.sin(tilt), distance * Math.cos(tilt));
    camera.lookAt(0, 0, 0);
    camera.aspect = w / h;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(viewHeight / (2 * distance)));
    camera.updateMatrixWorld();
    fit();

    // Intersect the sightlines at the horizon and bottom with the plane.
    // Keep the simulation centered on the wordmark and cover both edges.
    const groundY = (y: number) => y / (Math.cos(tilt) - y * Math.sin(tilt) / distance);
    const far = groundY((horizon - .5) * viewHeight);
    const near = groundY(-.5 * viewHeight);
    uniforms.farEdge.value = far;
    const farWidth = w * unitsPerPixel * (1 + far * Math.sin(tilt) / distance);
    extent.set(farWidth, 2 * Math.max(far, -near)).multiplyScalar(1.05);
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

  // x and y are fractions of the page's layout, from the bottom left.
  function project(x: number, y: number) {
    const sx = (x * layout.x - view.left) / view.width;
    const sy = 1 - ((1 - y) * layout.y - view.top) / view.height;
    const point = new THREE.Vector3(2*sx - 1, 2*sy - 1, .5).unproject(camera);
    const ray = point.sub(camera.position);
    ray.multiplyScalar(-camera.position.z / ray.z).add(camera.position);
    return new THREE.Vector2(.5 + ray.x / extent.x, .5 + ray.y / extent.y);
  }

  function stir(x: number, y: number, strength: number, dx = 0, dy = 0) {
    // Intersect the pointer rays with the resting coffee plane.
    if (y > horizon) return false;
    const end = project(x, y);
    const start = project(x - dx, Math.min(horizon, y - dy));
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
    return true;
  }

  // Three.js restores the renderer first. Rebuild and reseed the lost
  // simulation textures before swapping the HTML heading back to WebGL.
  canvas.addEventListener("webglcontextlost", contextLost);
  canvas.addEventListener("webglcontextrestored", resize);
  resize();
  document.fonts.addEventListener("loadingdone", updateLetters);
  window.addEventListener("resize", resize);
  visualViewport?.addEventListener("resize", fit);
  visualViewport?.addEventListener("scroll", fit);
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
      visualViewport?.removeEventListener("resize", fit);
      visualViewport?.removeEventListener("scroll", fit);
      document.removeEventListener("visibilitychange", visibilityChanged);
      motion.removeEventListener("change", wake);
      cancelAnimationFrame(frame);
      uniforms.heightMap.value.dispose();
      uniforms.velocity.value.dispose();
      current.dispose();
      next.dispose();
      surface.dispose();
      post?.dispose();
      blit.geometry.dispose();
      blit.material.dispose();
      fog.dispose();
      dyeMaterial.dispose();
      resting.dispose();
      rippling.dispose();
      quad.geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
