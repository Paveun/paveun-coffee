varying vec2 coord;
varying vec3 viewRay;
uniform sampler2D dyeMap;
uniform float visible, farEdge;

void main() {
  float height = wavesActive ? texture2D(heightMap, coord).r : 0.;
  vec3 point = cameraPosition + viewRay;
  if (point.y > farEdge) discard;
  vec2 slope = surfaceSlope(point.xy);
  // Light focusing follows the waves alone. The meniscus is too narrow to
  // focus visibly, and its creases between strokes would draw hard lines.
  vec3 waveNormal = normalize(vec3(-slope, 1.));

  // Coffee climbs the walls of the letters in a thin meniscus that catches
  // the light like the real one. Kept to about a pixel: any wider and it
  // tilts the surface toward the viewer, hiding the reflection of the letters
  // just above the waterline. It fades out smoothly, so it never ends in an edge.
  float wall = letterDistance(vec3(point.xy, 0.));
  const float reach = .095;
  if (wall < 4. * reach) {
    float e = .05;
    vec2 away = vec2(letterDistance(vec3(point.x + e, point.y, 0.)) - letterDistance(vec3(point.x - e, point.y, 0.)),
                     letterDistance(vec3(point.x, point.y + e, 0.)) - letterDistance(vec3(point.x, point.y - e, 0.))) / (2. * e);
    float rise = exp(-max(wall, 0.) / reach) * smoothstep(4. * reach, 2. * reach, wall);
    slope -= .75 * rise * away;
  }
  vec3 normal = normalize(vec3(-slope, 1.));
  vec3 incident = normalize(viewRay);

  vec2 uv = .5 + visible * (coord - .5);
  float dye = dot(texture2D(dyeMap, uv).rg, vec2(1., 1./255.));
  // Crests concentrate the lighter surface layer. Troughs expose dark coffee.
  dye += .105 * height / sqrt(1. + height*height);
  vec3 color = mix(vec3(.028,.011,.005), vec3(.25,.12,.048), smoothstep(.40,.59,dye));
  float cream = smoothstep(.53,.71,dye);
  color = mix(color, vec3(.70,.46,.24), cream);
  // Subtle studio light pool centered slightly left of the wordmark.
  color *= 1. - .20 * smoothstep(.22, .68, length((coord - vec2(.46, .52)) * vec2(1.05, 1.25)));

  // Schlick reflectance rises as the surface turns away from the viewer.
  const float ior = 1.333;
  float f0 = (ior - 1.) / (ior + 1.);
  f0 *= f0;
  float fresnel = f0 + (1.-f0) * pow(1.-max(0., dot(normal, -incident)), 5.);
  vec3 reflected = reflect(incident, normal);
  float key = keyLight(reflected);
  vec3 L = normalize(toLight);

  // Estimate how a small patch of light contracts as it enters the coffee.
  // Only a shallow layer contributes before the light is absorbed.
  float concentration = 0.;
  if (wavesActive) {
    vec2 cell = 1. / vec2(textureSize(heightMap, 0));
    vec3 transmitted = refract(-L, waveNormal, 1./ior);
    vec2 surfacePoint = coord / cell;
    vec2 footprint = surfacePoint + 5. * transmitted.xy / -transmitted.z;
    float area = abs(determinant(mat2(dFdx(surfacePoint), dFdy(surfacePoint))));
    float focused = abs(determinant(mat2(dFdx(footprint), dFdy(footprint))));
    concentration = (area - focused) / max(area + focused, 1.e-6);
  }

  // The letters block part of the window, both for the body and for the
  // reflected highlight, and crowd out the ambient light near their base.
  float lit = letterShadow(point + normal * .02, L, 9.);
  float occlusion = wall < 2. * letterDepth ? letterOcclusion(point, normal) : 1.;
  float shading = .14 + 1.08 * max(0., dot(normal, toLight)) * lit;
  vec3 body = color * color * shading * (1. + .85*concentration) * mix(.3, 1., occlusion);
  vec3 sky = environment(reflected) - lightColor * 6. * key * (1. - lit);
  // The low backlight glances off ripple crests behind the wordmark.
  vec2 glint = (reflected.xz - vec2(-.115, .202)) / vec2(.062, .016);
  float shine = exp(-dot(glint, glint)) + .11 * exp(-.12 * dot(glint, glint));
  sky += vec3(1.75, .82, .30) * shine;
  vec3 radiance = mix(body, sky * mix(.5, 1., occlusion), fresnel);

  // A short, attenuated view through the coffee reveals the submerged letters.
  // Past a few units nothing comes back through the coffee.
  vec3 through = refract(incident, normal, 1./ior);
  float depth = traceLetters(point, through, 4.);
  if (depth >= 0.) {
    // Coffee absorbs blue first, so the bases fade through amber to dark.
    vec3 submerged = letterShade(point + through * depth, through, false) * vec3(.9, .78, .64);
    vec3 transmitted = exp(-depth * vec3(.75, 1.25, 2.));
    radiance = mix(radiance, submerged * (1. - fresnel), transmitted);
  }

  // The reflected letters, rendered with the same material. The glossy
  // coffee reflects a little more than bare water would, with a warm tint.
  float travel = traceLetters(point, reflected, 1e4);
  if (travel >= 0.) {
    vec3 mirrored = letterShade(point + reflected * travel, reflected, false) * vec3(1., .86, .70);
    float clarity = exp(-travel * .058) * (1. - .34 * cream);
    radiance = mix(radiance, mirrored, min(1., fresnel + .34) * clarity);
  }

  // Let the distant coffee recede smoothly into the dark horizon.
  float fade = smoothstep(.14, .97, point.y / farEdge);
  fade = fade * (1.25 - .25 * fade);
  gl_FragColor = vec4(display(radiance * (1. - fade)), 1.);
}
