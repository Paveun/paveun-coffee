uniform highp sampler3D volumeNoise;
uniform float time, fogScale;
varying vec3 ray;

// Return extinction and the light scattered toward the camera.
vec2 mistSample(vec3 p) {
  float distant = smoothstep(.15, 1.6, p.y);
  // Air moves across the wordmark and toward the viewer. Gentle eddies
  // lift translucent wisps of steam off the hot coffee.
  vec3 scale = vec3(4.2, 3.8, 14.5);
  vec3 q = p * scale - time * vec3(.036, -.062, .028);
  q.x -= .34 * sin(2.8 * p.y + 8.5 * p.z - .18 * time);
  float bank = texture(volumeNoise, q / 32.).r;
  vec3 warped = q + vec3(0., 0., 2.2 * (bank - .5));
  float curl = texture(volumeNoise, (2.2 * warped + vec3(.024 * time, 3., 7.)) / 32.).r;
  float detail = texture(volumeNoise, (4.8 * warped + curl) / 32.).r;
  float density = smoothstep(.42, .78, .5 * bank + .34 * curl + .16 * detail);

  // Lift separate wisps off the surface, leaving clear dark night air above.
  float lift = smoothstep(.28, .86, bank) * (.035 + .11 * distant);
  float height = (p.z - lift) / (.065 + .075 * distant);
  float edges = smoothstep(-.55, -.12, p.y) * (1. - smoothstep(1.3, 2.35, p.y));
  float extinction = density * edges * exp(-3.2 * height * height) * (.58 + .26 * distant);

  // Probe toward the key light. Exposed ridges catch warm amber light while
  // denser folds softly shade the vapor behind them.
  vec3 lightStep = .055 * normalize(vec3(-.68, -1.05, .82));
  float cover = texture(volumeNoise, (q + lightStep * scale) / 32.).r;
  float exposure = smoothstep(-.24, .34, bank - cover + .14 * height);
  // A soft pool of warm amber backlight breaks through the distant steam.
  vec2 offset = (p.xy - vec2(-.52, 1.15)) * vec2(.85, 1.1);
  float glow = exp(-dot(offset, offset));
  return vec2(extinction, .10 + (.55 + 6.5 * glow) * exposure * exposure);
}

void main() {
  // March in world space scaled by fogScale, supporting rays both below and
  // above the true optical horizon.
  vec3 origin = cameraPosition / fogScale;
  vec3 rd = normalize(ray);
  float tY0 = (-.55 - origin.y) / max(rd.y, 1e-5);
  float tY1 = (2.4 - origin.y) / max(rd.y, 1e-5);
  float tZ0 = 0., tZ1 = 1e9;
  if (abs(rd.z) < 1e-5) {
    if (origin.z < 0. || origin.z > .42) tZ1 = -1.;
  } else {
    float a = -origin.z / rd.z;
    float b = (.42 - origin.z) / rd.z;
    tZ0 = min(a, b);
    tZ1 = max(a, b);
  }
  float start = max(max(tY0, tZ0), 0.);
  float end = min(tY1, tZ1);
  vec2 alpha = vec2(0.), light = vec2(0.);
  if (end > start) {
    float stepSize = (end - start) / 28.;
    vec3 p = origin + rd * (start + .5 * stepSize);
    for (int i = 0; i < 28; ++i) {
      // Split each interval at the front face so only nearer mist veils it.
      float front = clamp(.5 - p.y / (rd.y * stepSize), 0., 1.);
      vec2 mist = mistSample(p);
      vec2 depth = vec2(front, 1. - front) * mist.x * stepSize;
      vec2 weight = (1. - alpha) * (1. - exp(-depth));
      light += weight * mist.y;
      alpha += weight;
      p += rd * stepSize;
    }
  }
  // Square-root encoding preserves faint gradations in the 8-bit target.
  gl_FragColor = sqrt(vec4(alpha, light));
}
