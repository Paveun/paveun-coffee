varying vec3 ray;
uniform sampler2D dyeMap;
uniform float visible, cellSize, time, aspect;

float farHash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float farNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(farHash(i), farHash(i + vec2(1., 0.)), f.x),
             mix(farHash(i + vec2(0., 1.)), farHash(i + 1.), f.x), f.y);
}

float farFbm(vec2 p) {
  float value = 0.;
  float weight = .5;
  for (int i = 0; i < 4; ++i) {
    value += weight * farNoise(p);
    p = mat2(.88, .48, -.48, .88) * p * 2. + 100.;
    weight *= .5;
  }
  return value;
}

// Continuous world-space crema matching dye.frag beyond the simulation patch.
float farSourceAt(vec2 uv) {
  vec2 p = (uv - .5) * vec2(max(aspect, 1.), max(1. / aspect, 1.)) * 6.2 + vec2(1.6, 3.2);
  vec2 t = time * vec2(.022, -.017);
  vec2 q = vec2(farFbm(p + t), farFbm(p + 1. - t));
  vec2 r = vec2(farFbm(p + 1.55 * q + vec2(1.7, 9.2) - t),
                farFbm(p + 1.55 * q + vec2(8.3, 2.8) + t));
  float v = farFbm(p + 1.75 * r);
  float veins = .065 * sin(11. * v + 2.6 * r.x);
  return clamp((v - .48) * 1.75 + .48 + veins, 0., 1.);
}

