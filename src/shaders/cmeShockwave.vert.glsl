uniform float uTime;

varying float vCapProgress;
varying vec3 vLocalDir;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  vec3 dir = normalize(position);
  vLocalDir = dir;

  // Polar angle fraction from leading shock nose (+Y = 0.0) to trailing skirt (1.0)
  vCapProgress = clamp(acos(clamp(dir.y, -1.0, 1.0)) / 1.32, 0.0, 1.0);

  // Subtle organic MHD plasma ripples along the bow shock surface
  float waveA = sin(dir.x * 7.0 + dir.z * 6.0 - uTime * 7.5);
  float waveB = cos(dir.z * 11.0 - dir.x * 5.0 + uTime * 5.2);
  float disp = (waveA * 0.032 + waveB * 0.022) * smoothstep(0.08, 0.65, vCapProgress);
  vec3 displaced = position + dir * disp;

  vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
  // Analytical sphere normal avoids pole-triangle pinching
  vViewNormal = normalize(normalMatrix * dir);
  vViewDir = normalize(-mvPos.xyz);

  gl_Position = projectionMatrix * mvPos;
}
