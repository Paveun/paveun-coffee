varying vec2 coord;
varying vec3 viewRay;
uniform sampler2D heightMap, dyeMap, letterMap;
uniform vec2 letterSize;
uniform vec3 letterCenter;
uniform float time;
uniform float visible;
uniform bool wavesActive;

// Broad window light and a softer return on the opposite side.
float softbox(vec3 ray, vec2 direction, vec2 spread) {
  vec2 delta = (ray.xy - direction) / spread;
  return exp(-dot(delta, delta)) * smoothstep(0., .6, ray.z);
}

// Integrate the window over the letter mask. A small mip footprint blends
// neighboring samples as the penumbra widens away from the contact edge.
float windowShadow(vec2 uv, float distanceToText) {
  vec2 texels = vec2(textureSize(letterMap, 0));
  vec2 radius = distanceToText * vec2(.19, .15) / letterSize;
  float lod = log2(max(1., .52 * radius.x * texels.x));
  float shade = 0.;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offset = vec2(x, y) * radius * .62;
      float weight = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.);
      shade += weight * textureLod(letterMap, uv + offset, lod).a;
    }
  }
  return shade / 16.;
}

void main() {
  vec2 cell = 1. / vec2(textureSize(heightMap, 0));
  float height = 0.;
  vec2 slope = vec2(0.);
  if (wavesActive) {
    height = texture2D(heightMap, coord).r;
    slope = .5 * vec2(
      texture2D(heightMap, coord + vec2(cell.x,0.)).r - texture2D(heightMap, coord - vec2(cell.x,0.)).r,
      texture2D(heightMap, coord + vec2(0.,cell.y)).r - texture2D(heightMap, coord - vec2(0.,cell.y)).r
    );
  }
  // The slow swell breaks up the reflected letters even between taps.
  vec3 point = cameraPosition + viewRay;
  vec2 drift = point.xy * .4 + time * vec2(.52, -.37);
  slope += .008 * vec2(sin(drift.x + drift.y) + cos(drift.x*.6 - drift.y*1.6),
                       sin(drift.y + sin(drift.x)) + sin(dot(drift, vec2(.8, 2.5))));
  vec3 normal = normalize(vec3(-slope, 1.));
  vec3 incident = normalize(viewRay);

  vec2 uv = .5 + visible * (coord - .5);
  float dye = dot(texture2D(dyeMap, uv).rg, vec2(1.,1./255.));
  // Crests concentrate the lighter surface layer. Troughs expose dark coffee.
  dye += .092 * height / sqrt(1. + height*height);
  vec3 color = mix(vec3(.056,.024,.013), vec3(.29,.16,.085), smoothstep(.35,.55,dye));
  color = mix(color, vec3(.68,.49,.32), smoothstep(.49,.66,dye));
  color *= .76 + .24*smoothstep(.1,.48,length(coord-.5));

  // Schlick reflectance rises as the surface turns away from the viewer.
  const float ior = 1.333;
  float f0 = (ior - 1.) / (ior + 1.);
  f0 *= f0;
  float fresnel = f0 + (1.-f0) * pow(1.-max(0., dot(normal, -incident)), 5.);
  vec3 reflected = reflect(incident, normal);
  // Light comes from just left of the viewer. Use this same direction for
  // direct shading, reflected highlights, light focusing and cast shadows.
  vec3 toLight = vec3(-.48, -1.12, 1.);
  float key = softbox(reflected, normalize(toLight).xy, vec2(.32,.24));
  float fill = softbox(reflected, vec2(.38,.61), vec2(.075,.24));
  float sky = smoothstep(.77,.97,reflected.y);
  vec3 light = vec3(1.,.78,.53) * (6.*key + 1.25*fill + .35*sky);

  // Estimate how a small patch of light contracts as it enters the coffee.
  // Only a shallow layer contributes before the light is absorbed.
  float concentration = 0.;
  if (wavesActive) {
    vec3 incoming = -normalize(toLight);
    vec3 transmitted = refract(incoming, normal, 1./ior);
    vec2 surfacePoint = coord / cell;
    vec2 footprint = surfacePoint + 5. * transmitted.xy / -transmitted.z;
    float area = abs(determinant(mat2(dFdx(surfacePoint), dFdy(surfacePoint))));
    float focused = abs(determinant(mat2(dFdx(footprint), dFdy(footprint))));
    concentration = (area - focused) / max(area + focused, 1.e-6);
  }
  float shading = max(.2, dot(normal, toLight));
  vec3 body = color * color * shading * (1. + .85*concentration);
  vec3 radiance = mix(body, light, fresnel);
  // Intersect the reflected view ray with the vertical wordmark. The
  // mesh depth test hides the submerged portion of the actual letters.
  vec3 local = point - letterCenter;
  // Only fragments close to the wordmark can see its shadow or reflection.
  if (abs(local.y) < letterSize.y * 1.6 && abs(local.x) < letterSize.x * .8) {
    float travel = -local.y / max(.001, reflected.y);
    vec2 mirrorUV = .5 + (local.xz + travel * reflected.xz) / letterSize;
    float reflection = textureLod(letterMap, mirrorUV, 1.6).a * step(0., travel);
    float fade = exp(-max(0., travel) * 4. / letterSize.y);

    // The letters block the key light but leave the soft fill and sky.
    float distanceToText = -local.y / toLight.y;
    if (distanceToText > 0. && distanceToText < .55 * letterSize.y) {
      vec2 shadowUV = .5 + (local.xz + distanceToText * toLight.xz) / letterSize;
      float shade = windowShadow(shadowUV, distanceToText);
      radiance -= shade * (.86 * body * (1. - fresnel) +
        vec3(1.,.78,.53) * 6. * key * fresnel);
    }

    // Nearby strokes also occlude ambient light on both sides of the base.
    float gap = abs(local.y) / letterSize.y;
    if (gap < .12) {
      vec2 baseUV = .5 + local.xz / letterSize;
      float spread = (.012 + gap) * float(textureSize(letterMap, 0).y);
      float occlusion = textureLod(letterMap, baseUV, log2(max(1., spread))).a;
      radiance *= 1. - .72 * occlusion * exp(-gap * 44.);
    }
    radiance += vec3(1.,.77,.5) * reflection * fade * (.09 + fresnel);

    // A short, attenuated view through the coffee reveals the wet letter bases.
    vec3 through = refract(incident, normal, 1./ior);
    float depth = -local.y / max(.001, through.y);
    vec2 wetUV = .5 + (local.xz + depth * through.xz) / letterSize;
    float wet = textureLod(letterMap, wetUV, 1.).a * step(0., depth);
    float contact = exp(-max(depth,0.) * 32. / letterSize.y);
    radiance = mix(radiance, vec3(.72,.48,.28), .79 * wet * contact);
  }
  gl_FragColor = vec4(sqrt(radiance), 1.);
}
