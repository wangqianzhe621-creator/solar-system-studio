import * as THREE from 'three';
import { disposeObject3D } from '../core/dispose';
import { createStarSpriteTexture, fbm3D, ridged3D } from '../core/ProceduralTextures';
import type { QualityTier } from '../core/QualityManager';
import {
  getMarsTerrainHeight,
  getMarsTerrainNormal,
  MARS_SCIENCE_SITES,
  type MarsScienceSite,
} from '../data/marsSurfaceData';
import { BaseScene, type SceneContext, type SceneSwitchParams } from './BaseScene';

import marsSkyVertShader from '../shaders/marsSky.vert.glsl?raw';
import marsSkyFragShader from '../shaders/marsSky.frag.glsl?raw';

export type MarsCameraMode = 'rover' | 'free';

export interface MarsTelemetrySnapshot {
  isLanding: boolean;
  landingProgress: number;
  altitudeMeters: number;
  headingDeg: number;
  speedKmh: number;
  slopeDeg: number;
  marsTimeHours: number;
  cameraMode: MarsCameraMode;
  nearestSiteId: string | null;
  siteDistances: Record<string, number>;
  visitedSites: string[];
}

export interface MarsSceneCallbacks {
  onTelemetry: (snapshot: MarsTelemetrySnapshot) => void;
  onSiteActivated: (site: MarsScienceSite) => void;
}

interface BeaconNode {
  site: MarsScienceSite;
  group: THREE.Group;
  crystal: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  hitMesh: THREE.Mesh;
}

interface MarsAtmosphereUniforms {
  uSunDir: { value: THREE.Vector3 };
  uDayFactor: { value: number };
  uSunsetFactor: { value: number };
  uNightFactor: { value: number };
  uHeightMap: { value: THREE.DataTexture };
  uTerrainSize: { value: number };
  uHeightRange: { value: THREE.Vector2 };
  uFogDensity: { value: number };
  uFogHeightFalloff: { value: number };
  uBaseElevation: { value: number };
}

const TERRAIN_SIZE = 340;
const TERRAIN_SEGMENTS = 224;
const EXPLORE_MAX_RADIUS = 116;
const DUST_COUNT = 900;
const SHADOW_EXTENT = 26;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function createNormalMapFromHeights(
  heights: Float32Array,
  size: number,
  strength: number,
  anisotropy: number,
  repeat: number,
): THREE.CanvasTexture {
  const cNorm = document.createElement('canvas');
  cNorm.width = size;
  cNorm.height = size;
  const ctxNorm = cNorm.getContext('2d')!;
  const imgNorm = ctxNorm.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const y0 = (y - 1 + size) % size;
    const y1 = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const x0 = (x - 1 + size) % size;
      const x1 = (x + 1) % size;
      const dx = (heights[y * size + x1] - heights[y * size + x0]) * strength;
      const dy = (heights[y1 * size + x] - heights[y0 * size + x]) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      imgNorm.data[idx] = clampByte((-dx * invLen * 0.5 + 0.5) * 255);
      imgNorm.data[idx + 1] = clampByte((-dy * invLen * 0.5 + 0.5) * 255);
      imgNorm.data[idx + 2] = clampByte((invLen * 0.5 + 0.5) * 255);
      imgNorm.data[idx + 3] = 255;
    }
  }
  ctxNorm.putImageData(imgNorm, 0, 0);

  const normalMap = new THREE.CanvasTexture(cNorm);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(repeat, repeat);
  normalMap.anisotropy = anisotropy;
  return normalMap;
}

function createMarsDetailMaps(anisotropy: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 512;
  const heights = new Float32Array(size * size);

  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Seamless periodic coordinates on 4D torus for wind-rippled Martian regolith
      const ax = Math.cos(u * Math.PI * 2);
      const ay = Math.sin(u * Math.PI * 2);
      const az = Math.cos(v * Math.PI * 2);
      const aw = Math.sin(v * Math.PI * 2);

      const grit = fbm3D(ax * 4.2 + az * 1.6, ay * 4.2 + aw * 1.6, az * 4.2 - ay * 1.3, 3);
      const finePebble = fbm3D(ax * 11.5 - aw * 2.1, ay * 11.5 + az * 2.1, aw * 11.5, 2);
      const phase = (u * 8 + v * 3 + grit * 0.55) * Math.PI * 2;
      const ripple = (Math.sin(phase) + 0.35 * Math.sin(phase * 2.0 + 0.6)) * 0.37 + 0.5;
      const h = ripple * 0.52 + grit * 0.32 + finePebble * 0.16;
      heights[y * size + x] = h;

      const shade = 202 + (h - 0.5) * 68 + (finePebble - 0.5) * 26;
      const idx = (y * size + x) * 4;
      imgMap.data[idx] = clampByte(Math.max(122, shade));
      imgMap.data[idx + 1] = clampByte(Math.max(106, shade * 0.91));
      imgMap.data[idx + 2] = clampByte(Math.max(88, shade * 0.83));
      imgMap.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(36, 36);
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeights(heights, size, 3.0, anisotropy, 48);
  return { map, normalMap };
}

function createMarsCliffStrataMap(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const ax = Math.cos(u * Math.PI * 2);
      const ay = Math.sin(u * Math.PI * 2);
      const az = Math.cos(v * Math.PI * 2);
      const aw = Math.sin(v * Math.PI * 2);

      const warp = fbm3D(ax * 2.4 + 1.3, ay * 2.4, az * 2.4 - 0.9, 3);
      const fine = fbm3D(ax * 9.0, ay * 9.0 + aw * 2.5, az * 9.0, 3);
      const strataWave = Math.sin((v * 14.0 + warp * 0.35) * Math.PI * 2) * 0.5 + 0.5;
      const subStrata = Math.sin((v * 34.0 + fine * 0.4) * Math.PI * 2) * 0.5 + 0.5;
      const verticalCrack = ridged3D(ax * 6.5, ay * 6.5, az * 1.4 + aw * 1.4, 2);

      const bed = strataWave * 0.56 + subStrata * 0.24 + fine * 0.2;
      const crackCut = smoothstep(0.62, 0.92, verticalCrack) * 0.28;

      const idx = (y * size + x) * 4;
      imgMap.data[idx] = clampByte((142 + bed * 84) * (1 - crackCut));
      imgMap.data[idx + 1] = clampByte((88 + bed * 62) * (1 - crackCut));
      imgMap.data[idx + 2] = clampByte((64 + bed * 46) * (1 - crackCut));
      imgMap.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);

  const tex = new THREE.CanvasTexture(cMap);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function createMarsRockMaps(anisotropy: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 256;
  const heights = new Float32Array(size * size);

  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const ax = Math.cos(u * Math.PI * 2);
      const ay = Math.sin(u * Math.PI * 2);
      const az = Math.cos(v * Math.PI * 2);
      const aw = Math.sin(v * Math.PI * 2);

      const grain = fbm3D(ax * 5.2, ay * 5.2, az * 5.2 + aw * 2.1, 3);
      const fracture = ridged3D(ax * 3.8 + 2.2, ay * 3.8, aw * 3.8 - 1.1, 3);
      const h = grain * 0.55 + (1 - fracture) * 0.45;
      heights[y * size + x] = h;

      const shade = 165 + (h - 0.5) * 90;
      const idx = (y * size + x) * 4;
      imgMap.data[idx] = clampByte(shade);
      imgMap.data[idx + 1] = clampByte(shade * 0.94);
      imgMap.data[idx + 2] = clampByte(shade * 0.9);
      imgMap.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeights(heights, size, 3.6, anisotropy, 1);
  return { map, normalMap };
}

