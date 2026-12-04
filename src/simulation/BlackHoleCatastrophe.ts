import * as THREE from 'three';
import type { Engine } from '../core/Engine';
import { disposeObject3D } from '../core/dispose';
import { createGlowTexture, createStarSpriteTexture } from '../core/ProceduralTextures';
import type { QualityTier } from '../core/QualityManager';
import type { CelestialBodyData } from '../data/celestialData';

export type BlackHolePresetId = 'stellar' | 'intermediate' | 'supermassive';
export type CatastropheCameraMode = 'overview' | 'trackBh';

export interface BlackHolePresetSpec {
  id: BlackHolePresetId;
  label: string;
  massLabel: string;
  massSolar: number;
  bhMu: number;
  coreRadius: number;
  startPos: readonly [number, number, number];
  startVel: readonly [number, number, number];
  lensingStrength: number;
}

const MU_SUN_BASE = 6800;

export const BLACK_HOLE_PRESETS: Record<BlackHolePresetId, BlackHolePresetSpec> = {
  stellar: {
    id: 'stellar',
    label: '恒星级黑洞',
    massLabel: '5 M☉',
    massSolar: 5,
    bhMu: 5 * MU_SUN_BASE,
    coreRadius: 1.65,
    startPos: [-185, 10, -76],
    startVel: [19, -0.8, 2.2],
    lensingStrength: 0.85,
  },
  intermediate: {
    id: 'intermediate',
    label: '中等质量黑洞',
    massLabel: '25 M☉',
    massSolar: 25,
    bhMu: 25 * MU_SUN_BASE,
    coreRadius: 2.35,
    startPos: [-220, 14, -95],
    startVel: [27, -1.1, 1.0],
    lensingStrength: 1.15,
  },
  supermassive: {
    id: 'supermassive',
    label: '巨型黑洞',
    massLabel: '100 M☉',
    massSolar: 100,
    bhMu: 100 * MU_SUN_BASE,
    coreRadius: 3.25,
    startPos: [-295, 20, -145],
    startVel: [46, -1.5, 1.2],
    lensingStrength: 1.45,
  },
};

const PLANET_MASS_SOLAR: Record<string, number> = {
  mercury: 1.66e-7,
  venus: 2.45e-6,
  earth: 3.003e-6,
  moon: 3.7e-8,
  mars: 3.23e-7,
  jupiter: 9.54e-4,
  europa: 2.4e-8,
  saturn: 2.86e-4,
  uranus: 4.37e-5,
  neptune: 5.15e-5,
};

export interface CatastropheBodyHandle {
  data: CelestialBodyData;
  group: THREE.Group;
  mesh: THREE.Mesh;
  orbitLine: THREE.LineLoop | null;
  labelEl: HTMLDivElement;
  angle: number;
  prevWorldPos: THREE.Vector3;
}

export interface CatastropheEventEntry {
  id: number;
  timeSec: number;
  severity: 'info' | 'warn' | 'danger';
  message: string;
}

export interface CatastropheStateSnapshot {
  active: boolean;
  presetId: BlackHolePresetId;
  elapsedSec: number;
  sunRadiusPercent: number;
  sunBhDistance: number;
  phaseLabel: string;
  timeScale: number;
  cameraMode: CatastropheCameraMode;
  rocheActive: boolean;
  shreddedCount: number;
  frozenCount: number;
  events: CatastropheEventEntry[];
}

interface BodySnapshot {
  id: string;
  parent: THREE.Object3D | null;
  localPos: THREE.Vector3;
  scale: THREE.Vector3;
  quat: THREE.Quaternion;
  visible: boolean;
  angle: number;
  orbitLineVisible: boolean;
}

interface SimBody {
  handle: CatastropheBodyHandle;
  massMu: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  acc: THREE.Vector3;
  initialDistance: number;
  trailLine: THREE.Line;
  trailBuffer: Float32Array;
  trailCount: number;
  lastTrailPos: THREE.Vector3;
  shredded: boolean;
  frozenFactor: number;
  loggedHabitableEscape: boolean;
  loggedFrozen: boolean;
  loggedTidalStretch: boolean;
}

interface RocheSeed {
  phase: number;
  speed: number;
  spread: number;
  spinOffset: number;
}

interface DebrisCloud {
  points: THREE.Points;
  positions: Float32Array;
  seeds: Array<{ angle: number; r0: number; y0: number; fallSpeed: number }>;
  origin: THREE.Vector3;
  age: number;
  duration: number;
}

const SOFTENING_SQ = 3.2;
const EARTH_MOON_BINDING_MU = 55;
const MAX_TRAIL_POINTS = 220;
const UP_VEC = new THREE.Vector3(0, 1, 0);

const BH_MINI_DISK_VERT = /* glsl */ `
varying vec3 vLocalPos;
void main() {
  vLocalPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BH_MINI_DISK_FRAG = /* glsl */ `
uniform float uTime;
uniform float uGrowth;

varying vec3 vLocalPos;

