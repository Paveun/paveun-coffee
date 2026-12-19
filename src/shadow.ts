import * as THREE from "three";

// The standing letters, their reflection and their shadow share one alpha mask.
export function createLettering(heading: HTMLElement) {
  const mask = document.createElement("canvas");
  const ctx = mask.getContext("2d")!;
  const texture = new THREE.CanvasTexture(mask);
  const size = new THREE.Vector2();
  const material = new THREE.MeshBasicMaterial({
    map: texture, color: 0xffefda, transparent: true, depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material);
  mesh.rotation.x = Math.PI / 2;

  function update(unitsPerPixel: number, tilt: number) {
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
  }

  function dispose() {
    mesh.geometry.dispose();
    material.dispose();
    texture.dispose();
  }

  return { texture, mesh, size, update, dispose };
}
