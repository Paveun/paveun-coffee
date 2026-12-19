import * as THREE from "three";
import { signedDistance } from "./distance";

// The standing letters are a rounded extrusion of the wordmark's distance
// field. The coffee traces the same field for reflections, refractions,
// shadows and occlusion, so it must share these uniforms and scene.glsl.
export function createLettering(
  heading: HTMLElement,
  uniforms: Record<string, THREE.IUniform>,
  scene: string,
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
  });
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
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
      uniform mat4 projectionMatrix;
      varying vec3 world;

      void main() {
        vec3 ro = cameraPosition;
        vec3 rd = normalize(world - ro);
        vec2 range = letterBounds(ro, rd);
        // Angular size of a pixel, for coverage at the silhouettes.
        float pixel = .7 * length(fwidth(rd));
        float t = max(range.x, 0.);
        float closest = 1e9, closestT = t;
        bool hit = false;
        for (int i = 0; i < 96; i++) {
          float d = letterDistance(ro + rd * t);
          float ratio = d / (pixel * t);
          if (ratio < closest) { closest = ratio; closestT = t; }
          if (ratio < .02) { hit = true; break; }
          t += d;
          if (t > range.y) break;
        }
        float alpha = hit ? 1. : clamp(1. - closest, 0., 1.);
        if (alpha <= 0.) discard;
        vec3 p = ro + rd * closestT;
        vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.);
        gl_FragDepth = .5 + .5 * clip.z / clip.w;
        gl_FragColor = vec4(display(letterShade(p, rd, true)), alpha);
      }
    `,
  });
  // The box spans the mask rectangle from the front face back by the depth.
  const mesh = new THREE.Mesh(new THREE.BoxGeometry().translate(0, 0, -.5), material);
  mesh.rotation.x = Math.PI / 2;

  function update(unitsPerPixel: number, tilt: number, extent: THREE.Vector2, cols: number) {
    const style = getComputedStyle(heading);
    const em = parseFloat(style.fontSize);
    const w = Math.ceil(heading.getBoundingClientRect().width + em);
    const h = Math.ceil(2 * em);
    mask.width = w * 2;
    mask.height = h * 2;
    ctx.scale(2, 2);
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
    const z = .4 * cap * unitsPerPixel;
    const depth = .11 * cap * unitsPerPixel;
    uniforms.letterDepth.value = depth;
    uniforms.letterRadius.value = .3 * depth;
    mesh.scale.set(size.x, size.y, depth);
    mesh.position.set(0, -z * Math.tan(tilt), z);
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
    return strokes;
  }

  function dispose() {
    mesh.geometry.dispose();
    material.dispose();
    uniforms.letterField.value.dispose();
  }

  return { mesh, update, dispose };
}
