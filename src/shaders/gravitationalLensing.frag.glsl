uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform float uHasDepth;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uStrength;
uniform float uAspect;
uniform float uActive;
uniform float uBhDepth;
uniform float uBhCoreWorldRadius;
uniform float uCamNear;
uniform float uCamFar;

varying vec2 vUv;

float linearizeDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uCamNear * uCamFar) / max(1e-5, uCamFar + uCamNear - z * (uCamFar - uCamNear));
}

void main() {
  if (uActive < 0.5) {
    gl_FragColor = texture2D(tDiffuse, vUv);
    return;
  }

  float fgCutoff = uBhDepth - uBhCoreWorldRadius * 1.15;
  if (uHasDepth > 0.5) {
    float pixDepth = linearizeDepth(texture2D(tDepth, vUv).r);
    if (pixDepth < fgCutoff) {
      gl_FragColor = texture2D(tDiffuse, vUv);
      return;
    }
  }

  vec2 delta = vUv - uCenter;
  vec2 aspectDelta = vec2(delta.x * uAspect, delta.y);
  float dist = length(aspectDelta);

  float horizonRadius = max(0.008, uRadius * 0.42);
  float ringRadius = max(0.012, uRadius * 0.52);

  if (dist < horizonRadius) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  float maxField = uRadius * 6.5;
  float fieldMask = 1.0 - smoothstep(uRadius * 1.35, maxField, dist);
  float safeDist = max(dist, horizonRadius * 1.05);
  float deflection = (uStrength * uRadius * uRadius) / (safeDist * safeDist + uRadius * uRadius * 0.16);
  deflection *= fieldMask;

  vec2 dir = aspectDelta / max(dist, 0.0001);
  vec2 uvOffset = vec2(dir.x / max(uAspect, 0.1), dir.y) * deflection;
  vec2 sampleUv = clamp(vUv - uvOffset, vec2(0.001), vec2(0.999));

  if (uHasDepth > 0.5) {
    float sampleDepth = linearizeDepth(texture2D(tDepth, sampleUv).r);
    if (sampleDepth < fgCutoff) {
      sampleUv = vUv;
    }
  }

  vec3 col = texture2D(tDiffuse, sampleUv).rgb;

  // Subtle inverted secondary counter-image inside the Einstein band, depth-guarded against foreground planets
  float ringBand = smoothstep(horizonRadius, ringRadius * 1.05, dist) *
                   (1.0 - smoothstep(ringRadius * 1.05, ringRadius * 1.55, dist));
  if (ringBand > 0.01) {
    float counterDist = max(ringRadius * 1.15, dist * 0.65);
    vec2 counterUv = clamp(uCenter - vec2(dir.x / max(uAspect, 0.1), dir.y) * counterDist, vec2(0.001), vec2(0.999));
    bool allowCounter = true;
    if (uHasDepth > 0.5) {
      float counterDepth = linearizeDepth(texture2D(tDepth, counterUv).r);
      if (counterDepth < fgCutoff) {
        allowCounter = false;
      }
    }
    if (allowCounter) {
      vec3 counterCol = texture2D(tDiffuse, counterUv).rgb;
      col = mix(col, max(col, counterCol * 1.25), ringBand * 0.22);
    }
  }

  float shadowBlend = smoothstep(horizonRadius, horizonRadius * 1.16, dist);
  col *= shadowBlend;

  float ringDist = abs(dist - ringRadius) / max(0.002, uRadius * 0.09);
  float einsteinGlow = exp(-ringDist * ringDist * 2.1) * 0.48;
  col += vec3(1.05, 0.78, 0.44) * einsteinGlow;

  gl_FragColor = vec4(col, 1.0);
}
