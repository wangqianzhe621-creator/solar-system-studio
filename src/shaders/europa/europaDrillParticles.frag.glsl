uniform float uBreachGlow;

varying float vLife;
varying float vKind;

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  float d = length(centered);
  if (d > 0.5) discard;

  float soft = pow(max(1.0 - d * 2.0, 0.0001), 1.8);
  float fade = smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.74, 1.0, vLife));

  vec3 hotSteam = mix(vec3(1.15, 0.45, 0.14), vec3(0.42, 0.82, 1.08), clamp(vLife * 1.4 + uBreachGlow * 0.8, 0.0, 1.0));
  vec3 iceShard = vec3(0.68, 0.96, 1.18);

  vec3 col = vKind > 0.5 ? iceShard : hotSteam;
  float alpha = soft * fade * (vKind > 0.5 ? 0.52 : 0.14);
  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(2.2)), alpha);
}
