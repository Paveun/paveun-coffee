varying vec2 coord;
uniform sampler2D previousDye, velocity, heightMap;
uniform float time, aspect, dt, visible;
uniform bool reset, refreshSource, wavesActive;

float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f*f*(3. - 2.*f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
             mix(hash(i + vec2(0,1)), hash(i + 1.), f.x), f.y);
}

float fbm(vec2 p) {
  float value = 0.;
  float weight = .5;
  for (int i = 0; i < 5; ++i) {
    value += weight * noise(p);
    p = mat2(.88,.48,-.48,.88)*p*2. + 100.;
    weight *= .5;
  }
  return value;
}

float sourceAt(vec2 coord) {
  vec2 p = (coord-.5)*vec2(max(aspect,1.), max(1./aspect,1.))*6.2 + vec2(1.6, 3.2);
  vec2 t = time * vec2(.010,-.008);
  vec2 q = vec2(fbm(p+t), fbm(p+1.-t));
  vec2 r = vec2(fbm(p+1.55*q+vec2(1.7,9.2)-t), fbm(p+1.55*q+vec2(8.3,2.8)+t));
  float v = fbm(p + 1.75*r);
  // Layer organic marbling veins across the currents so dark espresso
  // and bright crema ribbons interweave across the foreground stirring zone.
  float veins = .065 * sin(11. * v + 2.6 * r.x);
  return clamp((v - .48) * 1.75 + .48 + veins, 0., 1.);
}

void main() {
  // The base pattern evolves slowly. Keep it in the spare blue channel
  // while the two higher precision dye channels follow the flow every frame.
  float source = refreshSource ? sourceAt(coord) : texture2D(previousDye, coord).b;
  vec2 border = smoothstep(vec2(0.), vec2(.06), min(coord, 1.-coord));
  vec2 back = coord - dt*texture2D(velocity, coord).xy*border;
  // Transport the actual surface color with each wave. The green channel
  // holds the potential integrated over all physics steps since the last frame.
  vec2 waveUV = .5 + (coord-.5)/visible;
  if (wavesActive && dt > 0. && all(lessThan(abs(waveUV-.5), vec2(.5)))) {
    vec2 cell = 1. / vec2(textureSize(heightMap, 0));
    vec2 travel = .5 * vec2(
      texture2D(heightMap, waveUV + vec2(cell.x,0.)).g - texture2D(heightMap, waveUV - vec2(cell.x,0.)).g,
      texture2D(heightMap, waveUV + vec2(0.,cell.y)).g - texture2D(heightMap, waveUV - vec2(0.,cell.y)).g
    );
    back -= visible * cell * travel;
  }
  // Pack dye into two channels so small changes survive repeated filtering
  // even without floating-point framebuffer support.
  float carried = dot(texture2D(previousDye, back).rg, vec2(1., 1./255.));
  float dye = mix(carried, source, reset ? 1. : 1.-exp(-dt*.065));
  gl_FragColor = vec4(floor(dye*255.)/255., fract(dye*255.), source, 1.);
}
