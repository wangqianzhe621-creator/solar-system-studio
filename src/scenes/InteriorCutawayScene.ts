import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { disposeObject3D } from '../core/dispose';
import { createStarSpriteTexture } from '../core/ProceduralTextures';
import type { QualityTier } from '../core/QualityManager';
import {
  INTERIOR_DATA,
  type InteriorLayerData,
  type InteriorStyle,
  type PlanetInteriorSpec,
} from '../data/interiorData';
import { BaseScene, type SceneContext, type SceneSwitchParams } from './BaseScene';

import interiorVertShader from '../shaders/interiorLayer.vert.glsl?raw';
import interiorFragShader from '../shaders/interiorLayer.frag.glsl?raw';

const BASE_RADIUS = 5.0;
const MAX_CUT_ANGLE_RAD = THREE.MathUtils.degToRad(120);
const DEFAULT_CUT_ANGLE_RAD = THREE.MathUtils.degToRad(90);

const STYLE_INDEX: Record<InteriorStyle, number> = {
  crust: 0,
  mantle: 1,
  molten: 2,
  metallic: 3,
  gas: 4,
  solar: 5,
};

export interface InteriorSceneCallbacks {
  onSpecLoaded: (spec: PlanetInteriorSpec, initialLayer: InteriorLayerData) => void;
  onLayerHover: (layer: InteriorLayerData | null) => void;
  onLayerSelect: (layer: InteriorLayerData) => void;
  onCutAngleSync?: (deg: number) => void;
}

interface LayerNode {
  index: number;
  data: InteriorLayerData;
  group: THREE.Group;
  materials: THREE.ShaderMaterial[];
  sweepingWall: THREE.Mesh | null;
  capMeshes: THREE.Mesh[];
  currentOffset: number;
  currentHighlight: number;
}

interface HitTargetMeta {
  layerIndex: number;
  clipMode: 0 | 1 | 2;
}

