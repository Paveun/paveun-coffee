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
  // Place the camera at a cinematic distance so the true optical horizon
  // (rd.z = 0) sits inside the frame just above the wordmark, while the
  // waterline sits slightly below center to keep the wordmark balanced.
  const horizon = .57; // True infinite horizon, fraction of height from bottom.
  const waterline = .40; // Wordmark waterline, fraction of height from bottom.
  const distance = 200;
  const extent = new THREE.Vector2();
  let unitsPerPixel = 1;
  const uniforms = {
    surfaceSize: { value: extent },
    fogScale: { value: 90 },
    cellSize: { value: 1 },
    // Keep the simulation boundaries outside the active stirring area.
    visible: { value: .90 },
    velocity: { value: new THREE.DataTexture() },
    previousDye: { value: current.texture },
    dyeMap: { value: current.texture },
    dt: { value: 0 },
    reset: { value: true },
    refreshSource: { value: true },
    wavesActive: { value: false },
    maxWave: { value: 0 },
    heightMap: { value: new THREE.DataTexture() },
    aspect: { value: 1 },
    time: { value: 0 },
  };
  const post = hdr ? createPost(uniforms.time) : null;
  const letters = createLettering(heading, uniforms, toneShader + sceneShader, defines);
  const blit = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { image: { value: surface.texture } },
    defines,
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
        vec3 c = texture2D(image, coord).rgb;
#ifndef LINEAR_OUTPUT
        vec2 v = coord - .5;
        c *= 1. - .20 * dot(v, v);
