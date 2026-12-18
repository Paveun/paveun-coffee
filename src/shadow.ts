import * as THREE from "three";

// Rasterize only the wordmark. The visible text remains a native heading.
export function createShadow(heading: HTMLElement) {
  const mask = document.createElement("canvas");
  const ctx = mask.getContext("2d")!;
  const texture = new THREE.CanvasTexture(mask);
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const size = new THREE.Vector2();

  function update(width: number, height: number) {
    const style = getComputedStyle(heading);
    const em = parseFloat(style.fontSize);
    const w = Math.ceil(heading.getBoundingClientRect().width + em);
    const h = Math.ceil(2 * em);
    size.set(w / width, h / height);
    mask.width = w;
    mask.height = h;
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    ctx.letterSpacing = style.letterSpacing;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Draw the solid glyphs off-canvas so only the penumbra is uploaded.
    ctx.shadowColor = "black";
    ctx.shadowOffsetX = w;
    ctx.shadowBlur = em * .102;
    ctx.fillText(heading.innerText, -w / 2 + parseFloat(style.letterSpacing) / 2, h / 2);
    texture.needsUpdate = true;
  }

  return { texture, size, update };
}
