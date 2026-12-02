import * as THREE from 'three';
import { disposeObject3D } from '../core/dispose';
import { createStarSpriteTexture, fbm3D, ridged3D } from '../core/ProceduralTextures';
import type { QualityTier } from '../core/QualityManager';
import {
  computeAngularDiameterDeg,
  getPhaseNameCn,
  MOON_DISTANCE_KM,
  SKY_SWAP_BY_ID,
  type SkySwapBodyId,
  type SkySwapBodySpec,
} from '../data/skySwapData';
import { BaseScene, type SceneContext, type SceneSwitchParams } from './BaseScene';

import skySwapSkyVertShader from '../shaders/skySwapSky.vert.glsl?raw';
import skySwapSkyFragShader from '../shaders/skySwapSky.frag.glsl?raw';
import nightWaterVertShader from '../shaders/nightWater.vert.glsl?raw';
import nightWaterFragShader from '../shaders/nightWater.frag.glsl?raw';
import saturnRingVertShader from '../shaders/saturnRing.vert.glsl?raw';
import saturnRingFragShader from '../shaders/saturnRing.frag.glsl?raw';

export interface SkySwapSnapshot {
  bodyId: SkySwapBodyId;
  spec: SkySwapBodySpec;
  angularDiameterDeg: number;
  ringAngularSpanDeg: number | null;
  moonScaleRatio: number;
  phaseAngleDeg: number;
  phaseName: string;
  elevationDeg: number;
}

export interface SkySwapCallbacks {
  onTelemetry: (snapshot: SkySwapSnapshot) => void;
}

