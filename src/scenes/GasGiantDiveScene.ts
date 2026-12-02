import * as THREE from 'three';
import { disposeObject3D } from '../core/dispose';
import { createStarSpriteTexture } from '../core/ProceduralTextures';
import type { QualityTier } from '../core/QualityManager';
import {
  DIVE_ATMOSPHERE_DATA,
  sampleAtmosphere,
  type AtmosphereSample,
  type DiveBodyId,
} from '../data/atmosphereData';
import { BaseScene, type SceneContext, type SceneSwitchParams } from './BaseScene';

import diveSkyVertShader from '../shaders/diveSky.vert.glsl?raw';
import diveSkyFragShader from '../shaders/diveSky.frag.glsl?raw';
import diveCloudVertShader from '../shaders/diveCloud.vert.glsl?raw';
import diveCloudFragShader from '../shaders/diveCloud.frag.glsl?raw';

export type DiveMotionMode = 'ascend' | 'hover' | 'dive';

export interface DiveSceneCallbacks {
  onTelemetry: (sample: AtmosphereSample, mode: DiveMotionMode, lightningActive: boolean) => void;
}

interface CloudDeckNode {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  baseY: number;
}

const DECK_COUNT = 14;
const DECK_SPAN = 84;
const PARTICLE_COUNT = 1400;
const LIGHTNING_MAX_SEGMENTS = 48;

function positiveModulo(value: number, mod: number): number {
  return ((value % mod) + mod) % mod;
}

export class GasGiantDiveScene extends BaseScene {
  readonly id = 'dive' as const;
  readonly camera: THREE.PerspectiveCamera;

  private readonly callbacks: DiveSceneCallbacks;
  private context!: SceneContext;
  private bodyId: DiveBodyId = 'jupiter';

  private skyMaterial!: THREE.ShaderMaterial;
  private readonly cloudDecks: CloudDeckNode[] = [];
  private readonly wallMaterials: THREE.ShaderMaterial[] = [];
  private fog!: THREE.FogExp2;

  private lightningLine!: THREE.LineSegments;
  private lightningLineMat!: THREE.LineBasicMaterial;
  private lightningLight!: THREE.PointLight;
  private ambientLight!: THREE.AmbientLight;
  private readonly lightningPos = new THREE.Vector3(18, 8, -24);
  private lightningTimer = 1.1;
  private lightningAge = 999;
  private lightningDuration = 0.28;
  private lightningFlash = 0;

  private particlePoints!: THREE.Points;
  private particlePositions!: Float32Array;
  private particleColors!: Float32Array;
  private particleSpeedFactors!: Float32Array;

  private depthKm = 25;
  private targetDepthKm = 25;
  private diveMode: DiveMotionMode = 'dive';
  private telemetryAccum = 0;
  private prevDepthKm = 25;
  private windScroll = new THREE.Vector2(0, 0);

  private yaw = 0.25;
  private pitch = -0.18;
  private targetYaw = 0.25;
  private targetPitch = -0.18;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private readonly pressedKeys = new Set<string>();
  private readonly headlightDir = new THREE.Vector3(0, 0, -1);
  private readonly tempVec = new THREE.Vector3();

  constructor(callbacks: DiveSceneCallbacks) {
    super();
    this.callbacks = callbacks;
    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      600,
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(0, 0, 0);
  }

  mount(context: SceneContext, params?: SceneSwitchParams): void {
    this.context = context;
    this.bodyId = params?.bodyId === 'saturn' ? 'saturn' : 'jupiter';

    this.fog = new THREE.FogExp2(0x9c7752, 0.008);
    this.scene.fog = this.fog;

    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.35);
    this.scene.add(this.ambientLight);

    this.lightningLight = new THREE.PointLight(0xcbe4ff, 0, 140, 1.4);
    this.scene.add(this.lightningLight);

    this.buildSkyDome();
    this.buildCloudLayers();
    this.buildLightningSystem();
    this.buildParticles(context.qualityManager.getConfig().starMultiplier);

