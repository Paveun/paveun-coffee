import * as THREE from "three";
import fogShader from "./fog.frag?raw";
import toneShader from "./tone.glsl?raw";

export function createFog(camera: THREE.PerspectiveCamera, time: THREE.IUniform<number>,
  fogScale: THREE.IUniform<number>, defines: Record<string, string>) {
  // A repeatable noise volume, interpolated in all three axes by the GPU.
  const size = 32;
  const data = new Uint8Array(size ** 3);
  let seed = 17;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const noise = new THREE.Data3DTexture(data, size, size, size);
  noise.format = THREE.RedFormat;
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
  noise.minFilter = noise.magFilter = THREE.LinearFilter;
  noise.needsUpdate = true;

  // The volume varies slowly enough to integrate at a lower resolution.
  const integral = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const geometry = new THREE.PlaneGeometry(2, 2);
  const volume = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { time, fogScale, volumeNoise: { value: noise } },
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
    fragmentShader: fogShader,
  }));
  const front = { value: false };
  const layer = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { fogMap: { value: integral.texture }, front, time },
    defines,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: toneShader + `
      varying vec2 coord;
      uniform sampler2D fogMap;
      uniform bool front;
      void main() {
        vec4 mist = texture2D(fogMap, coord);
        vec2 samplePair = front ? mist.rb : mist.ga;
        vec2 fog = samplePair * samplePair;
        float light = fog.y / max(fog.x, .0001);
        vec3 color = vec3(.011, .007, .005) + vec3(.31, .15, .056) * light;
        gl_FragColor = vec4(display(color), fog.x);
      }
    `,
  }));
  volume.frustumCulled = layer.frustumCulled = false;

  return {
    setSize(width: number, height: number) {
      const scale = Math.min(.5, Math.sqrt(120000 / (width * height)));
      integral.setSize(Math.ceil(width * scale), Math.ceil(height * scale));
    },
    integrate(renderer: THREE.WebGLRenderer) {
      renderer.setRenderTarget(integral);
      renderer.render(volume, camera);
    },
    renderLayer(renderer: THREE.WebGLRenderer, foreground: boolean) {
      front.value = foreground;
      renderer.render(layer, camera);
    },
    dispose() {
      geometry.dispose();
      layer.material.dispose();
      volume.material.dispose();
      integral.dispose();
      noise.dispose();
    },
  };
}
