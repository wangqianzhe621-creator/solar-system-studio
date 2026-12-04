import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EuropaAudioEngine, type EuropaStage } from '../audio/EuropaAudioEngine';
import { disposeObject3D } from '../core/dispose';
import { createGlowTexture, createStarSpriteTexture } from '../core/ProceduralTextures';
import { BaseScene, type SceneContext, type SceneSwitchParams } from './BaseScene';

import iceTerrainVert from '../shaders/europa/europaIceTerrain.vert.glsl?raw';
import iceTerrainFrag from '../shaders/europa/europaIceTerrain.frag.glsl?raw';
import jupiterVert from '../shaders/europa/europaJupiter.vert.glsl?raw';
import jupiterFrag from '../shaders/europa/europaJupiter.frag.glsl?raw';
import geyserVert from '../shaders/europa/europaGeyser.vert.glsl?raw';
import geyserFrag from '../shaders/europa/europaGeyser.frag.glsl?raw';
import drillTunnelVert from '../shaders/europa/europaDrillTunnel.vert.glsl?raw';
import drillTunnelFrag from '../shaders/europa/europaDrillTunnel.frag.glsl?raw';
import drillPartVert from '../shaders/europa/europaDrillParticles.vert.glsl?raw';
import drillPartFrag from '../shaders/europa/europaDrillParticles.frag.glsl?raw';
import iceCanopyVert from '../shaders/europa/europaIceCanopy.vert.glsl?raw';
import iceCanopyFrag from '../shaders/europa/europaIceCanopy.frag.glsl?raw';
import seafloorVert from '../shaders/europa/europaSeafloor.vert.glsl?raw';
import seafloorFrag from '../shaders/europa/europaSeafloor.frag.glsl?raw';
import ventVert from '../shaders/europa/europaVent.vert.glsl?raw';
import ventFrag from '../shaders/europa/europaVent.frag.glsl?raw';
import godRaysVert from '../shaders/europa/europaGodRays.vert.glsl?raw';
import godRaysFrag from '../shaders/europa/europaGodRays.frag.glsl?raw';
import flashBeamVert from '../shaders/europa/europaFlashlightBeam.vert.glsl?raw';
import flashBeamFrag from '../shaders/europa/europaFlashlightBeam.frag.glsl?raw';
import particlesVert from '../shaders/europa/europaParticles.vert.glsl?raw';
import particlesFrag from '../shaders/europa/europaParticles.frag.glsl?raw';
import sonarWaveVert from '../shaders/europa/europaSonarWave.vert.glsl?raw';
import sonarWaveFrag from '../shaders/europa/europaSonarWave.frag.glsl?raw';

export type { EuropaStage } from '../audio/EuropaAudioEngine';

export interface EuropaTelemetrySnapshot {
  stage: EuropaStage;
  depthMeters: number;
  pressureMpa: number;
  waterTempC: number;
  flashlightOn: boolean;
  sonarCooldownSec: number;
  sonarActive: boolean;
  anomaliesFound: number;
  totalAnomalies: number;
  nearVentName: string | null;
  audioMuted: boolean;
  drillProgress: number;
}

export interface EuropaSceneCallbacks {
  onTelemetry?: (snapshot: EuropaTelemetrySnapshot) => void;
  onStageChange?: (stage: EuropaStage) => void;
}

export type EuropaVirtualInput = 'forward' | 'backward' | 'left' | 'right' | 'up' | 'down';

interface VentSpec {
  name: string;
  x: number;
  z: number;
  height: number;
  radius: number;
  hasPointLight?: boolean;
}

interface AnomalySpec {
  id: number;
  label: string;
  pos: THREE.Vector3;
  found: boolean;
  markerGroup: THREE.Group;
  ringMesh: THREE.Mesh;
}

interface TendrilItem {
  mesh: THREE.Mesh;
  basePhase: number;
  baseRotZ: number;
  baseRotX: number;
}

const VENT_SPECS: readonly VentSpec[] = [
  { name: '中央主热液烟囱 · ALPHA', x: -8.5, z: -15.0, height: 14.5, radius: 2.35, hasPointLight: true },
  { name: '硫化物裂隙塔 · BETA', x: 11.5, z: -19.5, height: 12.0, radius: 2.0, hasPointLight: true },
  { name: '深渊熔脉矿柱 · GAMMA', x: 1.8, z: -31.0, height: 16.5, radius: 2.65, hasPointLight: true },
  { name: '西渊暗礁喷口', x: -38.0, z: -28.0, height: 13.5, radius: 2.2 },
  { name: '东裂谷黑烟囱', x: 42.0, z: -32.0, height: 15.0, radius: 2.4 },
  { name: '南极低温热泉', x: -24.0, z: 26.0, height: 11.5, radius: 1.9 },
  { name: '外缘孤立热液塔', x: 35.0, z: 22.0, height: 12.8, radius: 2.1 },
];

const GEYSER_SPOTS: readonly [number, number][] = [
  [-42.0, -58.0],
  [36.0, -64.0],
  [-82.0, -28.0],
  [78.0, 44.0],
  [-54.0, 72.0],
];

const GOD_RAY_SPOTS: readonly [number, number, number][] = [
  [-4.0, -8.0, 4.4],
  [9.0, -14.0, 5.2],
  [-15.0, -22.0, 4.0],
  [2.5, -26.0, 5.8],
  [18.0, -4.0, 4.5],
  [-20.0, 6.0, 4.8],
  [14.0, 14.0, 4.2],
  [-8.0, 19.0, 3.8],
  [28.0, -20.0, 4.6],
  [-30.0, -14.0, 4.4],
];

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function triWave(x: number): number {
  const f = (x * 0.15915494) - Math.floor(x * 0.15915494);
  return Math.abs(f * 2.0 - 1.0);
}

/** Exact match of europaIceTerrain.vert.glsl surfaceHeight */
function sampleSurfaceHeight(x: number, z: number): number {
  const radial = Math.hypot(x, z);
  const apron = smoothstepJS(11.0, 26.0, radial);

  const fA = triWave(x * 0.11 + z * 0.07);
  const fB = triWave(x * 0.08 - z * 0.13 + 1.4);
  const fC = triWave(x * 0.23 - z * 0.19 + fA * 1.1);
  const plates = (Math.min(fA, fB) * 1.85 + fC * 0.65 - 0.75) * apron;

  const l1 = x * 0.79 + z * 0.61 + Math.sin(z * 0.035) * 3.8 - 18.0;
  const l2 = x * 0.41 - z * 0.91 + Math.cos(x * 0.028) * 4.5 + 24.0;
  const l3 = x * 0.93 - z * 0.36 + Math.sin(z * 0.025) * 3.2 + 58.0;

  const t1 = Math.exp(-(l1 * l1) * 0.055);
  const t2 = Math.exp(-(l2 * l2) * 0.045);
  const t3 = Math.exp(-(l3 * l3) * 0.038);

  const lip1 = Math.exp(-Math.pow(Math.abs(l1) - 5.2, 2) * 0.18) * 1.55;
  const lip2 = Math.exp(-Math.pow(Math.abs(l2) - 6.0, 2) * 0.16) * 1.75;
  const lip3 = Math.exp(-Math.pow(Math.abs(l3) - 6.8, 2) * 0.14) * 2.1;

  const troughMask = Math.min(1.0, Math.max(t1, Math.max(t2, t3)));
  const ridgesAndTroughs = (lip1 + lip2 + lip3) * apron - troughMask * 3.25 * smoothstepJS(6.0, 14.0, radial);

  const farMask = smoothstepJS(88.0, 210.0, radial);
  const mA = triWave(x * 0.045 + z * 0.028);
  const mB = triWave(x * 0.032 - z * 0.052 + 0.9);
  const peaks = Math.pow(Math.max(1.0 - Math.min(mA, mB), 0.0001), 1.4) * 24.0 * farMask;

  return plates + ridgesAndTroughs + peaks;
}

/** Exact match of europaSeafloor.vert.glsl oceanFloorHeight */
function sampleOceanFloorHeight(x: number, z: number): number {
  const radial = Math.hypot(x, z);
  const basin = smoothstepJS(14.0, 130.0, radial) * 14.0;
  const waves = Math.sin(x * 0.048) * Math.cos(z * 0.052) * 3.4 + Math.sin((x - z) * 0.026) * 2.6;
  const ridgeA = Math.pow(1.0 - Math.abs(Math.sin(x * 0.082 + Math.sin(z * 0.055) * 1.4)), 2.2) * 3.1;
  const ridgeB = Math.pow(1.0 - Math.abs(Math.cos(z * 0.074 - Math.cos(x * 0.068) * 1.2)), 2.0) * 2.4;
  return -24.0 + basin + waves + ridgeA + ridgeB;
}

/** Exact match of europaIceCanopy.vert.glsl canopyHeight */
function sampleIceCanopyHeight(x: number, z: number): number {
  const ridgeA = Math.abs(Math.sin(x * 0.072 + Math.cos(z * 0.064) * 1.3));
  const ridgeB = Math.abs(Math.cos(z * 0.088 - Math.sin(x * 0.058) * 1.1));
  const stalactite = Math.pow(Math.sin(x * 0.19) * Math.cos(z * 0.21), 2.0) * 6.5;
  const dome = smoothstepJS(55.0, 155.0, Math.hypot(x, z)) * 12.0;

  const slit1 = Math.exp(-Math.pow(x * 0.78 + z * 0.62 + Math.sin(z * 0.08) * 6.0, 2) * 0.045);
  const slit2 = Math.exp(-Math.pow(x * 0.45 - z * 0.89 + Math.cos(x * 0.07) * 7.5 - 12.0, 2) * 0.038);
  const crackGlow = Math.min(1.0, Math.max(slit1, slit2));

  const keels = -(Math.pow(1.0 - ridgeA, 1.8) + Math.pow(1.0 - ridgeB, 1.9)) * 4.4 - stalactite;
  return 34.0 + keels - dome + crackGlow * 3.8;
}