function createTerrainHeightfieldTexture(): {
  texture: THREE.DataTexture;
  minHeight: number;
  heightSpan: number;
} {
  const size = 256;
  const rawHeights = new Float32Array(size * size);
  let minH = Infinity;
  let maxH = -Infinity;

  for (let iy = 0; iy < size; iy++) {
    const z = ((iy + 0.5) / size - 0.5) * TERRAIN_SIZE;
    for (let ix = 0; ix < size; ix++) {
      const x = ((ix + 0.5) / size - 0.5) * TERRAIN_SIZE;
      const h = getMarsTerrainHeight(x, z);
      rawHeights[iy * size + ix] = h;
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }

  const span = Math.max(1, maxH - minH);
  const data = new Uint8Array(size * size * 4);
  const sampleRaw = (ix: number, iy: number): number => {
    const cx = Math.max(0, Math.min(size - 1, ix));
    const cy = Math.max(0, Math.min(size - 1, iy));
    return rawHeights[cy * size + cx];
  };

  for (let iy = 0; iy < size; iy++) {
    for (let ix = 0; ix < size; ix++) {
      const h = rawHeights[iy * size + ix];
      const hNorm = (h - minH) / span;

      // Multi-radius cavity AO (darkens crater bowls, dry gullies, and cliff bases)
      let neighborAvg = 0;
      for (const step of [2, 5]) {
        neighborAvg +=
          sampleRaw(ix - step, iy) +
          sampleRaw(ix + step, iy) +
          sampleRaw(ix, iy - step) +
          sampleRaw(ix, iy + step);
      }
      neighborAvg /= 8;
      const cavity = Math.max(0, neighborAvg - h);
      const ao = Math.max(0.42, Math.min(1.0, 1.0 - cavity * 0.24));

      const dhdx = (sampleRaw(ix + 1, iy) - sampleRaw(ix - 1, iy)) / ((2 * TERRAIN_SIZE) / size);
      const dhdz = (sampleRaw(ix, iy + 1) - sampleRaw(ix, iy - 1)) / ((2 * TERRAIN_SIZE) / size);
      const slope = Math.min(1, Math.hypot(dhdx, dhdz) / 1.4);

      const idx = (iy * size + ix) * 4;
      data[idx] = clampByte(hNorm * 255);
      data[idx + 1] = clampByte(ao * 255);
      data[idx + 2] = clampByte(slope * 255);
      data[idx + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  return { texture, minHeight: minH, heightSpan: span };
}

const MARS_WORLD_VARYING_PARS = /* glsl */ `
varying vec3 vMarsWorldPos;
varying vec3 vMarsWorldNormal;
`;

const MARS_WORLD_VARYING_VERTEX = /* glsl */ `
#include <worldpos_vertex>
vec4 marsWp = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  marsWp = batchingMatrix * marsWp;
#endif
#ifdef USE_INSTANCING
  marsWp = instanceMatrix * marsWp;
#endif
marsWp = modelMatrix * marsWp;
vMarsWorldPos = marsWp.xyz;
vec3 marsWn = objectNormal;
#ifdef USE_INSTANCING
  marsWn = mat3( instanceMatrix ) * marsWn;
#endif
vMarsWorldNormal = normalize( mat3( modelMatrix ) * marsWn );
`;

const MARS_ATMO_FRAG_PARS = /* glsl */ `
uniform vec3 uSunDir;
uniform float uDayFactor;
uniform float uSunsetFactor;
uniform float uNightFactor;
uniform float uFogDensity;
uniform float uFogHeightFalloff;
uniform float uBaseElevation;
varying vec3 vMarsWorldPos;
varying vec3 vMarsWorldNormal;

vec3 applyMarsAerialPerspective(vec3 litColor) {
  vec3 viewVec = vMarsWorldPos - cameraPosition;
  float dist = length(viewVec);
  vec3 viewDir = viewVec / max(0.0001, dist);

  float heightAbove = max(0.0, vMarsWorldPos.y - uBaseElevation);
  float heightFactor = exp(-heightAbove * uFogHeightFalloff);
  float fogAmount = 1.0 - exp(-dist * uFogDensity * (0.48 + 0.85 * heightFactor));
  fogAmount = clamp(fogAmount, 0.0, 0.96);

  vec3 sunDir = normalize(uSunDir);
  float sunAlign = max(dot(viewDir, sunDir), 0.0);

  vec3 dayHaze = vec3(0.74, 0.43, 0.24) + vec3(0.18, 0.12, 0.08) * pow(sunAlign, 3.0);
  vec3 sunsetFarHaze = vec3(0.28, 0.15, 0.14);
  vec3 sunsetBlueHaze = vec3(0.32, 0.56, 0.92);
  vec3 sunsetHaze = mix(sunsetFarHaze, sunsetBlueHaze, pow(sunAlign, 1.8) * 0.86);
  sunsetHaze += vec3(0.24, 0.34, 0.44) * pow(sunAlign, 10.0) * smoothstep(-0.08, 0.04, sunDir.y);
  vec3 nightHaze = vec3(0.022, 0.028, 0.052);

  vec3 aerialColor = dayHaze * uDayFactor + sunsetHaze * uSunsetFactor + nightHaze * uNightFactor;
  return mix(litColor, aerialColor, fogAmount);
}
`;

function injectMarsWorldVaryings(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace('void main() {', `${MARS_WORLD_VARYING_PARS}\nvoid main() {`)
    .replace('#include <worldpos_vertex>', MARS_WORLD_VARYING_VERTEX);
}

export class MarsSurfaceScene extends BaseScene {
  readonly id = 'mars' as const;
  readonly camera: THREE.PerspectiveCamera;

  private readonly callbacks: MarsSceneCallbacks;
  private context!: SceneContext;

  private skyMaterial!: THREE.ShaderMaterial;
  private skyMesh!: THREE.Mesh;
  private fog!: THREE.FogExp2;
  private sunLight!: THREE.DirectionalLight;
  private sunLightTarget!: THREE.Object3D;
  private hemiLight!: THREE.HemisphereLight;
  private shadowMapSize = 2048;

  private marsAtmoUniforms!: MarsAtmosphereUniforms;
  private terrainHeightTex: THREE.DataTexture | null = null;
  private rockCliffMap: THREE.CanvasTexture | null = null;
  private rockDetailMap: THREE.CanvasTexture | null = null;
  private rockNormalMap: THREE.CanvasTexture | null = null;

  private roverRoot!: THREE.Group;
  private roverTiltGroup!: THREE.Group;
  private parachuteGroup!: THREE.Group;
  private roverHeadlight!: THREE.SpotLight;
  private roverHeadlightTarget!: THREE.Object3D;
  private readonly roverWheels: THREE.Object3D[] = [];
  private readonly frontSteerPivots: THREE.Object3D[] = [];

  private dustPoints!: THREE.Points;
  private dustPositions!: Float32Array;
  private readonly beacons: BeaconNode[] = [];
  private readonly beaconHitTargets: THREE.Mesh[] = [];
  private readonly visitedSites = new Set<string>();

  private marsTimeHours = 14.5;
  private cameraMode: MarsCameraMode = 'rover';

  // Landing animation state (2.5s)
  private isLanding = true;
  private landingElapsed = 0;
  private readonly landingDuration = 2.5;
  private readonly landingStartAlt = 44;

  // Rover & free-cam kinematics
  private roverX = 0;
  private roverZ = 0;
  private roverHeading = 0.22;
  private roverSpeed = 0;
  private roverWheelSpin = 0;
  private roverSteerAngle = 0;

  private freeX = 0;
  private freeZ = 4.5;
  private camYaw = 0.22;
  private camPitch = 0.22;
  private chaseDistance = 6.6;
  private chaseYawOffset = 0;

  private isDragging = false;
  private downX = 0;
  private downY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private telemetryAccum = 0;
  private isDisposed = false;

  private readonly pressedKeys = new Set<string>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly terrainNormal = new THREE.Vector3(0, 1, 0);
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly targetQuat = new THREE.Quaternion();
  private readonly sunDir = new THREE.Vector3();
  private readonly sunColor = new THREE.Color();
  private readonly fogColor = new THREE.Color();
  private readonly skyTopColor = new THREE.Color();
  private readonly groundBounceColor = new THREE.Color();

  constructor(callbacks: MarsSceneCallbacks) {
    super();
    this.callbacks = callbacks;
    this.camera = new THREE.PerspectiveCamera(
      58,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.15,
      900,
    );
    this.camera.rotation.order = 'YXZ';
  }

  mount(context: SceneContext, _params?: SceneSwitchParams): void {
    this.context = context;

    const renderer = context.engine.renderer;
    if (renderer) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.shadowMap.needsUpdate = true;
    }

    const { texture, minHeight, heightSpan } = createTerrainHeightfieldTexture();
    this.terrainHeightTex = texture;
    this.marsAtmoUniforms = {
      uSunDir: { value: new THREE.Vector3(-0.6, 0.5, -0.3).normalize() },
      uDayFactor: { value: 1.0 },
      uSunsetFactor: { value: 0.0 },
      uNightFactor: { value: 0.0 },
      uHeightMap: { value: texture },
      uTerrainSize: { value: TERRAIN_SIZE },
      uHeightRange: { value: new THREE.Vector2(minHeight, heightSpan) },
      uFogDensity: { value: 0.0046 },
      uFogHeightFalloff: { value: 0.068 },
      uBaseElevation: { value: -1.5 },
    };

    this.fog = new THREE.FogExp2(0xb6724c, 0.0048);
    this.scene.fog = this.fog;

    this.buildSkyAndLighting();
    this.buildTerrain();
    this.buildBasaltRocks();
    this.buildScienceBeacons();
    this.buildMarsRover();
    this.buildDustParticles(context.qualityManager.getConfig().starMultiplier);
    this.applyTimeOfDay(0);

    // Position rover aloft for the 2.5s parachute deceleration entry
    const groundY = getMarsTerrainHeight(0, 0);
    this.roverRoot.position.set(0, groundY + this.landingStartAlt, 0);
    this.roverRoot.rotation.y = this.roverHeading;

    const domEl = context.engine.domElement;
    domEl.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    domEl.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    this.emitTelemetry();
  }

  private buildSkyAndLighting(): void {
    const skyGeo = new THREE.SphereGeometry(380, 36, 24);
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: new THREE.Vector3(-0.6, 0.5, -0.3).normalize() },
        uDayFactor: { value: 1.0 },
        uSunsetFactor: { value: 0.0 },
        uNightFactor: { value: 0.0 },
        uTime: { value: 0.0 },
      },
      vertexShader: marsSkyVertShader,
      fragmentShader: marsSkyFragShader,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMaterial);
    this.scene.add(this.skyMesh);

    this.sunLightTarget = new THREE.Object3D();
    this.scene.add(this.sunLightTarget);

    this.shadowMapSize = this.context.qualityManager.getTier() === 'eco' ? 1024 : 2048;
    this.sunLight = new THREE.DirectionalLight(0xffdfb8, 2.5);
    this.sunLight.target = this.sunLightTarget;
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.left = -SHADOW_EXTENT;
    this.sunLight.shadow.camera.right = SHADOW_EXTENT;
    this.sunLight.shadow.camera.top = SHADOW_EXTENT;
    this.sunLight.shadow.camera.bottom = -SHADOW_EXTENT;
    this.sunLight.shadow.camera.near = 12;
    this.sunLight.shadow.camera.far = 240;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.035;
    this.sunLight.shadow.radius = 2.4;
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(0xc98359, 0x5c2d1b, 0.72);
    this.scene.add(this.hemiLight);
  }

  private updateSunShadowRig(): void {
    const ax = this.cameraMode === 'free' ? this.freeX : this.roverX;
    const az = this.cameraMode === 'free' ? this.freeZ : this.roverZ;
    const texel = (SHADOW_EXTENT * 2) / this.shadowMapSize;
    const snappedX = Math.round(ax / texel) * texel;
    const snappedZ = Math.round(az / texel) * texel;
    const anchorY = getMarsTerrainHeight(snappedX, snappedZ);

    this.sunLightTarget.position.set(snappedX, anchorY, snappedZ);
    this.sunLightTarget.updateMatrixWorld();
    this.sunLight.position.copy(this.sunLightTarget.position).addScaledVector(this.sunDir, 115);
    this.sunLight.castShadow = this.sunDir.y > -0.01;
  }

  private attachTerrainShader(mat: THREE.MeshStandardMaterial, cliffMap: THREE.CanvasTexture): void {
    mat.customProgramCacheKey = () => 'mars-terrain-v2';
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.marsAtmoUniforms, {
        uCliffMap: { value: cliffMap },
      });

      injectMarsWorldVaryings(shader);

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform sampler2D uHeightMap;
          uniform sampler2D uCliffMap;
          uniform float uTerrainSize;
          uniform vec2 uHeightRange;
          ${MARS_ATMO_FRAG_PARS}
          `,
        )
        .replace(
          '#include <map_fragment>',
          /* glsl */ `
          #ifdef USE_MAP
            vec2 wpUvA = vMarsWorldPos.xz * 0.092;
            vec2 wpUvB = vec2(
              vMarsWorldPos.x * 0.025 + vMarsWorldPos.z * 0.019,
              -vMarsWorldPos.x * 0.019 + vMarsWorldPos.z * 0.025
            ) + vec2(0.37, 0.61);
            float macroMix = 0.5 + 0.5 * sin(vMarsWorldPos.x * 0.055) * cos(vMarsWorldPos.z * 0.055);
            vec3 regolithCol = mix(texture2D(map, wpUvA).rgb, texture2D(map, wpUvB).rgb, 0.36 + 0.24 * macroMix);

            vec3 absN = abs(vMarsWorldNormal);
            vec2 cliffUvX = vec2(vMarsWorldPos.z * 0.055, vMarsWorldPos.y * 0.14);
            vec2 cliffUvZ = vec2(vMarsWorldPos.x * 0.055, vMarsWorldPos.y * 0.14);
            float wX = absN.x / max(0.001, absN.x + absN.z);
            vec3 cliffSample = mix(texture2D(uCliffMap, cliffUvZ).rgb, texture2D(uCliffMap, cliffUvX).rgb, wX);

            // Folded sedimentary rock strata bands across canyon cliffs & crater rims
            float strataCoord = vMarsWorldPos.y * 1.45 + sin(vMarsWorldPos.x * 0.045) * 0.8 + cos(vMarsWorldPos.z * 0.05) * 0.7;
            float sBandA = 0.5 + 0.5 * sin(strataCoord * 3.1);
            float sBandB = 0.5 + 0.5 * sin(strataCoord * 7.8 + 1.2);
            vec3 sandStrata = vec3(0.41, 0.12, 0.045);
            vec3 sulfateStrata = vec3(0.58, 0.28, 0.14);
            vec3 basaltCap = vec3(0.095, 0.036, 0.022);
            vec3 strataTint = mix(sandStrata, sulfateStrata, smoothstep(0.35, 0.78, sBandA));
            strataTint = mix(strataTint, basaltCap, smoothstep(0.68, 0.94, sBandB) * 0.65);
            vec3 cliffCol = cliffSample * (strataTint * 2.15);

            float marsSlope = 1.0 - clamp(vMarsWorldNormal.y, 0.0, 1.0);
            float screeMask = smoothstep(0.14, 0.34, marsSlope);
            float cliffMask = smoothstep(0.24, 0.52, marsSlope);

            vec3 screeTint = vec3(0.24, 0.095, 0.062) * (0.8 + 0.3 * macroMix);
            vec3 surfaceAlbedo = mix(regolithCol, mix(regolithCol, screeTint, 0.52), screeMask);
            surfaceAlbedo = mix(surfaceAlbedo, cliffCol, cliffMask);
            diffuseColor.rgb *= surfaceAlbedo;
          #endif
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
          #include <roughnessmap_fragment>
          float marsSlopeR = 1.0 - clamp(vMarsWorldNormal.y, 0.0, 1.0);
          float cliffRoughMask = smoothstep(0.22, 0.50, marsSlopeR);
          roughnessFactor = mix(roughnessFactor, 0.74, cliffRoughMask);
          `,
        )
        .replace(
          '#include <lights_fragment_end>',
          /* glsl */ `
          #include <lights_fragment_end>
          vec2 hfUv = clamp(vMarsWorldPos.xz / uTerrainSize + 0.5, 0.002, 0.998);
          vec4 hfData = texture2D(uHeightMap, hfUv);
          reflectedLight.indirectDiffuse *= mix(0.52, 1.0, hfData.g);

          if (uSunDir.y > 0.008) {
            vec2 sunHoriz = uSunDir.xz;
            float horizLen = max(0.08, length(sunHoriz));
            vec2 stepDir = sunHoriz / horizLen;
            float tanElev = uSunDir.y / horizLen;
            float maxOcc = 0.0;

            float marchDist[7];
            marchDist[0] = 4.0;
            marchDist[1] = 9.5;
            marchDist[2] = 18.0;
            marchDist[3] = 30.0;
            marchDist[4] = 46.0;
            marchDist[5] = 68.0;
            marchDist[6] = 96.0;

            for (int i = 0; i < 7; i++) {
              float d = marchDist[i];
              vec2 sampleXz = vMarsWorldPos.xz + stepDir * d;
              vec2 sampleUv = sampleXz / uTerrainSize + 0.5;
              if (sampleUv.x > 0.004 && sampleUv.x < 0.996 && sampleUv.y > 0.004 && sampleUv.y < 0.996) {
                float sampleH = texture2D(uHeightMap, sampleUv).r * uHeightRange.y + uHeightRange.x;
                float rayH = vMarsWorldPos.y + d * tanElev + 0.35;
                float occ = smoothstep(0.0, 2.2 + d * 0.045, sampleH - rayH);
                maxOcc = max(maxOcc, occ);
              }
            }

            float horizonShadowFade = smoothstep(0.008, 0.055, uSunDir.y);
            float heightShadow = mix(1.0, 1.0 - maxOcc * 0.84, horizonShadowFade);
            reflectedLight.directDiffuse *= heightShadow;
            reflectedLight.directSpecular *= heightShadow;
          }
          `,
        )
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          outgoingLight = applyMarsAerialPerspective(outgoingLight);
          #include <opaque_fragment>
          `,
        );
    };
  }

  private attachRockShader(mat: THREE.MeshStandardMaterial): void {
    mat.customProgramCacheKey = () => 'mars-rock-v1';
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.marsAtmoUniforms);
      injectMarsWorldVaryings(shader);

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          ${MARS_ATMO_FRAG_PARS}
          `,
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          #include <color_fragment>
          float dustAccum = smoothstep(0.45, 0.88, vMarsWorldNormal.y);
          vec3 marsDustCoat = vec3(0.48, 0.145, 0.058);
          diffuseColor.rgb = mix(diffuseColor.rgb, marsDustCoat, dustAccum * 0.34);
          `,
        )
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          outgoingLight = applyMarsAerialPerspective(outgoingLight);
          #include <opaque_fragment>
          `,
        );
    };
  }

  private buildTerrain(): void {
    const geo = new THREE.PlaneGeometry(
      TERRAIN_SIZE,
      TERRAIN_SIZE,
      TERRAIN_SEGMENTS,
      TERRAIN_SEGMENTS,
    );
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const lowColor = new THREE.Color('#7a3723');
    const midColor = new THREE.Color('#bb633a');
    const highColor = new THREE.Color('#d88c5e');
    const tempCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getMarsTerrainHeight(x, z);
      pos.setY(i, y);

      const hNorm = Math.max(0, Math.min(1, (y + 3.5) / 16.0));
      if (hNorm < 0.45) {
        tempCol.copy(lowColor).lerp(midColor, hNorm / 0.45);
      } else {
        tempCol.copy(midColor).lerp(highColor, (hNorm - 0.45) / 0.55);
      }
      colors[i * 3] = tempCol.r;
      colors[i * 3 + 1] = tempCol.g;
      colors[i * 3 + 2] = tempCol.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const maxAniso = Math.min(
      this.context.engine.getHardwareMaxAnisotropy(),
      this.context.qualityManager.getConfig().anisotropy,
    );
    const detailMaps = createMarsDetailMaps(maxAniso);
    this.rockCliffMap = createMarsCliffStrataMap(maxAniso);

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: detailMaps.map,
      normalMap: detailMaps.normalMap,
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughness: 0.94,
      metalness: 0.03,
      fog: false,
    });
    this.attachTerrainShader(mat, this.rockCliffMap);

    const terrainMesh = new THREE.Mesh(geo, mat);
    terrainMesh.receiveShadow = true;
    this.scene.add(terrainMesh);
  }

  private buildBasaltRocks(): void {
    const maxAniso = Math.min(
      this.context.engine.getHardwareMaxAnisotropy(),
      this.context.qualityManager.getConfig().anisotropy,
    );
    const rockMaps = createMarsRockMaps(maxAniso);
    this.rockDetailMap = rockMaps.map;
    this.rockNormalMap = rockMaps.normalMap;

    const normalVec = new THREE.Vector3();
    const dummy = new THREE.Object3D();
    const quat = new THREE.Quaternion();
    const color = new THREE.Color();

    let seed = 183947;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const isNearBeacon = (x: number, z: number, minGap: number): boolean => {
      for (const site of MARS_SCIENCE_SITES) {
        if (Math.hypot(x - site.x, z - site.z) < minGap) return true;
      }
      return false;
    };

    // 1. Angular Volcanic Basalt Boulders (~380)
    const basaltGeo = new THREE.IcosahedronGeometry(0.54, 1);
    const bPos = basaltGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bPos.count; i++) {
      const vx = bPos.getX(i);
      const vy = bPos.getY(i);
      const vz = bPos.getZ(i);
      const chip = ridged3D(vx * 2.6 + 1.1, vy * 2.6 - 0.5, vz * 2.6 + 2.3, 2);
      const s = 0.72 + chip * 0.62;
      const flatBase = vy < -0.15 ? 0.68 : 1.0;
      bPos.setXYZ(i, vx * s, vy * s * flatBase, vz * s);
    }
    basaltGeo.computeVertexNormals();

    const basaltMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.rockDetailMap,
      normalMap: this.rockNormalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.84,
      metalness: 0.08,
      fog: false,
    });
    this.attachRockShader(basaltMat);

    const basaltCount = 380;
    const basaltMesh = new THREE.InstancedMesh(basaltGeo, basaltMat, basaltCount);
    basaltMesh.castShadow = true;
    basaltMesh.receiveShadow = true;

    let placed = 0;
    while (placed < basaltCount) {
      const r = 6.0 + Math.pow(rand(), 0.76) * 112;
      const a = rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (isNearBeacon(x, z, 3.8)) continue;

      const y = getMarsTerrainHeight(x, z);
      getMarsTerrainNormal(x, z, normalVec);
      const slope = 1 - normalVec.y;
      // Favor ridges, crater rims, and flanking terrain slightly
      if (slope < 0.045 && rand() < 0.55) continue;

      const scaleBase = 0.42 + Math.pow(rand(), 1.9) * 2.3;
      dummy.position.set(x, y + scaleBase * 0.14, z);
      quat.setFromUnitVectors(this.upVec, normalVec);
      dummy.quaternion.copy(quat);
      dummy.rotateY(rand() * Math.PI * 2);
      dummy.scale.set(
        scaleBase * (0.85 + rand() * 0.55),
        scaleBase * (0.65 + rand() * 0.5),
        scaleBase * (0.8 + rand() * 0.5),
      );
      dummy.updateMatrix();
      basaltMesh.setMatrixAt(placed, dummy.matrix);

      const shade = 0.68 + rand() * 0.52;
      color.setRGB(0.36 * shade, 0.22 * shade, 0.18 * shade);
      basaltMesh.setColorAt(placed, color);
      placed += 1;
    }
    basaltMesh.instanceMatrix.needsUpdate = true;
    if (basaltMesh.instanceColor) basaltMesh.instanceColor.needsUpdate = true;
    this.scene.add(basaltMesh);

    // 2. Layered Sedimentary Shale Slabs (~340)
    const shaleGeo = new THREE.CylinderGeometry(0.68, 0.82, 0.28, 7, 3);
    const sPos = shaleGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sPos.count; i++) {
      const vx = sPos.getX(i);
      const vy = sPos.getY(i);
      const vz = sPos.getZ(i);
      const terrace = Math.sin(vy * 22.0) * 0.05;
      const warp = 0.78 + fbm3D(vx * 2.1 + 3.4, vy * 4.5, vz * 2.1 - 1.2, 2) * 0.48;
      sPos.setXYZ(i, vx * (warp + terrace), vy, vz * (warp - terrace * 0.5));
    }
    shaleGeo.computeVertexNormals();

    const shaleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.rockDetailMap,
      normalMap: this.rockNormalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.88,
      metalness: 0.04,
      fog: false,
    });
    this.attachRockShader(shaleMat);

    const shaleCount = 340;
    const shaleMesh = new THREE.InstancedMesh(shaleGeo, shaleMat, shaleCount);
    shaleMesh.castShadow = true;
    shaleMesh.receiveShadow = true;

    placed = 0;
    while (placed < shaleCount) {
      const r = 6.5 + Math.pow(rand(), 0.74) * 105;
      const a = rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (isNearBeacon(x, z, 3.6)) continue;

      const y = getMarsTerrainHeight(x, z);
      getMarsTerrainNormal(x, z, normalVec);
      const scaleBase = 0.45 + Math.pow(rand(), 1.8) * 1.95;

      dummy.position.set(x, y + scaleBase * 0.05, z);
      quat.setFromUnitVectors(this.upVec, normalVec);
      dummy.quaternion.copy(quat);
      dummy.rotateY(rand() * Math.PI * 2);
      dummy.rotateX((rand() - 0.5) * 0.24);
      dummy.scale.set(
        scaleBase * (0.95 + rand() * 0.5),
        scaleBase * (0.55 + rand() * 0.55),
        scaleBase * (0.85 + rand() * 0.55),
      );
      dummy.updateMatrix();
      shaleMesh.setMatrixAt(placed, dummy.matrix);

      const shade = 0.75 + rand() * 0.45;
      color.setRGB(0.62 * shade, 0.34 * shade, 0.23 * shade);
      shaleMesh.setColorAt(placed, color);
      placed += 1;
    }
    shaleMesh.instanceMatrix.needsUpdate = true;
    if (shaleMesh.instanceColor) shaleMesh.instanceColor.needsUpdate = true;
    this.scene.add(shaleMesh);

    // 3. Dense Foreground Scree & Gravel Scatter (~920)
    const gravelGeo = new THREE.OctahedronGeometry(0.14, 0);
    const gPos = gravelGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < gPos.count; i++) {
      const vx = gPos.getX(i);
      const vy = gPos.getY(i);
      const vz = gPos.getZ(i);
      const n = 0.76 + fbm3D(vx * 8.0 + 0.5, vy * 8.0, vz * 8.0 - 0.9, 2) * 0.55;
      gPos.setXYZ(i, vx * n, vy * (0.62 + n * 0.3), vz * n);
    }
    gravelGeo.computeVertexNormals();

    const gravelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.rockDetailMap,
      roughness: 0.91,
      metalness: 0.05,
      fog: false,
    });
    this.attachRockShader(gravelMat);

    const gravelCount = 920;
    const gravelMesh = new THREE.InstancedMesh(gravelGeo, gravelMat, gravelCount);
    gravelMesh.castShadow = false;
    gravelMesh.receiveShadow = true;

    placed = 0;
    while (placed < gravelCount) {
      const r = 2.5 + Math.pow(rand(), 0.85) * 60;
      const a = rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (isNearBeacon(x, z, 2.2)) continue;

      const y = getMarsTerrainHeight(x, z);
      getMarsTerrainNormal(x, z, normalVec);
      const scaleBase = 0.45 + rand() * 1.45;

      dummy.position.set(x, y + scaleBase * 0.03, z);
      quat.setFromUnitVectors(this.upVec, normalVec);
      dummy.quaternion.copy(quat);
      dummy.rotateY(rand() * Math.PI * 2);
      dummy.scale.set(
        scaleBase * (0.8 + rand() * 0.6),
        scaleBase * (0.55 + rand() * 0.5),
        scaleBase * (0.8 + rand() * 0.6),
      );
      dummy.updateMatrix();
      gravelMesh.setMatrixAt(placed, dummy.matrix);

      const shade = 0.65 + rand() * 0.55;
      color.setRGB(0.48 * shade, 0.28 * shade, 0.21 * shade);
      gravelMesh.setColorAt(placed, color);
      placed += 1;
    }
    gravelMesh.instanceMatrix.needsUpdate = true;
    if (gravelMesh.instanceColor) gravelMesh.instanceColor.needsUpdate = true;
    this.scene.add(gravelMesh);
  }

  private buildScienceBeacons(): void {
    const padGeo = new THREE.CylinderGeometry(1.15, 1.35, 0.14, 24);
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.55,
      metalness: 0.65,
    });
    const beamGeo = new THREE.CylinderGeometry(0.14, 0.42, 7.5, 16, 1, true);
    const crystalGeo = new THREE.OctahedronGeometry(0.42, 0);
    const hitGeo = new THREE.CylinderGeometry(1.8, 1.8, 6.5, 10);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    for (const site of MARS_SCIENCE_SITES) {
      const group = new THREE.Group();
      const y = getMarsTerrainHeight(site.x, site.z);
      group.position.set(site.x, y, site.z);

      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.y = 0.05;
      pad.castShadow = true;
      pad.receiveShadow = true;
      group.add(pad);

      const siteColor = new THREE.Color(site.color);
      const beamMat = new THREE.MeshBasicMaterial({
        color: siteColor,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.y = 3.85;
      group.add(beam);

      const crystalMat = new THREE.MeshStandardMaterial({
        color: siteColor,
        emissive: siteColor,
        emissiveIntensity: 1.15,
        roughness: 0.25,
        metalness: 0.2,
      });
      const crystal = new THREE.Mesh(crystalGeo, crystalMat);
      crystal.position.y = 1.45;
      crystal.castShadow = true;
      group.add(crystal);

      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.y = 3.2;
      hitMesh.userData.siteId = site.id;
      group.add(hitMesh);

      this.scene.add(group);
      this.beacons.push({ site, group, crystal, beamMat, hitMesh });
      this.beaconHitTargets.push(hitMesh);
    }
  }

  private buildMarsRover(): void {
    this.roverRoot = new THREE.Group();
    this.roverTiltGroup = new THREE.Group();
    this.roverRoot.add(this.roverTiltGroup);

    // Parachute & risers visible during 2.5s entry descent
    this.parachuteGroup = new THREE.Group();
    const chuteGeo = new THREE.SphereGeometry(2.6, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.46);
    const chuteMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const chute = new THREE.Mesh(chuteGeo, chuteMat);
    chute.position.y = 5.6;
    this.parachuteGroup.add(chute);

    const cordGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 1.1, 0),
      new THREE.Vector3(-2.1, 5.8, -1.2),
      new THREE.Vector3(0, 1.1, 0),
      new THREE.Vector3(2.1, 5.8, -1.2),
      new THREE.Vector3(0, 1.1, 0),
      new THREE.Vector3(-2.1, 5.8, 1.2),
      new THREE.Vector3(0, 1.1, 0),
      new THREE.Vector3(2.1, 5.8, 1.2),
    ]);
    const cordMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.65 });
    this.parachuteGroup.add(new THREE.LineSegments(cordGeo, cordMat));
    this.roverRoot.add(this.parachuteGroup);

    // Forward rover headlight
    this.roverHeadlight = new THREE.SpotLight(0xfff4e0, 0, 34, 0.56, 0.45, 1.3);
    this.roverHeadlight.position.set(0, 1.05, -0.75);
    this.roverHeadlightTarget = new THREE.Object3D();
    this.roverHeadlightTarget.position.set(0, 0.15, -9.5);
    this.roverTiltGroup.add(this.roverHeadlight);
    this.roverTiltGroup.add(this.roverHeadlightTarget);
    this.roverHeadlight.target = this.roverHeadlightTarget;

    if (this.context.assetLoader.hasModel('mars_rover.glb')) {
      this.buildProceduralRoverModel();
      void this.tryUpgradeRoverToGLB();
    } else {
      this.buildProceduralRoverModel();
    }

    this.scene.add(this.roverRoot);
  }

  private async tryUpgradeRoverToGLB(): Promise<void> {
    try {
      const gltf = await this.context.assetLoader.loadGLTFModel('mars_rover.glb');
      if (this.isDisposed) return;

      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 0.01);
      const scale = 2.1 / maxDim;
      gltf.scene.scale.setScalar(scale);

      const scaledBox = new THREE.Box3().setFromObject(gltf.scene);
      const center = scaledBox.getCenter(new THREE.Vector3());
      gltf.scene.position.set(-center.x, -scaledBox.min.y, -center.z);
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });

      const proc = this.roverTiltGroup.getObjectByName('procedural-rover');
      if (proc) {
        this.roverTiltGroup.remove(proc);
        disposeObject3D(proc, this.context.assetLoader.getCachedTextures());
      }
      this.roverWheels.length = 0;
      this.frontSteerPivots.length = 0;
      this.roverTiltGroup.add(gltf.scene);
    } catch {
      // Keep procedural rover seamlessly on load failure
    }
  }

  private buildProceduralRoverModel(): void {
    const roverMeshGroup = new THREE.Group();
    roverMeshGroup.name = 'procedural-rover';

    const bodyWhite = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.45,
      metalness: 0.25,
    });
    const goldFoil = new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      roughness: 0.32,
      metalness: 0.78,
    });
    const darkTitanium = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.5,
      metalness: 0.72,
    });
    const wheelMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.65,
      metalness: 0.55,
    });

    // Main warm electronic box chassis + gold thermal belly
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.36, 1.48), bodyWhite);
    chassis.position.set(0, 0.66, 0);
    roverMeshGroup.add(chassis);

    const belly = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.08, 1.38), goldFoil);
    belly.position.set(0, 0.45, 0);
    roverMeshGroup.add(belly);

    // Top deck plate
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.06, 1.56), bodyWhite);
    deck.position.set(0, 0.86, 0);
    roverMeshGroup.add(deck);

    // Rear angled MMRTG nuclear power cylinder + radiator fins
    const rtgGroup = new THREE.Group();
    rtgGroup.position.set(0, 0.78, 0.86);
    rtgGroup.rotation.x = 0.48;
    const rtgCore = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.52, 12), darkTitanium);
    rtgCore.rotation.x = Math.PI / 2;
    rtgGroup.add(rtgCore);
    for (let f = 0; f < 4; f++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.46), goldFoil);
      fin.rotation.z = (f * Math.PI) / 4;
      rtgGroup.add(fin);
    }
    roverMeshGroup.add(rtgGroup);

    // High-gain communications dish
    const dishPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 8), darkTitanium);
    dishPole.position.set(-0.32, 1.04, 0.46);
    roverMeshGroup.add(dishPole);

    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.04, 0.09, 18), bodyWhite);
    dish.position.set(-0.32, 1.24, 0.48);
    dish.rotation.x = -0.55;
    roverMeshGroup.add(dish);

    // Remote Sensing Mast + Mastcam / SuperCam head
    const mastPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.72, 10), bodyWhite);
    mastPole.position.set(0.28, 1.24, -0.46);
    roverMeshGroup.add(mastPole);

    const headBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.17, 0.22), bodyWhite);
    headBox.position.set(0.28, 1.62, -0.48);
    roverMeshGroup.add(headBox);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.04), darkTitanium);
    visor.position.set(0.28, 1.62, -0.58);
    roverMeshGroup.add(visor);

    const superCam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.04, 12),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
    );
    superCam.rotation.x = Math.PI / 2;
    superCam.position.set(0.28, 1.63, -0.6);
    roverMeshGroup.add(superCam);

    // Front folded robotic arm + turret
    const armSeg1 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.46), darkTitanium);
    armSeg1.position.set(-0.22, 0.56, -0.9);
    armSeg1.rotation.y = 0.28;
    roverMeshGroup.add(armSeg1);

    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 10), goldFoil);
    turret.position.set(-0.3, 0.55, -1.14);
    turret.rotation.x = Math.PI / 2;
    roverMeshGroup.add(turret);

    // Front glowing headlight lenses
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    for (const side of [-0.34, 0.34]) {
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.04), hlMat);
      lens.position.set(side, 0.72, -0.75);
      roverMeshGroup.add(lens);
    }

    // 6 Wheels + Rocker-Bogie Suspension Bars
    const wheelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.2, 18);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.22, 10);
    hubGeo.rotateZ(Math.PI / 2);

    const zOffsets = [-0.66, 0.0, 0.66];
    for (const sideX of [-0.66, 0.66]) {
      const bogieBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 1.32), darkTitanium);
      bogieBar.position.set(sideX * 0.84, 0.42, 0);
      roverMeshGroup.add(bogieBar);

      const upperStrut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.08), darkTitanium);
      upperStrut.position.set(sideX * 0.78, 0.58, -0.1);
      roverMeshGroup.add(upperStrut);

      zOffsets.forEach((wz, idx) => {
        const steerPivot = new THREE.Group();
        steerPivot.position.set(sideX, 0.22, wz);

        const wheelPivot = new THREE.Group();
        const tire = new THREE.Mesh(wheelGeo, wheelMat);
        const hub = new THREE.Mesh(hubGeo, goldFoil);
        wheelPivot.add(tire);
        wheelPivot.add(hub);

        steerPivot.add(wheelPivot);
        roverMeshGroup.add(steerPivot);

        this.roverWheels.push(wheelPivot);
        if (idx === 0) {
          this.frontSteerPivots.push(steerPivot);
        }
      });
    }

    roverMeshGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    this.roverTiltGroup.add(roverMeshGroup);
  }

  private buildDustParticles(multiplier: number): void {
    const count = Math.round(DUST_COUNT * multiplier);
    this.dustPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.dustPositions[i * 3] = (Math.random() - 0.5) * 60;
      this.dustPositions[i * 3 + 1] = Math.random() * 14;
      this.dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 60;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));

    const mat = new THREE.PointsMaterial({
      color: 0xe6a882,
      size: 0.16,
      map: createStarSpriteTexture(),
      transparent: true,
      opacity: 0.42,
      sizeAttenuation: true,
      depthWrite: false,
    });

    this.dustPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustPoints);
  }

  setMarsTimeHours(hours: number): void {
    this.marsTimeHours = ((hours % 24) + 24) % 24;
    this.applyTimeOfDay(0);
    this.emitTelemetry();
  }

  triggerBlueSunsetPreset(): void {
    // 17:28 Sol places sun at ~7.8 deg elevation cleanly above the western V-canyon floor
    this.marsTimeHours = 17.46;
    this.applyTimeOfDay(0);

    const sunLookYaw = Math.atan2(-this.sunDir.x, -this.sunDir.z);
    if (this.cameraMode === 'free') {
      this.camYaw = sunLookYaw;
      this.camPitch = 0.05;
    } else {
      // Frame rover on left-center foreground so its mast never occludes the setting sun disk
      this.chaseYawOffset = sunLookYaw + 0.25 - this.roverHeading;
      this.chaseDistance = 6.4;
      this.camPitch = -0.05;
    }
    this.emitTelemetry();
  }

  setCameraMode(mode: MarsCameraMode): void {
    if (mode === this.cameraMode) return;
    this.cameraMode = mode;
    if (mode === 'free') {
      const forwardX = -Math.sin(this.roverHeading);
      const forwardZ = -Math.cos(this.roverHeading);
      this.freeX = this.roverX - forwardX * 2.2;
      this.freeZ = this.roverZ - forwardZ * 2.2;
      this.camYaw = this.roverHeading;
      this.camPitch = 0.06;
    }
    this.emitTelemetry();
  }

  focusScienceSite(siteId: string): void {
    const site = MARS_SCIENCE_SITES.find((s) => s.id === siteId);
    if (!site) return;

    this.visitedSites.add(site.id);
    this.callbacks.onSiteActivated(site);

    const dx = site.x - (this.cameraMode === 'free' ? this.freeX : this.roverX);
    const dz = site.z - (this.cameraMode === 'free' ? this.freeZ : this.roverZ);
    const targetYaw = Math.atan2(-dx, -dz);
    if (this.cameraMode === 'free') {
      this.camYaw = targetYaw;
    } else {
      this.chaseYawOffset = targetYaw - this.roverHeading;
    }
    this.emitTelemetry();
  }

  private applyTimeOfDay(_dt: number): void {
    const angle = ((this.marsTimeHours - 6) / 24) * Math.PI * 2;
    const sunX = Math.cos(angle);
    const sunY = Math.sin(angle);
    const sunZ = -0.22;
    this.sunDir.set(sunX, sunY, sunZ).normalize();

    const dayFactor = smoothstep(0.06, 0.36, sunY);
    const sunsetFactor =
      smoothstep(-0.1, 0.04, sunY) * (1 - smoothstep(0.12, 0.38, sunY));
    const nightFactor = Math.max(0, 1 - Math.min(1, dayFactor + sunsetFactor));

    this.skyMaterial.uniforms.uSunDir.value.copy(this.sunDir);
    this.skyMaterial.uniforms.uDayFactor.value = dayFactor;
    this.skyMaterial.uniforms.uSunsetFactor.value = sunsetFactor;
    this.skyMaterial.uniforms.uNightFactor.value = nightFactor;

    this.marsAtmoUniforms.uSunDir.value.copy(this.sunDir);
    this.marsAtmoUniforms.uDayFactor.value = dayFactor;
    this.marsAtmoUniforms.uSunsetFactor.value = sunsetFactor;
    this.marsAtmoUniforms.uNightFactor.value = nightFactor;

    const fogDensity = 0.0044 * dayFactor + 0.0062 * sunsetFactor + 0.0068 * nightFactor;
    this.marsAtmoUniforms.uFogDensity.value = fogDensity;

    // Update directional Sun light & texel-snapped shadow rig
    this.updateSunShadowRig();

    if (sunY > -0.06) {
      this.sunColor.setRGB(
        0.98 * dayFactor + 0.86 * sunsetFactor,
        0.81 * dayFactor + 0.84 * sunsetFactor,
        0.64 * dayFactor + 0.96 * sunsetFactor,
      );
      this.sunLight.color.copy(this.sunColor);
      this.sunLight.intensity = 2.65 * dayFactor + 1.75 * sunsetFactor;
    } else {
      this.sunLight.color.setHex(0x4a6494);
      this.sunLight.intensity = 0.14;
    }

    this.skyTopColor.setRGB(
      0.78 * dayFactor + 0.34 * sunsetFactor + 0.04 * nightFactor,
      0.5 * dayFactor + 0.3 * sunsetFactor + 0.06 * nightFactor,
      0.35 * dayFactor + 0.42 * sunsetFactor + 0.12 * nightFactor,
    );
    this.groundBounceColor.setRGB(
      0.38 * dayFactor + 0.15 * sunsetFactor + 0.02 * nightFactor,
      0.18 * dayFactor + 0.09 * sunsetFactor + 0.02 * nightFactor,
      0.12 * dayFactor + 0.08 * sunsetFactor + 0.04 * nightFactor,
    );
    this.hemiLight.color.copy(this.skyTopColor);
    this.hemiLight.groundColor.copy(this.groundBounceColor);
    this.hemiLight.intensity = 0.72 * dayFactor + 0.42 * sunsetFactor + 0.24 * nightFactor;

    this.fogColor.setRGB(
      0.74 * dayFactor + 0.28 * sunsetFactor + 0.024 * nightFactor,
      0.43 * dayFactor + 0.22 * sunsetFactor + 0.03 * nightFactor,
      0.24 * dayFactor + 0.28 * sunsetFactor + 0.055 * nightFactor,
    );
    this.fog.color.copy(this.fogColor);
    this.fog.density = fogDensity;

    const dustMat = this.dustPoints.material as THREE.PointsMaterial;
    dustMat.color.copy(this.fogColor).lerp(new THREE.Color(0xf4c29f), 0.32 * dayFactor + 0.18 * sunsetFactor);
    dustMat.opacity = 0.42 * dayFactor + 0.32 * sunsetFactor + 0.12 * nightFactor;

    // Auto-enable rover headlights at dusk / night
    const headlightOn = nightFactor * 1.0 + sunsetFactor * 0.55;
    this.roverHeadlight.intensity = headlightOn * 14;
  }

  override onQualityChange(tier: QualityTier): void {
    if (this.dustPoints) {
      this.scene.remove(this.dustPoints);
      this.dustPoints.geometry.dispose();
      const mat = this.dustPoints.material as THREE.PointsMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
    this.buildDustParticles(tier === 'eco' ? 0.7 : 1.0);

    const targetShadowSize = tier === 'eco' ? 1024 : 2048;
    if (this.sunLight && targetShadowSize !== this.shadowMapSize) {
      this.shadowMapSize = targetShadowSize;
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.sunLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
      this.sunLight.shadow.camera.updateProjectionMatrix();
      this.updateSunShadowRig();
    }
  }

  update(dt: number, elapsed: number): void {
    const damp = 1 - Math.exp(-8 * dt);

    if (this.isLanding) {
      this.landingElapsed += dt;
      const rawT = Math.min(1, this.landingElapsed / this.landingDuration);
      const ease = 1 - Math.pow(1 - rawT, 3);
      const alt = this.landingStartAlt * (1 - ease);
      const sway = (1 - ease) * Math.sin(elapsed * 4.2) * 0.14;

      const groundY = getMarsTerrainHeight(this.roverX, this.roverZ);
      this.roverRoot.position.set(this.roverX, groundY + alt, this.roverZ);
      this.roverRoot.rotation.y = this.roverHeading;
      this.roverTiltGroup.rotation.set(sway * 0.5, 0, sway);

      const lookTargetY = groundY + alt + 0.95;
      const camOffsetDist = THREE.MathUtils.lerp(13.5, this.chaseDistance, ease);
      const camOffsetH = THREE.MathUtils.lerp(7.2, 2.4, ease);
      const viewYaw = this.roverHeading + this.chaseYawOffset;
      this.camera.position.set(
        this.roverX + Math.sin(viewYaw) * camOffsetDist,
        groundY + alt + camOffsetH,
        this.roverZ + Math.cos(viewYaw) * camOffsetDist,
      );
      this.camera.lookAt(this.roverX, lookTargetY, this.roverZ);

      if (rawT >= 1) {
        this.isLanding = false;
        this.parachuteGroup.visible = false;
        this.roverTiltGroup.rotation.set(0, 0, 0);
      }
    } else {
      this.updateLocomotion(dt, damp);
    }

    // Track rover/camera smoothly with texel-snapped directional shadows
    this.updateSunShadowRig();

    // Keep sky dome centered on camera & advance wispy cirrus drift
    this.skyMesh.position.copy(this.camera.position);
    this.skyMaterial.uniforms.uTime.value = elapsed;

    // Animate science beacons & check proximity discovery
    for (const b of this.beacons) {
      b.crystal.rotation.y = elapsed * 1.4;
      b.crystal.position.y = 1.45 + Math.sin(elapsed * 2.4 + b.site.x) * 0.18;
      b.beamMat.opacity = 0.24 + 0.14 * Math.sin(elapsed * 3.0 + b.site.z);

      if (!this.isLanding) {
        const px = this.cameraMode === 'free' ? this.freeX : this.roverX;
        const pz = this.cameraMode === 'free' ? this.freeZ : this.roverZ;
        if (Math.hypot(px - b.site.x, pz - b.site.z) < 6.8 && !this.visitedSites.has(b.site.id)) {
          this.visitedSites.add(b.site.id);
          this.callbacks.onSiteActivated(b.site);
        }
      }
    }

    // Drift fine dust particles around camera
    this.updateDust(dt);

    this.telemetryAccum += dt;
    if (this.telemetryAccum >= 0.08) {
      this.telemetryAccum = 0;
      this.emitTelemetry();
    }
  }

  private updateLocomotion(dt: number, damp: number): void {
    const forward = this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp');
    const backward = this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown');
    const left = this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft');
    const right = this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight');

    if (this.cameraMode === 'rover') {
      const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
      const driveInput = (forward ? 1 : 0) - (backward ? 1 : 0);

      const targetSpeed = driveInput * 6.5;
      this.roverSpeed += (targetSpeed - this.roverSpeed) * damp;

      if (Math.abs(this.roverSpeed) > 0.08 || steerInput !== 0) {
        const turnSign = this.roverSpeed < -0.2 ? -1 : 1;
        this.roverHeading += steerInput * turnSign * 1.35 * dt;
      }

      const targetSteer = steerInput * 0.36;
      this.roverSteerAngle += (targetSteer - this.roverSteerAngle) * damp;
      for (const pivot of this.frontSteerPivots) {
        pivot.rotation.y = this.roverSteerAngle;
      }

      const fx = -Math.sin(this.roverHeading);
      const fz = -Math.cos(this.roverHeading);
      const nextX = this.roverX + fx * this.roverSpeed * dt;
      const nextZ = this.roverZ + fz * this.roverSpeed * dt;

      if (Math.hypot(nextX, nextZ) < EXPLORE_MAX_RADIUS) {
        this.roverX = nextX;
        this.roverZ = nextZ;
      } else {
        this.roverSpeed = 0;
      }

      this.roverWheelSpin -= (this.roverSpeed * dt) / 0.22;
      for (const w of this.roverWheels) {
        w.rotation.x = this.roverWheelSpin;
      }

      const y = getMarsTerrainHeight(this.roverX, this.roverZ);
      getMarsTerrainNormal(this.roverX, this.roverZ, this.terrainNormal);
      this.roverRoot.position.set(this.roverX, y, this.roverZ);
      this.roverRoot.rotation.y = this.roverHeading;

      // Transform world terrain normal into rover local space to pitch/roll smoothly over dunes
      const invHeading = new THREE.Quaternion().setFromAxisAngle(this.upVec, -this.roverHeading);
      const localNormal = this.terrainNormal.clone().applyQuaternion(invHeading);
      this.targetQuat.setFromUnitVectors(this.upVec, localNormal);
      this.roverTiltGroup.quaternion.slerp(this.targetQuat, damp);

      // Third-person chase/orbit camera
      const orbitYaw = this.roverHeading + this.chaseYawOffset;
      const horizDist = Math.cos(this.camPitch) * this.chaseDistance;
      const vertDist = Math.max(0.78, Math.sin(this.camPitch) * this.chaseDistance + 1.25);
      const desiredCamX = this.roverX + Math.sin(orbitYaw) * horizDist;
      const desiredCamZ = this.roverZ + Math.cos(orbitYaw) * horizDist;
      const minCamY = getMarsTerrainHeight(desiredCamX, desiredCamZ) + 0.65;

      this.camera.position.set(
        desiredCamX,
        Math.max(minCamY, y + vertDist),
        desiredCamZ,
      );
      this.camera.lookAt(this.roverX, y + 1.24, this.roverZ);
    } else {
      this.roverSpeed = 0;
      const moveForward = (forward ? 1 : 0) - (backward ? 1 : 0);
      const moveStrafe = (right ? 1 : 0) - (left ? 1 : 0);

      const fx = -Math.sin(this.camYaw);
      const fz = -Math.cos(this.camYaw);
      const rx = Math.cos(this.camYaw);
      const rz = -Math.sin(this.camYaw);

      const moveLen = Math.hypot(moveForward, moveStrafe);
      if (moveLen > 0) {
        const vx = ((fx * moveForward + rx * moveStrafe) / moveLen) * 9.0;
        const vz = ((fz * moveForward + rz * moveStrafe) / moveLen) * 9.0;
        const nextX = this.freeX + vx * dt;
        const nextZ = this.freeZ + vz * dt;
        if (Math.hypot(nextX, nextZ) < EXPLORE_MAX_RADIUS) {
          this.freeX = nextX;
          this.freeZ = nextZ;
        }
      }

      const y = getMarsTerrainHeight(this.freeX, this.freeZ);
      getMarsTerrainNormal(this.freeX, this.freeZ, this.terrainNormal);
      this.camera.position.set(this.freeX, y + 1.85, this.freeZ);
      this.camera.rotation.set(this.camPitch, this.camYaw, 0);
    }
  }

  private updateDust(dt: number): void {
    const posAttr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = this.dustPositions;
    const cx = this.camera.position.x;
    const cz = this.camera.position.z;
    const count = arr.length / 3;

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      arr[idx] += dt * (1.2 + (i % 5) * 0.25);
      arr[idx + 2] += dt * 0.55;

      if (arr[idx] - cx > 30) arr[idx] -= 60;
      if (arr[idx] - cx < -30) arr[idx] += 60;
      if (arr[idx + 2] - cz > 30) arr[idx + 2] -= 60;
      if (arr[idx + 2] - cz < -30) arr[idx + 2] += 60;

      const minY = getMarsTerrainHeight(arr[idx], arr[idx + 2]) + 0.25;
      if (arr[idx + 1] < minY) arr[idx + 1] = minY + Math.random() * 6;
      if (arr[idx + 1] > minY + 14) arr[idx + 1] = minY + Math.random() * 3;
    }

    posAttr.needsUpdate = true;
  }

  private emitTelemetry(): void {
    const px = this.cameraMode === 'free' ? this.freeX : this.roverX;
    const pz = this.cameraMode === 'free' ? this.freeZ : this.roverZ;
    const groundY = getMarsTerrainHeight(px, pz);
    const currentY = this.roverRoot ? this.roverRoot.position.y : groundY;
    const altitudeMeters = this.isLanding ? Math.max(0, currentY - groundY) : groundY;

    getMarsTerrainNormal(px, pz, this.terrainNormal);
    const slopeDeg = THREE.MathUtils.radToDeg(
      Math.acos(Math.max(-1, Math.min(1, this.terrainNormal.y))),
    );

    const activeYaw = this.cameraMode === 'free' ? this.camYaw : this.roverHeading;
    const headingDeg = ((-THREE.MathUtils.radToDeg(activeYaw)) % 360 + 360) % 360;

    const siteDistances: Record<string, number> = {};
    let nearestSiteId: string | null = null;
    let bestDist = Infinity;
    for (const site of MARS_SCIENCE_SITES) {
      const d = Math.hypot(px - site.x, pz - site.z);
      siteDistances[site.id] = d;
      if (d < bestDist) {
        bestDist = d;
        nearestSiteId = site.id;
      }
    }

    this.callbacks.onTelemetry({
      isLanding: this.isLanding,
      landingProgress: Math.min(1, this.landingElapsed / this.landingDuration),
      altitudeMeters,
      headingDeg,
      speedKmh: Math.abs(this.roverSpeed) * 2.4,
      slopeDeg,
      marsTimeHours: this.marsTimeHours,
      cameraMode: this.cameraMode,
      nearestSiteId,
      siteDistances,
      visitedSites: Array.from(this.visitedSites),
    });
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.isDragging = true;
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (this.cameraMode === 'rover') {
      this.chaseYawOffset -= dx * 0.0055;
      this.camPitch = Math.max(-0.14, Math.min(0.85, this.camPitch + dy * 0.0045));
    } else {
      this.camYaw -= dx * 0.005;
      this.camPitch = Math.max(-1.25, Math.min(1.25, this.camPitch - dy * 0.0045));
    }
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    const moved = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
    this.isDragging = false;
    if (moved > 6 || this.isLanding) return;

    this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hits = this.raycaster.intersectObjects(this.beaconHitTargets, false);
    if (hits.length > 0) {
      const siteId = hits[0].object.userData.siteId as string | undefined;
      if (siteId) {
        this.focusScienceSite(siteId);
      }
    }
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    if (this.cameraMode !== 'rover') return;
    e.preventDefault();
    this.chaseDistance = Math.max(3.8, Math.min(14, this.chaseDistance + e.deltaY * 0.005));
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    this.pressedKeys.add(e.code);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.pressedKeys.delete(e.code);
  };

  dispose(): void {
    this.isDisposed = true;
    const domEl = this.context.engine.domElement;
    domEl.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    domEl.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);

    this.pressedKeys.clear();
    this.beacons.length = 0;
    this.beaconHitTargets.length = 0;
    this.roverWheels.length = 0;
    this.frontSteerPivots.length = 0;

    if (this.sunLight) {
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    if (this.context.engine.renderer) {
      this.context.engine.renderer.shadowMap.enabled = false;
    }

    this.terrainHeightTex?.dispose();
    this.terrainHeightTex = null;
    this.rockCliffMap?.dispose();
    this.rockCliffMap = null;
    this.rockDetailMap?.dispose();
    this.rockDetailMap = null;
    this.rockNormalMap?.dispose();
    this.rockNormalMap = null;

    if (this.dustPoints) {
      const mat = this.dustPoints.material as THREE.PointsMaterial;
      mat.map?.dispose();
    }

    disposeObject3D(this.scene, this.context.assetLoader.getCachedTextures());
  }
}
