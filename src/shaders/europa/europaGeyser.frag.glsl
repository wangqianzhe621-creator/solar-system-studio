uniform float uMeltIntensity;

varying float vLife;
varying float vKind;
varying float vSeed;

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  float r = length(centered);
  if (r > 0.5) discard;

  float soft = pow(max(1.0 - r * 2.0, 0.0001), 2.8);
  float alphaFade = smoothstep(0.0, 0.18, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));

  vec3 geyserCol = mix(vec3(0.52, 0.72, 0.90), vec3(0.78, 0.70, 0.62), clamp(vLife * 1.1, 0.0, 1.0));
  vec3 steamCol = mix(vec3(0.68, 0.80, 0.92), vec3(0.95, 0.56, 0.25), clamp(uMeltIntensity * (1.0 - vLife) * 0.7, 0.0, 1.0));

  vec3 col = vKind > 0.5 ? steamCol : geyserCol;
  float alpha = soft * alphaFade * (vKind > 0.5 ? (0.07 + 0.10 * uMeltIntensity) : 0.15);

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(1.5)), alpha);
}
