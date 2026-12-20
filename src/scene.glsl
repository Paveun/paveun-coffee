// Shared by the coffee surface and the letters, so that what one shows in
// reflections, refractions and shadows is exactly what the other renders.
uniform sampler2D heightMap, letterField;
uniform vec2 letterSize, surfaceSize;
uniform vec3 letterCenter;
uniform float letterDepth, letterRadius, cellSize, maxWave;
uniform bool wavesActive;

// Light comes from left of the viewer and above, casting diagonal shadows
// across the coffee behind the wordmark.
const vec3 toLight = vec3(-.68, -1.05, .82);
const vec3 lightColor = vec3(1., .78, .53);

// Broad window light and a softer return on the opposite side.
float softbox(vec3 ray, vec2 direction, vec2 spread) {
  vec2 delta = (ray.xy - direction) / spread;
  return exp(-dot(delta, delta)) * smoothstep(0., .6, ray.z);
}

float keyLight(vec3 ray) {
  // A hot core in the middle of the window draws crisp lines on the bevels.
  float core = pow(max(dot(ray, normalize(toLight)), 0.), 400.);
  return softbox(ray, normalize(toLight).xy, vec2(.32, .24)) + 4. * core;
}

// Radiance arriving from a direction, excluding the letters themselves.
vec3 environment(vec3 ray) {
  // Keep the right-side fill elevated so it catches letter bevels without
  // creating a stray reflection spot in the lower-right foreground coffee.
  float fill = softbox(ray, vec2(.44, .56), vec2(.08, .20)) * smoothstep(.36, .68, ray.z);
  // The far side of the room opens onto the black backdrop. Keep the
  // window highlights without washing out the coffee at grazing angles.
  float backdrop = smoothstep(.65, .95, ray.y);
  vec3 room = vec3(.05, .035, .024) * smoothstep(-.1, .4, ray.z);
  vec3 coffee = vec3(.016, .008, .004) * (1. - smoothstep(-.1, 0., ray.z));
  // A high strip light makes a narrow rim along the glazed edges.
  float rim = softbox(ray, vec2(-.18, .64), vec2(.58, .065));
  return lightColor * (6. * keyLight(ray) + 1.25 * fill + 3.4 * rim)
    + room * mix(1., .18, backdrop) + coffee;
}

// The wordmark outline as a distance field in world units on the xz plane.
float outline(vec2 xz) {
  vec2 uv = .5 + (xz - letterCenter.xz) / letterSize;
  vec2 inside = clamp(uv, 0., 1.);
  return textureLod(letterField, inside, 0.).r + length((uv - inside) * letterSize);
}

// Wave height at xy, keeping samples on the liquid side of the 2D solid
// letter footprint so waves keep full amplitude against the walls without
// bleeding across or sampling the zeroed interior of solid strokes.
float waveHeight(vec2 xy) {
  if (!wavesActive) return 0.;
  vec2 uv = .5 + xy / surfaceSize;
  float rows = float(textureSize(heightMap, 0).y);
  float cellY = 1. / rows;
  float cellWorldY = surfaceSize.y * cellY;
  float midY = .5 * letterDepth;
  float span = cellWorldY + midY;
  float nearY = 1. - smoothstep(midY, span, abs(xy.y - midY));
  if (nearY > 0.) {
    float wallMask = smoothstep(.7, .0, outline(vec2(xy.x, 0.))) * nearY;
    float baseRow = floor(.5 * rows + .5);
    float depthRows = max(1., floor(letterDepth / cellWorldY + .5));
    float frontRow = (baseRow - .5) * cellY;
    float backRow = (baseRow + depthRows + .5) * cellY;
    float clampedY = xy.y <= midY ? min(uv.y, frontRow) : max(uv.y, backRow);
    uv.y = mix(uv.y, clampedY, wallMask);
  }
  return textureLod(heightMap, uv, 0.).r;
}