void main() {
  vec3 incident = normalize(ray);
  // Subtle warm nocturnal glow hugging the lower sky just above the true
  // horizon so the distant liquid meets the atmosphere without a hard seam.
  float leftWarmth = exp(-pow((incident.x + .24) / .52, 2.));
  if (incident.z >= -1e-4) {
    float skyGlow = exp(-max(incident.z, 0.) / .055);
    vec3 nightSky = vec3(.0065, .0028, .0012) * skyGlow * (.35 + 1.15 * leftWarmth);
    gl_FragColor = vec4(display(nightSky), 1.);
    return;
  }
  float dist = -cameraPosition.z / incident.z;
  vec3 point = cameraPosition + incident * dist;

  vec2 coord = .5 + point.xy / surfaceSize;
  float edge = min(min(coord.x, 1. - coord.x), min(coord.y, 1. - coord.y));
  float inSim = smoothstep(0., .12, edge);

  // Per-pixel wave intersection inside the local simulation patch so the
  // coffee surface rises and falls in lockstep with shadow.ts's waterline.
  float height = 0.;
  if (wavesActive && inSim > 0.) {
    for (int i = 0; i < 2; i++) {
      float h = cellSize * waveHeight(point.xy) * inSim;
      float t = (h - cameraPosition.z) / incident.z;
      point = cameraPosition + incident * max(t, 1.);
      coord = .5 + point.xy / surfaceSize;
      edge = min(min(coord.x, 1. - coord.x), min(coord.y, 1. - coord.y));
      inSim = smoothstep(0., .12, edge);
    }
    height = waveHeight(point.xy) * inSim;
  }

  vec2 slope = inSim > 0. ? surfaceSlope(point.xy) * inSim : vec2(0.);
  // Light focusing and letter reflections follow the waves alone so the
  // narrow meniscus never pinches or breaks reflections at letter corners.
  vec3 waveNormal = normalize(vec3(-slope, 1.));

  // Subtle hydrophilic capillary meniscus climbing the letter walls.
  float wall = dist < 480. ? letterDistance(vec3(point.xy, point.z)) : 100.;
  const float reach = .038;
  if (wall < 3. * reach) {
    float e = .04;
    vec2 away = vec2(letterDistance(vec3(point.x + e, point.y, point.z)) - letterDistance(vec3(point.x - e, point.y, point.z)),
                     letterDistance(vec3(point.x, point.y + e, point.z)) - letterDistance(vec3(point.x, point.y - e, point.z))) / (2. * e);
    float rise = exp(-max(wall, 0.) / reach) * smoothstep(3. * reach, 1.5 * reach, wall);
    slope -= .24 * rise * away;
  }
  vec3 normal = normalize(vec3(-slope, 1.));

  vec2 uv = .5 + visible * (coord - .5);
  float simDye = inSim > 0. ? dot(texture2D(dyeMap, clamp(uv, 0., 1.)).rg, vec2(1., 1. / 255.)) : .46;
  float farDye = .46;
  if (inSim < 1.) {
    // Soften distant marbling into calm dark espresso as pixels span larger
    // patches toward the horizon, preventing aliasing.
    float filterOut = exp(-max(dist - 190., 0.) / 420.);
    farDye = mix(.43, farSourceAt(uv), filterOut);
  }
  float dye = mix(farDye, simDye, inSim);
  // Crests concentrate the lighter surface layer. Troughs expose dark coffee.
  dye += .12 * height / sqrt(1. + height * height);
  vec3 color = mix(vec3(.022, .009, .004), vec3(.33, .165, .070), smoothstep(.33, .55, dye));
  float cream = smoothstep(.51, .75, dye);
  color = mix(color, vec3(.78, .55, .33), cream);
  // Subtle studio light pool that keeps foreground swirls lively while
  // letting the far sides recede into dark roast.
  float pool = 1. - .16 * smoothstep(.28, .85, length((point.xy - vec2(-14., -10.)) / vec2(210., 240.)));
  color *= pool;

  // Schlick reflectance rises as the surface turns away from the viewer,
  // turning the distant horizon into a sleek dark liquid mirror.
  const float ior = 1.333;
  float f0 = (ior - 1.) / (ior + 1.);
  f0 *= f0;
  float fresnel = f0 + (1. - f0) * pow(1. - max(0., dot(normal, -incident)), 5.);
  vec3 reflected = reflect(incident, normal);
  float key = keyLight(reflected);
  vec3 L = normalize(toLight);

  // Estimate how a small patch of light contracts as it enters the coffee.
  float concentration = 0.;
  if (wavesActive && inSim > 0.) {
    vec2 cell = 1. / vec2(textureSize(heightMap, 0));
    vec3 transmitted = refract(-L, waveNormal, 1. / ior);
    vec2 surfacePoint = coord / cell;
    vec2 footprint = surfacePoint + 5. * transmitted.xy / -transmitted.z;
    float area = abs(determinant(mat2(dFdx(surfacePoint), dFdy(surfacePoint))));
    float focused = abs(determinant(mat2(dFdx(footprint), dFdy(footprint))));
    concentration = inSim * (area - focused) / max(area + focused, 1.e-6);
  }

  // The letters block part of the window, both for the body and for the
  // reflected highlight, and crowd out the ambient light near their base.
  float lit = dist < 480. ? letterShadow(point + normal * .02, L, 9.) : 1.;
  float occlusion = wall < 2. * letterDepth ? letterOcclusion(point, normal) : 1.;
  float shading = .14 + 1.08 * max(0., dot(normal, toLight)) * lit;
  vec3 body = color * color * shading * (1. + .85 * concentration) * mix(.52, 1., occlusion);
  vec3 sky = environment(reflected) - lightColor * 6. * key * (1. - lit);
  // The low backlight glances off ripple crests and grazes the far surface.
  vec2 glint = (reflected.xz - vec2(-.14, .082)) / vec2(.072, .016);
  float shine = exp(-dot(glint, glint)) + .08 * exp(-.14 * dot(glint, glint));
  sky += vec3(1.55, .72, .26) * shine;
  // Subtle warm atmospheric sheen right along the true horizon line.
  float horizonBand = exp(-pow(max(reflected.z, 0.) / .038, 2.));
  sky += vec3(.014, .0062, .0026) * horizonBand * (.35 + 1.2 * leftWarmth);
  vec3 radiance = mix(body, sky * mix(.72, 1., occlusion), fresnel);

  // A short, attenuated view through the coffee reveals the submerged letters.
  if (dist < 420.) {
    vec3 through = refract(incident, waveNormal, 1. / ior);
    float depth = traceLetters(point, through, 4.);
    if (depth >= 0.) {
      vec3 submerged = letterShade(point + through * depth, through, false) * vec3(.9, .78, .64);
      vec3 transmitted = exp(-depth * vec3(.75, 1.25, 2.));
      radiance = mix(radiance, submerged * (1. - fresnel), transmitted * smoothstep(.04, .22, depth));
    }

    // The reflected letters, rendered with the same material and a warm tint.
    // Trace with waveNormal so reflections meet the waterline cleanly at corners.
    vec3 mirrorRay = reflect(incident, waveNormal);
    float travel = traceLetters(point, mirrorRay, 1e4);
    if (travel >= 0.) {
      vec3 mirrored = letterShade(point + mirrorRay * travel, mirrorRay, false) * vec3(1., .86, .70);
      float clarity = exp(-travel * .022) * (1. - .34 * cream);
      float mirrorFresnel = f0 + (1. - f0) * pow(1. - max(0., dot(waveNormal, -incident)), 5.);
      radiance = mix(radiance, mirrored, min(1., mirrorFresnel + .34) * clarity);
    }
  }

  // Exponential aerial perspective: distant liquid melts seamlessly into the
  // nocturnal horizon glow so the horizon reads as miles away without a harsh step.
  float haze = 1. - exp(-max(dist - 210., 0.) / 620.);
  vec3 horizonTint = vec3(.0065, .0028, .0012) * (.35 + 1.15 * leftWarmth);
  radiance = mix(radiance, horizonTint, haze);
  gl_FragColor = vec4(display(radiance), 1.);
}
