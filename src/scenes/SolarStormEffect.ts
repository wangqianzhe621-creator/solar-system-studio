import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { disposeObject3D } from '../core/dispose';
import { createGlowTexture, createStarSpriteTexture } from '../core/ProceduralTextures';
import type { QualityTier } from '../core/QualityManager';

import cmeShockVertShader from '../shaders/cmeShockwave.vert.glsl?raw';
import cmeShockFragShader from '../shaders/cmeShockwave.frag.glsl?raw';
import auroraVertShader from '../shaders/auroraCurtain.vert.glsl?raw';
import auroraFragShader from '../shaders/auroraCurtain.frag.glsl?raw';

export interface SolarStormCallbacks {
  onStateChange?: (active: boolean, phaseText: string) => void;
}

interface ParticleSeed {
  lag: number;
  radialAmp: number;
  angle: number;
  swirlRate: number;
  speedJitter: number;
}

const TOTAL_DURATION = 14.5;
const TRANSIT_DURATION = 3.55;
const SUN_RADIUS = 9.6;
const EARTH_RADIUS = 1.95;
const UP_VEC = new THREE.Vector3(0, 1, 0);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function createAuroraCurtainGeometry(
  hemisphere: 1 | -1,
  baseRadius: number,
  topRadius: number,
  colatitudeRad: number,
): THREE.BufferGeometry {
  const radialSegs = 96;
  const heightSegs = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs;
    const r = THREE.MathUtils.lerp(baseRadius, topRadius, v);
    // Flare slightly outward as curtains climb in altitude
    const theta = colatitudeRad + v * 0.055;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const phi = u * Math.PI * 2;
      // Subtle oval eccentricity for authentic geomagnetic aurora belt
      const ovalScale = 1 + 0.1 * Math.cos(phi * 2 + hemisphere * 0.4);
      const x = r * sinT * Math.cos(phi) * ovalScale;
      const y = hemisphere * r * cosT;
      const z = r * sinT * Math.sin(phi) * ovalScale;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const row = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = (iy + 1) * row + ix;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createMagnetosphereFieldLines(): {
  dipoleLines: THREE.LineSegments;
  tailStreamers: THREE.LineSegments;
} {
  // Closed dipole L-shells compressed sunward (+X) and stretched antisunward (-X)
  const closedPositions: number[] = [];
  const closedColors: number[] = [];
  const azimuthCount = 16;
  const lShells = [2.45, 3.65];
  const steps = 34;

  const cyanCol = new THREE.Color(0x38bdf8);
  const violetCol = new THREE.Color(0xa855f7);
  const tempCol = new THREE.Color();

  for (const shellL of lShells) {
    const cosLambda0 = Math.sqrt(1 / shellL);
    const lambdaMax = Math.acos(cosLambda0);
    const shellFrac = (shellL - 2.45) / 1.2;

    for (let ia = 0; ia < azimuthCount; ia++) {
      const phi = (ia / azimuthCount) * Math.PI * 2;
      const cosPhi = Math.cos(phi);
      const sinPhi = Math.sin(phi);

      let prevX = 0;
      let prevY = 0;
      let prevZ = 0;
      let prevNight = 0;

      for (let s = 0; s <= steps; s++) {
        const lambda = THREE.MathUtils.lerp(-lambdaMax, lambdaMax, s / steps);
        const cosL = Math.cos(lambda);
        const sinL = Math.sin(lambda);
        const r0 = shellL * EARTH_RADIUS * cosL * cosL;

        const x0 = r0 * cosL * cosPhi;
        const y0 = r0 * sinL;
        const z0 = r0 * cosL * sinPhi;

        const maxR = shellL * EARTH_RADIUS;
        const sunFrac = Math.max(0, x0 / maxR);
        const tailFrac = Math.max(0, -x0 / maxR);

        // Sunward compression vs. elongated magnetotail
        let x = x0;
        let y = y0;
        let z = z0;
        if (x0 > 0) {
          x = x0 * (1 - 0.44 * sunFrac);
          y = y0 * (1 - 0.12 * sunFrac);
          z = z0 * (1 - 0.12 * sunFrac);
        } else {
          const stretch = tailFrac * tailFrac * (2.6 + shellFrac * 1.9) * EARTH_RADIUS;
          x = x0 - stretch;
          y = y0 * (1 - 0.14 * tailFrac);
          z = z0 * (1 + 0.08 * tailFrac);
        }

        if (s > 0) {
          closedPositions.push(prevX, prevY, prevZ, x, y, z);
          tempCol.copy(cyanCol).lerp(violetCol, Math.min(1, prevNight * 0.92));
          closedColors.push(tempCol.r, tempCol.g, tempCol.b);
          tempCol.copy(cyanCol).lerp(violetCol, Math.min(1, tailFrac * 0.92));
          closedColors.push(tempCol.r, tempCol.g, tempCol.b);
        }

        prevX = x;
        prevY = y;
        prevZ = z;
        prevNight = tailFrac;
      }
    }
  }

  const closedGeo = new THREE.BufferGeometry();
  closedGeo.setAttribute('position', new THREE.Float32BufferAttribute(closedPositions, 3));
  closedGeo.setAttribute('color', new THREE.Float32BufferAttribute(closedColors, 3));
  const closedMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dipoleLines = new THREE.LineSegments(closedGeo, closedMat);

  // Open polar-cusp lobes swept far back into Earth's antisunward magnetotail (-X)
  const tailPositions: number[] = [];
  const tailColors: number[] = [];
  const cuspSteps = 22;
  const cuspAngles = [-0.85, -0.42, 0, 0.42, 0.85];

  for (const hemi of [-1, 1]) {
    for (const yaw of cuspAngles) {
      const colat = 0.34;
      const startX = EARTH_RADIUS * Math.sin(colat) * Math.cos(yaw) * 0.45;
      const startY = hemi * EARTH_RADIUS * Math.cos(colat);
      const startZ = EARTH_RADIUS * Math.sin(colat) * Math.sin(yaw);

      let prevX = startX;
      let prevY = startY;
      let prevZ = startZ;

      for (let s = 1; s <= cuspSteps; s++) {
        const u = s / cuspSteps;
        const x = THREE.MathUtils.lerp(startX, -EARTH_RADIUS * 6.4, Math.pow(u, 1.15));
        const flare = Math.sin(u * Math.PI * 0.68) * EARTH_RADIUS * 1.1;
        const y = startY + hemi * flare - hemi * u * u * EARTH_RADIUS * 0.45;
        const z = startZ * (1 + u * 2.2) + Math.sin(yaw) * flare * 0.7;

        tailPositions.push(prevX, prevY, prevZ, x, y, z);
        tempCol.copy(cyanCol).lerp(violetCol, Math.min(1, ((s - 1) / cuspSteps) * 1.1));
        tailColors.push(tempCol.r, tempCol.g, tempCol.b);
        tempCol.copy(cyanCol).lerp(violetCol, Math.min(1, u * 1.1));
        tailColors.push(tempCol.r, tempCol.g, tempCol.b);

        prevX = x;
        prevY = y;
        prevZ = z;
      }
    }
  }

  const tailGeo = new THREE.BufferGeometry();
  tailGeo.setAttribute('position', new THREE.Float32BufferAttribute(tailPositions, 3));
  tailGeo.setAttribute('color', new THREE.Float32BufferAttribute(tailColors, 3));
  const tailMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tailStreamers = new THREE.LineSegments(tailGeo, tailMat);

  return { dipoleLines, tailStreamers };
}

export class SolarStormEffect {
  private readonly scene: THREE.Scene;
  private readonly callbacks: SolarStormCallbacks;

  private active = false;
  private elapsed = 0;
  private cameraControlled = false;
  private phaseLabel = '';

  private rootGroup: THREE.Group | null = null;
  private flareCore: THREE.Sprite | null = null;
  private flareHalo: THREE.Sprite | null = null;
  private flareTexture: THREE.CanvasTexture | null = null;

  private shockMesh: THREE.Mesh | null = null;
  private shockMat: THREE.ShaderMaterial | null = null;

  private cmePoints: THREE.Points | null = null;
  private cmePositions: Float32Array | null = null;
  private particleSeeds: ParticleSeed[] = [];
  private particleTexture: THREE.CanvasTexture | null = null;

  private magnetoGroup: THREE.Group | null = null;
  private dipoleLines: THREE.LineSegments | null = null;
  private tailStreamers: THREE.LineSegments | null = null;
  private bowShockMesh: THREE.Mesh | null = null;

  private auroraGroup: THREE.Group | null = null;
  private auroraHost: THREE.Group | null = null;
  private auroraMat: THREE.ShaderMaterial | null = null;

  private camera: THREE.PerspectiveCamera | null = null;
  private controls: OrbitControls | null = null;

  private readonly startCamPos = new THREE.Vector3();
  private readonly startTarget = new THREE.Vector3();
  private readonly prevEarthPos = new THREE.Vector3();
  private readonly phase1CamPos = new THREE.Vector3();
  private readonly phase1Target = new THREE.Vector3();
  private readonly phase2CamPos = new THREE.Vector3();
  private readonly phase2Target = new THREE.Vector3();

  private readonly sunToEarth = new THREE.Vector3();
  private readonly perpDir = new THREE.Vector3();
  private readonly p0 = new THREE.Vector3();
  private readonly p1 = new THREE.Vector3();
  private readonly p2 = new THREE.Vector3();
  private readonly bezierPos = new THREE.Vector3();
  private readonly bezierTan = new THREE.Vector3();
  private readonly sunwardAxis = new THREE.Vector3();
  private readonly sideAxis = new THREE.Vector3();
  private readonly basisMat = new THREE.Matrix4();
  private readonly deltaVec = new THREE.Vector3();

  constructor(scene: THREE.Scene, callbacks: SolarStormCallbacks = {}) {
    this.scene = scene;
    this.callbacks = callbacks;
  }

  isActive(): boolean {
    return this.active;
  }

  isControllingCamera(): boolean {
    return this.active && this.cameraControlled;
  }

  releaseCamera(): void {
    this.cameraControlled = false;
  }

  start(
    camera: THREE.PerspectiveCamera,
    controls: OrbitControls,
    earthPos: THREE.Vector3,
    earthTiltGroup: THREE.Group,
    tier: QualityTier,
  ): void {
    this.cleanup();

    this.active = true;
    this.elapsed = 0;
    this.cameraControlled = true;
    this.camera = camera;
    this.controls = controls;
    this.auroraHost = earthTiltGroup;

    this.startCamPos.copy(camera.position);
    this.startTarget.copy(controls.target);
    this.prevEarthPos.copy(earthPos);

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'solar-storm-effect';

    // 1. Sun-side bright coronal flare sprites
    this.flareTexture = createGlowTexture(
      'rgba(255, 255, 240, 1.0)',
      'rgba(255, 168, 52, 0.72)',
      'rgba(255, 72, 18, 0.0)',
    );
    this.flareCore = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.flareTexture,
        color: 0xfff8dc,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    this.flareHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.flareTexture,
        color: 0xff8c32,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    this.rootGroup.add(this.flareCore);
    this.rootGroup.add(this.flareHalo);

    // 2. Curved translucent CME plasma shockwave cap
    const shockGeo = new THREE.SphereGeometry(1, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.42);
    this.shockMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uCompression: { value: 0 },
      },
      vertexShader: cmeShockVertShader,
      fragmentShader: cmeShockFragShader,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    });
    this.shockMesh = new THREE.Mesh(shockGeo, this.shockMat);
    this.shockMesh.visible = false;
    this.rootGroup.add(this.shockMesh);

    // 3. CME Particle Stream (480 balanced/cinema, 360 eco — strictly <= 600)
    const particleCount = tier === 'eco' ? 360 : 480;
    this.cmePositions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    this.particleSeeds = [];
    const cHot = new THREE.Color(0xfff1c1);
    const cAmber = new THREE.Color(0xff7a26);
    const cCyan = new THREE.Color(0x5eead4);
    const cTemp = new THREE.Color();

    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < particleCount; i++) {
      const lag = Math.pow(rand(), 1.35) * 0.34;
      const radialAmp = 0.25 + Math.pow(rand(), 0.75) * 1.15;
      const angle = rand() * Math.PI * 2;
      const swirlRate = (rand() - 0.5) * 3.8;
      const speedJitter = 0.94 + rand() * 0.12;
      this.particleSeeds.push({ lag, radialAmp, angle, swirlRate, speedJitter });

      if (lag < 0.08) {
        cTemp.copy(cHot).lerp(cAmber, rand() * 0.4);
      } else if (rand() > 0.84) {
        cTemp.copy(cAmber).lerp(cCyan, 0.5 + rand() * 0.45);
      } else {
        cTemp.copy(cAmber).lerp(cHot, rand() * 0.3);
      }
      colors[i * 3] = cTemp.r;
      colors[i * 3 + 1] = cTemp.g;
      colors[i * 3 + 2] = cTemp.b;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.cmePositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.particleTexture = createStarSpriteTexture();
    const pMat = new THREE.PointsMaterial({
      size: 0.58,
      map: this.particleTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      depthWrite: false,
    });
    this.cmePoints = new THREE.Points(pGeo, pMat);
    this.cmePoints.frustumCulled = false;
    this.rootGroup.add(this.cmePoints);

    // 4. Asymmetric Earth 3D Dipole Magnetosphere + Impact Bow Shock
    this.magnetoGroup = new THREE.Group();
    const { dipoleLines, tailStreamers } = createMagnetosphereFieldLines();
    this.dipoleLines = dipoleLines;
    this.tailStreamers = tailStreamers;
    this.magnetoGroup.add(dipoleLines);
    this.magnetoGroup.add(tailStreamers);

    const bowGeo = new THREE.SphereGeometry(2.65, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.45);
    bowGeo.rotateZ(-Math.PI / 2); // Align nose along local +X (sunward)
    const bowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.bowShockMesh = new THREE.Mesh(bowGeo, bowMat);
    this.magnetoGroup.add(this.bowShockMesh);
    this.rootGroup.add(this.magnetoGroup);

    // 5. Dynamic 3D Polar Aurora Curtains (North & South ovals inside earthTiltGroup)
    this.auroraMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
      },
      vertexShader: auroraVertShader,
      fragmentShader: auroraFragShader,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    });

    this.auroraGroup = new THREE.Group();
    this.auroraGroup.name = 'earth-aurora-curtains';
    const northGeo = createAuroraCurtainGeometry(1, EARTH_RADIUS * 1.03, EARTH_RADIUS * 1.29, 0.37);
    const southGeo = createAuroraCurtainGeometry(-1, EARTH_RADIUS * 1.03, EARTH_RADIUS * 1.29, 0.37);
    this.auroraGroup.add(new THREE.Mesh(northGeo, this.auroraMat));
    this.auroraGroup.add(new THREE.Mesh(southGeo, this.auroraMat));
    earthTiltGroup.add(this.auroraGroup);

    this.scene.add(this.rootGroup);
    this.setPhase('太阳耀斑爆发');
  }

  private setPhase(label: string): void {
    if (this.phaseLabel === label) return;
    this.phaseLabel = label;
    this.callbacks.onStateChange?.(this.active, label);
  }

  private evalBezier(t: number, outPos: THREE.Vector3, outTan: THREE.Vector3): void {
    const u = Math.max(0, Math.min(1, t));
    const inv = 1 - u;
    outPos
      .set(0, 0, 0)
      .addScaledVector(this.p0, inv * inv)
      .addScaledVector(this.p1, 2 * inv * u)
      .addScaledVector(this.p2, u * u);

    outTan
      .set(0, 0, 0)
      .addScaledVector(this.p1, 2 * inv)
      .addScaledVector(this.p0, -2 * inv)
      .addScaledVector(this.p2, 2 * u)
      .addScaledVector(this.p1, -2 * u);
    if (outTan.lengthSq() < 1e-6) {
      outTan.copy(this.sunToEarth);
    } else {
      outTan.normalize();
    }
  }

  update(
    dt: number,
    elapsedTime: number,
    earthPos: THREE.Vector3,
    earthTiltGroup: THREE.Group | null,
  ): void {
    if (!this.active) return;

    this.elapsed += dt;
    if (this.elapsed >= TOTAL_DURATION) {
      this.cleanup();
      return;
    }

    if (earthTiltGroup && this.auroraGroup && this.auroraHost !== earthTiltGroup) {
      this.auroraHost = earthTiltGroup;
      earthTiltGroup.add(this.auroraGroup);
    }

    const t = this.elapsed;

    // Live Sun -> Earth orbital geometry
    this.sunToEarth.copy(earthPos);
    if (this.sunToEarth.lengthSq() < 1e-4) {
      this.sunToEarth.set(1, 0, 0);
    } else {
      this.sunToEarth.normalize();
    }
    this.perpDir.crossVectors(UP_VEC, this.sunToEarth).normalize();

    this.p0.copy(this.sunToEarth).multiplyScalar(SUN_RADIUS * 0.98);
    this.p1
      .copy(this.sunToEarth)
      .multiplyScalar(21.5)
      .addScaledVector(this.perpDir, 6.8)
      .addScaledVector(UP_VEC, 1.8);
    this.p2.copy(earthPos).addScaledVector(this.sunToEarth, -EARTH_RADIUS * 1.42);

    // Phase status indicator for HUD
    if (t < 1.2) {
      this.setPhase('太阳耀斑爆发');
    } else if (t < 3.4) {
      this.setPhase('CME 奔向地球');
    } else if (t < 12.2) {
      this.setPhase('磁层极光爆发');
    } else {
      this.setPhase('风暴缓缓消散');
    }

    // 1. Update Sun-side flare sprites
    if (this.flareCore && this.flareHalo) {
      const flareRise = smoothstep(0.0, 0.45, t);
      const flareDecay = 1 - smoothstep(1.2, 4.3, t);
      const flareAmp = flareRise * flareDecay;
      const pulse = 1 + Math.sin(elapsedTime * 16) * 0.08;

      this.flareCore.position.copy(this.sunToEarth).multiplyScalar(SUN_RADIUS * 1.03);
      this.flareHalo.position.copy(this.sunToEarth).multiplyScalar(SUN_RADIUS * 1.07);

      const coreMat = this.flareCore.material as THREE.SpriteMaterial;
      const haloMat = this.flareHalo.material as THREE.SpriteMaterial;
      coreMat.opacity = flareAmp * 0.96;
      haloMat.opacity = flareAmp * 0.72;

      const sCore = (5.5 + flareAmp * 8.5) * pulse;
      const sHalo = (10.5 + flareAmp * 16.0) * pulse;
      this.flareCore.scale.set(sCore, sCore, 1);
      this.flareHalo.scale.set(sHalo, sHalo, 1);
    }

    // 2. Update curved CME shockwave front
    const rawTransit = t / TRANSIT_DURATION;
    const frontU = easeInOutCubic(Math.min(1, rawTransit));
    if (this.shockMesh && this.shockMat) {
      const shockFadeIn = smoothstep(0.08, 0.45, t);
      const shockFadeOut = 1 - smoothstep(3.35, 4.35, t);
      const shockOpacity = shockFadeIn * shockFadeOut;

      if (shockOpacity > 0.01) {
        this.shockMesh.visible = true;
        this.evalBezier(frontU, this.bezierPos, this.bezierTan);
        this.shockMesh.position.copy(this.bezierPos);
        this.shockMesh.quaternion.setFromUnitVectors(UP_VEC, this.bezierTan);

        const impactCompress = smoothstep(3.15, 3.7, t);
        const radiusScale = THREE.MathUtils.lerp(2.0, 4.6, frontU) * (1 - impactCompress * 0.25);
        this.shockMesh.scale.set(radiusScale, radiusScale * (0.78 - impactCompress * 0.22), radiusScale);
        this.shockMat.uniforms.uTime.value = elapsedTime;
        this.shockMat.uniforms.uOpacity.value = shockOpacity * 0.85;
        this.shockMat.uniforms.uCompression.value = impactCompress;
      } else {
        this.shockMesh.visible = false;
      }
    }

    // 3. Update <= 480 CME plasma particles in-place
    if (this.cmePoints && this.cmePositions) {
      const pAttr = this.cmePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const pMat = this.cmePoints.material as THREE.PointsMaterial;
      const streamFade = smoothstep(0.05, 0.35, t) * (1 - smoothstep(3.8, 5.2, t));
      pMat.opacity = streamFade * 0.94;
      this.cmePoints.visible = streamFade > 0.01;

      if (this.cmePoints.visible) {
        const arr = this.cmePositions;
        for (let i = 0; i < this.particleSeeds.length; i++) {
          const s = this.particleSeeds[i];
          const pRaw = rawTransit * s.speedJitter - s.lag;
          if (pRaw <= 0) {
            arr[i * 3] = this.p0.x;
            arr[i * 3 + 1] = this.p0.y;
            arr[i * 3 + 2] = this.p0.z;
            continue;
          }

          const uClamped = Math.min(1, pRaw);
          this.evalBezier(uClamped, this.bezierPos, this.bezierTan);

          // Swirl perpendicular to travel direction
          const swirlAngle = s.angle + elapsedTime * s.swirlRate;
          const coneSpread = s.radialAmp * (0.65 + uClamped * 2.55);
          this.sideAxis.crossVectors(UP_VEC, this.bezierTan).normalize();

          let px =
            this.bezierPos.x +
            this.sideAxis.x * Math.cos(swirlAngle) * coneSpread +
            UP_VEC.x * Math.sin(swirlAngle) * coneSpread * 0.72;
          let py =
            this.bezierPos.y +
            Math.sin(swirlAngle) * coneSpread * 0.72;
          let pz =
            this.bezierPos.z +
            this.sideAxis.z * Math.cos(swirlAngle) * coneSpread;

          // Deflect plasma particles around Earth's bow shock after arrival (pRaw > 1.0)
          if (pRaw > 1.0) {
            const overshoot = (pRaw - 1.0) * 14.0;
            const flankAngle = s.angle;
            px +=
              this.sunToEarth.x * overshoot * 0.85 +
              this.perpDir.x * Math.cos(flankAngle) * overshoot * 0.95;
            py += Math.sin(flankAngle) * overshoot * 0.75;
            pz +=
              this.sunToEarth.z * overshoot * 0.85 +
              this.perpDir.z * Math.cos(flankAngle) * overshoot * 0.95;
          }

          arr[i * 3] = px;
          arr[i * 3 + 1] = py;
          arr[i * 3 + 2] = pz;
        }
        pAttr.needsUpdate = true;
      }
    }

    // 4. Update Earth 3D Dipole Magnetosphere (+X faces Sun, -X stretches into magnetotail)
    if (this.magnetoGroup && this.dipoleLines && this.tailStreamers && this.bowShockMesh) {
      const magRise = smoothstep(3.1, 4.1, t);
      const magFade = 1 - smoothstep(12.3, 14.4, t);
      const magAlpha = magRise * magFade;

      this.magnetoGroup.visible = magAlpha > 0.01;
      if (this.magnetoGroup.visible) {
        this.magnetoGroup.position.copy(earthPos);
        this.sunwardAxis.copy(this.sunToEarth).negate();
        this.sideAxis.crossVectors(this.sunwardAxis, UP_VEC).normalize();
        this.basisMat.makeBasis(this.sunwardAxis, UP_VEC, this.sideAxis);
        this.magnetoGroup.quaternion.setFromRotationMatrix(this.basisMat);

        const shimmer = 0.9 + 0.1 * Math.sin(elapsedTime * 5.2);
        (this.dipoleLines.material as THREE.LineBasicMaterial).opacity = magAlpha * 0.56 * shimmer;
        (this.tailStreamers.material as THREE.LineBasicMaterial).opacity = magAlpha * 0.44 * shimmer;

        const bowFlash = smoothstep(3.15, 3.65, t) * (1 - smoothstep(3.85, 5.5, t));
        (this.bowShockMesh.material as THREE.MeshBasicMaterial).opacity = bowFlash * 0.38;
        this.bowShockMesh.visible = bowFlash > 0.01;
      }
    }

    // 5. Update 3D Polar Aurora Curtains (~10s active window: 3.4s -> 13.4s + fade to 14.5s)
    if (this.auroraGroup && this.auroraMat) {
      const auroraRise = smoothstep(3.35, 4.35, t);
      const auroraFade = 1 - smoothstep(12.2, 14.45, t);
      const auroraAmp = auroraRise * auroraFade;

      this.auroraGroup.visible = auroraAmp > 0.01;
      this.auroraMat.uniforms.uTime.value = elapsedTime;
      this.auroraMat.uniforms.uIntensity.value = auroraAmp;
    }

    // 6. Smooth Camera Guidance (yields cleanly if user drags OrbitControls)
    if (this.cameraControlled && this.camera && this.controls) {
      this.phase1Target.copy(this.sunToEarth).multiplyScalar(17.5);
      this.phase1CamPos
        .copy(this.phase1Target)
        .addScaledVector(this.perpDir, 44.0)
        .addScaledVector(UP_VEC, 21.0);

      this.phase2Target.copy(earthPos).addScaledVector(this.sunToEarth, 1.4);
      this.phase2CamPos
        .copy(earthPos)
        .addScaledVector(this.perpDir, 11.4)
        .addScaledVector(UP_VEC, 3.8)
        .addScaledVector(this.sunToEarth, -2.2);

      if (t < 1.7) {
        const ease1 = easeOutCubic(t / 1.7);
        this.camera.position.lerpVectors(this.startCamPos, this.phase1CamPos, ease1);
        this.controls.target.lerpVectors(this.startTarget, this.phase1Target, ease1);
      } else if (t < 3.95) {
        const ease2 = easeInOutCubic((t - 1.7) / 2.25);
        this.camera.position.lerpVectors(this.phase1CamPos, this.phase2CamPos, ease2);
        this.controls.target.lerpVectors(this.phase1Target, this.phase2Target, ease2);
      } else {
        // Co-orbit cleanly with Earth while auroras & magnetosphere dance
        this.deltaVec.subVectors(earthPos, this.prevEarthPos);
        this.camera.position.add(this.deltaVec);
        this.controls.target.add(this.deltaVec);
      }
    }

    this.prevEarthPos.copy(earthPos);
  }

  cleanup(): void {
    const wasActive = this.active;
    this.active = false;
    this.cameraControlled = false;
    this.phaseLabel = '';

    if (this.rootGroup) {
      this.scene.remove(this.rootGroup);
      disposeObject3D(this.rootGroup);
      this.rootGroup = null;
    }

    if (this.auroraGroup) {
      this.auroraHost?.remove(this.auroraGroup);
      disposeObject3D(this.auroraGroup);
      this.auroraGroup = null;
    }

    this.flareTexture?.dispose();
    this.flareTexture = null;
    this.particleTexture?.dispose();
    this.particleTexture = null;

    this.flareCore = null;
    this.flareHalo = null;
    this.shockMesh = null;
    this.shockMat = null;
    this.cmePoints = null;
    this.cmePositions = null;
    this.particleSeeds = [];
    this.magnetoGroup = null;
    this.dipoleLines = null;
    this.tailStreamers = null;
    this.bowShockMesh = null;
    this.auroraHost = null;
    this.auroraMat = null;
    this.camera = null;
    this.controls = null;

    if (wasActive) {
      this.callbacks.onStateChange?.(false, '');
    }
  }

  dispose(): void {
    this.cleanup();
  }
}
