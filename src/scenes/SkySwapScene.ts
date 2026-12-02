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
import nightCloudsVertShader from '../shaders/nightClouds.vert.glsl?raw';
import nightCloudsFragShader from '../shaders/nightClouds.frag.glsl?raw';
import skySwapPlanetVertShader from '../shaders/skySwapPlanet.vert.glsl?raw';
import skySwapPlanetFragShader from '../shaders/skySwapPlanet.frag.glsl?raw';
import saturnRingVertShader from '../shaders/saturnRing.vert.glsl?raw';
import skySwapSaturnRingFragShader from '../shaders/skySwapSaturnRing.frag.glsl?raw';
import nightWaterVertShader from '../shaders/nightWater.vert.glsl?raw';
import nightWaterFragShader from '../shaders/nightWater.frag.glsl?raw';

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

export type SkySwapPreset = 'horizonRise' | 'zenithVista';

export interface SkySwapCallbacks {
  onTelemetry: (snapshot: SkySwapSnapshot) => void;
}

const SKY_DISTANCE = 1500;
const CAMERA_EYE_Y = 13.5;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function createCoastalRockNormalMap(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const ax = Math.cos(u * Math.PI * 2);
      const ay = Math.sin(u * Math.PI * 2);
      const az = Math.cos(v * Math.PI * 2);
      const aw = Math.sin(v * Math.PI * 2);

      const crag = ridged3D(ax * 3.8 + 1.2, ay * 3.8, az * 3.8 + aw * 1.4, 3);
      const grain = fbm3D(ax * 9.5, ay * 9.5 + aw * 2.1, az * 9.5, 2);
      heights[y * size + x] = crag * 0.68 + grain * 0.32;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const strength = 3.8;

  for (let y = 0; y < size; y++) {
    const y0 = (y - 1 + size) % size;
    const y1 = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const x0 = (x - 1 + size) % size;
      const x1 = (x + 1) % size;
      const dx = (heights[y * size + x1] - heights[y * size + x0]) * strength;
      const dy = (heights[y1 * size + x] - heights[y0 * size + x]) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      img.data[idx] = clampByte((-dx * inv * 0.5 + 0.5) * 255);
      img.data[idx + 1] = clampByte((-dy * inv * 0.5 + 0.5) * 255);
      img.data[idx + 2] = clampByte((inv * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 18);
  tex.anisotropy = anisotropy;
  return tex;
}

export class SkySwapScene extends BaseScene {
  readonly id = 'skyswap' as const;
  readonly camera: THREE.PerspectiveCamera;

  private readonly callbacks: SkySwapCallbacks;
  private context!: SceneContext;

  private skyMaterial!: THREE.ShaderMaterial;
  private cloudMaterial!: THREE.ShaderMaterial;
  private waterMaterial!: THREE.ShaderMaterial;
  private waterMesh!: THREE.Mesh;

  private reflectionTarget: THREE.WebGLRenderTarget | null = null;
  private reflectionCamera!: THREE.PerspectiveCamera;
  private readonly waterClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.15);
  private readonly reflectMatrix = new THREE.Matrix4();

  private rockNormalMap: THREE.CanvasTexture | null = null;
  private townLightsTex: THREE.CanvasTexture | null = null;

  private planetTerrainLight!: THREE.DirectionalLight;
  private coastalAmbient!: THREE.HemisphereLight;
  private lighthouseBeams: THREE.Group | null = null;

  private planetAnchor!: THREE.Group;
  private currentBodyGroup: THREE.Group | null = null;
  private currentSpinMesh: THREE.Mesh | null = null;
  private currentPlanetMat: THREE.ShaderMaterial | null = null;
  private currentRingMat: THREE.ShaderMaterial | null = null;

  private readonly terrainMistUniforms = {
    uBodyGlowColor: { value: new THREE.Color(0xcbd5e1) },
    uBodyGlowStrength: { value: 0.28 },
  };

  private activeBodyId: SkySwapBodyId = 'moon';
  private phaseAngleDeg = 132;
  private elevationDeg = 14;

  private camYaw = 0;
  private camPitch = 0.20;
  private targetYaw = 0;
  private targetPitch = 0.20;
  private isDragging = false;
  private lastX = 0;
  private lastY = 0;

  private readonly bodyDir = new THREE.Vector3(0, 0.24, -0.97).normalize();
  private readonly sunDir = new THREE.Vector3();
  private readonly glowColor = new THREE.Color();

  constructor(callbacks: SkySwapCallbacks) {
    super();
    this.callbacks = callbacks;
    this.camera = new THREE.PerspectiveCamera(
      55,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.2,
      5000,
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(0, CAMERA_EYE_Y, 0);

    this.reflectionCamera = new THREE.PerspectiveCamera(
      76,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.2,
      5000,
    );
    this.reflectionCamera.rotation.order = 'YXZ';
  }

  mount(context: SceneContext, params?: SceneSwitchParams): void {
    this.context = context;

    if (params?.bodyId && params.bodyId in SKY_SWAP_BY_ID) {
      this.activeBodyId = params.bodyId as SkySwapBodyId;
    }

    this.initReflectionTarget(context.qualityManager.getTier());
    this.buildSkyAndClouds();
    this.buildCoastalTerrainSeaAndLighthouse();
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

  private getReflectionScale(tier: QualityTier): number {
    return tier === 'eco' ? 0.45 : 0.62;
  }

  private initReflectionTarget(tier: QualityTier): void {
    const scale = this.getReflectionScale(tier);
    const rw = Math.max(256, Math.round(window.innerWidth * scale));
    const rh = Math.max(160, Math.round(window.innerHeight * scale));
    this.reflectionTarget?.dispose();
    this.reflectionTarget = new THREE.WebGLRenderTarget(rw, rh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: true,
    });
  }

  private buildSkyAndClouds(): void {
    const milkyWay = this.context.assetLoader.getTexture('milkyWay');
    const skyGeo = new THREE.SphereGeometry(3200, 44, 30);
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uMilkyWayMap: { value: milkyWay ?? null },
        uHasMilkyWay: { value: milkyWay ? 1.0 : 0.0 },
        uBodyDir: { value: new THREE.Vector3(0, 0.24, -0.97) },
        uBodyGlowColor: { value: new THREE.Color(0xcbd5e1) },
        uBodyGlowStrength: { value: 0.28 },
        uTime: { value: 0.0 },
      },
      vertexShader: skySwapSkyVertShader,
      fragmentShader: skySwapSkyFragShader,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMaterial));

    // Earth atmospheric cloud deck strictly IN FRONT of sky planets (r = 680 < SKY_DISTANCE = 1500)
    const cloudGeo = new THREE.SphereGeometry(680, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.54);
    this.cloudMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBodyDir: { value: new THREE.Vector3(0, 0.24, -0.97) },
        uBodyGlowColor: { value: new THREE.Color(0xcbd5e1) },
        uBodyGlowStrength: { value: 0.28 },
      },
      vertexShader: nightCloudsVertShader,
      fragmentShader: nightCloudsFragShader,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const cloudMesh = new THREE.Mesh(cloudGeo, this.cloudMaterial);
    cloudMesh.renderOrder = 2;
    this.scene.add(cloudMesh);
  }

  private sampleCoastalElevation(x: number, z: number): number {
    // Immediate rocky overlook under camera -> drops steeply into ocean bay
    const overlookDist = Math.hypot(x * 0.65, z + 8);
    const bluff = Math.max(0, 1 - smoothstep(14, 48, overlookDist)) * 10.2;

    const absX = Math.abs(x);
    const bayClearance = smoothstep(50, 165, absX);
    const zBand = smoothstep(-22, -135, z) * (1 - smoothstep(-380, -590, z));
    const ridgeNoise = ridged3D(x * 0.0085 + 1.4, 0.4, z * 0.0085 - 2.1, 3);
    const cragNoise = ridged3D(x * 0.024 - 2.2, 1.8, z * 0.024 + 0.9, 2) * 14.0;
    const detailNoise = fbm3D(x * 0.032, 1.1, z * 0.032, 3) * 8.5;
    const headlandHeight = bayClearance * zBand * (16 + ridgeNoise * 62 + cragNoise);

    // Jagged coastal sea stacks jutting from water off the western & eastern headlands
    const stack1 = Math.exp(-(Math.pow((x + 56) / 13, 2) + Math.pow((z + 118) / 13, 2))) * 20;
    const stack2 = Math.exp(-(Math.pow((x - 68) / 15, 2) + Math.pow((z + 150) / 15, 2))) * 17;

    // Distant hazy outer fjord ridges
    const farIslands =
      smoothstep(185, 380, absX) *
      smoothstep(-410, -560, z) *
      (ridged3D(x * 0.011 - 3.0, 0.2, z * 0.011, 3) * 32);

    const floor = -4.2 + detailNoise * 0.25;
    return floor + bluff + headlandHeight + stack1 + stack2 + farIslands;
  }

  private attachCoastalMistShader(mat: THREE.MeshStandardMaterial): void {
    mat.customProgramCacheKey = () => 'skyswap-coastal-mist-v1';
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.terrainMistUniforms);

      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'varying vec3 vCoastWorldPos;\nvoid main() {')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvCoastWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform vec3 uBodyGlowColor;
          uniform float uBodyGlowStrength;
          varying vec3 vCoastWorldPos;
          `,
        )
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          float coastDist = length(vCoastWorldPos - cameraPosition);
          float lowMist = exp(-max(0.0, vCoastWorldPos.y) * 0.032);
          float mistAmt = clamp(1.0 - exp(-coastDist * 0.0026 * (0.45 + 0.92 * lowMist)), 0.0, 0.92);
          vec3 marineMist = vec3(0.022, 0.048, 0.098) + uBodyGlowColor * uBodyGlowStrength * 0.065;
          outgoingLight = mix(outgoingLight, marineMist, mistAmt);
          #include <opaque_fragment>
          `,
        );
    };
  }

  private buildCoastalTerrainSeaAndLighthouse(): void {
    const maxAniso = Math.min(
      this.context.engine.getHardwareMaxAnisotropy(),
      this.context.qualityManager.getConfig().anisotropy,
    );
    this.rockNormalMap = createCoastalRockNormalMap(maxAniso);

    // Night ocean bay with real-time planar mirror reflection + 7-octave Gerstner swells
    const waterGeo = new THREE.PlaneGeometry(4600, 2600, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    waterGeo.translate(0, 0, -1300);

    this.waterMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uReflectMatrix: { value: this.reflectMatrix },
        uReflectionMap: { value: this.reflectionTarget?.texture ?? null },
        uHasReflection: { value: this.reflectionTarget ? 1.0 : 0.0 },
        uBodyDir: { value: new THREE.Vector3(0, 0.24, -0.97) },
        uBodyTint: { value: new THREE.Color(0xcbd5e1) },
        uReflectionStrength: { value: 0.4 },
        uReflectionSpread: { value: 0.15 },
      },
      vertexShader: nightWaterVertShader,
      fragmentShader: nightWaterFragShader,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMaterial);
    this.scene.add(this.waterMesh);

    // High-resolution coastal rock ridges & sea stacks
    const landGeo = new THREE.PlaneGeometry(980, 720, 160, 120);
    landGeo.rotateX(-Math.PI / 2);
    landGeo.translate(0, 0, -320);

    const pos = landGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this.sampleCoastalElevation(x, z));
    }
    landGeo.computeVertexNormals();

    const landMat = new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      normalMap: this.rockNormalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.84,
      metalness: 0.04,
      fog: false,
    });
    this.attachCoastalMistShader(landMat);
    this.scene.add(new THREE.Mesh(landGeo, landMat));

    // Scale Anchor: Micro Coastal Lighthouse perched on visible western headland spur (-78, -126)
    const lx = -78;
    const lz = -126;
    const ly = this.sampleCoastalElevation(lx, lz);
    const lhGroup = new THREE.Group();
    lhGroup.position.set(lx, ly - 0.5, lz);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x162033,
      roughness: 0.88,
      metalness: 0.08,
    });
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.55, 11.5, 14), stoneMat);
    tower.position.y = 5.75;
    lhGroup.add(tower);

    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.3, 0.6, 14), stoneMat);
    gallery.position.y = 11.6;
    lhGroup.add(gallery);

    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.85, 1.4, 12),
      new THREE.MeshBasicMaterial({ color: 0xffd27d }),
    );
    lantern.position.y = 12.6;
    lhGroup.add(lantern);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.2, 1.3, 12), stoneMat);
    roof.position.y = 13.9;
    lhGroup.add(roof);

    // Dual soft-fading volumetric lighthouse beams (no hard cone tip cap)
    this.lighthouseBeams = new THREE.Group();
    this.lighthouseBeams.position.y = 12.6;
    const beamLen = 84;
    const beamGeo = new THREE.ConeGeometry(6.2, beamLen, 20, 1, true);
    beamGeo.translate(0, -beamLen / 2, 0);
    beamGeo.rotateX(Math.PI / 2);
    const beamMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vViewNorm;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewNorm = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vViewNorm;
        varying vec3 vViewDir;
        void main() {
          float axialFade = pow(clamp(vUv.y, 0.0, 1.0), 2.1) * smoothstep(1.0, 0.92, vUv.y);
          float edgeSoft = pow(abs(dot(normalize(vViewNorm), normalize(vViewDir))), 1.75);
          float alpha = axialFade * edgeSoft * 0.24;
          gl_FragColor = vec4(vec3(1.0, 0.88, 0.62) * alpha, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beamA = new THREE.Mesh(beamGeo, beamMat);
    const beamB = new THREE.Mesh(beamGeo, beamMat);
    beamB.rotation.y = Math.PI;
    this.lighthouseBeams.add(beamA);
    this.lighthouseBeams.add(beamB);
    lhGroup.add(this.lighthouseBeams);

    this.scene.add(lhGroup);

    // Distant harbor & village lights for crisp human scale
    const lightSpots = [
      [-98, -162],
      [-108, -172],
      [-118, -184],
      [-84, -142],
      [-132, -204],
      [-146, -225],
      [-76, -135],
      [-124, -192],
      [94, -175],
      [106, -184],
      [118, -205],
      [84, -158],
      [135, -225],
      [148, -248],
      [112, -192],
      [98, -168],
      [126, -214],
      [-140, -218],
    ];
    const townPositions = new Float32Array(lightSpots.length * 3);
    lightSpots.forEach(([tx, tz], idx) => {
      const ty = Math.max(1.2, this.sampleCoastalElevation(tx, tz) + 0.9);
      townPositions[idx * 3] = tx;
      townPositions[idx * 3 + 1] = ty;
      townPositions[idx * 3 + 2] = tz;
    });
    const townGeo = new THREE.BufferGeometry();
    townGeo.setAttribute('position', new THREE.BufferAttribute(townPositions, 3));
    this.townLightsTex = createStarSpriteTexture();
    const townMat = new THREE.PointsMaterial({
      color: 0xfbbf24,
      size: 2.6,
      map: this.townLightsTex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      depthWrite: false,
    });
    this.scene.add(new THREE.Points(townGeo, townMat));
  }

  private buildLighting(): void {
    // Soft directional planet-shine rim light grazing coastal cliff facets
    this.planetTerrainLight = new THREE.DirectionalLight(0xcbd5e1, 0.55);
    this.scene.add(this.planetTerrainLight);

    this.coastalAmbient = new THREE.HemisphereLight(0x1a3058, 0x040812, 0.24);
    this.scene.add(this.coastalAmbient);
  }

  private rebuildBodyMesh(): void {
    if (this.currentBodyGroup) {
      this.planetAnchor.remove(this.currentBodyGroup);
      disposeObject3D(this.currentBodyGroup, this.context.assetLoader.getCachedTextures());
      this.currentBodyGroup = null;
    }
    this.currentSpinMesh = null;
    this.currentPlanetMat = null;
    this.currentRingMat = null;

    const spec = SKY_SWAP_BY_ID[this.activeBodyId];
    const radius = SKY_DISTANCE * ((spec.diameterKm * 0.5) / MOON_DISTANCE_KM);

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.x = THREE.MathUtils.degToRad(spec.ringPitchDeg ?? 0);
    tiltGroup.rotation.z = THREE.MathUtils.degToRad(spec.tiltDeg);

    const sphereGeo = new THREE.SphereGeometry(radius, 72, 54);
    const mapTex = this.context.assetLoader.getTexture(spec.textureSlot);
    const normTex = spec.normalSlot
      ? this.context.assetLoader.getTexture(spec.normalSlot)
      : undefined;

    this.currentPlanetMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: mapTex ?? null },
        uNormalMap: { value: normTex ?? null },
        uHasMap: { value: mapTex ? 1.0 : 0.0 },
        uHasNormalMap: { value: normTex ? 1.0 : 0.0 },
        uNormalScale: { value: 0.55 },
        uSunDir: { value: new THREE.Vector3(0.7, 0.2, 0.6).normalize() },
        uLimbColor: { value: new THREE.Color(spec.limbAtmoColor) },
        uLimbStrength: { value: spec.limbAtmoStrength },
        uBodyDir: { value: this.bodyDir },
        uBodyGlowColor: { value: new THREE.Color(spec.glowColor) },
        uBodyGlowStrength: { value: 0.28 },
      },
      vertexShader: skySwapPlanetVertShader,
      fragmentShader: skySwapPlanetFragShader,
    });
    const sphereMesh = new THREE.Mesh(sphereGeo, this.currentPlanetMat);
    tiltGroup.add(sphereMesh);
    this.currentSpinMesh = sphereMesh;

    if (spec.hasRings && spec.ringInnerFactor && spec.ringOuterFactor) {
      const innerR = radius * spec.ringInnerFactor;
      const outerR = radius * spec.ringOuterFactor;
      const ringGeo = new THREE.RingGeometry(innerR, outerR, 180);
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
            uBodyDir: { value: this.bodyDir },
            uBodyGlowColor: { value: new THREE.Color(spec.glowColor) },
            uBodyGlowStrength: { value: 0.28 },
          },
          vertexShader: saturnRingVertShader,
          fragmentShader: skySwapSaturnRingFragShader,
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

    const litFrac = (1 - Math.cos(phaseRad)) * 0.5;
    const horizonVisible = smoothstep(-5, 6, this.elevationDeg);
    const scaleNorm = Math.min(1, spec.diameterKm / 139820);
    const angularScale = Math.pow(scaleNorm, 0.48);
    const glowStrength = (0.09 + angularScale * 0.25) * (0.22 + 0.78 * litFrac) * horizonVisible;

    this.glowColor.set(spec.glowColor);

    if (this.currentPlanetMat) {
      this.currentPlanetMat.uniforms.uSunDir.value.copy(this.sunDir);
      this.currentPlanetMat.uniforms.uBodyDir.value.copy(this.bodyDir);
      this.currentPlanetMat.uniforms.uBodyGlowColor.value.copy(this.glowColor);
      this.currentPlanetMat.uniforms.uBodyGlowStrength.value = glowStrength;
    }

    if (this.currentRingMat) {
      this.currentRingMat.uniforms.uSaturnCenter.value.copy(this.planetAnchor.position);
      this.currentRingMat.uniforms.uSunPosition.value
        .copy(this.planetAnchor.position)
        .addScaledVector(this.sunDir, 2500);
      this.currentRingMat.uniforms.uBodyDir.value.copy(this.bodyDir);
      this.currentRingMat.uniforms.uBodyGlowColor.value.copy(this.glowColor);
      this.currentRingMat.uniforms.uBodyGlowStrength.value = glowStrength;
    }

    this.skyMaterial.uniforms.uBodyDir.value.copy(this.bodyDir);
    this.skyMaterial.uniforms.uBodyGlowColor.value.copy(this.glowColor);
    this.skyMaterial.uniforms.uBodyGlowStrength.value = glowStrength;

    this.cloudMaterial.uniforms.uBodyDir.value.copy(this.bodyDir);
    this.cloudMaterial.uniforms.uBodyGlowColor.value.copy(this.glowColor);
    this.cloudMaterial.uniforms.uBodyGlowStrength.value = 0.25 + glowStrength * 1.45;

    this.terrainMistUniforms.uBodyGlowColor.value.copy(this.glowColor);
    this.terrainMistUniforms.uBodyGlowStrength.value = glowStrength;

    this.planetTerrainLight.position.copy(this.bodyDir).multiplyScalar(300);
    this.planetTerrainLight.color.copy(this.glowColor);
    this.planetTerrainLight.intensity = (0.22 + angularScale * 0.75) * (0.2 + 0.8 * litFrac) * horizonVisible;

    this.waterMaterial.uniforms.uBodyDir.value.copy(this.bodyDir);
    this.waterMaterial.uniforms.uBodyTint.value.copy(this.glowColor);
    this.waterMaterial.uniforms.uReflectionSpread.value = Math.min(1, angularScale * 0.92);
    this.waterMaterial.uniforms.uReflectionStrength.value =
      (0.24 + angularScale * 0.48) * (0.16 + 0.84 * litFrac) * horizonVisible;
  }

  private renderPlanarReflection(): void {
    const renderer = this.context.engine.renderer;
    if (!renderer || !this.reflectionTarget) return;

    // Position reflectionCamera at mirror image of main camera across y = 0, aiming cleanly over bay + rising sky
    this.reflectionCamera.position.set(0, -CAMERA_EYE_Y, 0);
    const reflPitch = Math.max(0.06, Math.min(0.42, 0.18 - this.camPitch * 0.22));
    this.reflectionCamera.rotation.set(reflPitch, this.camYaw, 0);
    this.reflectionCamera.updateMatrixWorld();
    this.reflectionCamera.matrixWorldInverse.copy(this.reflectionCamera.matrixWorld).invert();

    this.reflectMatrix.multiplyMatrices(
      this.reflectionCamera.projectionMatrix,
      this.reflectionCamera.matrixWorldInverse,
    );

    const prevTarget = renderer.getRenderTarget();
    const prevClip = renderer.clippingPlanes;

    this.waterMesh.visible = false;
    renderer.clippingPlanes = [this.waterClipPlane];
    try {
      renderer.setRenderTarget(this.reflectionTarget);
      renderer.clear();
      renderer.render(this.scene, this.reflectionCamera);
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.clippingPlanes = prevClip;
      this.waterMesh.visible = true;
    }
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

  applyViewPreset(preset: SkySwapPreset): void {
    if (preset === 'horizonRise') {
      this.elevationDeg = 7.5;
      this.phaseAngleDeg = 128;
      this.targetYaw = 0;
      this.targetPitch = 0.16;
    } else {
      this.elevationDeg = 23;
      this.phaseAngleDeg = 138;
      this.targetYaw = 0;
      this.targetPitch = 0.34;
    }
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

    const scale = this.getReflectionScale(tier);
    const rw = Math.max(256, Math.round(window.innerWidth * scale));
    const rh = Math.max(160, Math.round(window.innerHeight * scale));
    this.reflectionTarget?.setSize(rw, rh);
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

    if (this.lighthouseBeams) {
      this.lighthouseBeams.rotation.y = elapsed * 0.42;
    }

    this.skyMaterial.uniforms.uTime.value = elapsed;
    this.cloudMaterial.uniforms.uTime.value = elapsed;
    this.waterMaterial.uniforms.uTime.value = elapsed;

    this.renderPlanarReflection();
  }

  resize(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    this.reflectionCamera.aspect = aspect;
    this.reflectionCamera.updateProjectionMatrix();

    if (this.reflectionTarget) {
      const scale = this.getReflectionScale(this.context.qualityManager.getTier());
      this.reflectionTarget.setSize(
        Math.max(256, Math.round(width * scale)),
        Math.max(160, Math.round(height * scale)),
      );
    }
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

    if (this.context.engine.renderer) {
      this.context.engine.renderer.clippingPlanes = [];
    }

    this.reflectionTarget?.dispose();
    this.reflectionTarget = null;
    this.rockNormalMap?.dispose();
    this.rockNormalMap = null;
    this.townLightsTex?.dispose();
    this.townLightsTex = null;

    this.currentBodyGroup = null;
    this.currentSpinMesh = null;
    this.currentPlanetMat = null;
    this.currentRingMat = null;
    this.lighthouseBeams = null;

    disposeObject3D(this.scene, this.context.assetLoader.getCachedTextures());
  }
}
