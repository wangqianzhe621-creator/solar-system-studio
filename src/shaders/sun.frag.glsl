uniform float uTime;
uniform sampler2D uSunMap;
uniform float uHasMap;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vLocalPosition;
varying vec3 vWorldPosition;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash(i + vec3(0.0, 0.0, 0.0)), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = p * 2.05 + vec3(0.3, -0.2, 0.4);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 p = normalize(vLocalPosition) * 3.4;
  float n1 = fbm(p + vec3(uTime * 0.12, -uTime * 0.09, uTime * 0.06));
  float raw2 = noise(p * 3.2 - vec3(uTime * 0.10, uTime * 0.12, -uTime * 0.08) + n1 * 1.4);
  float granule = 1.0 - abs(raw2 * 2.0 - 1.0);
  float plasma = clamp(n1 * 0.66 + granule * granule * 0.46, 0.0, 1.0);

  vec3 sunspot = vec3(0.28, 0.04, 0.008);
  vec3 deepRed = vec3(0.76, 0.14, 0.02);
  vec3 fieryOrange = vec3(1.10, 0.48, 0.06);
  vec3 brightYellow = vec3(1.38, 1.02, 0.36);
  vec3 whiteHot = vec3(1.65, 1.42, 0.92);

  vec3 proceduralCol = mix(sunspot, deepRed, smoothstep(0.14, 0.34, plasma));
  proceduralCol = mix(proceduralCol, fieryOrange, smoothstep(0.32, 0.58, plasma));
  proceduralCol = mix(proceduralCol, brightYellow, smoothstep(0.56, 0.82, plasma));
  proceduralCol = mix(proceduralCol, whiteHot, smoothstep(0.80, 0.97, plasma));

  vec3 col = proceduralCol;
  if (uHasMap > 0.5) {
    vec2 warpedUv = vUv + vec2(uTime * 0.004 + (n1 - 0.5) * 0.012, (granule - 0.5) * 0.008);
    vec3 mapCol = texture2D(uSunMap, warpedUv).rgb;
    float lum = dot(mapCol, vec3(0.299, 0.587, 0.114));
    vec3 hdrMap = mapCol * (1.05 + smoothstep(0.45, 0.95, lum) * 0.55);
    col = mix(hdrMap, proceduralCol * 0.95, 0.32);
  }

  vec3 V = normalize(cameraPosition - vWorldPosition);
  float rim = 1.0 - max(dot(normalize(vWorldNormal), V), 0.0);
  col += vec3(1.25, 0.55, 0.12) * pow(rim, 2.3) * 0.68;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
