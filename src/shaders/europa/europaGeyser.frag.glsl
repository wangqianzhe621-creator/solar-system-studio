uniform float uMeltIntensity;

varying float vLife;
varying float vKind;
varying float vSeed;

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  float r = length(centered);
  if (r > 0.5) discard;

  float soft = pow(max(1.0 - r * 2.0, 0.0001), 2.1);
  float alphaFade = smoothstep(0.0, 0.16, vLife) * (1.0 - smoothstep(0.52, 1.0, vLife));

  vec3 geyserCol = mix(vec3(0.52, 0.78, 0.98), vec3(0.92, 0.58, 0.32), clamp(vLife * 1.25, 0.0, 1.0));
  vec3 steamCol = mix(vec3(0.62, 0.82, 0.96), vec3(1.15, 0.52, 0.16), clamp(uMeltIntensity * (1.0 - vLife), 0.0, 1.0));

  vec3 col = vKind > 0.5 ? steamCol : geyserCol;
  float alpha = soft * alphaFade * (vKind > 0.5 ? (0.11 + 0.16 * uMeltIntensity) : 0.22);

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(2.0)), alpha);
}
