varying vec2 coord;
varying vec3 viewRay;
uniform sampler2D dyeMap;
uniform float visible;

void main() {
  float height = wavesActive ? texture2D(heightMap, coord).r : 0.;
  vec3 point = cameraPosition + viewRay;
  vec2 slope = surfaceSlope(point.xy);

  // Coffee climbs the walls of the letters in a meniscus a few tenths of a
  // unit wide. Tilting the surface lets it catch the light like the real one.
  float wall = letterDistance(vec3(point.xy, 0.));
  const float reach = .32;
  if (wall < 4. * reach) {
    float e = .05;
    vec2 away = vec2(letterDistance(vec3(point.x + e, point.y, 0.)) - letterDistance(vec3(point.x - e, point.y, 0.)),
                     letterDistance(vec3(point.x, point.y + e, 0.)) - letterDistance(vec3(point.x, point.y - e, 0.))) / (2. * e);
    slope -= .95 * exp(-max(wall, 0.) / reach) * away;
  }
  vec3 normal = normalize(vec3(-slope, 1.));
  vec3 incident = normalize(viewRay);

  vec2 uv = .5 + visible * (coord - .5);
  float dye = dot(texture2D(dyeMap, uv).rg, vec2(1., 1./255.));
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
  float key = keyLight(reflected);
  vec3 L = normalize(toLight);

  // Estimate how a small patch of light contracts as it enters the coffee.
  // Only a shallow layer contributes before the light is absorbed.
  float concentration = 0.;
  if (wavesActive) {
    vec2 cell = 1. / vec2(textureSize(heightMap, 0));
    vec3 transmitted = refract(-L, normal, 1./ior);
    vec2 surfacePoint = coord / cell;
    vec2 footprint = surfacePoint + 5. * transmitted.xy / -transmitted.z;
    float area = abs(determinant(mat2(dFdx(surfacePoint), dFdy(surfacePoint))));
    float focused = abs(determinant(mat2(dFdx(footprint), dFdy(footprint))));
    concentration = (area - focused) / max(area + focused, 1.e-6);
  }

  // The letters block part of the window, both for the body and for the
  // reflected highlight, and crowd out the ambient light near their base.
  float lit = letterShadow(point + normal * .02, L, 5.);
  float occlusion = wall < 2. * letterDepth ? letterOcclusion(point, normal) : 1.;
  float shading = max(.2, dot(normal, toLight) * mix(.25, 1., lit));
  vec3 body = color * color * shading * (1. + .85*concentration) * mix(.3, 1., occlusion);
  vec3 sky = environment(reflected) - lightColor * 6. * key * (1. - lit);
  vec3 radiance = mix(body, sky * mix(.5, 1., occlusion), fresnel);

  // A short, attenuated view through the coffee reveals the submerged letters.
  // Past a few units nothing comes back through the coffee.
  vec3 through = refract(incident, normal, 1./ior);
  float depth = traceLetters(point, through, 4.);
  if (depth >= 0.) {
    vec3 submerged = letterShade(point + through * depth, through, false) * vec3(.62, .4, .22);
    radiance = mix(radiance, submerged * (1. - fresnel), exp(-depth * 1.15));
  }

  // The reflected letters, rendered with the same material. The glossy
  // coffee reflects a little more than bare water would.
  float travel = traceLetters(point, reflected, 1e4);
  if (travel >= 0.) {
    vec3 mirrored = letterShade(point + reflected * travel, reflected, false);
    radiance = mix(radiance, mirrored, min(1., fresnel + .11));
  }

  gl_FragColor = vec4(display(radiance), 1.);
}
