uniform float uTime;
uniform float uIntensity;

varying vec2 vUv;
varying float vAngle;
varying float vWave;
varying float vViewGrazing;

void main() {
  // Seamless multi-scale vertical auroral ray pillars around the polar oval
  float rayA = 0.5 + 0.5 * sin(vAngle * 9.0 + uTime * 1.4 + vWave * 1.2);
  float rayB = 0.5 + 0.5 * sin(vAngle * 21.0 - uTime * 2.6 + sin(vAngle * 4.0) * 1.8);
  float rayC = 0.5 + 0.5 * cos(vAngle * 37.0 + uTime * 3.4);
  float curtainRays = pow(rayA * 0.48 + rayB * 0.34 + rayC * 0.18, 1.35);

  // Soft lower & upper altitude envelope
  float bottomFade = smoothstep(0.0, 0.14, vUv.y);
  float topFade = 1.0 - smoothstep(0.28, 1.0, vUv.y);
  float altEnvelope = bottomFade * topFade;

  // Authentic oxygen-green lower band -> cyan transition -> high-altitude nitrogen violet-purple
  vec3 emeraldGreen = vec3(0.10, 0.96, 0.50);
  vec3 cyanTeal = vec3(0.16, 0.84, 0.94);
  vec3 violetCrown = vec3(0.68, 0.24, 0.98);

  vec3 col = mix(emeraldGreen, cyanTeal, smoothstep(0.24, 0.58, vUv.y));
  col = mix(col, violetCrown, smoothstep(0.52, 0.94, vUv.y));

  // Highlight fold crests & energetic lower rim
  float foldBoost = 0.72 + 0.55 * smoothstep(-0.35, 0.75, vWave);
  float alpha = altEnvelope * (0.28 + 0.72 * curtainRays) * foldBoost * vViewGrazing * uIntensity;

  gl_FragColor = vec4(col * alpha * 1.28, clamp(alpha, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