function createMeridianCapGeometry(
  innerR: number,
  outerR: number,
  angularSegs = 40,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= angularSegs; i++) {
    const t = i / angularSegs;
    const phi = t * (Math.PI * 0.5);
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    // Inner vertex
    positions.push(0, innerR * sinP, innerR * cosP);
    normals.push(1, 0, 0);
    uvs.push(t, 0);

    // Outer vertex
    positions.push(0, outerR * sinP, outerR * cosP);
    normals.push(1, 0, 0);
    uvs.push(t, 1);
  }

  for (let i = 0; i < angularSegs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c);
    indices.push(b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createEquatorialCapGeometry(
  innerR: number,
  outerR: number,
  maxAngleRad: number,
  angularSegs = 56,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= angularSegs; i++) {
    const t = i / angularSegs;
    const az = t * maxAngleRad;
    const sinA = Math.sin(az);
    const cosA = Math.cos(az);

    positions.push(innerR * sinA, 0, innerR * cosA);
    normals.push(0, 1, 0);
    uvs.push(t, 0);

    positions.push(outerR * sinA, 0, outerR * cosA);
    normals.push(0, 1, 0);
    uvs.push(t, 1);
  }

  for (let i = 0; i < angularSegs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c);
    indices.push(b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export class InteriorCutawayScene extends BaseScene {
  readonly id = 'interior' as const;
  readonly camera: THREE.PerspectiveCamera;

  private readonly callbacks: InteriorSceneCallbacks;
  private context!: SceneContext;
  private controls!: OrbitControls;
  private spec!: PlanetInteriorSpec;

  private readonly layers: LayerNode[] = [];
  private readonly hitTargets: THREE.Mesh[] = [];
  private readonly hitMeta = new WeakMap<THREE.Object3D, HitTargetMeta>();
  private starsPoints: THREE.Points | null = null;

  private targetCutAngle = DEFAULT_CUT_ANGLE_RAD;
  private currentCutAngle = 0;
  private isIntroAnimating = true;
  private introElapsed = 0;
  private readonly introDuration = 0.85;

  private targetExplode = 0;
  private currentExplode = 0;
  private readonly explodeDir = new THREE.Vector3(0.74, 0.44, 0.74).normalize();

  private hoveredIndex: number | null = null;
  private externalHoverIndex: number | null = null;
  private selectedIndex = 0;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly localHitPt = new THREE.Vector3();
  private downX = 0;
  private downY = 0;

  constructor(callbacks: InteriorSceneCallbacks) {
    super();
    this.callbacks = callbacks;
    this.camera = new THREE.PerspectiveCamera(
      42,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      800,
    );
    this.camera.position.set(10.6, 5.8, 12.2);
  }

  mount(context: SceneContext, params?: SceneSwitchParams): void {
    this.context = context;
    const bodyId = params?.bodyId && INTERIOR_DATA[params.bodyId] ? params.bodyId : 'earth';
    this.spec = INTERIOR_DATA[bodyId];

    this.controls = new OrbitControls(this.camera, context.engine.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 6.2;
    this.controls.maxDistance = 26;
    this.controls.target.set(0, 0, 0);
    this.controls.update();

    this.setupStudioBackdrop();
    this.setupLighting();
    this.buildPlanetLayers();
    this.buildOptionalDecorations(bodyId);

    // Default selection highlights the most iconic deep interior layer (usually outer core / metallic H)
    this.selectedIndex = this.layers.length > 2 ? 1 : 0;
    const initialLayer = this.layers[this.selectedIndex].data;
    this.callbacks.onSpecLoaded(this.spec, initialLayer);

    const domEl = context.engine.domElement;
    domEl.addEventListener('pointerdown', this.handlePointerDown);
    domEl.addEventListener('pointermove', this.handlePointerMove);
    domEl.addEventListener('pointerup', this.handlePointerUp);
  }

  private setupStudioBackdrop(): void {
    const milkyWayTex = this.context.assetLoader.getTexture('milkyWay');
    if (milkyWayTex) {
      const domeGeo = new THREE.SphereGeometry(320, 32, 24);
      const domeMat = new THREE.MeshBasicMaterial({
        map: milkyWayTex,
        color: 0x3b4a68,
        side: THREE.BackSide,
        depthWrite: false,
      });
      this.scene.add(new THREE.Mesh(domeGeo, domeMat));
    }

    this.createStarfield(this.context.qualityManager.getConfig().starMultiplier);
  }

  private createStarfield(multiplier: number): void {
    if (this.starsPoints) {
      this.scene.remove(this.starsPoints);
      this.starsPoints.geometry.dispose();
      const mat = this.starsPoints.material as THREE.PointsMaterial;
      mat.map?.dispose();
      mat.dispose();
      this.starsPoints = null;
    }

    const starCount = Math.round(1200 * multiplier);
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const palette = [
      new THREE.Color(0xcbdfff),
      new THREE.Color(0xffffff),
      new THREE.Color(0xfff1d6),
    ];

    for (let i = 0; i < starCount; i++) {
      const r = 110 + Math.random() * 170;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);

      const col = palette[Math.floor(Math.random() * palette.length)];
      const brightness = 0.45 + Math.random() * 0.5;
      colors[i * 3] = col.r * brightness;
      colors[i * 3 + 1] = col.g * brightness;
      colors[i * 3 + 2] = col.b * brightness;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 1.15,
      map: createStarSpriteTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      sizeAttenuation: true,
      depthWrite: false,
    });

    this.starsPoints = new THREE.Points(geo, mat);
    this.scene.add(this.starsPoints);
  }

  private setupLighting(): void {
    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.2);
    keyLight.position.set(14, 12, 12);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.9);
    fillLight.position.set(-14, 6, 8);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.75);
    rimLight.position.set(-6, 10, -14);
    this.scene.add(rimLight);

    this.scene.add(new THREE.AmbientLight(0x334155, 0.5));
  }

  private createLayerShaderMaterial(
    layer: InteriorLayerData,
    clipMode: 0 | 1 | 2,
    useSurfaceMap: boolean,
    side: THREE.Side,
  ): THREE.ShaderMaterial {
    const surfaceTex =
      useSurfaceMap && layer.outerTextureSlot
        ? this.context.assetLoader.getTexture(layer.outerTextureSlot)
        : undefined;

    return new THREE.ShaderMaterial({
      uniforms: {
        uClipMode: { value: clipMode },
        uCutAngle: { value: 0 },
        uStyle: { value: STYLE_INDEX[layer.style] },
        uInnerRadius: { value: layer.innerRatio * BASE_RADIUS },
        uOuterRadius: { value: layer.outerRatio * BASE_RADIUS },
        uUseSurfaceMap: { value: surfaceTex ? 1.0 : 0.0 },
        uSurfaceMap: { value: surfaceTex ?? null },
        uColorInner: { value: new THREE.Color(layer.colorSecondary) },
        uColorOuter: { value: new THREE.Color(layer.colorPrimary) },
        uEmissiveStrength: { value: layer.emissiveStrength },
        uHighlight: { value: 0.0 },
        uTime: { value: 0.0 },
      },
      vertexShader: interiorVertShader,
      fragmentShader: interiorFragShader,
      side,
    });
  }

  private buildPlanetLayers(): void {
    this.spec.layers.forEach((layer, index) => {
      const group = new THREE.Group();
      const materials: THREE.ShaderMaterial[] = [];
      const capMeshes: THREE.Mesh[] = [];
      let sweepingWall: THREE.Mesh | null = null;

      const innerR = layer.innerRatio * BASE_RADIUS;
      const outerR = layer.outerRatio * BASE_RADIUS;
      const isOutermost = index === this.spec.layers.length - 1;

      if (index === 0 || innerR <= 0.001) {
        // Solid intact innermost core
        const coreGeo = new THREE.SphereGeometry(outerR, 64, 48);
        const coreMat = this.createLayerShaderMaterial(layer, 0, false, THREE.FrontSide);
        materials.push(coreMat);
        const coreMesh = new THREE.Mesh(coreGeo, coreMat);
        group.add(coreMesh);
        this.hitTargets.push(coreMesh);
        this.hitMeta.set(coreMesh, { layerIndex: index, clipMode: 0 });
      } else {
        // Outer spherical shell
        const outerGeo = new THREE.SphereGeometry(outerR, 72, 54);
        const outerMat = this.createLayerShaderMaterial(
          layer,
          1,
          isOutermost,
          THREE.FrontSide,
        );
        materials.push(outerMat);
        const outerMesh = new THREE.Mesh(outerGeo, outerMat);
        group.add(outerMesh);
        this.hitTargets.push(outerMesh);
        this.hitMeta.set(outerMesh, { layerIndex: index, clipMode: 1 });

        // Inner concave spherical shell (visible when exploded)
        const innerGeo = new THREE.SphereGeometry(innerR + 0.005, 64, 48);
        const innerMat = this.createLayerShaderMaterial(layer, 1, false, THREE.BackSide);
        materials.push(innerMat);
        const innerMesh = new THREE.Mesh(innerGeo, innerMat);
        group.add(innerMesh);

        // Cap 1: Front meridian wall at az = 0 (+Z / +Y quarter-annulus)
        const frontWallGeo = createMeridianCapGeometry(innerR, outerR, 42);
        const frontWallMat = this.createLayerShaderMaterial(layer, 0, false, THREE.DoubleSide);
        materials.push(frontWallMat);
        const frontWallMesh = new THREE.Mesh(frontWallGeo, frontWallMat);
        group.add(frontWallMesh);
        capMeshes.push(frontWallMesh);
        this.hitTargets.push(frontWallMesh);
        this.hitMeta.set(frontWallMesh, { layerIndex: index, clipMode: 0 });

        // Cap 2: Sweeping meridian wall rotating with cutAngle
        const sweepWallGeo = createMeridianCapGeometry(innerR, outerR, 42);
        const sweepWallMat = this.createLayerShaderMaterial(layer, 0, false, THREE.DoubleSide);
        materials.push(sweepWallMat);
        sweepingWall = new THREE.Mesh(sweepWallGeo, sweepWallMat);
        group.add(sweepingWall);
        capMeshes.push(sweepingWall);
        this.hitTargets.push(sweepingWall);
        this.hitMeta.set(sweepingWall, { layerIndex: index, clipMode: 0 });

        // Cap 3: Equatorial horizontal floor at y = 0, clipped dynamically by uCutAngle
        const eqGeo = createEquatorialCapGeometry(innerR, outerR, MAX_CUT_ANGLE_RAD, 56);
        const eqMat = this.createLayerShaderMaterial(layer, 2, false, THREE.DoubleSide);
        materials.push(eqMat);
        const eqMesh = new THREE.Mesh(eqGeo, eqMat);
        group.add(eqMesh);
        capMeshes.push(eqMesh);
        this.hitTargets.push(eqMesh);
        this.hitMeta.set(eqMesh, { layerIndex: index, clipMode: 2 });
      }

      this.scene.add(group);
      this.layers.push({
        index,
        data: layer,
        group,
        materials,
        sweepingWall,
        capMeshes,
        currentOffset: 0,
        currentHighlight: 0,
      });
    });
  }

  private buildOptionalDecorations(bodyId: string): void {
    if (bodyId !== 'saturn') return;
    const ringTex = this.context.assetLoader.getTexture('saturnRing');
    if (!ringTex) return;

    const innerR = BASE_RADIUS * 1.28;
    const outerR = BASE_RADIUS * 2.18;
    const ringGeo = new THREE.RingGeometry(innerR, outerR, 128);
    const pos = ringGeo.attributes.position;
    const uv = ringGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const r = Math.sqrt(x * x + y * y);
      uv.setXY(i, (r - innerR) / (outerR - innerR), 0.5);
    }
    const ringMat = new THREE.MeshBasicMaterial({
      map: ringTex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = -0.04;
    this.scene.add(ringMesh);
  }

  getBodyId(): string {
    return this.spec.bodyId;
  }

  setCutAngleDeg(deg: number): void {
    this.isIntroAnimating = false;
    const clamped = Math.max(0, Math.min(120, deg));
    this.targetCutAngle = THREE.MathUtils.degToRad(clamped);
  }

  setExplodePercent(percent: number): void {
    this.targetExplode = Math.max(0, Math.min(100, percent)) / 100;
  }

  setExternalHover(layerId: string | null): void {
    if (!layerId) {
      this.externalHoverIndex = null;
      return;
    }
    const idx = this.layers.findIndex((l) => l.data.id === layerId);
    this.externalHoverIndex = idx >= 0 ? idx : null;
  }

  selectLayerById(layerId: string): void {
    const idx = this.layers.findIndex((l) => l.data.id === layerId);
    if (idx < 0 || idx === this.selectedIndex) return;
    this.selectedIndex = idx;
    this.callbacks.onLayerSelect(this.layers[idx].data);
  }

  override onQualityChange(tier: QualityTier): void {
    const config = this.context.qualityManager.getConfig();
    const maxAniso = Math.min(this.context.engine.getHardwareMaxAnisotropy(), config.anisotropy);
    this.context.assetLoader.updateAnisotropy(maxAniso);
    this.createStarfield(tier === 'eco' ? 0.7 : 1.0);
  }

  update(dt: number, elapsed: number): void {
    const damp = 1 - Math.exp(-10 * dt);

    if (this.isIntroAnimating) {
      this.introElapsed += dt;
      const t = Math.min(this.introElapsed / this.introDuration, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      this.currentCutAngle = DEFAULT_CUT_ANGLE_RAD * ease;
      this.callbacks.onCutAngleSync?.(Math.round(THREE.MathUtils.radToDeg(this.currentCutAngle)));
      if (t >= 1) {
        this.isIntroAnimating = false;
      }
    } else {
      this.currentCutAngle += (this.targetCutAngle - this.currentCutAngle) * damp;
    }

    this.currentExplode += (this.targetExplode - this.currentExplode) * damp;

    const capsVisible = this.currentCutAngle > 0.008;
    const layerCount = Math.max(1, this.layers.length - 1);
    const activeHover = this.externalHoverIndex ?? this.hoveredIndex;

    for (const layer of this.layers) {
      const isSelected = layer.index === this.selectedIndex;
      const isHovered = layer.index === activeHover;

      // Exploded view spreads inner layers progressively toward the cutaway opening
      const explodeRatio = (layerCount - layer.index) / layerCount;
      const baseExplodeOffset =
        this.currentExplode * (explodeRatio * 3.4 - 0.25 * (1 - explodeRatio));
      const popOffset = isSelected ? 0.44 : isHovered ? 0.26 : 0;
      const targetOffset = baseExplodeOffset + popOffset;
      layer.currentOffset += (targetOffset - layer.currentOffset) * damp;
      layer.group.position.copy(this.explodeDir).multiplyScalar(layer.currentOffset);

      const targetHighlight = isSelected ? 1.0 : isHovered ? 0.65 : 0.0;
      layer.currentHighlight += (targetHighlight - layer.currentHighlight) * damp;

      if (layer.sweepingWall) {
        layer.sweepingWall.rotation.y = this.currentCutAngle;
      }
      for (const cap of layer.capMeshes) {
        cap.visible = capsVisible;
      }

      for (const mat of layer.materials) {
        mat.uniforms.uCutAngle.value = this.currentCutAngle;
        mat.uniforms.uHighlight.value = layer.currentHighlight;
        mat.uniforms.uTime.value = elapsed;
      }
    }

    this.controls.update();
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private pickLayerAtPointer(clientX: number, clientY: number): number | null {
    this.pointer.x = (clientX / window.innerWidth) * 2 - 1;
    this.pointer.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hits = this.raycaster.intersectObjects(this.hitTargets, false);
    for (const hit of hits) {
      if (!hit.object.visible) continue;
      const meta = this.hitMeta.get(hit.object);
      if (!meta) continue;

      if (meta.clipMode === 0) {
        return meta.layerIndex;
      }

      this.localHitPt.copy(hit.point);
      hit.object.worldToLocal(this.localHitPt);
      const az = Math.atan2(this.localHitPt.x, this.localHitPt.z);

      if (meta.clipMode === 1) {
        const isCut =
          this.currentCutAngle > 0.002 &&
          this.localHitPt.y > 0 &&
          az > 0 &&
          az < this.currentCutAngle;
        if (!isCut) {
          return meta.layerIndex;
        }
      } else if (meta.clipMode === 2) {
        const isVisible =
          this.currentCutAngle > 0.002 && az >= -0.001 && az <= this.currentCutAngle + 0.001;
        if (isVisible) {
          return meta.layerIndex;
        }
      }
    }

    return null;
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.downX = e.clientX;
    this.downY = e.clientY;
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    const picked = this.pickLayerAtPointer(e.clientX, e.clientY);
    if (picked !== this.hoveredIndex) {
      this.hoveredIndex = picked;
      const layer = picked !== null ? this.layers[picked].data : null;
      this.callbacks.onLayerHover(layer);
    }
    this.context.engine.domElement.style.cursor = picked !== null ? 'pointer' : 'grab';
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    const dist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
    if (dist > 6) return;

    const picked = this.pickLayerAtPointer(e.clientX, e.clientY);
    if (picked !== null) {
      this.selectedIndex = picked;
      this.callbacks.onLayerSelect(this.layers[picked].data);
    }
  };

  dispose(): void {
    const domEl = this.context.engine.domElement;
    domEl.removeEventListener('pointerdown', this.handlePointerDown);
    domEl.removeEventListener('pointermove', this.handlePointerMove);
    domEl.removeEventListener('pointerup', this.handlePointerUp);
    domEl.style.cursor = '';

    this.controls.dispose();
    this.hitTargets.length = 0;
    this.layers.length = 0;

    if (this.starsPoints) {
      const mat = this.starsPoints.material as THREE.PointsMaterial;
      mat.map?.dispose();
      this.starsPoints = null;
    }

    disposeObject3D(this.scene, this.context.assetLoader.getCachedTextures());
  }
}
