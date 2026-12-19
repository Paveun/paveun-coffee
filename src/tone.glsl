// Soft shoulder for highlights, display gamma, and dither against banding.
vec3 tonemap(vec3 radiance) {
  vec3 over = max(radiance - .7, 0.);
  radiance = min(radiance, .7) + .3 * (1. - exp(-over / .3));
  vec3 color = sqrt(max(radiance, 0.));
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  return color + (noise - .5) / 255.;
}

// With bloom, passes write linear radiance and the final pass tone maps.
vec3 display(vec3 radiance) {
#ifdef LINEAR_OUTPUT
  return min(radiance, 64.);
#else
  return tonemap(radiance);
#endif
}
