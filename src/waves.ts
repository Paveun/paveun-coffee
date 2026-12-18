import { DataUtils } from "three";

// Integrate the damped wave equation on a grid of square cells. Keeping the
// grid independent of display density bounds the cost on high-DPI screens.
export function createWaves(width: number, height: number) {
  const size = width * height;
  const heights = new Float32Array(size);
  const velocity = new Float32Array(size);
  const slopes = new Uint16Array(size * 2);

  function disturb(x: number, y: number, strength: number) {
    const cx = x * (width - 1);
    const cy = y * (height - 1);
    for (let row = Math.max(1, Math.floor(cy) - 8); row <= Math.min(height - 2, cy + 8); row++) {
      for (let col = Math.max(1, Math.floor(cx) - 8); col <= Math.min(width - 2, cx + 8); col++) {
        const r = ((col - cx) ** 2 + (row - cy) ** 2) / 9;
        // A central dip surrounded by a raised rim conserves displaced volume.
        velocity[row * width + col] += strength * (r - 1) * Math.exp(-r);
      }
    }
  }

  function step() {
    for (let row = 1; row < height - 1; row++) {
      for (let i = row * width + 1; i < (row + 1) * width - 1; i++) {
        const curvature = heights[i-1] + heights[i+1] + heights[i-width] + heights[i+width] - 4 * heights[i];
        velocity[i] = (velocity[i] + 0.42 * curvature) * 0.972;
      }
    }
    for (let i = 0; i < size; i++) heights[i] += velocity[i];
  }

  function updateSlopes() {
    for (let row = 1; row < height - 1; row++) {
      for (let i = row * width + 1; i < (row + 1) * width - 1; i++) {
        slopes[2 * i] = DataUtils.toHalfFloat(heights[i + 1] - heights[i - 1]);
        slopes[2 * i + 1] = DataUtils.toHalfFloat(heights[i + width] - heights[i - width]);
      }
    }
  }

  return { slopes, disturb, step, updateSlopes };
}