export class EuropaOceanScene extends BaseScene {
  readonly id = 'europa' as const;
  readonly camera: THREE.PerspectiveCamera;

  private readonly callbacks: EuropaSceneCallbacks;
  private context!: SceneContext;
  private readonly audio = new EuropaAudioEngine();

  private stage: EuropaStage = 'surface';
  private stageTime = 0;
  private isPreheatingSurface = false;
  private preheatElapsed = 0;

  // Stage Groups
  private readonly surfaceGroup = new THREE.Group();
  private readonly drillGroup = new THREE.Group();
  private readonly oceanGroup = new THREE.Group();

  // Stage 1: Surface refs
  private surfaceOrbitControls: OrbitControls | null = null;
  private surfaceTerrainMat: THREE.ShaderMaterial | null = null;
  private jupiterSphereMat: THREE.ShaderMaterial | null = null;
  private jupiterGroup: THREE.Group | null = null;
  private geyserMat: THREE.ShaderMaterial | null = null;
  private cryobotGroup: THREE.Group | null = null;
  private cryobotCoreMat: THREE.MeshStandardMaterial | null = null;
  private cryobotGlowSprite: THREE.Sprite | null = null;
  private cryobotMeltLight: THREE.PointLight | null = null;
  private meltIntensity = 0.25;

  // Stage 2: Drill refs
  private drillTunnelMat: THREE.ShaderMaterial | null = null;
  private drillParticlesMat: THREE.ShaderMaterial | null = null;
  private drillBreachPortalMat: THREE.ShaderMaterial | null = null;
  private drillNoseMat: THREE.MeshStandardMaterial | null = null;
  private drillNoseLight: THREE.PointLight | null = null;
  private readonly drillDuration = 6.0;
  private breachShockwaveAge = -1;
  private breachTriggered = false;

  // Stage 3: Ocean refs
  private iceCanopyMat: THREE.ShaderMaterial | null = null;
  private seafloorMat: THREE.ShaderMaterial | null = null;
  private readonly ventMats: THREE.ShaderMaterial[] = [];
  private readonly ventLights: { light: THREE.PointLight; baseIntensity: number; seed: number }[] = [];
  private readonly godRayMats: THREE.ShaderMaterial[] = [];
  private oceanSmokeMat: THREE.ShaderMaterial | null = null;
  private oceanGlowMat: THREE.ShaderMaterial | null = null;
  private flashlightBeamMatL: THREE.ShaderMaterial | null = null;
  private flashlightBeamMatR: THREE.ShaderMaterial | null = null;
  private beamRigGroup: THREE.Group | null = null;
  private beamConeL: THREE.Mesh | null = null;
  private beamConeR: THREE.Mesh | null = null;
  private spotLight: THREE.SpotLight | null = null;
  private spotTargetObj = new THREE.Object3D();
  private sonarWaveMesh: THREE.Mesh | null = null;
  private sonarWaveMat: THREE.ShaderMaterial | null = null;
  private readonly tendrils: TendrilItem[] = [];
  private readonly anomalies: AnomalySpec[] = [];

  // Ocean submarine movement & tools state
  private flashlightOn = true;
  private sonarActive = false;
  private sonarRadius = 0;
  private sonarFade = 0;
  private sonarCooldown = 0;
  private readonly sonarOrigin = new THREE.Vector3();

  private yaw = 0;
  private pitch = -0.14;
  private targetYaw = 0;
  private targetPitch = -0.14;
  private aimOffsetX = 0;
  private aimOffsetY = 0;
  private readonly velocity = new THREE.Vector3();
  private readonly keyState = new Set<string>();
  private readonly virtualState = new Set<EuropaVirtualInput>();
  private isDraggingOcean = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private telemetryAccum = 0;
  private readonly sunDir = new THREE.Vector3(0.84, 0.24, -0.48).normalize();
  private readonly jupiterDir = new THREE.Vector3(-0.43, 0.17, -0.89).normalize();
  private readonly tempVecA = new THREE.Vector3();
  private readonly tempVecB = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();

  constructor(callbacks: EuropaSceneCallbacks = {}) {
    super();
    this.callbacks = callbacks;
    this.camera = new THREE.PerspectiveCamera(
      56,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.22,
      2000,
    );
  }

  mount(context: SceneContext, params?: SceneSwitchParams): void {
    this.context = context;
    this.scene.background = new THREE.Color(0x010308);

    // Enable cinema-grade HDR Bloom + ACES Filmic tone mapping + Underwater Post pass
    context.engine.setSceneBloomOverride({
      forceBloom: true,
      strength: 0.42,
      radius: 0.45,
      threshold: 1.05,
      toneMapping: THREE.ACESFilmicToneMapping,
      toneMappingExposure: 1.0,
    });

    this.buildSurfaceStage();
    this.buildDrillStage();
    this.buildOceanStage();

    this.scene.add(this.surfaceGroup);
    this.scene.add(this.drillGroup);
    this.scene.add(this.oceanGroup);
    this.scene.add(this.spotTargetObj);

    const dom = context.engine.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    const initialStage = params?.europaStage ?? 'surface';
    this.setStage(initialStage);
  }