    const domEl = context.engine.domElement;
    domEl.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    domEl.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    const initialSample = sampleAtmosphere(this.bodyId, this.depthKm, 0);
    this.callbacks.onTelemetry(initialSample, this.diveMode, false);
  }

  private buildSkyDome(): void {
    const geo = new THREE.SphereGeometry(240, 32, 24);
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uZenithColor: { value: new THREE.Color(0x0c1428) },
        uHorizonColor: { value: new THREE.Color(0xd9be94) },
        uNadirColor: { value: new THREE.Color(0x8d643c) },
        uSunDir: { value: new THREE.Vector3(0.35, 0.72, -0.58).normalize() },
        uSunVisibility: { value: 0.85 },
        uStarVisibility: { value: 0.7 },
        uLightningFlash: { value: 0.0 },
        uLightningDir: { value: new THREE.Vector3(0.5, 0.2, -0.8).normalize() },
      },
      vertexShader: diveSkyVertShader,
      fragmentShader: diveSkyFragShader,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const sky = new THREE.Mesh(geo, this.skyMaterial);
    sky.renderOrder = -10;
    this.scene.add(sky);
  }

  private createCloudMaterial(
    noiseScale: number,
    layerSeed: number,
    isWall: boolean,
  ): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWindOffset: { value: new THREE.Vector2(0, 0) },
        uNoiseScale: { value: noiseScale },
        uLayerSeed: { value: layerSeed },
        uIsWall: { value: isWall ? 1.0 : 0.0 },
        uCloudOpacity: { value: 0.65 },
        uSunStrength: { value: 0.85 },
        uCloudColorA: { value: new THREE.Color(0xf5ebd4) },
        uCloudColorB: { value: new THREE.Color(0xd19c68) },
        uFogColor: { value: new THREE.Color(0x9c7752) },
        uFogDensity: { value: 0.01 },
        uHeadlightDir: { value: new THREE.Vector3(0, 0, -1) },
        uHeadlightStrength: { value: 0 },
        uLightningPos: { value: this.lightningPos.clone() },
        uLightningFlash: { value: 0 },
      },
      vertexShader: diveCloudVertShader,
      fragmentShader: diveCloudFragShader,
      transparent: true,
      depthWrite: false,
      side: isWall ? THREE.BackSide : THREE.DoubleSide,
    });
  }

  private buildCloudLayers(): void {
    const discGeo = new THREE.PlaneGeometry(170, 170);
    for (let i = 0; i < DECK_COUNT; i++) {
      const baseY = -DECK_SPAN * 0.5 + (i / DECK_COUNT) * DECK_SPAN;
      const mat = this.createCloudMaterial(0.028 + (i % 3) * 0.008, i * 1.37, false);
      const mesh = new THREE.Mesh(discGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = baseY;
      this.scene.add(mesh);
      this.cloudDecks.push({ mesh, material: mat, baseY });
    }

    const wallSpecs = [
      { radius: 46, height: 130, seed: 2.4, order: 4 },
      { radius: 76, height: 150, seed: 5.9, order: 2 },
    ];
    for (const spec of wallSpecs) {
      const wallGeo = new THREE.CylinderGeometry(spec.radius, spec.radius, spec.height, 48, 1, true);
      const wallMat = this.createCloudMaterial(0.03, spec.seed, true);
      const wallMesh = new THREE.Mesh(wallGeo, wallMat);
      wallMesh.renderOrder = spec.order;
      this.scene.add(wallMesh);
      this.wallMaterials.push(wallMat);
    }
  }

  private buildLightningSystem(): void {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(LIGHTNING_MAX_SEGMENTS * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setDrawRange(0, 0);

    this.lightningLineMat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lightningLine = new THREE.LineSegments(geo, this.lightningLineMat);
    this.lightningLine.renderOrder = 120;
    this.scene.add(this.lightningLine);
  }

  private triggerLightningBolt(): void {
    const angle = Math.random() * Math.PI * 2;
    const radius = 22 + Math.random() * 24;
    const cx = Math.cos(angle) * radius;
    const cz = Math.sin(angle) * radius;
    this.lightningPos.set(cx, 6 + Math.random() * 10, cz);
    this.lightningLight.position.copy(this.lightningPos);

    const posAttr = this.lightningLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    let cursor = 0;

    const pushSeg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      if (cursor + 6 > arr.length) return;
      arr[cursor++] = x0;
      arr[cursor++] = y0;
      arr[cursor++] = z0;
      arr[cursor++] = x1;
      arr[cursor++] = y1;
      arr[cursor++] = z1;
    };

    let px = cx;
    let py = 30;
    let pz = cz;
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const nx = px + (Math.random() - 0.5) * 6.5;
      const ny = py - (46 / steps) * (0.75 + Math.random() * 0.5);
      const nz = pz + (Math.random() - 0.5) * 6.5;
      pushSeg(px, py, pz, nx, ny, nz);

      // Forked secondary branches
      if (i > 2 && i < 12 && Math.random() > 0.55) {
        let bx = nx;
        let by = ny;
        let bz = nz;
        const forkDirX = (Math.random() - 0.5) * 5.0;
        const forkDirZ = (Math.random() - 0.5) * 5.0;
        for (let b = 0; b < 4; b++) {
          const bnx = bx + forkDirX + (Math.random() - 0.5) * 2.2;
          const bny = by - 2.6;
          const bnz = bz + forkDirZ + (Math.random() - 0.5) * 2.2;
          pushSeg(bx, by, bz, bnx, bny, bnz);
          bx = bnx;
          by = bny;
          bz = bnz;
        }
      }

      px = nx;
      py = ny;
      pz = nz;
    }

    posAttr.needsUpdate = true;
    this.lightningLine.geometry.setDrawRange(0, cursor / 3);
    this.lightningAge = 0;
    this.lightningDuration = 0.24 + Math.random() * 0.14;
  }

  private buildParticles(multiplier: number): void {
    const count = Math.round(PARTICLE_COUNT * multiplier);
    this.particlePositions = new Float32Array(count * 3);
    this.particleColors = new Float32Array(count * 3);
    this.particleSpeedFactors = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      this.particlePositions[i * 3] = (Math.random() - 0.5) * 56;
      this.particlePositions[i * 3 + 1] = (Math.random() - 0.5) * 48;
      this.particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 56;
      this.particleSpeedFactors[i] = 0.65 + Math.random() * 0.85;
      this.particleColors[i * 3] = 0.9;
      this.particleColors[i * 3 + 1] = 0.85;
      this.particleColors[i * 3 + 2] = 0.78;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.36,
      map: createStarSpriteTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      sizeAttenuation: true,
      depthWrite: false,
    });

    this.particlePoints = new THREE.Points(geo, mat);
    this.particlePoints.renderOrder = 110;
    this.scene.add(this.particlePoints);
  }

  getBodyId(): DiveBodyId {
    return this.bodyId;
  }

  setDiveMode(mode: DiveMotionMode): void {
    this.diveMode = mode;
    if (mode === 'hover') {
      this.targetDepthKm = this.depthKm;
    }
    const sample = sampleAtmosphere(this.bodyId, this.depthKm, 0);
    this.callbacks.onTelemetry(sample, this.diveMode, this.lightningFlash > 0.08);
  }

  setTargetDepthKm(km: number): void {
    const maxKm = DIVE_ATMOSPHERE_DATA[this.bodyId].maxDepthKm;
    this.targetDepthKm = Math.max(0, Math.min(maxKm, km));
    this.diveMode = 'hover';
    this.depthKm = this.targetDepthKm;
    const sample = sampleAtmosphere(this.bodyId, this.depthKm, 0);
    this.callbacks.onTelemetry(sample, this.diveMode, this.lightningFlash > 0.08);
  }

  override onQualityChange(tier: QualityTier): void {
    if (this.particlePoints) {
      this.scene.remove(this.particlePoints);
      this.particlePoints.geometry.dispose();
      const mat = this.particlePoints.material as THREE.PointsMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
    this.buildParticles(tier === 'eco' ? 0.7 : 1.0);
  }

  update(dt: number, elapsed: number): void {
    const maxKm = DIVE_ATMOSPHERE_DATA[this.bodyId].maxDepthKm;

    // Keyboard vertical thrust overrides passive mode while held
    const ascendHeld = this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp');
    const diveHeld = this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown');

    if (ascendHeld && !diveHeld) {
      this.depthKm = Math.max(0, this.depthKm - 75 * dt);
      this.targetDepthKm = this.depthKm;
    } else if (diveHeld && !ascendHeld) {
      this.depthKm = Math.min(maxKm, this.depthKm + 75 * dt);
      this.targetDepthKm = this.depthKm;
    } else if (this.diveMode === 'dive') {
      this.depthKm = Math.min(maxKm, this.depthKm + 14 * dt);
      this.targetDepthKm = this.depthKm;
      if (this.depthKm >= maxKm) {
        this.diveMode = 'hover';
      }
    } else if (this.diveMode === 'ascend') {
      this.depthKm = Math.max(0, this.depthKm - 22 * dt);
      this.targetDepthKm = this.depthKm;
      if (this.depthKm <= 0) {
        this.diveMode = 'hover';
      }
    } else {
      this.depthKm += (this.targetDepthKm - this.depthKm) * (1 - Math.exp(-8 * dt));
    }

    const depthVelocity = (this.depthKm - this.prevDepthKm) / Math.max(0.001, dt);
    this.prevDepthKm = this.depthKm;

    const sample = sampleAtmosphere(this.bodyId, this.depthKm, elapsed);

    // Fog & sky uniforms
    this.fog.color.copy(sample.fogColor);
    this.fog.density = sample.fogDensity;

    // Mega-lightning simulation
    if (sample.lightningProbability > 0.04) {
      if (this.lightningTimer > 0.9 && this.depthKm > 150 && this.depthKm < 410) {
        this.lightningTimer = Math.min(this.lightningTimer, 0.9);
      }
      this.lightningTimer -= dt * (0.65 + sample.lightningProbability * 1.4);
      if (this.lightningTimer <= 0) {
        this.triggerLightningBolt();
        this.lightningTimer = 1.4 + Math.random() * 2.4;
      }
    }

    this.lightningFlash = 0;
    if (this.lightningAge < this.lightningDuration) {
      this.lightningAge += dt;
      const u = this.lightningAge / this.lightningDuration;
      // Double-strike storm lightning envelope
      const pulse1 = Math.exp(-Math.pow((u - 0.14) / 0.11, 2));
      const pulse2 = Math.exp(-Math.pow((u - 0.56) / 0.16, 2)) * 0.72;
      this.lightningFlash = Math.min(1, pulse1 + pulse2);
    }

    this.lightningLineMat.opacity = this.lightningFlash * 0.95;
    this.lightningLight.intensity = this.lightningFlash * 18;
    this.ambientLight.intensity = 0.28 + this.lightningFlash * 0.7;

    // Camera free-look + atmospheric turbulence / hull stress shake
    const lookDamp = 1 - Math.exp(-12 * dt);
    this.yaw += (this.targetYaw - this.yaw) * lookDamp;
    this.pitch += (this.targetPitch - this.pitch) * lookDamp;

    const s = sample.shakeIntensity;
    const shakePitch = (Math.sin(elapsed * 21.0) * 0.6 + Math.cos(elapsed * 37.0) * 0.4) * s;
    const shakeYaw = (Math.cos(elapsed * 19.0) * 0.6 + Math.sin(elapsed * 31.0) * 0.4) * s;
    const shakeRoll = Math.sin(elapsed * 15.0) * s * 0.45;
    this.camera.rotation.set(this.pitch + shakePitch, this.yaw + shakeYaw, shakeRoll);
    this.camera.getWorldDirection(this.headlightDir);

    // Update sky dome
    this.skyMaterial.uniforms.uZenithColor.value.copy(sample.zenithColor);
    this.skyMaterial.uniforms.uHorizonColor.value.copy(sample.horizonColor);
    this.skyMaterial.uniforms.uNadirColor.value.copy(sample.nadirColor);
    this.skyMaterial.uniforms.uSunVisibility.value = sample.sunVisibility;
    this.skyMaterial.uniforms.uStarVisibility.value = sample.starVisibility;
    this.skyMaterial.uniforms.uLightningFlash.value = this.lightningFlash;
    this.skyMaterial.uniforms.uLightningDir.value.copy(this.lightningPos).normalize();

    // Scroll clouds horizontally by zonal wind and vertically by dive depth
    const windFactor = sample.windKmh / 480;
    this.windScroll.x += dt * 0.24 * windFactor;
    this.windScroll.y += dt * 0.08 * windFactor;
    const scrollY = this.depthKm * 0.24;

    for (const deck of this.cloudDecks) {
      const wrappedY = positiveModulo(deck.baseY + scrollY + DECK_SPAN * 0.5, DECK_SPAN) - DECK_SPAN * 0.5;
      deck.mesh.position.y = wrappedY;
      // Render distant decks before nearby decks for seamless layered alpha compositing
      deck.mesh.renderOrder = Math.round(90 - Math.abs(wrappedY));

      const u = deck.material.uniforms;
      u.uTime.value = elapsed;
      u.uWindOffset.value.copy(this.windScroll);
      u.uCloudOpacity.value = sample.cloudOpacity;
      u.uSunStrength.value = 0.25 + sample.sunVisibility * 0.75;
      u.uCloudColorA.value.copy(sample.cloudColorA);
      u.uCloudColorB.value.copy(sample.cloudColorB);
      u.uFogColor.value.copy(sample.fogColor);
      u.uFogDensity.value = sample.fogDensity;
      u.uHeadlightDir.value.copy(this.headlightDir);
      u.uHeadlightStrength.value = sample.headlightStrength;
      u.uLightningPos.value.copy(this.lightningPos);
      u.uLightningFlash.value = this.lightningFlash;
    }

    for (const wallMat of this.wallMaterials) {
      const u = wallMat.uniforms;
      u.uTime.value = elapsed;
      u.uWindOffset.value.copy(this.windScroll);
      u.uCloudOpacity.value = sample.cloudOpacity * 0.75;
      u.uSunStrength.value = 0.22 + sample.sunVisibility * 0.72;
      u.uCloudColorA.value.copy(sample.cloudColorA);
      u.uCloudColorB.value.copy(sample.cloudColorB);
      u.uFogColor.value.copy(sample.fogColor);
      u.uFogDensity.value = sample.fogDensity;
      u.uHeadlightDir.value.copy(this.headlightDir);
      u.uHeadlightStrength.value = sample.headlightStrength * 0.7;
      u.uLightningPos.value.copy(this.lightningPos);
      u.uLightningFlash.value = this.lightningFlash;
    }

    this.updateParticles(dt, sample, depthVelocity);

    this.telemetryAccum += dt;
    if (this.telemetryAccum >= 0.07) {
      this.telemetryAccum = 0;
      this.callbacks.onTelemetry(sample, this.diveMode, this.lightningFlash > 0.08);
    }
  }

  private updateParticles(dt: number, sample: AtmosphereSample, depthVelocity: number): void {
    const posAttr = this.particlePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = this.particlePoints.geometry.getAttribute('color') as THREE.BufferAttribute;
    const pos = this.particlePositions;
    const col = this.particleColors;
    const count = this.particleSpeedFactors.length;

    const windVx = (sample.windKmh / 120) * 6.5;
    const windVz = (sample.windKmh / 120) * 2.2;
    const vertVel = depthVelocity * 0.42 + (sample.dangerLevel > 0.2 ? 3.5 : 1.5);

    const hl = sample.headlightStrength;
    const danger = sample.dangerLevel;

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const spd = this.particleSpeedFactors[i];

      let x = pos[idx] - windVx * spd * dt;
      let y = pos[idx + 1] + vertVel * spd * dt;
      let z = pos[idx + 2] - windVz * spd * dt;

      if (x < -28) x += 56;
      if (x > 28) x -= 56;
      if (y < -24) y += 48;
      if (y > 24) y -= 48;
      if (z < -28) z += 56;
      if (z > 28) z -= 56;

      pos[idx] = x;
      pos[idx + 1] = y;
      pos[idx + 2] = z;

      // Dynamic particle tint: sunlit crystals -> headlight-lit rain/hail -> thermal embers
      let r = sample.cloudColorA.r * (0.45 + sample.sunVisibility * 0.45);
      let g = sample.cloudColorA.g * (0.45 + sample.sunVisibility * 0.45);
      let b = sample.cloudColorA.b * (0.45 + sample.sunVisibility * 0.45);

      if (hl > 0.02) {
        this.tempVec.set(x, y, z).normalize();
        const dot = this.tempVec.dot(this.headlightDir);
        const cone = Math.max(0, (dot - 0.68) / 0.32);
        const beam = cone * hl;
        r += beam * 0.85;
        g += beam * 0.94;
        b += beam * 1.05;
      }

      if (this.lightningFlash > 0.05) {
        r += this.lightningFlash * 0.4;
        g += this.lightningFlash * 0.5;
        b += this.lightningFlash * 0.7;
      }

      if (danger > 0.05) {
        r += danger * 0.78;
        g += danger * 0.24;
        b += danger * 0.08;
      }

      col[idx] = Math.min(1.4, r);
      col[idx + 1] = Math.min(1.4, g);
      col[idx + 2] = Math.min(1.4, b);
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.targetYaw -= dx * 0.0045;
    this.targetPitch = Math.max(-1.42, Math.min(1.42, this.targetPitch - dy * 0.0045));
  };

  private readonly handlePointerUp = (): void => {
    this.isDragging = false;
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const maxKm = DIVE_ATMOSPHERE_DATA[this.bodyId].maxDepthKm;
    this.diveMode = 'hover';
    this.targetDepthKm = Math.max(0, Math.min(maxKm, this.targetDepthKm + e.deltaY * 0.14));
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
    const domEl = this.context.engine.domElement;
    domEl.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    domEl.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);

    this.pressedKeys.clear();
    this.cloudDecks.length = 0;
    this.wallMaterials.length = 0;

    if (this.particlePoints) {
      const mat = this.particlePoints.material as THREE.PointsMaterial;
      mat.map?.dispose();
    }

    disposeObject3D(this.scene, this.context.assetLoader.getCachedTextures());
  }
}
