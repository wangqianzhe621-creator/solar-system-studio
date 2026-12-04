uniform float uTime;

varying float vKind;
varying float vAlpha;
varying float vSpotLit;

void main() {
  if (vAlpha <= 0.005) discard;

  vec2 centered = gl_PointCoord - vec2(0.5);
  float d = length(centered);
  if (d >= 0.495) discard;

  float soft = pow(max(1.0 - d * 2.0, 0.0001), 1.75);
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  if (vKind < 0.5) {
    col = mix(vec3(0.18, 0.44, 0.62), vec3(0.85, 0.98, 1.25), clamp(vSpotLit, 0.0, 1.0));
    alpha = soft * vAlpha * (0.28 + 0.85 * clamp(vSpotLit, 0.0, 1.0));
  } else if (vKind < 1.5) {
    col = vec3(0.05, 0.055, 0.068) + vec3(0.45, 0.82, 1.0) * clamp(vSpotLit, 0.0, 1.0) * 0.45;
    alpha = soft * vAlpha * 0.42;
  } else if (vKind < 2.5) {
    col = vec3(1.85, 0.82, 0.24);
    alpha = soft * vAlpha * 0.78;
  } else if (vKind < 3.5) {
    float hue = sin(uTime * 1.4 + gl_PointCoord.x * 3.0) * 0.5 + 0.5;
    col = mix(vec3(0.24, 1.35, 1.75), vec3(0.95, 0.48, 1.65), hue);
    alpha = soft * vAlpha * 0.85;
  } else {
    float bubbleRim = smoothstep(0.12, 0.42, d) * (1.0 - smoothstep(0.42, 0.495, d));
    col = mix(vec3(0.32, 0.78, 1.05), vec3(0.95, 1.28, 1.55), bubbleRim);
    alpha = (soft * 0.36 + bubbleRim * 0.85) * vAlpha * 0.55;
  }

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(3.0)), clamp(alpha, 0.0, 1.0));
}