  // =========================================================================
  // STAGE 1: FROZEN WASTELAND, COLOSSAL JUPITER & CRYO-GEYSERS
  // =========================================================================
  private buildSurfaceStage(): void {
    const loader = this.context.assetLoader;

    // Crisp pinpoint vacuum starfield (dark deep space behind sunlit crescent Jupiter)
    const starCount = 2600;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.98);
      const r = 680 + Math.random() * 480;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi) - 10;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const tint = 0.55 + Math.random() * 0.45;
      starCol[i * 3] = tint * (0.88 + Math.random() * 0.12);
      starCol[i * 3 + 1] = tint * (0.9 + Math.random() * 0.1);
      starCol[i * 3 + 2] = tint;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        size: 1.15,
        map: createStarSpriteTexture(),
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.surfaceGroup.add(stars);

    // Physically proportional distant Jupiter centered cleanly in open starry sky above ridge
    this.jupiterGroup = new THREE.Group();
    this.jupiterGroup.position.set(-365, 148, -760);
    this.jupiterGroup.rotation.z = THREE.MathUtils.degToRad(3.1);
    this.jupiterGroup.rotation.y = 0.88;

    const jupTex = loader.getTexture('jupiter');
    this.jupiterSphereMat = new THREE.ShaderMaterial({
      uniforms: {
        uJupiterMap: { value: jupTex ?? null },
        uHasMap: { value: jupTex ? 1.0 : 0.0 },
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir },
      },
      vertexShader: jupiterVert,
      fragmentShader: jupiterFrag,
    });
    const jupMesh = new THREE.Mesh(new THREE.SphereGeometry(104, 96, 72), this.jupiterSphereMat);
    this.jupiterGroup.add(jupMesh);
    this.surfaceGroup.add(this.jupiterGroup);

    // Tiny sunlit crescent Io visible near Jupiter in the cold black sky
    const ioMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.5, 24, 18),
      new THREE.MeshStandardMaterial({
        color: 0xd4a95a,
        roughness: 0.92,
        metalness: 0.0,
      }),
    );
    ioMesh.position.set(-228, 122, -680);
    this.surfaceGroup.add(ioMesh);

    // Broad 520m fractured glacial crust terrain
    const terrainGeo = new THREE.PlaneGeometry(520, 520, 240, 240);
    terrainGeo.rotateX(-Math.PI / 2);
    this.surfaceTerrainMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir },
        uJupiterDir: { value: this.jupiterDir },
        uCryobotPos: { value: new THREE.Vector3(0, 0, 0) },
        uMeltIntensity: { value: this.meltIntensity },
      },
      vertexShader: iceTerrainVert,
      fragmentShader: iceTerrainFrag,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, this.surfaceTerrainMat);
    this.surfaceGroup.add(terrainMesh);

    // Sharp faceted 3D glacial ice boulders & frost blocks providing true foreground/midground scale
    this.buildSurfaceIceBoulders();

    // Harsh grazing vacuum solar lighting + faint directional Jupitershine bounce
    const surfSun = new THREE.DirectionalLight(0xf6f9ff, 2.75);
    surfSun.position.copy(this.sunDir).multiplyScalar(120);
    this.surfaceGroup.add(surfSun);

    const jupBounceLight = new THREE.DirectionalLight(0xd98a52, 0.3);
    jupBounceLight.position.copy(this.jupiterDir).multiplyScalar(120);
    this.surfaceGroup.add(jupBounceLight);

    const surfAmbient = new THREE.AmbientLight(0x111d30, 0.34);
    this.surfaceGroup.add(surfAmbient);

    // Aerospace NASA/JPL-grade Cryobot lander & thermal borehole
    this.buildCryobot();

    // Distant tectonic Cryo-Geysers + delicate Cryobot borehole sublimation vapor
    const perGeyser = 340;
    const geyserCount = GEYSER_SPOTS.length * perGeyser;
    const steamCount = 85;
    const totalSurfParticles = geyserCount + steamCount;

    const dummyPos = new Float32Array(totalSurfParticles * 3);
    const origins = new Float32Array(totalSurfParticles * 3);
    const vels = new Float32Array(totalSurfParticles * 3);
    const seeds = new Float32Array(totalSurfParticles);
    const scales = new Float32Array(totalSurfParticles);
    const kinds = new Float32Array(totalSurfParticles);

    let ptr = 0;
    for (let g = 0; g < GEYSER_SPOTS.length; g++) {
      const [gx, gz] = GEYSER_SPOTS[g];
      const gy = sampleSurfaceHeight(gx, gz);
      const tiltX = (Math.random() - 0.5) * 3.0;
      const tiltZ = (Math.random() - 0.5) * 3.0;

      for (let i = 0; i < perGeyser; i++) {
        const ang = Math.random() * Math.PI * 2;
        const coneR = Math.pow(Math.random(), 0.7) * 3.8;
        origins[ptr * 3] = gx + (Math.random() - 0.5) * 1.4;
        origins[ptr * 3 + 1] = gy + 0.1;
        origins[ptr * 3 + 2] = gz + (Math.random() - 0.5) * 1.4;

        vels[ptr * 3] = tiltX + Math.cos(ang) * coneR;
        vels[ptr * 3 + 1] = 10.5 + Math.random() * 12.5;
        vels[ptr * 3 + 2] = tiltZ + Math.sin(ang) * coneR;

        seeds[ptr] = Math.random();
        scales[ptr] = 0.42 + Math.random() * 0.55;
        kinds[ptr] = 0.0;
        ptr++;
      }
    }

    const botBaseY = sampleSurfaceHeight(0, 0);
    for (let i = 0; i < steamCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = 0.25 + Math.random() * 0.55;
      origins[ptr * 3] = Math.cos(ang) * r;
      origins[ptr * 3 + 1] = botBaseY + 0.05;
      origins[ptr * 3 + 2] = Math.sin(ang) * r;

      vels[ptr * 3] = Math.cos(ang) * (0.45 + Math.random() * 0.65);
      vels[ptr * 3 + 1] = 1.1 + Math.random() * 1.4;
      vels[ptr * 3 + 2] = Math.sin(ang) * (0.45 + Math.random() * 0.65);

      seeds[ptr] = Math.random();
      scales[ptr] = 0.24 + Math.random() * 0.36;
      kinds[ptr] = 1.0;
      ptr++;
    }

    const geyserGeo = new THREE.BufferGeometry();
    geyserGeo.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
    geyserGeo.setAttribute('aOrigin', new THREE.BufferAttribute(origins, 3));
    geyserGeo.setAttribute('aVelocity', new THREE.BufferAttribute(vels, 3));
    geyserGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geyserGeo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geyserGeo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));

    this.geyserMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.context.qualityManager.getEffectiveDpr() },
        uMeltIntensity: { value: this.meltIntensity },
      },
      vertexShader: geyserVert,
      fragmentShader: geyserFrag,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const geyserPoints = new THREE.Points(geyserGeo, this.geyserMat);
    geyserPoints.frustumCulled = false;
    this.surfaceGroup.add(geyserPoints);

    // OrbitControls initialized only for Stage 1; enabled/disabled dynamically in setStage()
    this.surfaceOrbitControls = new OrbitControls(this.camera, this.context.engine.domElement);
    this.surfaceOrbitControls.enableDamping = true;
    this.surfaceOrbitControls.dampingFactor = 0.06;
    this.surfaceOrbitControls.minDistance = 4.5;
    this.surfaceOrbitControls.maxDistance = 54;
    this.surfaceOrbitControls.maxPolarAngle = Math.PI * 0.488;
    this.surfaceOrbitControls.enabled = false;
  }

  private buildSurfaceIceBoulders(): void {
    const baseGeo = new THREE.DodecahedronGeometry(1.0, 1).toNonIndexed();
    const pos = baseGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const jitter = 0.82 + 0.26 * Math.abs(Math.sin(vx * 3.8 + vy * 2.7 - vz * 3.3));
      pos.setXYZ(i, vx * jitter, vy * jitter * 0.62, vz * jitter);
    }
    baseGeo.computeVertexNormals();

    const boulderCount = 260;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xe6f0f8,
      emissive: 0x162b40,
      emissiveIntensity: 0.45,
      roughness: 0.44,
      metalness: 0.05,
      flatShading: true,
    });
    const instanced = new THREE.InstancedMesh(baseGeo, mat, boulderCount);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    for (let i = 0; i < boulderCount; i++) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      const dist = 7.5 + Math.pow((i + 1) / boulderCount, 0.85) * 140.0;
      const bx = Math.cos(ang) * dist + Math.sin(i * 1.7) * 3.5;
      const bz = Math.sin(ang) * dist + Math.cos(i * 1.3) * 3.5;
      const by = sampleSurfaceHeight(bx, bz);

      const scaleBase = dist < 24 ? (0.14 + (i % 6) * 0.05) : (0.38 + (i % 10) * 0.18);
      dummy.position.set(bx, by + scaleBase * 0.18, bz);
      dummy.rotation.set(
        ((i * 17) % 10) * 0.14,
        ang + i * 0.6,
        ((i * 13) % 10) * 0.12,
      );
      dummy.scale.set(
        scaleBase * (0.9 + (i % 5) * 0.18),
        scaleBase * (0.55 + (i % 4) * 0.22),
        scaleBase * (0.85 + (i % 6) * 0.16),
      );
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);

      const shade = 0.72 + ((i * 29) % 10) * 0.032;
      tint.setRGB(shade * 0.88, shade * 0.94, shade);
      instanced.setColorAt(i, tint);
    }
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) {
      instanced.instanceColor.needsUpdate = true;
    }
    this.surfaceGroup.add(instanced);
  }

  private buildCryobot(): void {
    const groundY = sampleSurfaceHeight(0, 0);
    this.cryobotGroup = new THREE.Group();
    this.cryobotGroup.position.set(0, groundY + 1.55, 0);

    const aeroWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xdce4ee,
      metalness: 0.35,
      roughness: 0.42,
    });
    const anodizedDarkMat = new THREE.MeshStandardMaterial({
      color: 0x1a2230,
      metalness: 0.78,
      roughness: 0.38,
    });
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.82,
      roughness: 0.32,
    });
    const kaptonGoldMat = new THREE.MeshStandardMaterial({
      color: 0xc88a22,
      metalness: 0.92,
      roughness: 0.28,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.88,
      roughness: 0.24,
    });
    const cyanLedMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.25,
    });
    this.cryobotCoreMat = new THREE.MeshStandardMaterial({
      color: 0xff7b29,
      emissive: 0xff4508,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    });

    // Lower octagonal descent deck + telemetry ring
    const lowerDeck = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.96, 0.28, 8), anodizedDarkMat);
    lowerDeck.position.y = -0.22;
    this.cryobotGroup.add(lowerDeck);

    // Crinkled Kapton gold MLI insulated instrument bay
    const kaptonBay = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.65, 8), kaptonGoldMat);
    kaptonBay.position.y = 0.22;
    this.cryobotGroup.add(kaptonBay);

    // Upper white composite avionics pressure hull
    const upperHull = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.74, 0.95, 16), aeroWhiteMat);
    upperHull.position.y = 0.95;
    this.cryobotGroup.add(upperHull);

    // Equipment collar + subtle navigation micro-LEDs
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 0.18, 16), anodizedDarkMat);
    topCap.position.y = 1.48;
    this.cryobotGroup.add(topCap);

    // Dark recessed borehole pit flush on ice surface beneath drill column
    const borePitRim = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.88, 28), anodizedDarkMat);
    borePitRim.rotation.x = -Math.PI / 2;
    borePitRim.position.y = -1.52;
    this.cryobotGroup.add(borePitRim);

    const borePitCore = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), this.cryobotCoreMat);
    borePitCore.rotation.x = -Math.PI / 2;
    borePitCore.position.y = -1.51;
    this.cryobotGroup.add(borePitCore);

    // Precision central Cryo-Drill thermal lance descending into the borehole
    const drillCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.45, 16), anodizedDarkMat);
    drillCollar.position.y = -0.58;
    this.cryobotGroup.add(drillCollar);

    const drillShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.95, 16), steelMat);
    drillShaft.position.y = -1.05;
    this.cryobotGroup.add(drillShaft);

    const thermalTip = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.48, 16), this.cryobotCoreMat);
    thermalTip.rotation.x = Math.PI;
    thermalTip.position.y = -1.42;
    this.cryobotGroup.add(thermalTip);

    // 4 JPL-style quadpod structural truss legs + shock sleeves + wide snowshoes
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const strutGroup = new THREE.Group();
      strutGroup.rotation.y = ang;

      const mountShoulder = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.2), anodizedDarkMat);
      mountShoulder.position.set(0.88, -0.18, 0);
      strutGroup.add(mountShoulder);

      // Primary strut spanning exact vector (0.88, -0.18) -> (1.66, -1.52)
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 1.56, 10), titaniumMat);
      leg.position.set(1.27, -0.85, 0);
      leg.rotation.z = 0.527;
      strutGroup.add(leg);

      // Diagonal secondary damper brace spanning exact vector (0.90, -0.78) -> (1.38, -1.04)
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.56, 8), steelMat);
      brace.position.set(1.14, -0.91, 0);
      brace.rotation.z = 1.074;
      strutGroup.add(brace);

      // Circular landing footpad flush on surface (-1.53 relative to Cryobot origin)
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.09, 16), anodizedDarkMat);
      pad.position.set(1.66, -1.52, 0);
      strutGroup.add(pad);

      // Tiny recessed avionics LED slit on bus corner
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.04), cyanLedMat);
      led.position.set(0.75, 0.96, 0);
      strutGroup.add(led);

      this.cryobotGroup.add(strutGroup);
    }

    // Starboard angled finned RTG nuclear power source
    const rtgGroup = new THREE.Group();
    rtgGroup.position.set(0.82, 0.42, -0.18);
    rtgGroup.rotation.z = -0.58;
    const rtgCore = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.82, 12), anodizedDarkMat);
    rtgGroup.add(rtgCore);
    for (let f = 0; f < 4; f++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.72, 0.02), anodizedDarkMat);
      fin.rotation.y = (f / 4) * Math.PI;
      rtgGroup.add(fin);
    }
    this.cryobotGroup.add(rtgGroup);

    // Port-side High-Gain parabolic Dish Antenna + umbilical fiber tether winch spool
    const hgaGroup = new THREE.Group();
    hgaGroup.position.set(-0.48, 1.65, 0.15);
    hgaGroup.rotation.set(0.25, 0.4, 0.35);
    const dishBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.06, 0.14, 20), aeroWhiteMat);
    hgaGroup.add(dishBowl);
    const feedHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.34, 8), anodizedDarkMat);
    feedHorn.position.y = 0.2;
    hgaGroup.add(feedHorn);
    this.cryobotGroup.add(hgaGroup);

    const tetherSpool = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.34, 16), kaptonGoldMat);
    tetherSpool.rotation.z = Math.PI / 2;
    tetherSpool.position.set(-0.78, 0.52, 0.12);
    this.cryobotGroup.add(tetherSpool);

    // Slender stereo Mastcam + nav beacon
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 0.92, 10), titaniumMat);
    mast.position.set(0.26, 1.98, 0.14);
    this.cryobotGroup.add(mast);

    const camHead = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.14), aeroWhiteMat);
    camHead.position.set(0.28, 2.46, 0.16);
    this.cryobotGroup.add(camHead);

    const navBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), cyanLedMat);
    navBeacon.position.set(0.28, 2.58, 0.16);
    this.cryobotGroup.add(navBeacon);

    // Subtle localized glow sprite & warm light tucked strictly inside borehole pit
    this.cryobotGlowSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: createGlowTexture(
          'rgba(255, 130, 50, 0.38)',
          'rgba(220, 65, 15, 0.14)',
          'rgba(180, 30, 5, 0.0)',
        ),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.cryobotGlowSprite.position.set(0, -1.42, 0);
    this.cryobotGlowSprite.scale.set(1.85, 1.85, 1);
    this.cryobotGroup.add(this.cryobotGlowSprite);

    this.cryobotMeltLight = new THREE.PointLight(0xff5e1a, 2.2, 8.5, 1.6);
    this.cryobotMeltLight.position.set(0, -1.3, 0);
    this.cryobotGroup.add(this.cryobotMeltLight);

    this.surfaceGroup.add(this.cryobotGroup);
  }

  // =========================================================================
  // STAGE 2: HIGH-SPEED GLACIAL MELT TUNNEL & ICE-BREACH TRANSITION
  // =========================================================================
  private buildDrillStage(): void {
    const tunnelGeo = new THREE.CylinderGeometry(5.6, 5.1, 74, 64, 96, true);
    this.drillTunnelMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 1.0 },
        uBreachGlow: { value: 0.0 },
      },
      vertexShader: drillTunnelVert,
      fragmentShader: drillTunnelFrag,
      side: THREE.BackSide,
    });
    const tunnel = new THREE.Mesh(tunnelGeo, this.drillTunnelMat);
    tunnel.position.y = -4;
    this.drillGroup.add(tunnel);

    // Bottom radial-gradient fractured ice breach portal
    this.drillBreachPortalMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBreachGlow: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uBreachGlow;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float ang = (abs(p.x) + abs(p.y)) > 0.001 ? atan(p.y, p.x) : 0.0;
          float cracks = pow(max(abs(sin(ang * 7.0 + r * 4.5 - uTime * 1.8)), 0.0001), 6.0);
          float radial = smoothstep(1.0, 0.05, r);
          vec3 deepPortal = mix(vec3(0.01, 0.06, 0.16), vec3(0.18, 0.72, 1.15), radial * 0.65 + uBreachGlow * 0.55);
          deepPortal += vec3(0.45, 0.95, 1.35) * cracks * (0.25 + uBreachGlow * 0.85) * smoothstep(0.1, 0.85, r);
          float alpha = smoothstep(1.0, 0.18, r) * (0.68 + uBreachGlow * 0.32);
          gl_FragColor = vec4(clamp(deepPortal, vec3(0.0), vec3(3.0)), alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const breachDisc = new THREE.Mesh(new THREE.CircleGeometry(5.2, 48), this.drillBreachPortalMat);
    breachDisc.rotation.x = -Math.PI / 2;
    breachDisc.position.y = -32;
    this.drillGroup.add(breachDisc);

    // Peripheral thermal drill nose cap & glowing ring right in lower frame
    const noseGroup = new THREE.Group();
    noseGroup.position.set(0, 1.8, -4.4);
    noseGroup.rotation.x = 0.25;

    this.drillNoseMat = new THREE.MeshStandardMaterial({
      color: 0xffa040,
      emissive: 0xff5a12,
      emissiveIntensity: 3.4,
      roughness: 0.25,
    });
    const noseTip = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.6, 20), this.drillNoseMat);
    noseTip.rotation.x = Math.PI;
    noseTip.position.y = -2.4;
    noseGroup.add(noseTip);

    const visorArc = new THREE.Mesh(
      new THREE.TorusGeometry(1.45, 0.055, 10, 32, Math.PI),
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.85,
        roughness: 0.3,
      }),
    );
    visorArc.position.set(0, -1.65, 1.6);
    visorArc.rotation.x = -0.35;
    noseGroup.add(visorArc);

    this.drillNoseLight = new THREE.PointLight(0xff6b1e, 9.0, 26, 1.3);
    this.drillNoseLight.position.set(0, -2.0, 0);
    noseGroup.add(this.drillNoseLight);
    this.drillGroup.add(noseGroup);

    // Rising steam wisps, crisp ice shards & boiling bubbles inside melt shaft
    const pCount = 850;
    const dummy = new Float32Array(pCount * 3);
    const angles = new Float32Array(pCount);
    const radii = new Float32Array(pCount);
    const heightSeeds = new Float32Array(pCount);
    const speeds = new Float32Array(pCount);
    const scales = new Float32Array(pCount);
    const kinds = new Float32Array(pCount);

    for (let i = 0; i < pCount; i++) {
      angles[i] = Math.random() * Math.PI * 2;
      radii[i] = 2.0 + Math.random() * 2.8;
      heightSeeds[i] = Math.random();
      speeds[i] = 0.75 + Math.random() * 1.15;
      const isShard = Math.random() > 0.35;
      kinds[i] = isShard ? 1.0 : 0.0;
      scales[i] = isShard ? 0.35 + Math.random() * 0.65 : 0.65 + Math.random() * 0.95;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(dummy, 3));
    pGeo.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
    pGeo.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
    pGeo.setAttribute('aHeightSeed', new THREE.BufferAttribute(heightSeeds, 1));
    pGeo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    pGeo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    pGeo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));

    this.drillParticlesMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.context.qualityManager.getEffectiveDpr() },
        uBreachGlow: { value: 0.0 },
      },
      vertexShader: drillPartVert,
      fragmentShader: drillPartFrag,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const drillParticles = new THREE.Points(pGeo, this.drillParticlesMat);
    drillParticles.frustumCulled = false;
    this.drillGroup.add(drillParticles);
  }

  // =========================================================================
  // STAGE 3: ABYSSAL OCEAN, ICE CANOPY, VENTS, VOLUMETRIC BEAM & SONAR
  // =========================================================================
  private buildOceanStage(): void {
    const fogColor = new THREE.Color(0x020812);
    const fogDensity = 0.0155;

    // Initialize 3 hidden sonar anomalies at distinct oceanic landmarks
    const anomalyCoords: [string, number, number, number][] = [
      ['古老冰盖热融断层', -26, 20, -24],
      ['深渊黑烟囱生态群落', 11.5, sampleOceanFloorHeight(11.5, -19.5) + 12.5, -19.5],
      ['海底神秘金属声学残响', 35, sampleOceanFloorHeight(35, 22) + 6.5, 22],
    ];
    for (let i = 0; i < anomalyCoords.length; i++) {
      const [label, ax, ay, az] = anomalyCoords[i];
      const markerGroup = new THREE.Group();
      markerGroup.position.set(ax, ay, az);

      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.65, 0),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          wireframe: true,
          transparent: true,
          opacity: 0.72,
        }),
      );
      markerGroup.add(core);

      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(1.1, 1.38, 32),
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.65,
          depthWrite: false,
        }),
      );
      markerGroup.add(ringMesh);
      this.oceanGroup.add(markerGroup);

      this.anomalies.push({
        id: i,
        label,
        pos: new THREE.Vector3(ax, ay, az),
        found: false,
        markerGroup,
        ringMesh,
      });
    }

    // 1. Overhead Ice Canopy (1000m ice sheet ceiling)
    const canopyGeo = new THREE.PlaneGeometry(240, 240, 160, 160);
    canopyGeo.rotateX(Math.PI / 2);
    this.iceCanopyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSonarOrigin: { value: this.sonarOrigin },
        uSonarRadius: { value: 0 },
        uSonarFade: { value: 0 },
        uFlashlightOn: { value: 1 },
        uFlashlightPos: { value: new THREE.Vector3() },
        uFlashlightDir: { value: new THREE.Vector3(0, 0, -1) },
        uFogColor: { value: fogColor },
        uFogDensity: { value: fogDensity },
      },
      vertexShader: iceCanopyVert,
      fragmentShader: iceCanopyFrag,
      side: THREE.DoubleSide,
    });
    const canopyMesh = new THREE.Mesh(canopyGeo, this.iceCanopyMat);
    this.oceanGroup.add(canopyMesh);

    // 2. Volumetric Ice-Crack God Rays descending from overhead fissures
    for (let i = 0; i < GOD_RAY_SPOTS.length; i++) {
      const [gx, gz, rad] = GOD_RAY_SPOTS[i];
      const topY = sampleIceCanopyHeight(gx, gz) + 1.5;
      const botY = sampleOceanFloorHeight(gx, gz) + 2.0;
      const height = Math.max(24, topY - botY);

      const rayGeo = new THREE.CylinderGeometry(rad * 0.45, rad * 1.65, height, 24, 1, true);
      const rayMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: i * 1.7 },
          uOpacity: { value: 0.16 },
        },
        vertexShader: godRaysVert,
        fragmentShader: godRaysFrag,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const rayMesh = new THREE.Mesh(rayGeo, rayMat);
      rayMesh.position.set(gx, botY + height * 0.5, gz);
      rayMesh.rotation.z = (Math.random() - 0.5) * 0.14;
      rayMesh.rotation.x = (Math.random() - 0.5) * 0.14;
      this.oceanGroup.add(rayMesh);
      this.godRayMats.push(rayMat);
    }

    // 3. Abyssal Basalt Seafloor
    const floorGeo = new THREE.PlaneGeometry(240, 240, 160, 160);
    floorGeo.rotateX(-Math.PI / 2);

    const v0 = new THREE.Vector3(VENT_SPECS[0].x, sampleOceanFloorHeight(VENT_SPECS[0].x, VENT_SPECS[0].z), VENT_SPECS[0].z);
    const v1 = new THREE.Vector3(VENT_SPECS[1].x, sampleOceanFloorHeight(VENT_SPECS[1].x, VENT_SPECS[1].z), VENT_SPECS[1].z);
    const v2 = new THREE.Vector3(VENT_SPECS[2].x, sampleOceanFloorHeight(VENT_SPECS[2].x, VENT_SPECS[2].z), VENT_SPECS[2].z);

    this.seafloorMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSonarOrigin: { value: this.sonarOrigin },
        uSonarRadius: { value: 0 },
        uSonarFade: { value: 0 },
        uFlashlightOn: { value: 1 },
        uFlashlightPos: { value: new THREE.Vector3() },
        uFlashlightDir: { value: new THREE.Vector3(0, 0, -1) },
        uFogColor: { value: fogColor },
        uFogDensity: { value: fogDensity },
        uVentPos0: { value: v0 },
        uVentPos1: { value: v1 },
        uVentPos2: { value: v2 },
        uAnomaly0: { value: this.anomalies[0].pos },
        uAnomaly1: { value: this.anomalies[1].pos },
        uAnomaly2: { value: this.anomalies[2].pos },
      },
      vertexShader: seafloorVert,
      fragmentShader: seafloorFrag,
    });
    const floorMesh = new THREE.Mesh(floorGeo, this.seafloorMat);
    this.oceanGroup.add(floorMesh);

    // 4. Hydrothermal Black Smoker Chimneys & Bioluminescent Tendril Tufts
    const tendrilMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x4f46e5,
      emissiveIntensity: 1.85,
      roughness: 0.35,
      transparent: true,
      opacity: 0.88,
    });

    for (let i = 0; i < VENT_SPECS.length; i++) {
      const spec = VENT_SPECS[i];
      const baseY = sampleOceanFloorHeight(spec.x, spec.z);

      const ventGeo = new THREE.CylinderGeometry(spec.radius * 0.48, spec.radius * 1.45, spec.height, 40, 28, true);
      const vMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: i * 1.3 },
          uSonarOrigin: { value: this.sonarOrigin },
          uSonarRadius: { value: 0 },
          uSonarFade: { value: 0 },
          uFlashlightOn: { value: 1 },
          uFlashlightPos: { value: new THREE.Vector3() },
          uFlashlightDir: { value: new THREE.Vector3(0, 0, -1) },
          uFogColor: { value: fogColor },
          uFogDensity: { value: fogDensity },
        },
        vertexShader: ventVert,
        fragmentShader: ventFrag,
        side: THREE.DoubleSide,
      });
      const ventMesh = new THREE.Mesh(ventGeo, vMat);
      ventMesh.position.set(spec.x, baseY + spec.height * 0.5 - 0.8, spec.z);
      this.oceanGroup.add(ventMesh);
      this.ventMats.push(vMat);

      // Recessed ember core inside chimney throat
      const throatCore = new THREE.Mesh(
        new THREE.CircleGeometry(spec.radius * 0.42, 18),
        new THREE.MeshBasicMaterial({ color: 0xc85a14, side: THREE.DoubleSide }),
      );
      throatCore.rotation.x = -Math.PI / 2;
      throatCore.position.set(spec.x, baseY + spec.height - 1.15, spec.z);
      this.oceanGroup.add(throatCore);

      if (spec.hasPointLight) {
        const ptLight = new THREE.PointLight(0xff7724, 6.5, 34, 1.5);
        ptLight.position.set(spec.x, baseY + spec.height + 1.2, spec.z);
        this.oceanGroup.add(ptLight);
        this.ventLights.push({ light: ptLight, baseIntensity: 6.5, seed: i * 2.1 });
      }

      // 4 bioluminescent alien tendril filaments swaying gently around each vent base
      for (let t = 0; t < 4; t++) {
        const ang = (t / 4) * Math.PI * 2 + i * 0.9;
        const dist = spec.radius * 1.55 + Math.random() * 2.6;
        const tx = spec.x + Math.cos(ang) * dist;
        const tz = spec.z + Math.sin(ang) * dist;
        const ty = sampleOceanFloorHeight(tx, tz);
        const h = 1.4 + Math.random() * 2.1;

        const tendrilGeo = new THREE.CylinderGeometry(0.025, 0.09, h, 6);
        tendrilGeo.translate(0, h * 0.5, 0);
        const tendril = new THREE.Mesh(tendrilGeo, tendrilMat);
        tendril.position.set(tx, ty - 0.15, tz);
        const rx = (Math.random() - 0.5) * 0.3;
        const rz = (Math.random() - 0.5) * 0.3;
        tendril.rotation.set(rx, Math.random() * Math.PI, rz);
        this.oceanGroup.add(tendril);
        this.tendrils.push({
          mesh: tendril,
          basePhase: Math.random() * Math.PI * 2,
          baseRotX: rx,
          baseRotZ: rz,
        });
      }
    }

    // 5. High-Density Ocean GPU Particle Systems
    // Pass A: Dark Black-Smoker Soot Plumes (NormalBlending)
    const smokeCount = VENT_SPECS.length * 360;
    this.oceanSmokeMat = this.createOceanParticleCloud(smokeCount, 'smoke', false);

    // Pass B: Luminous Marine Snow + Vent Embers + Bio Spores + Breach Bubble Burst (AdditiveBlending)
    const marineSnowCount = 4000;
    const emberCount = VENT_SPECS.length * 160;
    const bioCount = 460;
    const breachBubbleCount = 1800;
    const totalGlow = marineSnowCount + emberCount + bioCount + breachBubbleCount;
    this.oceanGlowMat = this.createOceanParticleCloud(totalGlow, 'glow', true, {
      marineSnowCount,
      emberCount,
      bioCount,
      breachBubbleCount,
    });

    // 6. Dual Volumetric Flashlight (Real SpotLight + Dual GLSL Light Cones)
    this.spotLight = new THREE.SpotLight(0xdff4ff, 12.0, 96, Math.PI * 0.21, 0.55, 1.1);
    this.oceanGroup.add(this.spotLight);
    this.spotLight.target = this.spotTargetObj;

    this.beamRigGroup = new THREE.Group();
    const coneLen = 46;
    const coneGeo = new THREE.CylinderGeometry(0.18, 9.8, coneLen, 28, 1, true);
    coneGeo.translate(0, -coneLen * 0.5, 0);
    coneGeo.rotateX(Math.PI / 2); // Tip at origin pointing toward -Z

    this.flashlightBeamMatL = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uIntensity: { value: 1.0 } },
      vertexShader: flashBeamVert,
      fragmentShader: flashBeamFrag,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.flashlightBeamMatR = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uIntensity: { value: 1.0 } },
      vertexShader: flashBeamVert,
      fragmentShader: flashBeamFrag,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.beamConeL = new THREE.Mesh(coneGeo, this.flashlightBeamMatL);
    this.beamConeL.position.set(-0.92, -0.58, -0.55);
    this.beamConeR = new THREE.Mesh(coneGeo, this.flashlightBeamMatR);
    this.beamConeR.position.set(0.92, -0.58, -0.55);

    this.beamRigGroup.add(this.beamConeL);
    this.beamRigGroup.add(this.beamConeR);
    this.oceanGroup.add(this.beamRigGroup);

    // 7. Translucent 3D Active Sonar Expansion Shell
    this.sonarWaveMat = new THREE.ShaderMaterial({
      uniforms: { uSonarFade: { value: 0 } },
      vertexShader: sonarWaveVert,
      fragmentShader: sonarWaveFrag,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.sonarWaveMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), this.sonarWaveMat);
    this.sonarWaveMesh.visible = false;
    this.oceanGroup.add(this.sonarWaveMesh);

    // Ambient underwater bounce fill
    this.oceanGroup.add(new THREE.AmbientLight(0x0b253d, 0.85));
  }

  private createOceanParticleCloud(
    count: number,
    mode: 'smoke' | 'glow',
    additive: boolean,
    counts?: { marineSnowCount: number; emberCount: number; bioCount: number; breachBubbleCount: number },
  ): THREE.ShaderMaterial {
    const dummy = new Float32Array(count * 3);
    const anchors = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const scales = new Float32Array(count);
    const kinds = new Float32Array(count);

    let ptr = 0;

    if (mode === 'smoke') {
      const perVent = Math.floor(count / VENT_SPECS.length);
      for (let v = 0; v < VENT_SPECS.length; v++) {
        const spec = VENT_SPECS[v];
        const vy = sampleOceanFloorHeight(spec.x, spec.z) + spec.height - 1.1;
        for (let i = 0; i < perVent && ptr < count; i++) {
          anchors[ptr * 3] = spec.x + (Math.random() - 0.5) * spec.radius * 0.55;
          anchors[ptr * 3 + 1] = vy;
          anchors[ptr * 3 + 2] = spec.z + (Math.random() - 0.5) * spec.radius * 0.55;
          seeds[ptr] = Math.random();
          scales[ptr] = 3.2 + Math.random() * 4.5;
          kinds[ptr] = 1.0;
          ptr++;
        }
      }
    } else if (counts) {
      // Kind 0: Marine Snow across whole volume
      for (let i = 0; i < counts.marineSnowCount; i++) {
        anchors[ptr * 3] = (Math.random() - 0.5) * 180;
        anchors[ptr * 3 + 1] = -25 + Math.random() * 56;
        anchors[ptr * 3 + 2] = (Math.random() - 0.5) * 180;
        seeds[ptr] = Math.random();
        scales[ptr] = 0.55 + Math.random() * 1.15;
        kinds[ptr] = 0.0;
        ptr++;
      }
      // Kind 2: Glowing hydrothermal embers & hot bubbles
      const perVent = Math.floor(counts.emberCount / VENT_SPECS.length);
      for (let v = 0; v < VENT_SPECS.length; v++) {
        const spec = VENT_SPECS[v];
        const vy = sampleOceanFloorHeight(spec.x, spec.z) + spec.height - 1.2;
        for (let i = 0; i < perVent; i++) {
          anchors[ptr * 3] = spec.x + (Math.random() - 0.5) * spec.radius * 0.5;
          anchors[ptr * 3 + 1] = vy;
          anchors[ptr * 3 + 2] = spec.z + (Math.random() - 0.5) * spec.radius * 0.5;
          seeds[ptr] = Math.random();
          scales[ptr] = 0.75 + Math.random() * 1.35;
          kinds[ptr] = 2.0;
          ptr++;
        }
      }
      // Kind 3: Bioluminescent cyan-violet microbial spores around vents
      for (let i = 0; i < counts.bioCount; i++) {
        const spec = VENT_SPECS[i % VENT_SPECS.length];
        const vy = sampleOceanFloorHeight(spec.x, spec.z);
        const ang = Math.random() * Math.PI * 2;
        const r = spec.radius * 1.2 + Math.random() * 9.5;
        anchors[ptr * 3] = spec.x + Math.cos(ang) * r;
        anchors[ptr * 3 + 1] = vy + 1.0 + Math.random() * (spec.height + 5.0);
        anchors[ptr * 3 + 2] = spec.z + Math.sin(ang) * r;
        seeds[ptr] = Math.random();
        scales[ptr] = 0.9 + Math.random() * 1.7;
        kinds[ptr] = 3.0;
        ptr++;
      }
      // Kind 4: Breach bubble burst (radial directions stored in anchor)
      while (ptr < count) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        anchors[ptr * 3] = Math.sin(phi) * Math.cos(theta);
        anchors[ptr * 3 + 1] = Math.cos(phi) - 0.25;
        anchors[ptr * 3 + 2] = Math.sin(phi) * Math.sin(theta) - 0.8;
        seeds[ptr] = Math.random();
        scales[ptr] = 1.4 + Math.random() * 2.6;
        kinds[ptr] = 4.0;
        ptr++;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(dummy, 3));
    geo.setAttribute('aAnchor', new THREE.BufferAttribute(anchors, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.context.qualityManager.getEffectiveDpr() },
        uBreachBurstAge: { value: -1.0 },
        uFlashlightOn: { value: 1.0 },
        uFlashlightPos: { value: new THREE.Vector3() },
        uFlashlightDir: { value: new THREE.Vector3(0, 0, -1) },
      },
      vertexShader: particlesVert,
      fragmentShader: particlesFrag,
      transparent: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
    });

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.oceanGroup.add(pts);
    return mat;
  }

  // =========================================================================
  // STAGE TRANSITIONS & INTERACTION API
  // =========================================================================
  setStage(nextStage: EuropaStage): void {
    this.stage = nextStage;
    this.stageTime = 0;
    this.isPreheatingSurface = false;
    this.preheatElapsed = 0;

    this.surfaceGroup.visible = nextStage === 'surface';
    this.drillGroup.visible = nextStage === 'drill';
    this.oceanGroup.visible = nextStage === 'ocean';

    if (this.surfaceOrbitControls) {
      this.surfaceOrbitControls.enabled = nextStage === 'surface';
    }

    if (nextStage === 'surface') {
      this.meltIntensity = 0.25;
      const groundY = sampleSurfaceHeight(0, 0);
      this.camera.fov = 42;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(9.8, groundY + 2.35, 13.6);
      if (this.surfaceOrbitControls) {
        this.surfaceOrbitControls.target.set(-1.4, groundY + 2.35, -4.5);
        this.surfaceOrbitControls.update();
      }
      this.breachShockwaveAge = -1;
      this.context.engine.setScreenUnderwater({
        active: true,
        vignette: 0.14,
        aberration: 0.0004,
        underwaterTint: 0.0,
        speedLines: 0.0,
        shockwaveProgress: 0.0,
        shockwaveStrength: 0.0,
        heatFlash: 0.0,
      });
    } else if (nextStage === 'drill') {
      this.breachTriggered = false;
      this.breachShockwaveAge = -1;
      this.camera.fov = 68;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(0, 2.2, 0.2);
      this.camera.lookAt(0, -14, -1.6);
      this.context.engine.setScreenUnderwater({
        active: true,
        vignette: 0.44,
        aberration: 0.004,
        underwaterTint: 0.15,
        speedLines: 0.85,
        shockwaveProgress: 0.0,
        shockwaveStrength: 0.0,
        heatFlash: 0.0,
      });
    } else {
      // Ocean arrival — smooth descent beneath the ice cap overlooking the vent valley
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(0, 12.5, 22.0);
      this.yaw = 0;
      this.targetYaw = 0;
      this.pitch = -0.18;
      this.targetPitch = -0.18;
      this.velocity.set(0, -1.6, -2.5);
      this.updateOceanCameraBasis();
      this.context.engine.setScreenUnderwater({
        active: true,
        vignette: 0.42,
        aberration: 0.0026,
        underwaterTint: 0.62,
        speedLines: 0.0,
        shockwaveProgress: this.breachShockwaveAge >= 0 ? 0.12 : 0.0,
        shockwaveStrength: this.breachShockwaveAge >= 0 ? 0.9 : 0.0,
        heatFlash: this.breachShockwaveAge >= 0 ? 0.35 : 0.0,
      });
    }

    this.audio.setStage(nextStage);
    this.callbacks.onStageChange?.(nextStage);
    this.emitTelemetry();
  }

  startDrill(): void {
    if (this.stage === 'surface' && !this.isPreheatingSurface) {
      this.isPreheatingSurface = true;
      this.preheatElapsed = 0;
    } else {
      this.setStage('drill');
    }
  }

  toggleFlashlight(): void {
    this.flashlightOn = !this.flashlightOn;
    this.audio.playFlashlightClick();
    this.emitTelemetry();
  }

  triggerSonar(): void {
    if (this.stage !== 'ocean') return;
    if (this.sonarCooldown > 0.05) return;

    this.sonarOrigin.copy(this.camera.position);
    this.sonarRadius = 0.5;
    this.sonarFade = 1.0;
    this.sonarActive = true;
    this.sonarCooldown = 3.5;

    if (this.sonarWaveMesh) {
      this.sonarWaveMesh.visible = true;
      this.sonarWaveMesh.position.copy(this.sonarOrigin);
      this.sonarWaveMesh.scale.setScalar(1);
    }

    this.audio.playSonarPing();
    this.emitTelemetry();
  }

  toggleAudioMute(): boolean {
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    this.emitTelemetry();
    return next;
  }

  setVirtualInput(action: EuropaVirtualInput, active: boolean): void {
    if (active) {
      this.virtualState.add(action);
    } else {
      this.virtualState.delete(action);
    }
  }

  // =========================================================================
  // FRAME UPDATE
  // =========================================================================
  update(dt: number, elapsed: number): void {
    this.stageTime += dt;

    if (this.stage === 'surface') {
      this.updateSurface(dt, elapsed);
    } else if (this.stage === 'drill') {
      this.updateDrill(dt, elapsed);
    } else {
      this.updateOcean(dt, elapsed);
    }

    this.telemetryAccum += dt;
    if (this.telemetryAccum >= 0.1) {
      this.telemetryAccum = 0;
      this.emitTelemetry();
    }
  }

  private updateSurface(dt: number, elapsed: number): void {
    if (this.isPreheatingSurface) {
      this.preheatElapsed += dt;
      this.meltIntensity = Math.min(1.0, 0.25 + (this.preheatElapsed / 0.8) * 0.75);
      if (this.preheatElapsed >= 0.8) {
        this.isPreheatingSurface = false;
        this.setStage('drill');
        return;
      }
    } else {
      this.meltIntensity = 0.25 + 0.08 * Math.sin(elapsed * 2.2);
    }

    if (this.surfaceTerrainMat) {
      this.surfaceTerrainMat.uniforms.uTime.value = elapsed;
      this.surfaceTerrainMat.uniforms.uMeltIntensity.value = this.meltIntensity;
    }
    if (this.jupiterSphereMat) {
      this.jupiterSphereMat.uniforms.uTime.value = elapsed;
    }
    if (this.jupiterGroup) {
      this.jupiterGroup.rotation.y += dt * 0.008;
    }
    if (this.geyserMat) {
      this.geyserMat.uniforms.uTime.value = elapsed;
      this.geyserMat.uniforms.uMeltIntensity.value = this.meltIntensity;
    }
    if (this.cryobotCoreMat) {
      this.cryobotCoreMat.emissiveIntensity = 1.15 + this.meltIntensity * 1.4;
    }
    if (this.cryobotMeltLight) {
      this.cryobotMeltLight.intensity = 1.8 + this.meltIntensity * 2.2;
    }
    if (this.cryobotGlowSprite) {
      const s = 1.6 + this.meltIntensity * 0.7;
      this.cryobotGlowSprite.scale.set(s, s, 1);
    }
    if (this.cryobotGroup) {
      const baseY = sampleSurfaceHeight(0, 0) + 1.55;
      const preheatTremor = this.isPreheatingSurface ? Math.sin(elapsed * 42.0) * 0.03 : 0;
      const sink = this.isPreheatingSurface ? this.meltIntensity * 0.35 : 0;
      this.cryobotGroup.position.set(preheatTremor, baseY - sink, Math.cos(elapsed * 37.0) * preheatTremor);
    }

    this.surfaceOrbitControls?.update();
  }

  private updateDrill(_dt: number, elapsed: number): void {
    const progress = Math.min(1.0, this.stageTime / this.drillDuration);
    const speed = 1.0 + Math.pow(progress, 1.4) * 2.2;
    const breachRamp = smoothstepJS(0.74, 0.98, progress);

    if (this.drillTunnelMat) {
      this.drillTunnelMat.uniforms.uTime.value = elapsed;
      this.drillTunnelMat.uniforms.uSpeed.value = speed;
      this.drillTunnelMat.uniforms.uBreachGlow.value = breachRamp;
    }
    if (this.drillParticlesMat) {
      this.drillParticlesMat.uniforms.uTime.value = elapsed;
      this.drillParticlesMat.uniforms.uBreachGlow.value = breachRamp;
    }
    if (this.drillBreachPortalMat) {
      this.drillBreachPortalMat.uniforms.uTime.value = elapsed;
      this.drillBreachPortalMat.uniforms.uBreachGlow.value = breachRamp;
    }
    if (this.drillNoseMat) {
      this.drillNoseMat.emissiveIntensity = 3.2 + Math.sin(elapsed * 18.0) * 0.45 - breachRamp * 1.4;
    }
    if (this.drillNoseLight) {
      this.drillNoseLight.intensity = 8.0 + Math.sin(elapsed * 16.0) * 1.8;
    }

    // Dynamic camera dive shake escalating before breach
    const shakeAmp = (0.045 + progress * 0.14) * (1.0 - smoothstepJS(0.95, 1.0, progress));
    this.camera.position.set(
      Math.sin(elapsed * 37.0) * shakeAmp,
      2.2 + Math.cos(elapsed * 43.0) * shakeAmp * 0.6,
      0.2 + Math.sin(elapsed * 29.0) * shakeAmp,
    );
    this.camera.lookAt(
      Math.cos(elapsed * 19.0) * shakeAmp * 0.8,
      -14.0,
      -1.6 + Math.sin(elapsed * 23.0) * shakeAmp * 0.8,
    );

    if (!this.breachTriggered && progress >= 0.88) {
      this.breachTriggered = true;
      this.audio.playBreachImpact();
    }

    const shockProgress = progress >= 0.88 ? (progress - 0.88) / 0.12 : 0.0;
    const flash = progress >= 0.9 ? Math.sin(((progress - 0.9) / 0.1) * Math.PI) * 0.35 : 0.0;

    this.context.engine.setScreenUnderwater({
      active: true,
      vignette: 0.44,
      aberration: 0.003 + breachRamp * 0.005,
      underwaterTint: 0.25 + breachRamp * 0.35,
      speedLines: (0.35 + progress * 0.25) * (1.0 - breachRamp * 0.4),
      shockwaveProgress: shockProgress * 0.28,
      shockwaveStrength: shockProgress > 0 ? 0.85 : 0.0,
      heatFlash: flash,
    });

    if (progress >= 1.0) {
      this.breachShockwaveAge = 0.0;
      this.setStage('ocean');
    }
  }

  private updateOceanCameraBasis(): void {
    this.tempQuat.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    this.camera.quaternion.copy(this.tempQuat);
  }

  private updateOcean(dt: number, elapsed: number): void {
    // 1. Damped look + keyboard/virtual thrust physics
    this.yaw += (this.targetYaw - this.yaw) * Math.min(1, dt * 10);
    this.pitch += (this.targetPitch - this.pitch) * Math.min(1, dt * 10);
    this.updateOceanCameraBasis();

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();

    const accel = 26.0;
    const isForward = this.keyState.has('KeyW') || this.keyState.has('ArrowUp') || this.virtualState.has('forward');
    const isBackward = this.keyState.has('KeyS') || this.keyState.has('ArrowDown') || this.virtualState.has('backward');
    const isLeft = this.keyState.has('KeyA') || this.keyState.has('ArrowLeft') || this.virtualState.has('left');
    const isRight = this.keyState.has('KeyD') || this.keyState.has('ArrowRight') || this.virtualState.has('right');
    const isUp = this.keyState.has('KeyQ') || this.virtualState.has('up');
    const isDown = this.keyState.has('KeyE') || this.virtualState.has('down');

    if (isForward) this.velocity.addScaledVector(forward, accel * dt);
    if (isBackward) this.velocity.addScaledVector(forward, -accel * 0.85 * dt);
    if (isRight) this.velocity.addScaledVector(right, accel * 0.85 * dt);
    if (isLeft) this.velocity.addScaledVector(right, -accel * 0.85 * dt);
    if (isUp) this.velocity.y += accel * 0.72 * dt;
    if (isDown) this.velocity.y -= accel * 0.72 * dt;

    // Gentle submarine idle buoyancy hover
    const swayY = Math.sin(elapsed * 1.15) * 0.08 * dt;
    this.velocity.multiplyScalar(Math.exp(-2.8 * dt));
    this.camera.position.addScaledVector(this.velocity, dt);
    this.camera.position.y += swayY;

    // Strict horizontal and floor/ice-canopy collision bounds
    const rHoriz = Math.hypot(this.camera.position.x, this.camera.position.z);
    if (rHoriz > 84) {
      const clampScale = 84 / rHoriz;
      this.camera.position.x *= clampScale;
      this.camera.position.z *= clampScale;
    }

    const minFloorY = sampleOceanFloorHeight(this.camera.position.x, this.camera.position.z) + 3.4;
    const maxCeilY = sampleIceCanopyHeight(this.camera.position.x, this.camera.position.z) - 3.8;
    if (this.camera.position.y < minFloorY) {
      this.camera.position.y = minFloorY;
      this.velocity.y = Math.max(0, this.velocity.y);
    } else if (this.camera.position.y > maxCeilY) {
      this.camera.position.y = maxCeilY;
      this.velocity.y = Math.min(0, this.velocity.y);
    }

    // 2. Flashlight direction smoothly follows camera + pointer aim offset
    const aimDir = new THREE.Vector3(this.aimOffsetX * 0.36, this.aimOffsetY * 0.28, -1.0)
      .normalize()
      .applyQuaternion(this.camera.quaternion)
      .normalize();

    if (this.spotLight) {
      this.spotLight.intensity = this.flashlightOn ? 14.0 : 0.0;
      this.spotLight.position.copy(this.camera.position).addScaledVector(right, 0.0);
      this.spotTargetObj.position.copy(this.camera.position).addScaledVector(aimDir, 24.0);
      this.spotTargetObj.updateMatrixWorld();
    }

    if (this.beamRigGroup && this.beamConeL && this.beamConeR) {
      this.beamRigGroup.position.copy(this.camera.position);
      this.beamRigGroup.quaternion.copy(this.camera.quaternion);
      this.beamRigGroup.visible = this.flashlightOn;
      // Tilt twin beam cones subtly toward cursor offset
      const coneRotX = this.aimOffsetY * 0.24;
      const coneRotY = -this.aimOffsetX * 0.32;
      this.beamConeL.rotation.set(coneRotX, coneRotY, 0);
      this.beamConeR.rotation.set(coneRotX, coneRotY, 0);
    }

    // 3. Active Sonar Wave propagation & anomaly discovery
    if (this.sonarCooldown > 0) {
      this.sonarCooldown = Math.max(0, this.sonarCooldown - dt);
    }

    if (this.sonarActive) {
      this.sonarRadius += dt * 38.0;
      this.sonarFade = Math.max(0, 1.0 - Math.pow(this.sonarRadius / 148.0, 1.55));
      if (this.sonarWaveMesh && this.sonarWaveMat) {
        this.sonarWaveMesh.scale.setScalar(Math.max(0.5, this.sonarRadius));
        this.sonarWaveMat.uniforms.uSonarFade.value = this.sonarFade;
      }
      if (this.sonarRadius >= 148.0) {
        this.sonarActive = false;
        this.sonarFade = 0.0;
        if (this.sonarWaveMesh) {
          this.sonarWaveMesh.visible = false;
        }
      }
    }

    // Anomaly proximity & sonar wavefront detection
    for (let i = 0; i < this.anomalies.length; i++) {
      const a = this.anomalies[i];
      a.markerGroup.rotation.y += dt * 1.4;
      a.ringMesh.lookAt(this.camera.position);

      const dCam = this.camera.position.distanceTo(a.pos);
      const dSonar = this.sonarActive ? Math.abs(this.sonarOrigin.distanceTo(a.pos) - this.sonarRadius) : 999;
      if (!a.found && (dCam < 16.0 || dSonar < 5.5)) {
        a.found = true;
        (a.ringMesh.material as THREE.MeshBasicMaterial).color.setHex(0x34d399);
      }
      a.markerGroup.visible = a.found || dCam < 38.0 || (this.sonarActive && this.sonarOrigin.distanceTo(a.pos) <= this.sonarRadius);
    }

    // 4. Sync uniforms across seafloor, ice canopy, chimneys, beams & particles
    const flashVal = this.flashlightOn ? 1.0 : 0.0;
    const syncSharedUniforms = (mat: THREE.ShaderMaterial | null): void => {
      if (!mat) return;
      mat.uniforms.uTime.value = elapsed;
      mat.uniforms.uSonarOrigin.value.copy(this.sonarOrigin);
      mat.uniforms.uSonarRadius.value = this.sonarRadius;
      mat.uniforms.uSonarFade.value = this.sonarFade;
      mat.uniforms.uFlashlightOn.value = flashVal;
      mat.uniforms.uFlashlightPos.value.copy(this.camera.position);
      mat.uniforms.uFlashlightDir.value.copy(aimDir);
    };
    syncSharedUniforms(this.iceCanopyMat);
    syncSharedUniforms(this.seafloorMat);
    for (const vm of this.ventMats) {
      syncSharedUniforms(vm);
    }

    for (const gm of this.godRayMats) {
      gm.uniforms.uTime.value = elapsed;
    }

    if (this.flashlightBeamMatL && this.flashlightBeamMatR) {
      this.flashlightBeamMatL.uniforms.uTime.value = elapsed;
      this.flashlightBeamMatL.uniforms.uIntensity.value = flashVal;
      this.flashlightBeamMatR.uniforms.uTime.value = elapsed + 3.1;
      this.flashlightBeamMatR.uniforms.uIntensity.value = flashVal;
    }

    // Vent PointLight flicker & audio proximity
    let closestVentDist = 999;
    for (let i = 0; i < VENT_SPECS.length; i++) {
      const s = VENT_SPECS[i];
      const vy = sampleOceanFloorHeight(s.x, s.z) + s.height * 0.8;
      this.tempVecB.set(s.x, vy, s.z);
      closestVentDist = Math.min(closestVentDist, this.camera.position.distanceTo(this.tempVecB));
    }
    this.audio.setVentProximity(1.0 - smoothstepJS(8.0, 42.0, closestVentDist));

    for (const vl of this.ventLights) {
      vl.light.intensity = vl.baseIntensity + Math.sin(elapsed * 4.5 + vl.seed) * 1.4 + Math.cos(elapsed * 9.2 + vl.seed) * 0.7;
    }

    for (const item of this.tendrils) {
      item.mesh.rotation.z = item.baseRotZ + Math.sin(elapsed * 1.45 + item.basePhase) * 0.16;
      item.mesh.rotation.x = item.baseRotX + Math.cos(elapsed * 1.15 + item.basePhase) * 0.14;
    }

    // Breach bubble burst + shockwave progression
    if (this.breachShockwaveAge >= 0) {
      this.breachShockwaveAge += dt;
      if (this.breachShockwaveAge > 9.0) {
        this.breachShockwaveAge = -1;
      }
    }

    const syncParticleUniforms = (mat: THREE.ShaderMaterial | null): void => {
      if (!mat) return;
      mat.uniforms.uTime.value = elapsed;
      mat.uniforms.uBreachBurstAge.value = this.breachShockwaveAge;
      mat.uniforms.uFlashlightOn.value = flashVal;
      mat.uniforms.uFlashlightPos.value.copy(this.camera.position);
      mat.uniforms.uFlashlightDir.value.copy(aimDir);
    };
    syncParticleUniforms(this.oceanSmokeMat);
    syncParticleUniforms(this.oceanGlowMat);

    // Underwater post-processing grade & fading breach shockwave
    const waveProg = this.breachShockwaveAge >= 0 ? Math.min(1.0, 0.2 + this.breachShockwaveAge / 1.15) : 0.0;
    const waveStrength = this.breachShockwaveAge >= 0 && this.breachShockwaveAge < 1.25
      ? (1.0 - this.breachShockwaveAge / 1.25)
      : 0.0;
    const heatFlash = this.breachShockwaveAge >= 0 && this.breachShockwaveAge < 0.45
      ? (1.0 - this.breachShockwaveAge / 0.45) * 0.4
      : 0.0;

    this.context.engine.setScreenUnderwater({
      active: true,
      vignette: 0.42,
      aberration: 0.0026 + waveStrength * 0.004,
      underwaterTint: 0.62,
      speedLines: 0.0,
      shockwaveProgress: waveProg,
      shockwaveStrength: waveStrength,
      heatFlash,
    });
  }

  private emitTelemetry(): void {
    let depthMeters = 0;
    let pressureMpa = 0;
    let waterTempC = -171.0;
    let nearVentName: string | null = null;
    let drillProgress = 0;

    if (this.stage === 'surface') {
      depthMeters = 0;
      pressureMpa = 0.0;
      waterTempC = -171.0 + this.meltIntensity * 115.0;
    } else if (this.stage === 'drill') {
      drillProgress = Math.min(1.0, this.stageTime / this.drillDuration);
      depthMeters = -Math.round(Math.pow(drillProgress, 1.35) * 15000);
      pressureMpa = +(Math.pow(drillProgress, 1.45) * 19.7).toFixed(2);
      waterTempC = 640.0 * (1.0 - smoothstepJS(0.8, 1.0, drillProgress)) + 2.4;
    } else {
      // Depth inside the ocean cavity around -15,000m (top canopy ~ -14,965m, seabed ~ -15,024m)
      depthMeters = Math.round(-15000 - this.camera.position.y);
      pressureMpa = +(19.65 + (Math.abs(depthMeters) - 15000) * 0.0013).toFixed(2);

      let minDist = 999;
      let closestName: string | null = null;
      for (const s of VENT_SPECS) {
        const vy = sampleOceanFloorHeight(s.x, s.z) + s.height * 0.7;
        const d = this.camera.position.distanceTo(this.tempVecA.set(s.x, vy, s.z));
        if (d < minDist) {
          minDist = d;
          closestName = s.name;
        }
      }
      const heatBoost = Math.exp(-minDist * 0.095) * 165.0;
      waterTempC = +(0.6 + heatBoost).toFixed(1);
      if (minDist < 22.0) {
        nearVentName = closestName;
      }
    }

    const anomaliesFound = this.anomalies.filter((a) => a.found).length;

    this.callbacks.onTelemetry?.({
      stage: this.stage,
      depthMeters,
      pressureMpa,
      waterTempC,
      flashlightOn: this.flashlightOn,
      sonarCooldownSec: this.sonarCooldown,
      sonarActive: this.sonarActive,
      anomaliesFound,
      totalAnomalies: this.anomalies.length,
      nearVentName,
      audioMuted: this.audio.isMuted(),
      drillProgress,
    });
  }

  // =========================================================================
  // POINTER / KEYBOARD HANDLERS & QUALITY SYNC
  // =========================================================================
  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (this.stage !== 'ocean') return;
    if ((e.target as HTMLElement | null)?.closest('.hud-element, #restore-hud-btn')) return;
    this.isDraggingOcean = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (this.stage !== 'ocean') return;

    const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = -(e.clientY / Math.max(1, window.innerHeight)) * 2 + 1;
    this.aimOffsetX = Math.max(-1, Math.min(1, nx));
    this.aimOffsetY = Math.max(-1, Math.min(1, ny));

    if (!this.isDraggingOcean) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.targetYaw -= dx * 0.0042;
    this.targetPitch = Math.max(-1.22, Math.min(1.22, this.targetPitch - dy * 0.0042));
  };

  private readonly handlePointerUp = (): void => {
    this.isDraggingOcean = false;
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    if (this.stage !== 'ocean') return;
    e.preventDefault();
    this.velocity.y -= Math.sign(e.deltaY) * 4.8;
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

    this.keyState.add(e.code);

    if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey) {
      if (this.stage === 'ocean') {
        e.preventDefault();
        this.toggleFlashlight();
      }
    } else if (e.code === 'Space') {
      if (this.stage === 'ocean') {
        e.preventDefault();
        this.triggerSonar();
      }
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keyState.delete(e.code);
  };

  override onQualityChange(): void {
    const dpr = this.context.qualityManager.getEffectiveDpr();
    if (this.geyserMat) this.geyserMat.uniforms.uPixelRatio.value = dpr;
    if (this.drillParticlesMat) this.drillParticlesMat.uniforms.uPixelRatio.value = dpr;
    if (this.oceanSmokeMat) this.oceanSmokeMat.uniforms.uPixelRatio.value = dpr;
    if (this.oceanGlowMat) this.oceanGlowMat.uniforms.uPixelRatio.value = dpr;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    const dom = this.context.engine.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);

    this.surfaceOrbitControls?.dispose();
    this.surfaceOrbitControls = null;

    this.audio.dispose();

    this.context.engine.setScreenUnderwater(null);
    this.context.engine.setSceneBloomOverride(null);

    this.ventMats.length = 0;
    this.ventLights.length = 0;
    this.godRayMats.length = 0;
    this.tendrils.length = 0;
    this.anomalies.length = 0;

    disposeObject3D(this.scene, this.context.assetLoader.getCachedTextures());
  }
}
