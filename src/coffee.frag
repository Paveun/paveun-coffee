varying vec3 ray;
uniform sampler2D dyeMap;
uniform float visible, aspect;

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
  for (int i = 0; i < 5; ++i) {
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

  // Exact heightfield raymarch + binary refinement inside the tight live wave
  // envelope. Never diverges on steep grazing ripples and stays locked to shadow.ts.
  float height = 0.;
  if (wavesActive && inSim > 0. && maxWave > .005) {
    float hBound = min(maxWave, cameraPosition.z * .8);
    float tMin = max((hBound - cameraPosition.z) / incident.z, 1.);
    float tMax = (-hBound - cameraPosition.z) / incident.z;
    float dt = (tMax - tMin) / 10.;
    float tPrev = tMin;
    bool hit = false;
    for (int i = 1; i <= 10; i++) {
      float t = tMin + dt * float(i);
      vec3 q = cameraPosition + incident * t;
      vec2 quv = .5 + q.xy / surfaceSize;
      float qedge = min(min(quv.x, 1. - quv.x), min(quv.y, 1. - quv.y));
      float qsim = smoothstep(0., .12, qedge);
      float h = qsim > 0. ? cellSize * waveHeight(q.xy) * qsim : 0.;
      if (q.z <= h) {
        float lo = tPrev, hi = t;
        for (int b = 0; b < 4; b++) {
          float mid = .5 * (lo + hi);
          vec3 m = cameraPosition + incident * mid;
          vec2 muv = .5 + m.xy / surfaceSize;
          float medge = min(min(muv.x, 1. - muv.x), min(muv.y, 1. - muv.y));
          float msim = smoothstep(0., .12, medge);
          float mh = msim > 0. ? cellSize * waveHeight(m.xy) * msim : 0.;
          if (m.z <= mh) hi = mid; else lo = mid;
        }
        dist = .5 * (lo + hi);
        point = cameraPosition + incident * dist;
        hit = true;
        break;
      }
      tPrev = t;
    }
    if (hit) {
      coord = .5 + point.xy / surfaceSize;
      edge = min(min(coord.x, 1. - coord.x), min(coord.y, 1. - coord.y));
      inSim = smoothstep(0., .12, edge);
      height = inSim > 0. ? waveHeight(point.xy) * inSim : 0.;
    }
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
    // patches toward the horizon, skipping expensive FBM once filtered out.
    float filterOut = exp(-max(dist - 190., 0.) / 420.);
    farDye = filterOut > .01 ? mix(.43, farSourceAt(uv), filterOut) : .43;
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
  // Crema foam is a touch silkier than bare dark espresso while staying glassy.
  const float ior = 1.333;
  float f0 = (ior - 1.) / (ior + 1.);
  f0 *= f0;
  float fresnel = (f0 + (1. - f0) * pow(1. - max(0., dot(normal, -incident)), 5.))
    * (1. - .18 * cream);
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
  // reflected highlight, and softly shade ambient light right at their base.
  float lit = dist < 480. ? letterShadow(point + normal * .02, L, 9.) : 1.;
  float aoBlend = smoothstep(1.5 * letterDepth, .15 * letterDepth, wall);
  float occlusion = aoBlend > 0. ? mix(1., letterOcclusion(point, waveNormal), aoBlend * .65) : 1.;
  float shading = .12 + 1.95 * max(0., dot(normal, L)) * lit;
  vec3 body = color * color * shading * (1. + .85 * concentration) * mix(.58, 1., occlusion);
  vec3 sky = environment(reflected) - lightColor * 6. * key * (1. - lit);
  // The low backlight softly warms the calm surface and ignites on ripple crests.
  vec2 glint = (reflected.xz - vec2(-.14, .082)) / vec2(.072, .016);
  float shine = exp(-dot(glint, glint)) + .08 * exp(-.14 * dot(glint, glint));
  float rippleBoost = wavesActive ? mix(.85, 1.85, clamp(length(slope) * 4.5, 0., 1.)) : .72;
  sky += vec3(1.55, .72, .26) * shine * rippleBoost * mix(.12, 1., lit);
  // Subtle warm atmospheric sheen right along the true horizon line.
  float horizonBand = exp(-pow(max(reflected.z, 0.) / .038, 2.));
  sky += vec3(.014, .0062, .0026) * horizonBand * (.35 + 1.2 * leftWarmth);
  vec3 radiance = mix(body, sky * mix(.42, 1., lit) * mix(.76, 1., occlusion), fresnel);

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
    // Only reflect parts of the letters actually above the moving waterline.
    vec3 mirrorRay = reflect(incident, waveNormal);
    if (mirrorRay.z > 0.) {
      float travel = traceLetters(point, mirrorRay, 1e4);
      if (travel >= 0.) {
        vec3 hit = point + mirrorRay * travel;
        float hitWater = wavesActive ? cellSize * waveHeight(hit.xy) : 0.;
        float aboveWater = smoothstep(-.05, .05, hit.z - hitWater);
        if (aboveWater > 0.) {
          vec3 mirrored = letterShade(hit, mirrorRay, false) * vec3(1., .86, .70);
          float clarity = exp(-travel * .022) * (1. - .34 * cream);
          float mirrorFresnel = f0 + (1. - f0) * pow(1. - max(0., dot(waveNormal, -incident)), 5.);
          radiance = mix(radiance, mirrored, min(1., mirrorFresnel + .34) * clarity * aboveWater);
        }
      }
    }
  }

  // Exponential aerial perspective: distant liquid melts seamlessly into the
  // nocturnal horizon glow so the horizon reads as miles away without a harsh step.
  float haze = 1. - exp(-max(dist - 210., 0.) / 620.);
  vec3 horizonTint = vec3(.0065, .0028, .0012) * (.35 + 1.15 * leftWarmth);
  radiance = mix(radiance, horizonTint, haze);
  gl_FragColor = vec4(display(radiance), 1.);
}