// Slope of the coffee from the simulated waves. Between stirs the surface
// is still, so reflections are a clean mirror.
vec2 surfaceSlope(vec2 xy) {
  if (!wavesActive) return vec2(0.);
  vec2 stepWorld = surfaceSize / vec2(textureSize(heightMap, 0));
  float sx = .5 * (waveHeight(xy + vec2(stepWorld.x, 0.)) - waveHeight(xy - vec2(stepWorld.x, 0.)));
  float midY = .5 * letterDepth;
  float syCenter = .5 * (waveHeight(xy + vec2(0., stepWorld.y)) - waveHeight(xy - vec2(0., stepWorld.y)));
  float wallMask = smoothstep(.7, .0, outline(vec2(xy.x, 0.)))
    * (1. - smoothstep(midY, stepWorld.y + midY, abs(xy.y - midY)));
  if (wallMask > 0.) {
    float syOneSided = xy.y <= midY
      ? waveHeight(xy) - waveHeight(xy - vec2(0., stepWorld.y))
      : waveHeight(xy + vec2(0., stepWorld.y)) - waveHeight(xy);
    return vec2(sx, mix(syCenter, syOneSided, wallMask));
  }
  return vec2(sx, syCenter);
}

// The outline extruded back from the front face, with rounded edges.
float letterDistance(vec3 p) {
  float r = letterRadius;
  vec2 w = vec2(outline(p.xz) + r,
                abs(p.y - letterCenter.y - .5 * letterDepth) - .5 * letterDepth + r);
  return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - r;
}

vec3 letterNormal(vec3 p) {
  // Across the walls, measure over a few texels so the texel steps of the
  // outline don't show as ribbing. The silhouette itself is unaffected.
  float e = 2.5 * letterSize.x / float(textureSize(letterField, 0).x);
  float f = .25 * e;
  return normalize(vec3(
    letterDistance(p + vec3(e, 0., 0.)) - letterDistance(p - vec3(e, 0., 0.)),
    (letterDistance(p + vec3(0., f, 0.)) - letterDistance(p - vec3(0., f, 0.))) * e / f,
    letterDistance(p + vec3(0., 0., e)) - letterDistance(p - vec3(0., 0., e))));
}

// Entry and exit distances of a ray through the letters' bounding box.
vec2 letterBounds(vec3 ro, vec3 rd) {
  vec3 lo = vec3(letterCenter.x - .5 * letterSize.x, letterCenter.y, letterCenter.z - .5 * letterSize.y);
  vec3 hi = vec3(letterCenter.x + .5 * letterSize.x, letterCenter.y + letterDepth, letterCenter.z + .5 * letterSize.y);
  vec3 inv = 1. / (rd + vec3(equal(rd, vec3(0.))) * 1e-6);
  vec3 a = (lo - ro) * inv, b = (hi - ro) * inv;
  vec3 near = min(a, b), far = max(a, b);
  return vec2(max(max(near.x, near.y), near.z), min(min(far.x, far.y), far.z));
}

// Distance along the ray to the letters within reach, or -1 for a miss.
float traceLetters(vec3 ro, vec3 rd, float reach) {
  vec2 range = letterBounds(ro, rd);
  range.y = min(range.y, reach);
  if (range.y <= max(range.x, 0.)) return -1.;
  float t = max(range.x, 0.);
  for (int i = 0; i < 48; i++) {
    float d = letterDistance(ro + rd * t);
    if (d < .004 + .002 * t) return t;
    t += d;
    if (t > range.y) break;
  }
  return -1.;
}

// Soft shadow from an area light: the closest approach to the letters along
// the ray, relative to its length, sets how much of the window remains.
float letterShadow(vec3 ro, vec3 rd, float sharpness) {
  vec2 range = letterBounds(ro, rd);
  if (range.y <= max(range.x, 0.)) return 1.;
  float t = max(range.x, .01);
  float lit = 1.;
  for (int i = 0; i < 32; i++) {
    float d = letterDistance(ro + rd * t);
    lit = min(lit, sharpness * d / t);
    t += clamp(d, .04, .8);
    if (lit < -1. || t > range.y) break;
  }
  lit = max(lit, -1.);
  return .25 * (1. + lit) * (1. + lit) * (2. - lit);
}

