varying vec2 coord;
uniform sampler2D heightMap, dyeMap, shadowMap;
uniform vec2 shadowSize;
uniform float visible;

// Broad window light and a softer return on the opposite side.
float softbox(vec3 ray, vec2 direction, vec2 spread) {
  vec2 delta = (ray.xy - direction) / spread;
  return exp(-dot(delta, delta)) * smoothstep(0., .6, ray.z);
}

void main() {
  vec2 cell = 1. / vec2(textureSize(heightMap, 0));
  float height = texture2D(heightMap, coord).r;
  vec2 slope = .5 * vec2(
    texture2D(heightMap, coord + vec2(cell.x,0.)).r - texture2D(heightMap, coord - vec2(cell.x,0.)).r,
    texture2D(heightMap, coord + vec2(0.,cell.y)).r - texture2D(heightMap, coord - vec2(0.,cell.y)).r
  );
  vec3 normal = normalize(vec3(-slope, 1.));
  vec3 incident = vec3(0., 0., -1.);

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
  float fresnel = f0 + (1.-f0) * pow(1.-normal.z, 5.);
  vec3 reflected = reflect(incident, normal);
  float key = softbox(reflected, vec2(-.17,.24), vec2(.19,.105));
  float fill = softbox(reflected, vec2(.31,-.20), vec2(.19,.14));
  vec3 light = color * vec3(1.,.9,.72) * (10.*key + 2.5*fill);
  float shading = max(.2, dot(normal, vec3(-.65,.85,1.)));
  vec3 radiance = mix(color*color*shading, light, fresnel);
  // Project the raised lettering along the key light. A crest shortens
  // the shadow, and the tilted surface bends its soft edge.
  vec2 shadowOffset = vec2(.058, -.129) * shadowSize.y;
  shadowOffset.x *= cell.x / cell.y;
  vec2 projected = coord - shadowOffset + cell * (vec2(.65,-.85)*height + 5.*normal.xy);
  vec2 maskUV = .5 + (projected - .5) / shadowSize;
  float shade = texture2D(shadowMap, maskUV).a;
  radiance *= 1. - .86 * shade;
  gl_FragColor = vec4(sqrt(radiance), 1.);
}
