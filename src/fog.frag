uniform highp sampler3D volumeNoise;
uniform float time, farEdge;
varying vec3 ray;

// Return extinction and the light scattered toward the camera.
vec2 mistSample(vec3 p) {
  float distant = smoothstep(.24, .95, p.y);
  // Air moves across the wordmark and toward the viewer. Faster eddies
  // roll through the low bank, lifting wisps from the coffee.
  vec3 scale = vec3(4.5, 5., 16.);
  vec3 q = p * scale - time * vec3(.055, -.10, .035);
  q.x -= .38 * sin(4. * p.y + 9. * p.z - .28 * time);
  float bank = texture(volumeNoise, q / 32.).r;
  vec3 warped = q + vec3(0., 0., 2.4 * (bank - .5));
  float curl = texture(volumeNoise, (2.3 * warped + vec3(.04 * time, 3., 7.)) / 32.).r;
  float detail = texture(volumeNoise, (5.1 * warped + curl) / 32.).r;
  float density = smoothstep(.36, .73, .5 * bank + .34 * curl + .16 * detail);

  // Lift separate folds off the surface, leaving pockets of clear air.
  float lift = smoothstep(.28, .85, bank) * (.045 + .11 * distant);
  float height = (p.z - lift) / (.095 + .055 * distant);
  float edges = smoothstep(-.48, -.24, p.y) * (1. - smoothstep(1., 1.4, p.y));
  float extinction = density * edges * exp(-3. * height * height) * (1.68 + .36 * distant);

  // Probe toward the key light. Exposed ridges catch warm light while
  // denser folds shade the air behind them.
  vec3 lightStep = .055 * normalize(vec3(-.48, -1.12, 1.));
  float cover = texture(volumeNoise, (q + lightStep * scale) / 32.).r;
  float exposure = smoothstep(-.25, .32, bank - cover + .12 * height);
  // A pool of amber light at the far left breaks through the vapor.
  vec2 offset = (p.xy - vec2(-.54, .83)) * vec2(1.9, 2.8);
  float glow = exp(-dot(offset, offset));
  return vec2(extinction, .06 + (.44 + 8.5 * glow) * exposure * exposure);
}

void main() {
  // March in world space, scaled so the far edge of the coffee is at y=1.
  vec3 origin = cameraPosition / farEdge;
  vec3 rd = normalize(ray);
  float start = max((-.48 - origin.y) / rd.y, (.32 - origin.z) / rd.z);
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
