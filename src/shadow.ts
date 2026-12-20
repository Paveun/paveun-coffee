import * as THREE from "three";
import { signedDistance } from "./distance";

// The standing letters are a rounded extrusion of the wordmark's distance
// field. The coffee traces the same field for reflections, refractions,
// shadows and occlusion, so it must share these uniforms and scene.glsl.
export function createLettering(
  heading: HTMLElement,
  uniforms: Record<string, THREE.IUniform>,
  scene: string,
  defines: Record<string, string>,
) {
  const mask = document.createElement("canvas");
  const ctx = mask.getContext("2d", { willReadFrequently: true })!;
  const size = new THREE.Vector2();
  // Center of the front face, and the extrusion behind it.
  const center = new THREE.Vector3();
  Object.assign(uniforms, {
    letterField: { value: new THREE.DataTexture() },
    letterSize: { value: size },
    letterCenter: { value: center },
    letterDepth: { value: 1 },
    letterRadius: { value: .2 },
    supersample: { value: false },
  });
  const material = new THREE.ShaderMaterial({
    uniforms,
    defines,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec3 world;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.);
        world = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }
    `,
    fragmentShader: scene + `
      uniform float cellSize;
      uniform bool supersample;
      varying vec3 world;

      // The first hit along a ray, or its closest pass when it misses, with
      // the share of a footprint of the given angular size that it covers.
      vec4 traceSample(vec3 ro, vec3 rd, float footprint) {
        vec2 range = letterBounds(ro, rd);
        float t = max(range.x, 0.);
        float closest = 1e9, closestT = t;
        bool hit = false;
        for (int i = 0; i < 96; i++) {
          if (t > range.y) break;
          float d = letterDistance(ro + rd * t);
          float ratio = d / (footprint * t);
          if (ratio < closest) { closest = ratio; closestT = t; }
          if (ratio < .02) { hit = true; break; }
          t += d;
        }
        vec3 p = ro + rd * closestT;
        float alpha = hit ? 1. : clamp(1. - closest, 0., 1.);
        // The coffee hides whatever is below its surface, including foreground
        // wave crests that rise in front of the letter bases along the ray.
        float pixelSize = footprint * closestT;
        float water = wavesActive ? cellSize * waveHeight(p.xy) : 0.;
        float clearance = p.z - water;
        if (wavesActive && p.z < 2.2 * cellSize && rd.z < -1e-4) {
          float hBound = min(2.2 * cellSize, ro.z * .8);
          float tStart = max((hBound - ro.z) / rd.z, 1.);
          if (closestT > tStart) {
            float dt = (closestT - tStart) / 16.;
            for (int i = 1; i < 16; i++) {
              vec3 q = ro + rd * (tStart + dt * float(i));
              vec2 quv = .5 + q.xy / surfaceSize;
              float qedge = min(min(quv.x, 1. - quv.x), min(quv.y, 1. - quv.y));
              float qsim = smoothstep(0., .12, qedge);
              float qh = qsim > 0. ? cellSize * waveHeight(q.xy) * qsim : 0.;
              clearance = min(clearance, q.z - qh);
            }
          }
        }
        alpha *= smoothstep(-.5, .5, clearance / pixelSize);
        return vec4(p, alpha);
      }

      void main() {
        vec3 ro = cameraPosition;
        vec3 rd = normalize(world - ro);
        vec3 dx = dFdx(rd), dy = dFdy(rd);
        // Angular size of a pixel.
        float pixel = .7 * length(fwidth(rd));
        if (!supersample) {
          vec4 s = traceSample(ro, rd, pixel);
          if (s.w <= 0.) discard;
          gl_FragColor = vec4(display(letterShade(s.xyz, rd, true)), s.w);
          return;
        }
        // On lower density screens, average four rays in a rotated grid.
        // A wider probe first skips pixels away from the letters, and its
        // point supplies the slowly varying shadow and occlusion.
        vec4 probe = traceSample(ro, rd, 1.5 * pixel);
        if (probe.w <= 0.) discard;
        vec3 n = letterNormal(probe.xyz);
        float shadow = letterShadow(probe.xyz + n * .03, normalize(toLight), 9.);
        float occlusion = letterOcclusion(probe.xyz, n);
        const vec2 grid[4] = vec2[4](vec2(.125, .375), vec2(-.375, .125),
                                     vec2(-.125, -.375), vec2(.375, -.125));
        vec3 sum = vec3(0.);
        float cover = 0.;
        for (int i = 0; i < 4; i++) {
          vec3 r = normalize(rd + dx * grid[i].x + dy * grid[i].y);
          vec4 s = traceSample(ro, r, .5 * pixel);
          if (s.w <= 0.) continue;
          sum += s.w * letterLight(s.xyz, r, shadow, occlusion, true);
          cover += s.w;
        }
        if (cover <= 0.) discard;
        gl_FragColor = vec4(display(sum / cover), cover / 4.);
      }
    `,
  });
  // The box spans the mask rectangle from the front face back by the depth.
  const mesh = new THREE.Mesh(new THREE.BoxGeometry().translate(0, 0, -.5), material);
  mesh.rotation.x = Math.PI / 2;

  function update(unitsPerPixel: number, extent: THREE.Vector2, cols: number) {
    const style = getComputedStyle(heading);
    const em = parseFloat(style.fontSize);
    const w = Math.ceil(heading.getBoundingClientRect().width + em);
    const h = Math.ceil(2 * em);
    // Dense screens get a finer outline, within the cost of building it.
    const density = Math.min(3, Math.max(2, Math.ceil(devicePixelRatio)));
    mask.width = w * density;
    mask.height = h * density;
    ctx.scale(density, density);
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    ctx.letterSpacing = style.letterSpacing;
    ctx.textAlign = "center";
    ctx.fillStyle = "white";
    const text = heading.innerText;
    const metrics = ctx.measureText(text);
    const cap = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
    ctx.fillText(text, (w + parseFloat(style.letterSpacing)) / 2,
      (h + cap) / 2 - metrics.actualBoundingBoxDescent);
    const pixels = ctx.getImageData(0, 0, mask.width, mask.height).data;

    // True proportions: the camera's view from above foreshortens the
    // standing letters exactly as it would real ones.
    size.set(w * unitsPerPixel, h * unitsPerPixel);
    // Sink the baseline into the coffee, but not so far that round letters
    // lose their curve above it and in the reflection.
    const z = .47 * cap * unitsPerPixel;
    // A deep slab with crisp edges: just enough rounding to catch a line
    // of light along each edge.
    const depth = .155 * cap * unitsPerPixel;
    uniforms.letterDepth.value = depth;
    uniforms.letterRadius.value = .095 * depth;
    mesh.scale.set(size.x, size.y, depth);
    mesh.position.set(0, 0, z);
    center.copy(mesh.position);

    // Distances are in world units.
    const field = signedDistance(pixels, mask.width, mask.height,
      size.x / mask.width, size.y / mask.height);
    const half = new Uint16Array(field.length);
    for (let i = 0; i < field.length; i++) half[i] = THREE.DataUtils.toHalfFloat(field[i]);
    const texture = new THREE.DataTexture(half, mask.width, mask.height,
      THREE.RedFormat, THREE.HalfFloatType);
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    uniforms.letterField.value.dispose();
    uniforms.letterField.value = texture;

    // Keep thin strokes solid even when they span less than one wave cell.
    const row = Math.floor(mask.height * (.5 + z / size.y));
    const strokes = new Uint8Array(cols);
    const cells = cols * size.x / extent.x;
    for (let x = 0; x < mask.width; x++) {
      if (pixels[(row * mask.width + x) * 4 + 3] < 128) continue;
      const col = Math.floor(cols / 2 + ((x + .5) / mask.width - .5) * cells);
      strokes[col] = 1;
    }
    mask.width = mask.height = 0;
    return strokes;
  }

  // Dense or zoomed rendering already resolves the edges. Otherwise the
  // letters cover few enough pixels to afford four rays each.
  function setPixelRatio(ratio: number) {
    uniforms.supersample.value = ratio < 1.5;
  }

  function dispose() {
    mask.width = mask.height = 0;
    mesh.geometry.dispose();
    material.dispose();
    uniforms.letterField.value.dispose();
  }

  return { mesh, update, setPixelRatio, dispose };
}
