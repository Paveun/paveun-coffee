uniform highp sampler3D volumeNoise;
uniform float time, farEdge;
varying vec3 ray;

// Return extinction and the light scattered toward the camera.
vec2 mistSample(vec3 p) {
  float distant = smoothstep(.18, .95, p.y);
  // Air moves across the wordmark and toward the viewer. Gentle eddies
  // lift translucent wisps of steam off the hot coffee.
  vec3 scale = vec3(2.8, 3.2, 9.5);
  vec3 q = p * scale - time * vec3(.048, -.085, .038);
  q.x -= .32 * sin(3.2 * p.y + 7.5 * p.z - .26 * time);
  float bank = texture(volumeNoise, q / 32.).r;
  vec3 warped = q + vec3(0., 0., 2.1 * (bank - .5));
  float curl = texture(volumeNoise, (2.2 * warped + vec3(.035 * time, 3., 7.)) / 32.).r;
  float detail = texture(volumeNoise, (4.8 * warped + curl) / 32.).r;
  float density = smoothstep(.42, .78, .5 * bank + .34 * curl + .16 * detail);

  // Lift separate wisps off the surface, leaving clear dark air above.
  float lift = smoothstep(.28, .86, bank) * (.045 + .14 * distant);
  float height = (p.z - lift) / (.095 + .075 * distant);
  float edges = smoothstep(-.55, -.16, p.y) * (1. - smoothstep(.85, 1.38, p.y));
  float extinction = density * edges * exp(-3.1 * height * height) * (.92 + .34 * distant);

  // Probe toward the key light. Exposed ridges catch warm amber light while
  // denser folds softly shade the vapor behind them.
  vec3 lightStep = .065 * normalize(vec3(-.48, -1.12, 1.));
  float cover = texture(volumeNoise, (q + lightStep * scale) / 32.).r;
  float exposure = smoothstep(-.24, .34, bank - cover + .14 * height);
  // A soft pool of warm amber backlight breaks through the steam behind-left.
  vec2 offset = (p.xy - vec2(-.56, .74)) * vec2(1.05, 1.85);
  float glow = exp(-dot(offset, offset));
  return vec2(extinction, .11 + (.58 + 7.5 * glow) * exposure * exposure);
}

void main() {
  // March in world space, scaled so the far edge of the coffee is at y=1.
  vec3 origin = cameraPosition / farEdge;
  vec3 rd = normalize(ray);
  float start = max((-.55 - origin.y) / rd.y, (.42 - origin.z) / rd.z);
  float end = min((1.4 - origin.y) / rd.y, -origin.z / rd.z);
  vec2 alpha = vec2(0.), light = vec2(0.);
  if (end > start) {
    float stepSize = (end - start) / 36.;
    vec3 p = origin + rd * (start + .5 * stepSize);
    for (int i = 0; i < 36; ++i) {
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