float letterOcclusion(vec3 p, vec3 n) {
  float occlusion = 0., weight = 1.;
  for (int i = 1; i <= 4; i++) {
    float h = .3 * letterDepth * float(i);
    occlusion += (h - letterDistance(p + n * h)) * weight;
    weight *= .7;
  }
  return clamp(1. - .75 * occlusion / letterDepth, 0., 1.);
}

// The key light mirrored by the coffee lands on the lower front faces.
// Curvature of the surface where it bounced focuses it into moving caustics.
vec3 causticLight(vec3 p, vec3 n) {
  if (p.z <= 0.) return vec3(0.);
  vec3 L = normalize(toLight);
  vec3 arrival = vec3(L.xy, -L.z);
  float facing = max(0., dot(n, arrival));
  if (facing <= 0.) return vec3(0.);
  float travel = p.z / L.z;
  vec2 q = p.xy + travel * L.xy;
  float e = .6;
  float divergence = (surfaceSlope(q + vec2(e, 0.)).x - surfaceSlope(q - vec2(e, 0.)).x +
                      surfaceSlope(q + vec2(0., e)).y - surfaceSlope(q - vec2(0., e)).y) / (2. * e);
  float focus = clamp(1. / max(.2, 1. + 5. * travel * divergence), 0., 3.5);
  float fade = exp(-p.z / letterSize.y * 7.);
  return lightColor * .42 * facing * focus * fade;
}

// Glazed ivory. Detailed shading adds self-shadowing, occlusion and caustics
// for the letters themselves; reflections and refractions skip them.
vec3 letterLight(vec3 p, vec3 rd, float shadow, float occlusion, bool detailed) {
  vec3 n = letterNormal(p);
  vec3 L = normalize(toLight);
  // Waves dynamically wet the porcelain as crests lap up the letter faces.
  float water = wavesActive ? max(cellSize * waveHeight(p.xy), 0.) : 0.;
  float above = (p.z - water) / letterSize.y;
  // The coffee wets the base, darkening it and making it glossier.
  float wet = 1. - smoothstep(.0, .03, above);
  vec3 albedo = mix(vec3(.74, .52, .32), vec3(.99, .95, .87), smoothstep(-.04, .30, above));
  albedo *= 1. - .36 * wet;
  // Light from the coffee below fades with height and faces downward.
  float near = exp(-max(above, 0.) * 8.5);
  vec3 irradiance = vec3(1., .86, .7) * 1.04 * max(0., dot(n, L)) * shadow
    + vec3(.58, .55, .52) * (.32 + .32 * max(n.z, 0.) + .07 * n.x) * occlusion
    + vec3(.42, .20, .08) * near * (.65 - .35 * n.z) * occlusion;
  // Light skims the upper edges from the far side of the coffee.
  irradiance += vec3(1., .68, .36) * .95 * max(0., dot(n, normalize(vec3(-.45, 1., .5))));
  if (detailed) irradiance += causticLight(p, n) * occlusion;
  // Clear glaze over the body.
  float cosine = max(0., dot(n, -rd));
  float base = mix(.05, .12, wet);
  float glaze = base + (1. - base) * pow(1. - cosine, 5.);
  vec3 r = reflect(rd, n);
  vec3 specular = environment(r) * glaze * mix(1., shadow, .85) * mix(.4, 1., occlusion);
  return albedo * irradiance * (1. - glaze) + specular;
}

vec3 letterShade(vec3 p, vec3 rd, bool detailed) {
  if (!detailed) return letterLight(p, rd, 1., 1., false);
  vec3 n = letterNormal(p);
  return letterLight(p, rd, letterShadow(p + n * .03, normalize(toLight), 9.),
                     letterOcclusion(p, n), true);
}
