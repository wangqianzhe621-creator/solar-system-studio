import * as THREE from 'three';
import type { Engine } from '../core/Engine';
import { disposeObject3D } from '../core/dispose';
import { createGlowTexture, createStarSpriteTexture } from '../core/ProceduralTextures';
import type { QualityTier } from '../core/QualityManager';
import type { CelestialBodyData } from '../data/celestialData';

export type BlackHolePresetId = 'stellar' | 'intermediate' | 'supermassive';

export interface BlackHolePresetSpec {
  id: BlackHolePresetId;
  label: string;
  massLabel: string;
  bhMu: number;
  coreRadius: number;
  diskOuterRadius: number;
  orbitRadius: number;
  orbitSpeed: number;
  lensingRadius: number;
  lensingStrength: number;
}

export const BLACK_HOLE_PRESETS: Record<BlackHolePresetId, BlackHolePresetSpec> = {
  stellar: {
    id: 'stellar',
    label: '恒星级黑洞',
    massLabel: '~18 M☉',
    bhMu: 2900,
    coreRadius: 1.6,
    diskOuterRadius: 6.2,
    orbitRadius: 20.5,
    orbitSpeed: 0.24,
    lensingRadius: 0.036,
    lensingStrength: 0.8,
  },
  intermediate: {
    id: 'intermediate',
    label: '中等质量黑洞',
    massLabel: '~120 M☉',
    bhMu: 7800,
    coreRadius: 2.35,
    diskOuterRadius: 8.8,
    orbitRadius: 22.0,
    orbitSpeed: 0.3,
    lensingRadius: 0.052,
    lensingStrength: 1.08,
  },
  supermassive: {
    id: 'supermassive',
    label: '超大质量黑洞',
    massLabel: '~650 M☉',
    bhMu: 19500,
    coreRadius: 3.3,
    diskOuterRadius: 11.8,
    orbitRadius: 24.5,
    orbitSpeed: 0.36,
    lensingRadius: 0.072,
    lensingStrength: 1.38,
  },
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
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  acc: THREE.Vector3;
  initialDistance: number;
  trailLine: THREE.Line;
  trailBuffer: Float32Array;
  trailCount: number;
  trailSampleAccum: number;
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

const MU_SUN_BASE = 6800;
const SOFTENING_SQ = 2.56;
const MAX_TRAIL_POINTS = 160;
const UP_VEC = new THREE.Vector3(0, 1, 0);

const BH_MINI_DISK_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vLocalPos;
void main() {
  vUv = uv;
  vLocalPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BH_MINI_DISK_FRAG = /* glsl */ `
uniform float uTime;
uniform float uGrowth;

varying vec2 vUv;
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

  // Subtle Doppler asymmetry across the tilted disk
  float doppler = 0.72 + 0.58 * cos(angle + 0.7);

  vec3 innerHot = vec3(1.55, 1.65, 2.20);
  vec3 midGold = vec3(1.65, 1.05, 0.38);
  vec3 outerCrimson = vec3(0.95, 0.24, 0.05);
  vec3 col = mix(innerHot, midGold, smoothstep(0.05, 0.45, normR));
  col = mix(col, outerCrimson, smoothstep(0.45, 0.95, normR));

  float intensity = radialMask * (0.45 + 0.85 * bands) * doppler * (0.95 + 0.65 * uGrowth);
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
  private bhAngle = 0.45;
  private sunAcclimationLoss = 0;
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

  private rochePoints: THREE.Points | null = null;
  private rochePositions: Float32Array | null = null;
  private rocheSeeds: RocheSeed[] = [];
  private rocheTex: THREE.CanvasTexture | null = null;
  private debrisTex: THREE.CanvasTexture | null = null;

  private readonly bhPos = new THREE.Vector3();
  private readonly sunPos = new THREE.Vector3(0, 0, 0);
  private readonly unitScale = new THREE.Vector3(1, 1, 1);
  private readonly tempVecA = new THREE.Vector3();
  private readonly tempVecB = new THREE.Vector3();
  private readonly tempVecC = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();
  private readonly projVec = new THREE.Vector3();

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

  getBlackHolePosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.bhPos);
  }

  start(presetId: BlackHolePresetId, tier: QualityTier): void {
    if (this.active) {
      this.reset();
    }

    this.active = true;
    this.presetId = presetId;
    this.elapsedSec = 0;
    this.bhAngle = 0.42;
    this.sunAcclimationLoss = 0;
    this.eventLog = [];
    this.eventSeq = 1;
    this.uiUpdateAccum = 0;

    const spec = BLACK_HOLE_PRESETS[presetId];
    this.bhPos.set(
      Math.cos(this.bhAngle) * spec.orbitRadius,
      1.6,
      Math.sin(this.bhAngle) * spec.orbitRadius,
    );

    this.scene.updateMatrixWorld(true);

    // 1. Snapshot all bodies so "时空回溯" restores every planet, moon, Sun, and label identically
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

      // Re-parent moon cleanly to root scene during N-body chaos so it can orbit/escape independently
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
          const mOrbSpeed = 3.2;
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

      const sim: SimBody = {
        handle,
        pos: worldPos.clone(),
        vel,
        acc: new THREE.Vector3(),
        initialDistance: dist,
        trailLine,
        trailBuffer,
        trailCount: 1,
        trailSampleAccum: 0,
        lastTrailPos: worldPos.clone(),
        shredded: false,
        frozenFactor: 0,
        loggedHabitableEscape: false,
        loggedFrozen: false,
        loggedTidalStretch: false,
      };
      this.computeGravityAccel(sim.pos, sim.acc);
      this.simBodies.push(sim);
    });

    // 2. Build Root Group for BH Core + Accretion Disk + Roche Siphon + Trails
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'black-hole-catastrophe-root';

    for (const sim of this.simBodies) {
      this.rootGroup.add(sim.trailLine);
    }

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

    // 3. Roche Lobe Solar Plasma Siphon Stream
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
      const phase = rand();
      this.rocheSeeds.push({
        phase,
        speed: 0.28 + rand() * 0.16,
        spread: 0.2 + rand() * 0.9,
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
      size: 0.72,
      map: this.rocheTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      depthWrite: false,
    });
    this.rochePoints = new THREE.Points(rGeo, rMat);
    this.rochePoints.frustumCulled = false;
    this.rootGroup.add(this.rochePoints);

    this.debrisTex = createStarSpriteTexture();
    this.scene.add(this.rootGroup);

    this.pushEvent('danger', `🕳️ ${spec.label} (${spec.massLabel}) 降临太阳系内圈！`);
    this.pushEvent('warn', '⚡ 太阳洛希瓣物质正被剧烈抽离，行星切入实时 N 体混乱轨道');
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

  private computeGravityAccel(pos: THREE.Vector3, outAcc: THREE.Vector3): void {
    const spec = BLACK_HOLE_PRESETS[this.presetId];
    const effectiveSunMu = MU_SUN_BASE * (1 - this.sunAcclimationLoss * 0.42);
    const effectiveBhMu = spec.bhMu * (1 + this.sunAcclimationLoss * 0.55);

    // Sun gravity
    const rSunSq = pos.lengthSq() + SOFTENING_SQ;
    const invRSun3 = 1 / (rSunSq * Math.sqrt(rSunSq));
    outAcc.copy(pos).multiplyScalar(-effectiveSunMu * invRSun3);

    // Black hole gravity
    this.tempVecC.subVectors(pos, this.bhPos);
    const rBhSq = this.tempVecC.lengthSq() + SOFTENING_SQ;
    const invRBh3 = 1 / (rBhSq * Math.sqrt(rBhSq));
    outAcc.addScaledVector(this.tempVecC, -effectiveBhMu * invRBh3);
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

  update(dt: number, elapsed: number, speedMultiplier: number): void {
    if (!this.active) return;

    const simDt = Math.min(dt, 0.04) * Math.max(0.35, speedMultiplier);
    this.elapsedSec += simDt;

    const spec = BLACK_HOLE_PRESETS[this.presetId];

    // 1. Slow solar siphon shrinks Sun and feeds BH accretion disk
    const siphonRate =
      this.presetId === 'supermassive' ? 0.022 : this.presetId === 'intermediate' ? 0.015 : 0.009;
    this.sunAcclimationLoss = Math.min(0.44, this.sunAcclimationLoss + simDt * siphonRate);

    const sunNode = this.bodies.get('sun');
    if (sunNode) {
      const sunScale = 1 - this.sunAcclimationLoss;
      sunNode.group.scale.setScalar(sunScale);
      if (this.sunGlowSprite) {
        const baseGlow = sunNode.data.radius * 4.4;
        this.sunGlowSprite.scale.setScalar(baseGlow * (0.7 + 0.3 * sunScale));
      }
    }

    // 2. Orbit the black hole slowly around the inner Sun barycenter
    this.bhAngle += simDt * spec.orbitSpeed;
    this.bhPos.set(
      Math.cos(this.bhAngle) * spec.orbitRadius,
      Math.sin(this.elapsedSec * 0.45) * 1.8,
      Math.sin(this.bhAngle) * spec.orbitRadius,
    );

    const diskGrowth = this.sunAcclimationLoss * 1.65;
    if (this.bhGroup) {
      this.bhGroup.position.copy(this.bhPos);
      if (this.bhDiskMat) {
        this.bhDiskMat.uniforms.uTime.value = elapsed;
        this.bhDiskMat.uniforms.uGrowth.value = diskGrowth;
        const diskMesh = this.bhGroup.children[1];
        if (diskMesh) {
          diskMesh.scale.setScalar(spec.coreRadius * 0.82 * (1 + diskGrowth * 0.65));
        }
      }
      if (this.bhHaloSprite) {
        this.bhHaloSprite.scale.setScalar(spec.coreRadius * (5.2 + diskGrowth * 2.4));
      }
    }

    // 3. Update Roche Lobe Solar Siphon GPU Particles
    if (this.rochePoints && this.rochePositions) {
      const pAttr = this.rochePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const sunRadiusNow = (sunNode?.data.radius ?? 9.6) * (1 - this.sunAcclimationLoss);
      const dirSunToBh = this.tempVecA.subVectors(this.bhPos, this.sunPos).normalize();
      const perp = this.tempVecB.crossVectors(UP_VEC, dirSunToBh).normalize();

      const p0X = dirSunToBh.x * sunRadiusNow * 0.94;
      const p0Y = dirSunToBh.y * sunRadiusNow * 0.94;
      const p0Z = dirSunToBh.z * sunRadiusNow * 0.94;

      const midDist = this.bhPos.length() * 0.56;
      const p1X = dirSunToBh.x * midDist + perp.x * 4.8;
      const p1Y = dirSunToBh.y * midDist + 1.4;
      const p1Z = dirSunToBh.z * midDist + perp.z * 4.8;

      const arr = this.rochePositions;
      for (let i = 0; i < this.rocheSeeds.length; i++) {
        const s = this.rocheSeeds[i];
        s.phase = (s.phase + simDt * s.speed) % 1.0;
        const u = s.phase;
        const inv = 1 - u;

        let px = inv * inv * p0X + 2 * inv * u * p1X + u * u * this.bhPos.x;
        let py = inv * inv * p0Y + 2 * inv * u * p1Y + u * u * this.bhPos.y;
        let pz = inv * inv * p0Z + 2 * inv * u * p1Z + u * u * this.bhPos.z;

        // Taper stream tightly at L1 pinch and spiral into tilted accretion disk upon arrival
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

    // 4. Velocity Verlet N-Body Simulation (4 substeps for orbital stability near periapsis)
    const subSteps = 4;
    const subDt = simDt / subSteps;

    for (const sim of this.simBodies) {
      if (sim.shredded) continue;

      for (let step = 0; step < subSteps; step++) {
        sim.pos.addScaledVector(sim.vel, subDt).addScaledVector(sim.acc, 0.5 * subDt * subDt);
        this.tempVecA.copy(sim.acc);
        this.computeGravityAccel(sim.pos, sim.acc);
        sim.vel.addScaledVector(this.tempVecA, 0.5 * subDt).addScaledVector(sim.acc, 0.5 * subDt);
      }

      sim.handle.group.position.copy(sim.pos);

      // Update chaotic trail buffer
      sim.trailSampleAccum += simDt;
      if (sim.trailCount < MAX_TRAIL_POINTS && sim.pos.distanceToSquared(sim.lastTrailPos) > 1.35) {
        const idx = sim.trailCount * 3;
        sim.trailBuffer[idx] = sim.pos.x;
        sim.trailBuffer[idx + 1] = sim.pos.y;
        sim.trailBuffer[idx + 2] = sim.pos.z;
        sim.trailCount += 1;
        sim.lastTrailPos.copy(sim.pos);
        (sim.trailLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        sim.trailLine.geometry.setDrawRange(0, sim.trailCount);
      } else if (sim.trailCount > 1) {
        // Keep active tip smoothly tracking planet
        const idx = (sim.trailCount - 1) * 3;
        sim.trailBuffer[idx] = sim.pos.x;
        sim.trailBuffer[idx + 1] = sim.pos.y;
        sim.trailBuffer[idx + 2] = sim.pos.z;
        (sim.trailLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      }

      // Check Tidal Spaghettification & Destruction
      this.tempVecA.subVectors(this.bhPos, sim.pos);
      const distToBh = this.tempVecA.length();
      const tidalStart = spec.coreRadius * 4.4;
      const shredDist = spec.coreRadius * 1.85;

      if (distToBh < shredDist) {
        sim.shredded = true;
        sim.handle.group.visible = false;
        sim.handle.labelEl.style.opacity = '0';
        this.spawnTidalDebris(sim.pos, sim.handle.data.color);
        this.pushEvent('danger', `💥 ${sim.handle.data.nameCn} 跨越潮汐瓦解阈值，已被吞噬！`);
        continue;
      }

      if (distToBh < tidalStart) {
        const tidalT = 1 - (distToBh - shredDist) / Math.max(0.1, tidalStart - shredDist);
        const stretch = 1 + Math.pow(tidalT, 1.5) * 3.1;
        const squash = 1 / Math.sqrt(stretch);

        this.tempVecB.copy(this.tempVecA).normalize();
        this.tempQuat.setFromUnitVectors(UP_VEC, this.tempVecB);
        sim.handle.group.quaternion.slerp(this.tempQuat, 0.35);
        sim.handle.group.scale.set(squash, stretch, squash);

        if (!sim.loggedTidalStretch && tidalT > 0.25) {
          sim.loggedTidalStretch = true;
          this.pushEvent('warn', `🌀 ${sim.handle.data.nameCn} 进入极端潮汐区，正在被拉长面条化！`);
        }
      } else {
        sim.handle.group.scale.lerp(this.unitScale, 0.15);
      }

      // Check Habitable Zone Escape & Deep-Space Ejection Freezing
      const sunDist = sim.pos.length();
      const radialSpeed = sim.pos.dot(sim.vel) / Math.max(1, sunDist);

      if (sim.handle.data.id === 'earth' && !sim.loggedHabitableEscape && (sunDist > 48 || sunDist < 24)) {
        sim.loggedHabitableEscape = true;
        this.pushEvent('warn', '⚠ 地球已被弹出太阳宜居带！');
      }

      const escapeThresh = Math.max(sim.initialDistance * 1.48, 62);
      if (sunDist > escapeThresh && radialSpeed > 2.0) {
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
          this.pushEvent('info', `❄ ${sim.handle.data.nameCn} 被甩出深空，地表迅速冷却冻结！`);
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

    // 6. Sync Screen-Space Gravitational Lensing Pass Uniforms
    this.projVec.copy(this.bhPos).project(this.camera);
    if (this.projVec.z < 1 && this.projVec.z > -1) {
      const camDist = Math.max(4, this.camera.position.distanceTo(this.bhPos));
      const fovRad = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
      const projRadius = (spec.coreRadius * (2.15 + diskGrowth * 0.45)) / (camDist * Math.tan(fovRad));
      this.engine.setScreenLensing({
        active: true,
        x: this.projVec.x * 0.5 + 0.5,
        y: this.projVec.y * 0.5 + 0.5,
        radius: Math.max(0.015, Math.min(0.24, projRadius)),
        strength: spec.lensingStrength * (1 + diskGrowth * 0.35),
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

    this.onUpdate({
      active: this.active,
      presetId: this.presetId,
      elapsedSec: this.elapsedSec,
      sunRadiusPercent: Math.round((1 - this.sunAcclimationLoss) * 100),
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
    this.rochePoints = null;
    this.rochePositions = null;
    this.rocheSeeds = [];
    this.debrisClouds.length = 0;

    // Restore every celestial body, Moon parenting, Sun scale, Earth freeze state, & static orbits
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
    this.sunAcclimationLoss = 0;
    this.eventLog = [];

    if (wasActive) {
      this.emitSnapshot();
    }
  }

  dispose(): void {
    this.reset();
  }
}
