uniform sampler2D tDiffuse;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uStrength;
uniform float uAspect;
uniform float uActive;

varying vec2 vUv;

void main() {
  if (uActive < 0.5) {
    gl_FragColor = texture2D(tDiffuse, vUv);
    return;
  }

  vec2 delta = vUv - uCenter;
  vec2 aspectDelta = vec2(delta.x * uAspect, delta.y);
  float dist = length(aspectDelta);

  float horizonRadius = max(0.008, uRadius * 0.42);
  float ringRadius = max(0.012, uRadius * 0.50);

  if (dist < horizonRadius) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Smooth inverse-radial gravitational deflection fading cleanly outside 6.5 * uRadius
  float maxField = uRadius * 6.5;
  float fieldMask = 1.0 - smoothstep(uRadius * 1.4, maxField, dist);
  float safeDist = max(dist, horizonRadius * 1.04);
  float deflection = (uStrength * uRadius * uRadius) / (safeDist * safeDist + uRadius * uRadius * 0.16);
  deflection *= fieldMask;

  vec2 dir = aspectDelta / max(dist, 0.0001);
  vec2 uvOffset = vec2(dir.x / max(uAspect, 0.1), dir.y) * deflection;
  vec2 sampleUv = clamp(vUv - uvOffset, vec2(0.001), vec2(0.999));

  vec3 col = texture2D(tDiffuse, sampleUv).rgb;

  // Soft horizon rim dark fade + golden-white Einstein ring shimmer
  float shadowBlend = smoothstep(horizonRadius, horizonRadius * 1.18, dist);
  col *= shadowBlend;

  float ringDist = abs(dist - ringRadius) / max(0.002, uRadius * 0.085);
  float einsteinGlow = exp(-ringDist * ringDist * 1.8) * 0.85;
  col += vec3(1.15, 0.82, 0.44) * einsteinGlow;

  gl_FragColor = vec4(col, 1.0);
}
