uniform float uTime;
uniform float uOpacity;
uniform float uCompression;

varying float vCapProgress;
varying vec3 vLocalDir;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  vec3 N = normalize(vViewNormal);
  vec3 V = normalize(vViewDir);
  float fresnel = pow(1.0 - abs(dot(N, V)), 1.75);

  float noseFocus = 1.0 - smoothstep(0.16, 0.92, vCapProgress);
  float skirtFade = 1.0 - smoothstep(0.55, 1.0, vCapProgress);

  // Pole-safe traveling plasma filaments along localXZ without atan pinch at cap apex
  float poleBlend = smoothstep(0.08, 0.35, vCapProgress);
  float azPattern = sin(vLocalDir.x * 9.0 + vLocalDir.z * 7.0) * poleBlend;
  float arcStripes = 0.5 + 0.5 * sin(vCapProgress * 16.0 - uTime * 11.0 + azPattern * 1.5);
  float fineRipple = 0.5 + 0.5 * cos((vLocalDir.x - vLocalDir.z) * 14.0 - uTime * 6.5);

  vec3 hotCore = vec3(1.55, 1.32, 0.88);
  vec3 solarOrange = vec3(1.25, 0.54, 0.10);
  vec3 ionizedCyan = vec3(0.38, 0.82, 1.18);

  vec3 col = mix(solarOrange, hotCore, smoothstep(0.32, 0.95, noseFocus + arcStripes * 0.22));
  col = mix(col, ionizedCyan, clamp(fresnel * 0.48 + uCompression * 0.42, 0.0, 0.82));

  float shellAlpha = mix(0.22, 0.85, fresnel) + noseFocus * 0.24;
  float alpha = skirtFade * shellAlpha * (0.76 + 0.24 * arcStripes * fineRipple) * uOpacity;

  gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
