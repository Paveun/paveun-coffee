uniform float time;

// Smooth highlight compression with gentle desaturation (PBR Neutral shoulder,
// without black-floor crushing so nocturnal mist and horizon tones stay intact),
// true sRGB encoding, and subtle temporal dither against 8-bit banding.
vec3 tonemap(vec3 radiance) {
  vec3 color = max(radiance, 0.);
  const float startCompression = .76;
  const float desaturation = .16;
  float peak = max(color.r, max(color.g, color.b));
  if (peak > startCompression) {
    const float d = 1. - startCompression;
    float newPeak = 1. - d * d / (peak + d - startCompression);
    color *= newPeak / peak;
    float g = 1. - 1. / (desaturation * (peak - newPeak) + 1.);
    color = mix(color, vec3(newPeak), g);
  }
  vec3 srgb = mix(
    12.92 * color,
    1.055 * pow(color, vec3(1. / 2.4)) - .055,
    step(vec3(.0031308), color)
  );
  vec2 seed = gl_FragCoord.xy + fract(time * 7.13) * vec2(17.3, 31.7);
  float noise = fract(52.9829189 * fract(dot(seed, vec2(.06711056, .00583715))));
  return srgb + (noise - .5) * (1.25 / 255.);
}

// With bloom, passes write linear radiance and the final pass tone maps.
vec3 display(vec3 radiance) {
#ifdef LINEAR_OUTPUT
  return min(radiance, 64.);
#else
  return tonemap(radiance);
#endif
}