void main() {
  float r = length(vLocalPos.xy);
  float angle = atan(vLocalPos.y, vLocalPos.x);

  float normR = clamp((r - 1.38) / 2.95, 0.0, 1.0);
  float omega = 3.2 / pow(max(r, 0.8), 1.25);
  float spiralA = 0.5 + 0.5 * sin(angle * 3.0 - uTime * omega + r * 5.2);
  float spiralB = 0.5 + 0.5 * cos(angle * 7.0 - uTime * omega * 1.4 - r * 9.5);
  float bands = spiralA * 0.62 + spiralB * 0.38;

  float radialMask = smoothstep(0.0, 0.14, normR) * (1.0 - smoothstep(0.62, 1.0, normR));
  float doppler = 0.72 + 0.58 * cos(angle + 0.7);

  vec3 innerHot = vec3(1.55, 1.65, 2.20);
  vec3 midGold = vec3(1.65, 1.05, 0.38);
  vec3 outerCrimson = vec3(0.95, 0.24, 0.05);
  vec3 col = mix(innerHot, midGold, smoothstep(0.05, 0.45, normR));
  col = mix(col, outerCrimson, smoothstep(0.45, 0.95, normR));

  float intensity = radialMask * (0.45 + 0.85 * bands) * doppler * (0.95 + 0.75 * uGrowth);
  gl_FragColor = vec4(col * intensity, clamp(radialMask * (0.65 + 0.35 * bands), 0.0, 0.96));
}
`;

export class BlackHoleCatastrophe {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly engine: Engine;
  private readonly bodies: Map<string, CatastropheBodyHandle>;
  private readonly earthShaderMat: THREE.ShaderMaterial | null;
  private readonly sunGlowSprite: THREE.Sprite | null;
  private readonly onUpdate: (snapshot: CatastropheStateSnapshot) => void;

  private active = false;
  private presetId: BlackHolePresetId = 'intermediate';
  private elapsedSec = 0;
  private timeScale = 1.0;
  private cameraMode: CatastropheCameraMode = 'overview';

  private sunMassLost = 0;
  private sunScaleNow = 1.0;
  private minSunBhDist = Infinity;
  private passedPeriapsis = false;
  private rocheActive = false;
  private loggedRocheBreach = false;
  private loggedPeriapsis = false;
  private loggedDeparture = false;

  private eventSeq = 1;
  private eventLog: CatastropheEventEntry[] = [];
  private uiUpdateAccum = 0;

  private readonly snapshots = new Map<string, BodySnapshot>();
  private readonly simBodies: SimBody[] = [];
  private readonly debrisClouds: DebrisCloud[] = [];

  private rootGroup: THREE.Group | null = null;
  private bhGroup: THREE.Group | null = null;
  private bhDiskMat: THREE.ShaderMaterial | null = null;
  private bhHaloSprite: THREE.Sprite | null = null;
  private bhHaloTex: THREE.CanvasTexture | null = null;

  private sunTrailLine: THREE.Line | null = null;
  private sunTrailBuffer: Float32Array | null = null;
  private sunTrailCount = 0;
  private readonly lastSunTrailPos = new THREE.Vector3();

  private bhTrailLine: THREE.Line | null = null;
  private bhTrailBuffer: Float32Array | null = null;
  private bhTrailCount = 0;
  private readonly lastBhTrailPos = new THREE.Vector3();

  private rochePoints: THREE.Points | null = null;
  private rochePositions: Float32Array | null = null;
  private rocheSeeds: RocheSeed[] = [];
  private rocheTex: THREE.CanvasTexture | null = null;
  private debrisTex: THREE.CanvasTexture | null = null;

  private readonly bhPos = new THREE.Vector3();
  private readonly bhVel = new THREE.Vector3();
  private readonly bhAcc = new THREE.Vector3();
  private readonly sunPos = new THREE.Vector3();
  private readonly sunVel = new THREE.Vector3();
  private readonly sunAcc = new THREE.Vector3();

  private readonly unitScale = new THREE.Vector3(1, 1, 1);
  private readonly tempVecA = new THREE.Vector3();
  private readonly tempVecB = new THREE.Vector3();
  private readonly tempVecC = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();
  private readonly projVec = new THREE.Vector3();
  private readonly viewVec = new THREE.Vector3();

  constructor(opts: {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    engine: Engine;
    bodies: Map<string, CatastropheBodyHandle>;
    earthShaderMat: THREE.ShaderMaterial | null;
    sunGlowSprite: THREE.Sprite | null;
    onUpdate: (snapshot: CatastropheStateSnapshot) => void;
  }) {
    this.scene = opts.scene;
    this.camera = opts.camera;
    this.engine = opts.engine;
    this.bodies = opts.bodies;
    this.earthShaderMat = opts.earthShaderMat;
    this.sunGlowSprite = opts.sunGlowSprite;
    this.onUpdate = opts.onUpdate;
  }

  isActive(): boolean {
    return this.active;
  }

  getTimeScale(): number {
    return this.timeScale;
  }

  setTimeScale(scale: number): void {
    this.timeScale = Math.max(0.1, Math.min(2.0, scale));
    if (this.active) {
      this.emitSnapshot();
    }
  }

  getCameraMode(): CatastropheCameraMode {
    return this.cameraMode;
  }

  setCameraMode(mode: CatastropheCameraMode): void {
    this.cameraMode = mode;
    if (this.active) {
      this.emitSnapshot();
    }
  }

  getBlackHolePosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.bhPos);
  }

  getSunPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.sunPos);
  }

  start(presetId: BlackHolePresetId, tier: QualityTier): void {
    if (this.active) {
      this.reset();
    }

    const spec = BLACK_HOLE_PRESETS[presetId];
    this.active = true;
    this.presetId = presetId;
    this.elapsedSec = 0;
    this.sunMassLost = 0;
    this.sunScaleNow = 1.0;
    this.minSunBhDist = Infinity;
    this.passedPeriapsis = false;
    this.rocheActive = false;
    this.loggedRocheBreach = false;
    this.loggedPeriapsis = false;
    this.loggedDeparture = false;
    this.eventLog = [];
    this.eventSeq = 1;
    this.uiUpdateAccum = 0;

    this.sunPos.set(0, 0, 0);
    this.sunVel.set(0, 0, 0);
    this.bhPos.set(spec.startPos[0], spec.startPos[1], spec.startPos[2]);
    this.bhVel.set(spec.startVel[0], spec.startVel[1], spec.startVel[2]);

    this.scene.updateMatrixWorld(true);

    // 1. Snapshot every body so "时空回溯" restores planets, Moon parenting, Sun & labels cleanly
    this.snapshots.clear();
    this.simBodies.length = 0;

    this.bodies.forEach((handle, id) => {
      this.snapshots.set(id, {
        id,
        parent: handle.group.parent,
        localPos: handle.group.position.clone(),
        scale: handle.group.scale.clone(),
        quat: handle.group.quaternion.clone(),
        visible: handle.group.visible,
        angle: handle.angle,
        orbitLineVisible: handle.orbitLine ? handle.orbitLine.visible : false,
      });

      if (handle.orbitLine) {
        handle.orbitLine.visible = false;
      }
      if (id === 'sun') return;

      const worldPos = new THREE.Vector3();
      handle.group.getWorldPosition(worldPos);

      if (handle.group.parent !== this.scene) {
        this.scene.attach(handle.group);
      }

      const dist = Math.max(4, Math.hypot(worldPos.x, worldPos.z));
      const vMag = Math.sqrt(MU_SUN_BASE / dist);
      const tangX = -worldPos.z / dist;
      const tangZ = worldPos.x / dist;
      const vel = new THREE.Vector3(tangX * vMag, 0, tangZ * vMag);

      if (handle.data.parent) {
        const parentSnap = this.snapshots.get(handle.data.parent);
        const parentHandle = this.bodies.get(handle.data.parent);
        if (parentSnap && parentHandle) {
          const pDist = Math.max(4, parentSnap.localPos.length());
          const pVelMag = Math.sqrt(MU_SUN_BASE / pDist);
          const pTangX = -parentSnap.localPos.z / pDist;
          const pTangZ = parentSnap.localPos.x / pDist;
          const localRel = worldPos.clone().sub(parentHandle.group.position);
          const mDist = Math.max(0.8, Math.hypot(localRel.x, localRel.z));
          const mOrbSpeed = Math.sqrt(EARTH_MOON_BINDING_MU / mDist);
          vel.set(
            pTangX * pVelMag + (-localRel.z / mDist) * mOrbSpeed,
            0,
            pTangZ * pVelMag + (localRel.x / mDist) * mOrbSpeed,
          );
        }
      }

      const trailBuffer = new Float32Array(MAX_TRAIL_POINTS * 3);
      trailBuffer[0] = worldPos.x;
      trailBuffer[1] = worldPos.y;
      trailBuffer[2] = worldPos.z;
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute('position', new THREE.BufferAttribute(trailBuffer, 3));
      trailGeo.setDrawRange(0, 1);

      const trailMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(handle.data.color),
        transparent: true,
        opacity: 0.62,
      });
      const trailLine = new THREE.Line(trailGeo, trailMat);
      trailLine.frustumCulled = false;

      const massSolar = PLANET_MASS_SOLAR[id] ?? 1e-6;
      const sim: SimBody = {
        handle,
        massMu: massSolar * MU_SUN_BASE,
        pos: worldPos.clone(),
        vel,
        acc: new THREE.Vector3(),
        initialDistance: dist,
        trailLine,
        trailBuffer,
        trailCount: 1,
        lastTrailPos: worldPos.clone(),
        shredded: false,
        frozenFactor: 0,
        loggedHabitableEscape: false,
        loggedFrozen: false,
        loggedTidalStretch: false,
      };
      this.simBodies.push(sim);
    });

    this.computeAllAccelerations();

    // 2. Build Root Group for BH Core, Sun/BH Mutual Trails, Roche Siphon, & Planet Trails
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'black-hole-catastrophe-root';

    for (const sim of this.simBodies) {
      this.rootGroup.add(sim.trailLine);
    }

    // Golden Sun trajectory trail showing Sun pulled into binary dance
    this.sunTrailBuffer = new Float32Array(MAX_TRAIL_POINTS * 3);
    this.sunTrailBuffer[0] = this.sunPos.x;
    this.sunTrailBuffer[1] = this.sunPos.y;
    this.sunTrailBuffer[2] = this.sunPos.z;
    this.sunTrailCount = 1;
    this.lastSunTrailPos.copy(this.sunPos);
    const sunTrailGeo = new THREE.BufferGeometry();
    sunTrailGeo.setAttribute('position', new THREE.BufferAttribute(this.sunTrailBuffer, 3));
    sunTrailGeo.setDrawRange(0, 1);
    this.sunTrailLine = new THREE.Line(
      sunTrailGeo,
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 }),
    );
    this.sunTrailLine.frustumCulled = false;
    this.rootGroup.add(this.sunTrailLine);

    // Violet Black Hole incoming hyperbolic trail
    this.bhTrailBuffer = new Float32Array(MAX_TRAIL_POINTS * 3);
    this.bhTrailBuffer[0] = this.bhPos.x;
    this.bhTrailBuffer[1] = this.bhPos.y;
    this.bhTrailBuffer[2] = this.bhPos.z;
    this.bhTrailCount = 1;
    this.lastBhTrailPos.copy(this.bhPos);
    const bhTrailGeo = new THREE.BufferGeometry();
    bhTrailGeo.setAttribute('position', new THREE.BufferAttribute(this.bhTrailBuffer, 3));
    bhTrailGeo.setDrawRange(0, 1);
    this.bhTrailLine = new THREE.Line(
      bhTrailGeo,
      new THREE.LineBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.88 }),
    );
    this.bhTrailLine.frustumCulled = false;
    this.rootGroup.add(this.bhTrailLine);

    this.bhGroup = new THREE.Group();
    this.bhGroup.position.copy(this.bhPos);

    const horizonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(spec.coreRadius * 0.92, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0x000000 }),
    );
    this.bhGroup.add(horizonMesh);

    this.bhDiskMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uGrowth: { value: 0 },
      },
      vertexShader: BH_MINI_DISK_VERT,
      fragmentShader: BH_MINI_DISK_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const diskGeo = new THREE.RingGeometry(1.38, 4.3, 72, 1);
    const diskMesh = new THREE.Mesh(diskGeo, this.bhDiskMat);
    diskMesh.scale.setScalar(spec.coreRadius * 0.82);
    diskMesh.rotation.x = Math.PI * 0.36;
    diskMesh.rotation.y = 0.25;
    this.bhGroup.add(diskMesh);

    this.bhHaloTex = createGlowTexture(
      'rgba(255, 240, 200, 0.95)',
      'rgba(255, 132, 42, 0.55)',
      'rgba(124, 58, 237, 0.0)',
    );
    this.bhHaloSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.bhHaloTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    this.bhHaloSprite.scale.setScalar(spec.coreRadius * 5.2);
    this.bhGroup.add(this.bhHaloSprite);
    this.rootGroup.add(this.bhGroup);

    // 3. Roche Lobe Solar Plasma Siphon (stays hidden until Eggleton Roche limit is breached)
    const particleCount = tier === 'eco' ? 480 : 720;
    this.rochePositions = new Float32Array(particleCount * 3);
    const rocheColors = new Float32Array(particleCount * 3);
    this.rocheSeeds = [];

    const cSun = new THREE.Color(0xfff1a8);
    const cOrange = new THREE.Color(0xff6b1a);
    const cIsco = new THREE.Color(0x7dd3fc);
    const cTmp = new THREE.Color();

    let seed = 739201;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < particleCount; i++) {
      this.rocheSeeds.push({
        phase: rand(),
        speed: 0.34 + rand() * 0.18,
        spread: 0.22 + rand() * 0.95,
        spinOffset: rand() * Math.PI * 2,
      });

      if (rand() > 0.78) {
        cTmp.copy(cOrange).lerp(cIsco, rand());
      } else {
        cTmp.copy(cSun).lerp(cOrange, rand() * 0.75);
      }
      rocheColors[i * 3] = cTmp.r;
      rocheColors[i * 3 + 1] = cTmp.g;
      rocheColors[i * 3 + 2] = cTmp.b;
    }

    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(this.rochePositions, 3));
    rGeo.setAttribute('color', new THREE.BufferAttribute(rocheColors, 3));
    this.rocheTex = createStarSpriteTexture();
    const rMat = new THREE.PointsMaterial({
      size: 0.78,
      map: this.rocheTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      depthWrite: false,
    });
    this.rochePoints = new THREE.Points(rGeo, rMat);
    this.rochePoints.visible = false;
    this.rochePoints.frustumCulled = false;
    this.rootGroup.add(this.rochePoints);

    this.debrisTex = createStarSpriteTexture();
    this.scene.add(this.rootGroup);

    this.pushEvent('warn', `☄️ 监测到系外流浪黑洞 ${spec.label} (${spec.massLabel}) 正高速闯入太阳系！`);
    this.pushEvent('info', '🛰️ 已启用 11 天体真实质量比互绕引力（含太阳-黑洞质心互绕与行星间摄动）');
    this.emitSnapshot();
  }

  private pushEvent(severity: CatastropheEventEntry['severity'], message: string): void {
    this.eventLog.unshift({
      id: this.eventSeq++,
      timeSec: this.elapsedSec,
      severity,
      message,
    });
    if (this.eventLog.length > 8) {
      this.eventLog.length = 8;
    }
    this.emitSnapshot();
  }

  private computeAllAccelerations(): void {
    const spec = BLACK_HOLE_PRESETS[this.presetId];
    const sunMassSolar = Math.max(0.45, 1 - this.sunMassLost);
    const bhMassSolar = spec.massSolar + this.sunMassLost;
    const sunMu = sunMassSolar * MU_SUN_BASE;
    const bhMu = bhMassSolar * MU_SUN_BASE;

    const sunNode = this.bodies.get('sun');
    const sunR = (sunNode?.data.radius ?? 9.6) * this.sunScaleNow;
    const softSunBhSq = Math.pow(sunR + spec.coreRadius, 2);

    // 1. Mutual 2-body gravity between Sun and Intruder Black Hole (Newton's 3rd Law)
    this.tempVecC.subVectors(this.bhPos, this.sunPos);
    const distSqSB = this.tempVecC.lengthSq() + softSunBhSq;
    const invDist3SB = 1 / (distSqSB * Math.sqrt(distSqSB));
    this.sunAcc.copy(this.tempVecC).multiplyScalar(bhMu * invDist3SB);
    this.bhAcc.copy(this.tempVecC).multiplyScalar(-sunMu * invDist3SB);

    let earthSim: SimBody | null = null;
    for (const sim of this.simBodies) {
      if (sim.handle.data.id === 'earth' && !sim.shredded) {
        earthSim = sim;
        break;
      }
    }

    // 2. Every planet/moon feels Sun + BH + pairwise planet-planet + local Earth-Moon binding
    const count = this.simBodies.length;
    for (let i = 0; i < count; i++) {
      const a = this.simBodies[i];
      if (a.shredded) continue;

      // Sun pull
      this.tempVecC.subVectors(a.pos, this.sunPos);
      const rSunSq = this.tempVecC.lengthSq() + SOFTENING_SQ;
      const invSun3 = 1 / (rSunSq * Math.sqrt(rSunSq));
      a.acc.copy(this.tempVecC).multiplyScalar(-sunMu * invSun3);

      // Black hole pull
      this.tempVecC.subVectors(a.pos, this.bhPos);
      const rBhSq = this.tempVecC.lengthSq() + SOFTENING_SQ;
      const invBh3 = 1 / (rBhSq * Math.sqrt(rBhSq));
      a.acc.addScaledVector(this.tempVecC, -bhMu * invBh3);

      // Pairwise planetary perturbation (symmetric gravitational force)
      for (let j = i + 1; j < count; j++) {
        const b = this.simBodies[j];
        if (b.shredded) continue;
        this.tempVecC.subVectors(b.pos, a.pos);
        const rPairSq = this.tempVecC.lengthSq() + 4.5;
        const invPair3 = 1 / (rPairSq * Math.sqrt(rPairSq));
        a.acc.addScaledVector(this.tempVecC, b.massMu * invPair3);
        // Subtle 3rd-law reaction on Moon already negligible, apply full b/a symmetry before accumulating j
      }
      for (let j = 0; j < i; j++) {
        const b = this.simBodies[j];
        if (b.shredded) continue;
        this.tempVecC.subVectors(b.pos, a.pos);
        const rPairSq = this.tempVecC.lengthSq() + 4.5;
        const invPair3 = 1 / (rPairSq * Math.sqrt(rPairSq));
        a.acc.addScaledVector(this.tempVecC, b.massMu * invPair3);
      }

      // Local Earth-Moon binding so Moon orbits Earth cleanly until BH tidal force strips it away
      if (a.handle.data.id === 'moon' && earthSim) {
        this.tempVecC.subVectors(a.pos, earthSim.pos);
        const rEmSq = this.tempVecC.lengthSq() + 0.65;
        const invEm3 = 1 / (rEmSq * Math.sqrt(rEmSq));
        a.acc.addScaledVector(this.tempVecC, -EARTH_MOON_BINDING_MU * invEm3);
      }
    }
  }

  private spawnTidalDebris(origin: THREE.Vector3, colorHex: string): void {
    if (!this.rootGroup || !this.debrisTex) return;

    const count = 110;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const seeds: DebrisCloud['seeds'] = [];
    const baseCol = new THREE.Color(colorHex);
    const hotCol = new THREE.Color(0xffb454);
    const c = new THREE.Color();

    for (let i = 0; i < count; i++) {
      positions[i * 3] = origin.x;
      positions[i * 3 + 1] = origin.y;
      positions[i * 3 + 2] = origin.z;

      const mixT = Math.random();
      c.copy(baseCol).lerp(hotCol, mixT * 0.55);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;

      seeds.push({
        angle: Math.random() * Math.PI * 2,
        r0: 0.4 + Math.random() * 1.9,
        y0: (Math.random() - 0.5) * 1.4,
        fallSpeed: 0.35 + Math.random() * 0.35,
      });
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.65,
      map: this.debrisTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    this.rootGroup.add(points);

    this.debrisClouds.push({
      points,
      positions,
      seeds,
      origin: origin.clone(),
      age: 0,
      duration: 3.2,
    });
  }

  private appendTrailPoint(
    line: THREE.Line | null,
    buffer: Float32Array | null,
    count: number,
    lastPos: THREE.Vector3,
    pos: THREE.Vector3,
    minDistSq: number,
  ): number {
    if (!line || !buffer) return count;
    if (count < MAX_TRAIL_POINTS && pos.distanceToSquared(lastPos) > minDistSq) {
      const idx = count * 3;
      buffer[idx] = pos.x;
      buffer[idx + 1] = pos.y;
      buffer[idx + 2] = pos.z;
      lastPos.copy(pos);
      (line.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      line.geometry.setDrawRange(0, count + 1);
      return count + 1;
    }
    if (count > 1) {
      const idx = (count - 1) * 3;
      buffer[idx] = pos.x;
      buffer[idx + 1] = pos.y;
      buffer[idx + 2] = pos.z;
      (line.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
    return count;
  }

  private getPhaseLabel(sunBhDist: number): string {
    if (this.rocheActive) return '突破洛希极限 · 太阳虹吸';
    if (!this.passedPeriapsis) return sunBhDist > 110 ? '系外高速掠入' : '近心点引力撕扯';
    return sunBhDist > 120 ? '系外飞离 · 残骸扩散' : '近心点潮汐风暴';
  }

  update(dt: number, elapsed: number, speedMultiplier: number): void {
    if (!this.active) return;

    const simDt = Math.min(dt, 0.04) * Math.max(0.05, speedMultiplier) * this.timeScale;
    this.elapsedSec += simDt;

    const spec = BLACK_HOLE_PRESETS[this.presetId];
    const sunNode = this.bodies.get('sun');
    const baseSunRadius = sunNode?.data.radius ?? 9.6;

    // 1. 8-Substep 11-Body Velocity Verlet (Sun + BH + 9 planets/Moon)
    const subSteps = 8;
    const subDt = simDt / subSteps;

    for (let step = 0; step < subSteps; step++) {
      // Drift positions & cache old accelerations
      this.sunPos.addScaledVector(this.sunVel, subDt).addScaledVector(this.sunAcc, 0.5 * subDt * subDt);
      this.bhPos.addScaledVector(this.bhVel, subDt).addScaledVector(this.bhAcc, 0.5 * subDt * subDt);

      const prevSunAccX = this.sunAcc.x;
      const prevSunAccY = this.sunAcc.y;
      const prevSunAccZ = this.sunAcc.z;
      const prevBhAccX = this.bhAcc.x;
      const prevBhAccY = this.bhAcc.y;
      const prevBhAccZ = this.bhAcc.z;

      for (const sim of this.simBodies) {
        if (sim.shredded) continue;
        sim.pos.addScaledVector(sim.vel, subDt).addScaledVector(sim.acc, 0.5 * subDt * subDt);
        this.tempVecA.copy(sim.acc);
        // Temporarily stash previous acceleration in group.userData? No, store directly in lastTrailPos swap? Use vec3 property? Simpler: kick first half before overwriting!
        sim.vel.addScaledVector(sim.acc, 0.5 * subDt);
      }

      // Compute new accelerations at drifted positions
      this.computeAllAccelerations();

      // Finish velocity kick
      this.sunVel.x += 0.5 * (prevSunAccX + this.sunAcc.x) * subDt;
      this.sunVel.y += 0.5 * (prevSunAccY + this.sunAcc.y) * subDt;
      this.sunVel.z += 0.5 * (prevSunAccZ + this.sunAcc.z) * subDt;

      this.bhVel.x += 0.5 * (prevBhAccX + this.bhAcc.x) * subDt;
      this.bhVel.y += 0.5 * (prevBhAccY + this.bhAcc.y) * subDt;
      this.bhVel.z += 0.5 * (prevBhAccZ + this.bhAcc.z) * subDt;

      for (const sim of this.simBodies) {
        if (sim.shredded) continue;
        sim.vel.addScaledVector(sim.acc, 0.5 * subDt);
      }
    }

    // 2. Eggleton Roche Lobe Check between live Sun & live Black Hole
    const sunBhDist = this.sunPos.distanceTo(this.bhPos);
    if (sunBhDist < this.minSunBhDist) {
      this.minSunBhDist = sunBhDist;
    } else if (!this.passedPeriapsis && sunBhDist > this.minSunBhDist + 2.5 && this.minSunBhDist < 120) {
      this.passedPeriapsis = true;
      if (!this.loggedPeriapsis) {
        this.loggedPeriapsis = true;
        this.pushEvent(
          'warn',
          `☄️ 黑洞抵达最近心距 (${this.minSunBhDist.toFixed(1)} 单位)，太阳被拽离原始质心！`,
        );
      }
    }
    if (this.passedPeriapsis && !this.loggedDeparture && sunBhDist > 140) {
      this.loggedDeparture = true;
      this.pushEvent('info', '🌌 黑洞沿双曲线掠出内太阳系，行星系已陷入永久引力混沌');
    }

    const sunMassSolar = Math.max(0.45, 1 - this.sunMassLost);
    const bhMassSolar = spec.massSolar + this.sunMassLost;
    const q = Math.max(1e-4, sunMassSolar / Math.max(0.1, bhMassSolar));
    const q13 = Math.cbrt(q);
    const q23 = q13 * q13;
    const eggletonFactor = (0.49 * q23) / (0.6 * q23 + Math.log(1 + q13));
    const rocheRadius = sunBhDist * eggletonFactor;
    const sunRadiusNow = baseSunRadius * this.sunScaleNow;

    const rocheOverflow = Math.max(
      0,
      Math.min(1, (sunRadiusNow * 1.35 - rocheRadius) / Math.max(1, sunRadiusNow * 0.65)),
    );
    this.rocheActive = rocheOverflow > 0.01;

    if (this.rocheActive) {
      if (!this.loggedRocheBreach) {
        this.loggedRocheBreach = true;
        this.pushEvent('danger', '🔥 太阳突破 Eggleton 洛希极限！表层等离子体正被黑洞虹吸剥离！');
      }
      this.sunMassLost = Math.min(0.42, this.sunMassLost + simDt * rocheOverflow * 0.042);
      this.sunScaleNow = Math.cbrt(Math.max(0.5, 1 - this.sunMassLost));
    }

    // Apply live Sun position, scale, and moving Sun/BH trails
    if (sunNode) {
      sunNode.group.position.copy(this.sunPos);
      sunNode.group.scale.setScalar(this.sunScaleNow);
      if (this.sunGlowSprite) {
        const baseGlow = baseSunRadius * 4.4;
        this.sunGlowSprite.scale.setScalar(baseGlow * (0.72 + 0.28 * this.sunScaleNow));
      }
    }
    this.sunTrailCount = this.appendTrailPoint(
      this.sunTrailLine,
      this.sunTrailBuffer,
      this.sunTrailCount,
      this.lastSunTrailPos,
      this.sunPos,
      0.8,
    );
    this.bhTrailCount = this.appendTrailPoint(
      this.bhTrailLine,
      this.bhTrailBuffer,
      this.bhTrailCount,
      this.lastBhTrailPos,
      this.bhPos,
      2.4,
    );

    const diskGrowth = this.sunMassLost * 1.85;
    if (this.bhGroup) {
      this.bhGroup.position.copy(this.bhPos);
      if (this.bhDiskMat) {
        this.bhDiskMat.uniforms.uTime.value = elapsed;
        this.bhDiskMat.uniforms.uGrowth.value = diskGrowth;
        const diskMesh = this.bhGroup.children[1];
        if (diskMesh) {
          diskMesh.scale.setScalar(spec.coreRadius * 0.82 * (1 + diskGrowth * 0.68));
        }
      }
      if (this.bhHaloSprite) {
        this.bhHaloSprite.scale.setScalar(spec.coreRadius * (5.2 + diskGrowth * 2.5));
      }
    }

    // 3. Roche Lobe Solar Plasma Siphon GPU Particles (connecting moving Sun & moving BH)
    if (this.rochePoints && this.rochePositions) {
      this.rochePoints.visible = this.rocheActive;
      const rMat = this.rochePoints.material as THREE.PointsMaterial;
      if (this.rocheActive) {
        rMat.opacity = Math.min(0.95, 0.28 + rocheOverflow * 0.72);
        const pAttr = this.rochePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        const dirSunToBh = this.tempVecA.subVectors(this.bhPos, this.sunPos).normalize();
        const perp = this.tempVecB.crossVectors(UP_VEC, dirSunToBh).normalize();

        const p0X = this.sunPos.x + dirSunToBh.x * sunRadiusNow * 0.94;
        const p0Y = this.sunPos.y + dirSunToBh.y * sunRadiusNow * 0.94;
        const p0Z = this.sunPos.z + dirSunToBh.z * sunRadiusNow * 0.94;

        const midDist = sunBhDist * 0.54;
        const p1X = this.sunPos.x + dirSunToBh.x * midDist + perp.x * (4.5 + sunBhDist * 0.05);
        const p1Y = this.sunPos.y + dirSunToBh.y * midDist + 1.5;
        const p1Z = this.sunPos.z + dirSunToBh.z * midDist + perp.z * (4.5 + sunBhDist * 0.05);

        const arr = this.rochePositions;
        for (let i = 0; i < this.rocheSeeds.length; i++) {
          const s = this.rocheSeeds[i];
          s.phase = (s.phase + simDt * s.speed) % 1.0;
          const u = s.phase;
          const inv = 1 - u;

          let px = inv * inv * p0X + 2 * inv * u * p1X + u * u * this.bhPos.x;
          let py = inv * inv * p0Y + 2 * inv * u * p1Y + u * u * this.bhPos.y;
          let pz = inv * inv * p0Z + 2 * inv * u * p1Z + u * u * this.bhPos.z;

          const envelope = Math.sin(u * Math.PI) * 0.85 + 0.15;
          const swirl = s.spinOffset + u * 8.5 + elapsed * 2.2;
          const radial = s.spread * envelope * (1 - u * 0.55);

          px += Math.cos(swirl) * radial;
          py += Math.sin(swirl) * radial * 0.52;
          pz += Math.sin(swirl + 1.2) * radial;

          arr[i * 3] = px;
          arr[i * 3 + 1] = py;
          arr[i * 3 + 2] = pz;
        }
        pAttr.needsUpdate = true;
      }
    }

    // 4. Update Planetary Transforms, Trails, Tidal Spaghettification, & Moving-Sun Escape Freezing
    const sunMuNow = sunMassSolar * MU_SUN_BASE;
    for (const sim of this.simBodies) {
      if (sim.shredded) continue;

      sim.handle.group.position.copy(sim.pos);
      sim.trailCount = this.appendTrailPoint(
        sim.trailLine,
        sim.trailBuffer,
        sim.trailCount,
        sim.lastTrailPos,
        sim.pos,
        1.5,
      );

      this.tempVecA.subVectors(this.bhPos, sim.pos);
      const distToBh = this.tempVecA.length();
      const tidalStart = spec.coreRadius * 4.6;
      const shredDist = spec.coreRadius * 1.85;

      if (distToBh < shredDist) {
        sim.shredded = true;
        sim.handle.group.visible = false;
        sim.handle.labelEl.style.opacity = '0';
        this.spawnTidalDebris(sim.pos, sim.handle.data.color);
        this.pushEvent('danger', `💥 ${sim.handle.data.nameCn} 跨越潮汐瓦解阈值，已被黑洞撕碎吞噬！`);
        continue;
      }

      if (distToBh < tidalStart) {
        const tidalT = 1 - (distToBh - shredDist) / Math.max(0.1, tidalStart - shredDist);
        const stretch = 1 + Math.pow(tidalT, 1.5) * 3.2;
        const squash = 1 / Math.sqrt(stretch);

        this.tempVecB.copy(this.tempVecA).normalize();
        this.tempQuat.setFromUnitVectors(UP_VEC, this.tempVecB);
        sim.handle.group.quaternion.slerp(this.tempQuat, 0.35);
        sim.handle.group.scale.set(squash, stretch, squash);

        if (!sim.loggedTidalStretch && tidalT > 0.25) {
          sim.loggedTidalStretch = true;
          this.pushEvent('warn', `🌀 ${sim.handle.data.nameCn} 跌入黑洞极端潮汐区，正在被拉长面条化！`);
        }
      } else {
        sim.handle.group.scale.lerp(this.unitScale, 0.15);
      }

      // Evaluate orbit energy & habitable distance relative to the live moving Sun!
      this.tempVecA.subVectors(sim.pos, this.sunPos);
      this.tempVecB.subVectors(sim.vel, this.sunVel);
      const relSunDist = Math.max(1, this.tempVecA.length());
      const relRadialSpeed = this.tempVecA.dot(this.tempVecB) / relSunDist;
      const specEnergySun = 0.5 * this.tempVecB.lengthSq() - sunMuNow / relSunDist;

      if (sim.handle.data.id === 'earth' && !sim.loggedHabitableEscape && (relSunDist > 48 || relSunDist < 24)) {
        sim.loggedHabitableEscape = true;
        this.pushEvent('warn', '⚠ 地球已被引力弹弓效应弹出太阳宜居带！');
      }

      const escapeThresh = Math.max(sim.initialDistance * 1.45, 65);
      if (relSunDist > escapeThresh && (specEnergySun > 0 || relRadialSpeed > 2.0)) {
        sim.frozenFactor = Math.min(1, sim.frozenFactor + simDt * 0.45);
        if (sim.handle.data.id === 'earth' && this.earthShaderMat) {
          this.earthShaderMat.uniforms.uFreezeFactor.value = sim.frozenFactor;
        } else if (sim.handle.mesh.material instanceof THREE.MeshStandardMaterial) {
          sim.handle.mesh.material.color.setRGB(
            1 - sim.frozenFactor * 0.62,
            1 - sim.frozenFactor * 0.44,
            1 - sim.frozenFactor * 0.12,
          );
        }

        if (!sim.loggedFrozen && sim.frozenFactor > 0.35) {
          sim.loggedFrozen = true;
          this.pushEvent('info', `❄ ${sim.handle.data.nameCn} 脱离太阳引力束缚逃入深空，地表迅速冻结！`);
        }
      }
    }

    // 5. Update active Tidal Debris Spirals
    for (let cIdx = this.debrisClouds.length - 1; cIdx >= 0; cIdx--) {
      const dc = this.debrisClouds[cIdx];
      dc.age += simDt;
      const progress = Math.min(1, dc.age / dc.duration);
      const pAttr = dc.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const mat = dc.points.material as THREE.PointsMaterial;
      mat.opacity = (1 - progress) * 0.95;

      for (let i = 0; i < dc.seeds.length; i++) {
        const s = dc.seeds[i];
        const pull = Math.min(1, progress * s.fallSpeed * 2.2);
        const spiralPhi = s.angle + pull * 10.5;
        const rLocal = s.r0 * (1 - pull * 0.9);
        const cx = THREE.MathUtils.lerp(dc.origin.x, this.bhPos.x, pull);
        const cy = THREE.MathUtils.lerp(dc.origin.y, this.bhPos.y, pull);
        const cz = THREE.MathUtils.lerp(dc.origin.z, this.bhPos.z, pull);

        dc.positions[i * 3] = cx + Math.cos(spiralPhi) * rLocal;
        dc.positions[i * 3 + 1] = cy + s.y0 * (1 - pull);
        dc.positions[i * 3 + 2] = cz + Math.sin(spiralPhi) * rLocal;
      }
      pAttr.needsUpdate = true;

      if (dc.age >= dc.duration) {
        this.rootGroup?.remove(dc.points);
        dc.points.geometry.dispose();
        mat.dispose();
        this.debrisClouds.splice(cIdx, 1);
      }
    }

    // 6. Sync Depth-Aware Screen-Space Gravitational Lensing Pass Uniforms
    this.projVec.copy(this.bhPos).project(this.camera);
    this.viewVec.copy(this.bhPos).applyMatrix4(this.camera.matrixWorldInverse);
    const bhDepth = -this.viewVec.z;

    if (this.projVec.z < 1 && this.projVec.z > -1 && bhDepth > this.camera.near) {
      const camDist = Math.max(4, this.camera.position.distanceTo(this.bhPos));
      const fovRad = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
      const projRadius = (0.5 * spec.coreRadius * (2.25 + diskGrowth * 0.45)) / (camDist * Math.tan(fovRad));
      this.engine.setScreenLensing({
        active: true,
        x: this.projVec.x * 0.5 + 0.5,
        y: this.projVec.y * 0.5 + 0.5,
        radius: Math.max(0.01, Math.min(0.16, projRadius)),
        strength: spec.lensingStrength * (1 + diskGrowth * 0.35),
        bhDepth,
        bhCoreWorldRadius: spec.coreRadius,
        camNear: this.camera.near,
        camFar: this.camera.far,
      });
    } else {
      this.engine.setScreenLensing(null);
    }

    this.uiUpdateAccum += dt;
    if (this.uiUpdateAccum >= 0.12) {
      this.uiUpdateAccum = 0;
      this.emitSnapshot();
    }
  }

  private emitSnapshot(): void {
    let shreddedCount = 0;
    let frozenCount = 0;
    for (const sim of this.simBodies) {
      if (sim.shredded) shreddedCount += 1;
      if (sim.frozenFactor > 0.25) frozenCount += 1;
    }

    const sunBhDist = this.active ? this.sunPos.distanceTo(this.bhPos) : 0;

    this.onUpdate({
      active: this.active,
      presetId: this.presetId,
      elapsedSec: this.elapsedSec,
      sunRadiusPercent: Math.round(this.sunScaleNow * 100),
      sunBhDistance: sunBhDist,
      phaseLabel: this.active ? this.getPhaseLabel(sunBhDist) : '待机',
      timeScale: this.timeScale,
      cameraMode: this.cameraMode,
      rocheActive: this.rocheActive,
      shreddedCount,
      frozenCount,
      events: [...this.eventLog],
    });
  }

  reset(): void {
    this.engine.setScreenLensing(null);

    if (this.rootGroup) {
      this.scene.remove(this.rootGroup);
      disposeObject3D(this.rootGroup);
      this.rootGroup = null;
    }

    this.bhHaloTex?.dispose();
    this.bhHaloTex = null;
    this.rocheTex?.dispose();
    this.rocheTex = null;
    this.debrisTex?.dispose();
    this.debrisTex = null;

    this.bhGroup = null;
    this.bhDiskMat = null;
    this.bhHaloSprite = null;
    this.sunTrailLine = null;
    this.sunTrailBuffer = null;
    this.sunTrailCount = 0;
    this.bhTrailLine = null;
    this.bhTrailBuffer = null;
    this.bhTrailCount = 0;
    this.rochePoints = null;
    this.rochePositions = null;
    this.rocheSeeds = [];
    this.debrisClouds.length = 0;

    this.snapshots.forEach((snap, id) => {
      const handle = this.bodies.get(id);
      if (!handle) return;

      if (snap.parent && handle.group.parent !== snap.parent) {
        snap.parent.add(handle.group);
      }
      handle.group.position.copy(snap.localPos);
      handle.group.scale.copy(snap.scale);
      handle.group.quaternion.copy(snap.quat);
      handle.group.visible = snap.visible;
      handle.angle = snap.angle;
      handle.labelEl.style.opacity = '1';

      if (handle.orbitLine) {
        handle.orbitLine.visible = snap.orbitLineVisible;
      }
      if (handle.mesh.material instanceof THREE.MeshStandardMaterial) {
        handle.mesh.material.color.setHex(0xffffff);
      }
    });

    const sunNode = this.bodies.get('sun');
    if (sunNode && this.sunGlowSprite) {
      this.sunGlowSprite.scale.setScalar(sunNode.data.radius * 4.4);
    }
    if (this.earthShaderMat) {
      this.earthShaderMat.uniforms.uFreezeFactor.value = 0.0;
    }

    this.snapshots.clear();
    this.simBodies.length = 0;

    const wasActive = this.active;
    this.active = false;
    this.elapsedSec = 0;
    this.sunMassLost = 0;
    this.sunScaleNow = 1.0;
    this.rocheActive = false;
    this.sunPos.set(0, 0, 0);
    this.bhPos.set(0, 0, 0);
    this.eventLog = [];

    if (wasActive) {
      this.emitSnapshot();
    }
  }

  dispose(): void {
    this.reset();
  }
}
