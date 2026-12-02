uniform vec3 uSunPosition;

varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPosition);
  vec3 L = normalize(uSunPosition - vWorldPosition);

  // Outer BackSide shell: -dot(N, V) is 0 at outer silhouette and grows smoothly toward planet limb
  float rim = pow(clamp(-dot(N, V), 0.0, 1.0), 2.75);
  float sunFacing = dot(N, L);

  float dayIntensity = smoothstep(-0.32, 0.45, sunFacing);
  float twilightBand = exp(-pow((sunFacing + 0.04) / 0.22, 2.0));

  vec3 dayBlue = vec3(0.24, 0.62, 1.0);
  vec3 twilightWarm = vec3(0.68, 0.36, 0.22);
  vec3 nightIndigo = vec3(0.05, 0.12, 0.28);

  vec3 scatterColor = mix(nightIndigo, dayBlue, dayIntensity);
  scatterColor = mix(scatterColor, twilightWarm, twilightBand * 0.32);

  float alpha = rim * mix(0.08, 0.92, dayIntensity);

  gl_FragColor = vec4(scatterColor * alpha, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