const SKY_DISTANCE = 1200;
const CAMERA_EYE_Y = 13.5;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class SkySwapScene extends BaseScene {
  readonly id = 'skyswap' as const;
  readonly camera: THREE.PerspectiveCamera;

  private readonly callbacks: SkySwapCallbacks;
  private context!: SceneContext;

  private skyMaterial!: THREE.ShaderMaterial;
  private skyMesh!: THREE.Mesh;
  private waterMaterial!: THREE.ShaderMaterial;
  private starsPoints: THREE.Points | null = null;
  private starsTex: THREE.CanvasTexture | null = null;
  private townLightsTex: THREE.CanvasTexture | null = null;

  private sunLight!: THREE.DirectionalLight;
  private moonShineAmbient!: THREE.HemisphereLight;
  private planetAnchor!: THREE.Group;
  private currentBodyGroup: THREE.Group | null = null;
  private currentSpinMesh: THREE.Mesh | null = null;
  private currentRingMat: THREE.ShaderMaterial | null = null;

  private activeBodyId: SkySwapBodyId = 'moon';
  private phaseAngleDeg = 135;
  private elevationDeg = 16;

  private camYaw = 0;
  private camPitch = 0.21;
  private targetYaw = 0;
  private targetPitch = 0.21;
  private isDragging = false;
  private lastX = 0;
  private lastY = 0;

  private readonly bodyDir = new THREE.Vector3(0, 0.27, -0.96).normalize();
  private readonly sunDir = new THREE.Vector3();
  private readonly glowColor = new THREE.Color();

  constructor(callbacks: SkySwapCallbacks) {
    super();
    this.callbacks = callbacks;
    this.camera = new THREE.PerspectiveCamera(
      55,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.2,
      4500,
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(0, CAMERA_EYE_Y, 0);
  }

  mount(context: SceneContext, params?: SceneSwitchParams): void {
    this.context = context;

    if (params?.bodyId && params.bodyId in SKY_SWAP_BY_ID) {
      this.activeBodyId = params.bodyId as SkySwapBodyId;
    }

    this.buildSkyAndStars();
    this.buildCoastalSilhouetteAndSea();
    this.buildLighting();

    this.planetAnchor = new THREE.Group();
    this.scene.add(this.planetAnchor);

    this.rebuildBodyMesh();
    this.syncOrbitalGeometry();

    const domEl = context.engine.domElement;
    domEl.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    domEl.addEventListener('wheel', this.handleWheel, { passive: false });

    this.emitTelemetry();
  }

  private buildSkyAndStars(): void {
    const milkyWay = this.context.assetLoader.getTexture('milkyWay');
    const skyGeo = new THREE.SphereGeometry(2800, 40, 28);
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uMilkyWayMap: { value: milkyWay ?? null },
        uHasMilkyWay: { value: milkyWay ? 1.0 : 0.0 },
        uBodyDir: { value: new THREE.Vector3(0, 0.27, -0.96) },
        uBodyGlowColor: { value: new THREE.Color(0xcbd5e1) },
        uBodyGlowStrength: { value: 0.3 },
        uTime: { value: 0.0 },
      },
      vertexShader: skySwapSkyVertShader,
      fragmentShader: skySwapSkyFragShader,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMaterial);
    this.scene.add(this.skyMesh);

    this.createStarfield(this.context.qualityManager.getConfig().starMultiplier);
  }

  private createStarfield(multiplier: number): void {
    if (this.starsPoints) {
      this.scene.remove(this.starsPoints);
      this.starsPoints.geometry.dispose();
      (this.starsPoints.material as THREE.PointsMaterial).dispose();
      this.starsPoints = null;
    }
    this.starsTex?.dispose();
    this.starsTex = createStarSpriteTexture();

    const count = Math.round(1150 * multiplier);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    let seed = 44291;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const palette = [
      new THREE.Color(0xdbeafe),
      new THREE.Color(0xffffff),
      new THREE.Color(0xfef3c7),
      new THREE.Color(0x93c5fd),
    ];

    for (let i = 0; i < count; i++) {
      const r = 1950 + rand() * 550;
      const theta = rand() * Math.PI * 2;
      const ySin = 0.03 + Math.pow(rand(), 1.15) * 0.96;
      const yCos = Math.sqrt(Math.max(0, 1 - ySin * ySin));
      positions[i * 3] = r * yCos * Math.cos(theta);
      positions[i * 3 + 1] = r * ySin;
      positions[i * 3 + 2] = r * yCos * Math.sin(theta);

      const c = palette[Math.floor(rand() * palette.length)];
      const b = 0.45 + rand() * 0.55;
      colors[i * 3] = c.r * b;
      colors[i * 3 + 1] = c.g * b;
      colors[i * 3 + 2] = c.b * b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 4.5,
      map: this.starsTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      sizeAttenuation: true,
      depthWrite: false,
    });
    this.starsPoints = new THREE.Points(geo, mat);
    this.scene.add(this.starsPoints);
  }

  private sampleCoastalElevation(x: number, z: number): number {
    // Immediate cliff overlook under observer -> drops quickly into ocean bay
    const overlookDist = Math.hypot(x * 0.65, z + 6);
    const bluff = Math.max(0, 1 - smoothstep(14, 46, overlookDist)) * 9.5;

    // Flanking western & eastern mountain headlands framing a central sea bay
    const absX = Math.abs(x);
    const bayClearance = smoothstep(52, 165, absX);
    const zBand = smoothstep(-25, -135, z) * (1 - smoothstep(-360, -560, z));
    const ridgeNoise = ridged3D(x * 0.0085 + 1.4, 0.4, z * 0.0085 - 2.1, 3);
    const detailNoise = fbm3D(x * 0.025, 1.1, z * 0.025, 2) * 8.0;
    const headlandHeight = bayClearance * zBand * (16 + ridgeNoise * 58 + detailNoise);

    // Subtle far distant horizon islands far off to the sides
    const farIslands =
      smoothstep(210, 380, absX) *
      smoothstep(-420, -540, z) *
      (ridged3D(x * 0.012 - 3.0, 0.2, z * 0.012, 2) * 24);

    const floor = -3.8 + detailNoise * 0.2;
    return floor + bluff + headlandHeight + farIslands;
  }

  private buildCoastalSilhouetteAndSea(): void {
    // Night ocean bay stretching out to true horizon
    const waterGeo = new THREE.PlaneGeometry(4200, 2200, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    waterGeo.translate(0, 0, -1100);

    this.waterMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBodyDir: { value: new THREE.Vector3(0, 0.27, -0.96) },
        uBodyTint: { value: new THREE.Color(0xcbd5e1) },
        uReflectionStrength: { value: 0.45 },
        uReflectionSpread: { value: 0.15 },
      },
      vertexShader: nightWaterVertShader,
      fragmentShader: nightWaterFragShader,
    });
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMaterial);
    this.scene.add(waterMesh);

    // Coastal ridge silhouette terrain
    const landGeo = new THREE.PlaneGeometry(920, 680, 112, 92);
    landGeo.rotateX(-Math.PI / 2);
    landGeo.translate(0, 0, -300);

    const pos = landGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this.sampleCoastalElevation(x, z));
    }
    landGeo.computeVertexNormals();

    const landMat = new THREE.MeshStandardMaterial({
      color: 0x060b16,
      roughness: 0.96,
      metalness: 0.02,
    });
    const landMesh = new THREE.Mesh(landGeo, landMat);
    this.scene.add(landMesh);

    // Tiny warm amber coastal town / lighthouse pinpricks for human scale
    const lightSpots = [
      [-92, -165],
      [-104, -172],
      [-115, -188],
      [-86, -152],
      [-136, -210],
      [-150, -230],
      [-78, -142],
      [-124, -195],
      [94, -175],
      [106, -184],
      [118, -205],
      [84, -158],
      [135, -225],
      [148, -248],
      [112, -192],
      [98, -168],
    ];
    const townPositions = new Float32Array(lightSpots.length * 3);
    lightSpots.forEach(([lx, lz], idx) => {
      const ly = Math.max(1.2, this.sampleCoastalElevation(lx, lz) + 0.8);
      townPositions[idx * 3] = lx;
      townPositions[idx * 3 + 1] = ly;
      townPositions[idx * 3 + 2] = lz;
    });
    const townGeo = new THREE.BufferGeometry();
    townGeo.setAttribute('position', new THREE.BufferAttribute(townPositions, 3));
    this.townLightsTex = createStarSpriteTexture();
    const townMat = new THREE.PointsMaterial({
      color: 0xfbbf24,
      size: 2.8,
      map: this.townLightsTex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      depthWrite: false,
    });
    this.scene.add(new THREE.Points(townGeo, townMat));
  }

  private buildLighting(): void {
    this.sunLight = new THREE.DirectionalLight(0xfff6ea, 3.15);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Gentle cool earthshine / night sky fill so dark side of planets remains subtly visible
    this.moonShineAmbient = new THREE.HemisphereLight(0x1f355c, 0x050914, 0.24);
    this.scene.add(this.moonShineAmbient);
  }

  private rebuildBodyMesh(): void {
    if (this.currentBodyGroup) {
      this.planetAnchor.remove(this.currentBodyGroup);
      disposeObject3D(this.currentBodyGroup, this.context.assetLoader.getCachedTextures());
      this.currentBodyGroup = null;
    }
    this.currentSpinMesh = null;
    this.currentRingMat = null;

    const spec = SKY_SWAP_BY_ID[this.activeBodyId];
    const radius = SKY_DISTANCE * ((spec.diameterKm * 0.5) / MOON_DISTANCE_KM);

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.x = THREE.MathUtils.degToRad(spec.ringPitchDeg ?? 0);
    tiltGroup.rotation.z = THREE.MathUtils.degToRad(spec.tiltDeg);

    const sphereGeo = new THREE.SphereGeometry(radius, 64, 48);
    const mapTex = this.context.assetLoader.getTexture(spec.textureSlot);
    const normTex = spec.normalSlot
      ? this.context.assetLoader.getTexture(spec.normalSlot)
      : undefined;

    const mat = new THREE.MeshStandardMaterial({
      map: mapTex ?? null,
      normalMap: normTex ?? null,
      normalScale: normTex ? new THREE.Vector2(0.55, 0.55) : new THREE.Vector2(1, 1),
      roughness: spec.roughness,
      metalness: 0.02,
    });
    const sphereMesh = new THREE.Mesh(sphereGeo, mat);
    tiltGroup.add(sphereMesh);
    this.currentSpinMesh = sphereMesh;

    if (spec.hasRings && spec.ringInnerFactor && spec.ringOuterFactor) {
      const innerR = radius * spec.ringInnerFactor;
      const outerR = radius * spec.ringOuterFactor;
      const ringGeo = new THREE.RingGeometry(innerR, outerR, 160);
      const posAttr = ringGeo.attributes.position;
      const uvAttr = ringGeo.attributes.uv;
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const r = Math.hypot(x, y);
        uvAttr.setXY(i, (r - innerR) / (outerR - innerR), 0.5);
      }

      if (spec.id === 'saturn') {
        this.currentRingMat = new THREE.ShaderMaterial({
          uniforms: {
            uRingMap: { value: this.context.assetLoader.getTexture('saturnRing') ?? null },
            uSunPosition: { value: new THREE.Vector3() },
            uSaturnCenter: { value: new THREE.Vector3() },
            uSaturnRadius: { value: radius },
          },
          vertexShader: saturnRingVertShader,
          fragmentShader: saturnRingFragShader,
          side: THREE.DoubleSide,
          transparent: true,
          depthWrite: false,
        });
        const ringMesh = new THREE.Mesh(ringGeo, this.currentRingMat);
        ringMesh.rotation.x = Math.PI / 2;
        tiltGroup.add(ringMesh);
      } else {
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xa5f3fc,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2;
        tiltGroup.add(ringMesh);
      }
    }

    this.currentBodyGroup = tiltGroup;
    this.planetAnchor.add(tiltGroup);
  }

  private syncOrbitalGeometry(): void {
    const spec = SKY_SWAP_BY_ID[this.activeBodyId];
    const elRad = THREE.MathUtils.degToRad(this.elevationDeg);
    const cosEl = Math.cos(elRad);
    const sinEl = Math.sin(elRad);

    this.planetAnchor.position.set(0, CAMERA_EYE_Y + sinEl * SKY_DISTANCE, -cosEl * SKY_DISTANCE);
    this.bodyDir.copy(this.planetAnchor.position).sub(this.camera.position).normalize();

    // Update Sun direction around active celestial body from phaseAngleDeg
    // 0° = New (Sun behind planet), 90° = First Quarter, 180° = Full, 270° = Last Quarter
    const phaseRad = THREE.MathUtils.degToRad(this.phaseAngleDeg);
    const toViewerZ = -this.bodyDir.z;
    const toViewerY = -this.bodyDir.y;
    this.sunDir
      .set(
        Math.sin(phaseRad),
        toViewerY * -Math.cos(phaseRad) + 0.16,
        toViewerZ * -Math.cos(phaseRad),
      )
      .normalize();

    this.sunLight.target.position.copy(this.planetAnchor.position);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.position.copy(this.planetAnchor.position).addScaledVector(this.sunDir, 600);

    if (this.currentRingMat) {
      this.currentRingMat.uniforms.uSaturnCenter.value.copy(this.planetAnchor.position);
      this.currentRingMat.uniforms.uSunPosition.value
        .copy(this.planetAnchor.position)
        .addScaledVector(this.sunDir, 2500);
    }

    // Couple sky glow and night ocean reflection spread/strength to planet size & lit phase
    const litFrac = (1 - Math.cos(phaseRad)) * 0.5;
    const horizonVisible = smoothstep(-5, 6, this.elevationDeg);
    const scaleNorm = Math.min(1, (spec.diameterKm / 139820));
    const angularScale = Math.pow(scaleNorm, 0.48);

    this.glowColor.set(spec.glowColor);
    this.skyMaterial.uniforms.uBodyDir.value.copy(this.bodyDir);
    this.skyMaterial.uniforms.uBodyGlowColor.value.copy(this.glowColor);
    this.skyMaterial.uniforms.uBodyGlowStrength.value =
      (0.10 + angularScale * 0.28) * (0.20 + 0.80 * litFrac) * horizonVisible;

    this.waterMaterial.uniforms.uBodyDir.value.copy(this.bodyDir);
    this.waterMaterial.uniforms.uBodyTint.value.copy(this.glowColor);
    this.waterMaterial.uniforms.uReflectionSpread.value = Math.min(1, angularScale * 0.92);
    this.waterMaterial.uniforms.uReflectionStrength.value =
      (0.22 + angularScale * 0.45) * (0.14 + 0.86 * litFrac) * horizonVisible;
  }

  setBody(id: SkySwapBodyId): void {
    if (this.activeBodyId === id) return;
    this.activeBodyId = id;
    this.rebuildBodyMesh();
    this.syncOrbitalGeometry();
    this.emitTelemetry();
  }

  setPhaseAngleDeg(deg: number): void {
    this.phaseAngleDeg = ((deg % 360) + 360) % 360;
    this.syncOrbitalGeometry();
    this.emitTelemetry();
  }

  setElevationDeg(deg: number): void {
    this.elevationDeg = Math.max(-4, Math.min(55, deg));
    this.syncOrbitalGeometry();
    this.emitTelemetry();
  }

  private emitTelemetry(): void {
    const spec = SKY_SWAP_BY_ID[this.activeBodyId];
    const angularDiameterDeg = computeAngularDiameterDeg(spec.diameterKm);
    const ringAngularSpanDeg =
      spec.hasRings && spec.ringOuterFactor
        ? computeAngularDiameterDeg(spec.diameterKm * spec.ringOuterFactor)
        : null;
    const moonScaleRatio = spec.diameterKm / SKY_SWAP_BY_ID.moon.diameterKm;

    this.callbacks.onTelemetry({
      bodyId: this.activeBodyId,
      spec,
      angularDiameterDeg,
      ringAngularSpanDeg,
      moonScaleRatio,
      phaseAngleDeg: this.phaseAngleDeg,
      phaseName: getPhaseNameCn(this.phaseAngleDeg),
      elevationDeg: this.elevationDeg,
    });
  }

  override onQualityChange(tier: QualityTier): void {
    const config = this.context.qualityManager.getConfig();
    const maxAniso = Math.min(this.context.engine.getHardwareMaxAnisotropy(), config.anisotropy);
    this.context.assetLoader.updateAnisotropy(maxAniso);
    this.createStarfield(tier === 'eco' ? 0.7 : 1.0);
  }

  update(dt: number, elapsed: number): void {
    const damp = 1 - Math.exp(-10 * dt);
    this.camYaw += (this.targetYaw - this.camYaw) * damp;
    this.camPitch += (this.targetPitch - this.camPitch) * damp;
    this.camera.rotation.set(this.camPitch, this.camYaw, 0);

    if (this.currentSpinMesh) {
      const spec = SKY_SWAP_BY_ID[this.activeBodyId];
      this.currentSpinMesh.rotation.y += spec.rotationRate * dt;
    }

    this.skyMaterial.uniforms.uTime.value = elapsed;
    this.waterMaterial.uniforms.uTime.value = elapsed;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.isDragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;

    this.targetYaw = Math.max(-1.12, Math.min(1.12, this.targetYaw + dx * 0.0032));
    this.targetPitch = Math.max(-0.14, Math.min(1.18, this.targetPitch + dy * 0.0032));
  };

  private readonly handlePointerUp = (): void => {
    this.isDragging = false;
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.setElevationDeg(this.elevationDeg - e.deltaY * 0.025);
  };

  dispose(): void {
    const domEl = this.context.engine.domElement;
    domEl.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    domEl.removeEventListener('wheel', this.handleWheel);

    this.starsTex?.dispose();
    this.starsTex = null;
    this.townLightsTex?.dispose();
    this.townLightsTex = null;
    this.currentBodyGroup = null;
    this.currentSpinMesh = null;
    this.currentRingMat = null;

    disposeObject3D(this.scene, this.context.assetLoader.getCachedTextures());
  }
}