#endif
        gl_FragColor = vec4(c, 1.);
      }
    `,
  }));
  blit.frustumCulled = false;
  blitScene.add(blit);
  const fog = createFog(camera, uniforms.time, uniforms.fogScale, defines);
  letterScene.add(letters.mesh);
  const material = new THREE.ShaderMaterial({
    uniforms,
    defines,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec3 ray;
      void main() {
        gl_Position = vec4(position.xy, 0., 1.);
        vec4 eye = inverse(projectionMatrix) * gl_Position;
        ray = eye.xyz * mat3(viewMatrix);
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
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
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
  let fogDirty = true;
  let introTimer = 0;
  let introPlayed = false;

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
      if (remaining <= 0) {
        waves.surface.fill(0);
        uniforms.maxWave.value = 0;
      } else {
        const peak = waves.updateSurface();
        uniforms.maxWave.value = Math.min(2.2, peak * 1.15) * uniforms.cellSize.value;
      }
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
    if (fogDirty || !motion.matches) {
      fog.integrate(renderer);
      fogDirty = false;
    }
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
        renderer.setScissor(
          band.x / pixelRatio, band.y / pixelRatio,
          band.z / pixelRatio, band.w / pixelRatio,
        );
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
      // One gentle opening drop after fade-in reveals the live liquid surface.
      if (!introPlayed && !motion.matches) {
        introPlayed = true;
        introTimer = window.setTimeout(() => {
          introTimer = 0;
          if (!waves || context.isContextLost() || document.hidden || motion.matches) return;
          const p = project(.36, .27);
          if (!p || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
          waves.disturb(p.x, p.y, .9);
          remaining = Math.max(remaining, 5);
          wake();
        }, 750);
      }
    }
    if (!motion.matches || remaining > 0) frame = requestAnimationFrame(draw);
  }

  function contextLost(event: Event) {
    event.preventDefault();
    clearTimeout(introTimer);
    introTimer = 0;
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
    const cols = uniforms.heightMap.value.image.width;
    const strokes = letters.update(unitsPerPixel, extent, cols);
    const depthRows = Math.max(1, Math.round(letters.mesh.scale.z / uniforms.cellSize.value));
    const waterlineY = .5 + letters.mesh.position.y / extent.y;
    waves.setWaterline(waterlineY, strokes, depthRows);
    flow.setObstacles(waterlineY, strokes, Math.max(1, Math.round(depthRows / 2)), uniforms.visible.value);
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
    if (area <= 0 || context.isContextLost()) return;
    pixelRatio = Math.min(devicePixelRatio * scale, Math.sqrt(8_300_000 / area));
    surfaceRatio = Math.min(pixelRatio, Math.sqrt(1_500_000 / area));
    slowFrames = 0;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(view.width, view.height, false);
    post?.setSize(Math.round(view.width * pixelRatio), Math.round(view.height * pixelRatio));
    sizeSurface();
    fog.setSize(view.width * pixelRatio, view.height * pixelRatio);
    fogDirty = true;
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
    // Pitch the camera so rd.z = 0 (true infinity) sits at `horizon`, and
    // choose camera height so the waterline (0,0,0) projects to `waterline`.
    const pitch = Math.atan((horizon - .5) * viewHeight / distance);
    const waterAngle = Math.atan((waterline - .5) * viewHeight / distance);
    const camZ = distance * Math.tan(pitch - waterAngle);
    const lookZ = camZ - distance * Math.tan(pitch);
    camera.up.set(0, 0, 1);
    camera.position.set(0, -distance, camZ);
    camera.lookAt(0, 0, lookZ);
    camera.aspect = w / h;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(viewHeight / (2 * distance)));
    camera.updateMatrixWorld();
    fit();

    // Keep the interactive simulation patch crisp around the foreground and
    // wordmark while the rendered coffee plane recedes to true infinity.
    const bottomAngle = Math.atan(-.5 * viewHeight / distance);
    const nearY = -distance + camZ / Math.tan(pitch - bottomAngle);
    const simFar = Math.max(95, -nearY * 1.15);
    const simWidth = w * unitsPerPixel * (1 + simFar / distance);
    uniforms.fogScale.value = Math.max(85, simFar * .9);
    extent.set(simWidth, 2 * Math.max(simFar, -nearY)).multiplyScalar(1.08);
    uniforms.aspect.value = extent.x / extent.y;
    const spacing = Math.max(extent.x, extent.y) / 192;
    uniforms.cellSize.value = spacing;
    const cols = Math.max(4, Math.round(extent.x / spacing));
    const rows = Math.max(4, Math.round(extent.y / spacing));
    const fw = Math.max(4, Math.round(cols/2));
    const fh = Math.max(4, Math.round(rows/2));
    flow = createFlow(fw, fh);
    const velocity = new THREE.DataTexture(flow.pixels, fw, fh, THREE.RGFormat, THREE.FloatType);
    if (context.getExtension("OES_texture_float_linear")) {
      velocity.magFilter = velocity.minFilter = THREE.LinearFilter;
    }
    uniforms.velocity.value.dispose();
    uniforms.velocity.value = velocity;
    current.setSize(Math.ceil(cols * 2), Math.ceil(rows * 2));
    next.setSize(current.width, current.height);
    elapsed = remaining = flowElapsed = 0;
    uniforms.maxWave.value = 0;
    flowDirty = false;
    fogDirty = true;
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
    if (ray.z >= -1e-4) return null;
    ray.multiplyScalar(-camera.position.z / ray.z).add(camera.position);
    return new THREE.Vector2(.5 + ray.x / extent.x, .5 + ray.y / extent.y);
  }

  function stir(x: number, y: number, strength: number, dx = 0, dy = 0) {
    // Intersect the pointer rays with the resting coffee plane.
    if (!waves || !flow || context.isContextLost() || y >= horizon - .005) return false;
    clearTimeout(introTimer);
    introTimer = 0;
    introPlayed = true;
    const end = project(x, y);
    if (!end || end.x < 0 || end.x > 1 || end.y < 0 || end.y > 1) return false;
    const start = project(x - dx, Math.min(horizon - .01, y - dy)) ?? end;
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
    horizon,
    stir,
    dispose() {
      clearTimeout(introTimer);
      introTimer = 0;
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
      plane.geometry.dispose();
      quad.geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
