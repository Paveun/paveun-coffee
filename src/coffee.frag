varying vec2 coord;
uniform sampler2D slopeMap, dyeMap;
uniform float aspect, visible;

void main() {
  vec2 slope = texture2D(slopeMap, coord).rg;
  vec2 uv = coord - .024*slope*vec2(max(1.,1./aspect), max(1.,aspect));
  float dye = dot(texture2D(dyeMap, .5 + visible*(uv-.5)).rg, vec2(1.,1./255.));
  vec3 color = mix(vec3(.056,.024,.013), vec3(.29,.16,.085), smoothstep(.35,.55,dye));
  color = mix(color, vec3(.68,.49,.32), smoothstep(.49,.66,dye));
  color *= .76 + .24*smoothstep(.1,.48,length(coord-.5));
  float light = dot(normalize(vec3(slope,1.)).xy, vec2(-.6,.8));
  color *= 1. + .52*light;
  color += vec3(1.,.81,.58)*(.33*max(light,0.) + .23*smoothstep(.10,.45,light));
  gl_FragColor = vec4(color, 1.);
}
