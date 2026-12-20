import * as THREE from "three";
import toneShader from "./tone.glsl?raw";

const vertexShader = `
  varying vec2 coord;
  void main() {
    coord = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`;

// Linear HDR frame, bloom from its highlights, then tone mapping. The bloom
// is a chain of half-size blurs added back up, wide and soft but cheap.
export function createPost() {
  const options = { type: THREE.HalfFloatType, depthBuffer: false };
  const frame = new THREE.WebGLRenderTarget(1, 1, options);
  const levels: THREE.WebGLRenderTarget[] = [];
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);

  const texel = { value: new THREE.Vector2() };
  const source = { value: null as THREE.Texture | null };
  // Four bilinear taps half a texel out average a 4x4 block.
  const box = `
    uniform sampler2D source;
    uniform vec2 texel;
    varying vec2 coord;
    vec3 box() {
      vec4 o = texel.xyxy * vec4(-.5, -.5, .5, .5);
      return .25 * (texture2D(source, coord + o.xy).rgb + texture2D(source, coord + o.zy).rgb +
                    texture2D(source, coord + o.xw).rgb + texture2D(source, coord + o.zw).rgb);
    }
  `;
  const make = (fragmentShader: string, extra = {}) => new THREE.ShaderMaterial({
    uniforms: { source, texel, ...extra },
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  // Soft knee: highlights fade in over a range instead of switching on.
  const prefilter = make(box + `
    void main() {
      vec3 c = min(box(), 16.);
      // Only highlights brighter than the ivory itself glow, so edges stay crisp.
      const float threshold = 1.08, knee = .35;
      float bright = max(c.r, max(c.g, c.b));
      float soft = clamp(bright - threshold + knee, 0., 2. * knee);
      soft = soft * soft / (4. * knee + 1e-4);
      gl_FragColor = vec4(c * max(soft, bright - threshold) / max(bright, 1e-4), 1.);
    }
  `);
  const downsample = make(box + `
    void main() { gl_FragColor = vec4(box(), 1.); }
  `);
  const upsample = make(box + `
    void main() { gl_FragColor = vec4(box(), 1.); }
  `);
  upsample.blending = THREE.AdditiveBlending;
  const strength = { value: 0 };
  const composite = make(toneShader + `
    uniform sampler2D frame, source;
    uniform float strength;
    varying vec2 coord;
    void main() {
      vec2 v = coord - .5;
      float vignette = 1. - .34 * dot(v, v);
      vec3 c = (texture2D(frame, coord).rgb + strength * texture2D(source, coord).rgb) * vignette;
      gl_FragColor = vec4(tonemap(c), 1.);
    }
  `, { frame: { value: frame.texture }, strength });

  function setSize(width: number, height: number) {
    if (frame.width === width && frame.height === height && levels.length) return;
    frame.setSize(width, height);
    for (const level of levels) level.dispose();
    levels.length = 0;
    let w = width, h = height;
    while (levels.length < 6 && Math.min(w, h) > 32) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      levels.push(new THREE.WebGLRenderTarget(w, h, options));
    }
    // Each level adds its share, so keep the total the same at any size.
    strength.value = .68 / Math.max(1, levels.length);
  }

  function pass(material: THREE.ShaderMaterial, input: THREE.Texture, size: THREE.Vector2,
    renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null) {
    quad.material = material;
    source.value = input;
    texel.value.set(1 / size.x, 1 / size.y);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  }

  function render(renderer: THREE.WebGLRenderer) {
    const size = (t: THREE.WebGLRenderTarget) => new THREE.Vector2(t.width, t.height);
    if (levels.length) {
      pass(prefilter, frame.texture, size(frame), renderer, levels[0]);
      for (let i = 1; i < levels.length; i++) {
        pass(downsample, levels[i - 1].texture, size(levels[i - 1]), renderer, levels[i]);
      }
      for (let i = levels.length - 1; i > 0; i--) {
        pass(upsample, levels[i].texture, size(levels[i]), renderer, levels[i - 1]);
      }
    }
    quad.material = composite;
    source.value = levels.length ? levels[0].texture : frame.texture;
    if (!levels.length) strength.value = 0;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  }

  function dispose() {
    frame.dispose();
    for (const level of levels) level.dispose();
    quad.geometry.dispose();
    for (const m of [prefilter, downsample, upsample, composite]) m.dispose();
  }

  return { frame, setSize, render, dispose };
}
