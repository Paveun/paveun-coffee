import * as THREE from "three";

// The standing letters, their reflection and their shadow share one alpha mask.
export function createLettering(heading: HTMLElement) {
  const mask = document.createElement("canvas");
  const ctx = mask.getContext("2d")!;
  const texture = new THREE.CanvasTexture(mask);
  const size = new THREE.Vector2();
  const material = new THREE.ShaderMaterial({
    uniforms: { letterMap: { value: texture } },
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D letterMap;
      varying vec2 coord;
      void main() {
        float alpha = texture2D(letterMap, coord).a;
        // Sample across the rim to catch the window on upper-left edges.
        vec2 rim = vec2(-.48, 1.) * .006 * float(textureSize(letterMap, 0).y)
          / vec2(textureSize(letterMap, 0));
        float bevel = texture2D(letterMap, coord - rim).a - texture2D(letterMap, coord + rim).a;
        float face = smoothstep(.34, .65, coord.y);
        vec3 ivory = mix(vec3(.87,.70,.52), vec3(1.,.97,.90), face);
        ivory += .21 * bevel + .05 * sin(15. * coord.y + 4. * coord.x);
        gl_FragColor = vec4(ivory, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material);
  mesh.rotation.x = Math.PI / 2;

  function update(unitsPerPixel: number, tilt: number, extent: THREE.Vector2, cols: number) {
    const style = getComputedStyle(heading);
    const em = parseFloat(style.fontSize);
    const w = Math.ceil(heading.getBoundingClientRect().width + em);
    const h = Math.ceil(2 * em);
    // Reallocate GPU storage on viewport changes or a late font swap.
    texture.dispose();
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
    texture.needsUpdate = true;

    size.set(w * unitsPerPixel, h * unitsPerPixel / Math.sin(tilt));
    mesh.scale.set(size.x, size.y, 1);
    const z = .4 * cap * size.y / h;
    mesh.position.set(0, -z * Math.tan(tilt), z);

    // Keep thin strokes solid even when they span less than one wave cell.
    const row = Math.floor(mask.height * (.5 + z / size.y));
    const pixels = ctx.getImageData(0, row, mask.width, 1).data;
    const strokes = new Uint8Array(cols);
    const cells = cols * size.x / extent.x;
    for (let x = 0; x < mask.width; x++) {
      if (pixels[x * 4 + 3] < 128) continue;
      const col = Math.floor(cols / 2 + ((x + .5) / mask.width - .5) * cells);
      strokes[col] = 1;
    }
    return strokes;
  }

  function dispose() {
    mesh.geometry.dispose();
    material.dispose();
    texture.dispose();
  }

  return { texture, mesh, size, update, dispose };
}
