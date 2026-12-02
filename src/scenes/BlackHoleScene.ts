import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { disposeObject3D } from '../core/dispose';
import type { SceneBloomOverride } from '../core/Engine';
import type { QualityTier } from '../core/QualityManager';
import { BaseScene, type SceneContext, type SceneSwitchParams } from './BaseScene';

import blackHoleVertShader from '../shaders/blackHole.vert.glsl?raw';
import blackHoleFragShader from '../shaders/blackHole.frag.glsl?raw';

export type BlackHoleViewMode = 'physical' | 'cinema' | 'eht';

export function kerrHorizonRs(aStar: number): number {
  const clamped = Math.max(0, Math.min(0.998, aStar));
  return 0.5 * (1 + Math.sqrt(Math.max(0, 1 - clamped * clamped)));
}

export function kerrIscoRs(aStar: number): number {
  const clamped = Math.max(0, Math.min(0.998, aStar));
  const a2 = clamped * clamped;
  const cbrt1m = Math.cbrt(Math.max(1e-6, 1 - a2));
  const z1 = 1 + cbrt1m * (Math.cbrt(1 + clamped) + Math.cbrt(Math.max(1e-6, 1 - clamped)));
  const z2 = Math.sqrt(3 * a2 + z1 * z1);
  return 0.5 * (3 + z2 - Math.sqrt(Math.max(0, (3 - z1) * (3 + z1 + 2 * z2))));
}

function kerrRadius(pos: THREE.Vector3, a: number): number {
  const a2 = a * a;
  const R2 = pos.lengthSq() - a2;
  const r2 = Math.max(1e-6, 0.5 * (R2 + Math.sqrt(R2 * R2 + 4 * a2 * pos.y * pos.y)));
  return Math.sqrt(r2);
}

export interface BlackHoleTelemetrySnapshot {
  radiusRs: number;
  horizonRs: number;
  iscoRs: number;
  timeDilationFactor: number;
  timeDilationLabel: string;
  renderScale: number;
  spin: number;
  diskDensity: number;
  showJets: boolean;
  viewMode: BlackHoleViewMode;
  isPlunging: boolean;
  plungeComplete: boolean;
}

export interface BlackHoleCallbacks {
  onTelemetry: (snapshot: BlackHoleTelemetrySnapshot) => void;
}

const DEFAULT_CAM_POS = new THREE.Vector3(0, 2.4, 14.5);

function getRaymarchQualityConfig(tier: QualityTier): { scale: number; maxSteps: number } {
  if (tier === 'eco') return { scale: 0.7, maxSteps: 160 };
  if (tier === 'cinema') return { scale: 1.0, maxSteps: 320 };
  return { scale: 0.85, maxSteps: 230 };
}

function getViewModeBloomConfig(mode: BlackHoleViewMode): SceneBloomOverride {
  if (mode === 'cinema') {
    return {
      forceBloom: true,
      strength: 0.42,
      radius: 0.42,
      threshold: 1.12,
      toneMapping: THREE.AgXToneMapping,
      toneMappingExposure: 1.05,
    };
  }
  if (mode === 'eht') {
    return {
      forceBloom: true,
      strength: 0.52,
      radius: 0.58,
      threshold: 0.85,
      toneMapping: THREE.AgXToneMapping,
      toneMappingExposure: 1.0,
    };
  }
  return {
    forceBloom: true,
    strength: 0.3,
    radius: 0.34,
    threshold: 1.38,
    toneMapping: THREE.AgXToneMapping,
    toneMappingExposure: 0.96,
  };
}

function viewModeToFloat(mode: BlackHoleViewMode): number {
  if (mode === 'cinema') return 1.0;
  if (mode === 'eht') return 2.0;
  return 0.0;
}

function formatTimeDilation(factor: number, isFreeFall: boolean, insideHorizon: boolean): string {
  if (insideHorizon) return '已越视界（固有时有限）';
  const prefix = isFreeFall ? '自由落体: ' : '';
  if (!Number.isFinite(factor) || factor > 8760) return `${prefix}时间剧烈膨胀`;
  if (factor < 24) return `${prefix}1h = ${factor.toFixed(2)} 小时`;
  const days = factor / 24;
  if (days < 365) return `${prefix}1h = ${days.toFixed(1)} 天`;
  const years = days / 365.25;
  return `${prefix}1h = ${years.toFixed(2)} 年`;
}

export class BlackHoleScene extends BaseScene {
  readonly id = 'blackhole' as const;
  readonly camera: THREE.PerspectiveCamera;

  private readonly callbacks: BlackHoleCallbacks;
  private context!: SceneContext;
  private controls!: OrbitControls;

  private raymarchTarget: THREE.WebGLRenderTarget | null = null;
  private raymarchScene!: THREE.Scene;
  private raymarchCam!: THREE.OrthographicCamera;
  private raymarchMat!: THREE.ShaderMaterial;
  private displayMat!: THREE.ShaderMaterial;

  private spin = 0.92;
  private diskDensity = 1.15;
  private showJets = false;
  private viewMode: BlackHoleViewMode = 'physical';
  private currentScale = 0.85;

  private isPlunging = false;
  private plungeComplete = false;
  private plungeElapsed = 0;
  private readonly plungeDuration = 6.5;
  private plungeStartRadius = 14.5;
  private plungeStartAngle = 0;
  private plungeStartHeight = 2.4;

  private telemetryAccum = 0;

  private readonly camRight = new THREE.Vector3();
  private readonly camUp = new THREE.Vector3();
  private readonly camForward = new THREE.Vector3();
  private readonly plungeLookTarget = new THREE.Vector3();

  constructor(callbacks: BlackHoleCallbacks) {
    super();
    this.callbacks = callbacks;
    this.camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      200,
    );
    this.camera.position.copy(DEFAULT_CAM_POS);
  }

  mount(context: SceneContext, _params?: SceneSwitchParams): void {
    this.context = context;

    this.controls = new OrbitControls(this.camera, context.engine.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 32.0;
    this.controls.target.set(0, 0, 0);
    this.controls.update();

    const qConfig = getRaymarchQualityConfig(context.qualityManager.getTier());
    this.currentScale = qConfig.scale;
    this.initRaymarchTarget(qConfig.scale);

    const milkyWayTex = context.assetLoader.getTexture('milkyWay');
    if (milkyWayTex) {
      milkyWayTex.wrapS = THREE.RepeatWrapping;
      milkyWayTex.needsUpdate = true;
    }

    this.raymarchScene = new THREE.Scene();
    this.raymarchCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.raymarchMat = new THREE.ShaderMaterial({
      uniforms: {
        uCamPos: { value: new THREE.Vector3().copy(DEFAULT_CAM_POS) },
        uCamRight: { value: new THREE.Vector3(1, 0, 0) },
        uCamUp: { value: new THREE.Vector3(0, 1, 0) },
        uCamForward: { value: new THREE.Vector3(0, 0, -1) },
        uAspect: { value: window.innerWidth / Math.max(1, window.innerHeight) },
        uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) },
        uTime: { value: 0 },
        uSpin: { value: this.spin },
        uDiskDensity: { value: this.diskDensity },
        uShowJets: { value: this.showJets ? 1.0 : 0.0 },
        uViewMode: { value: viewModeToFloat(this.viewMode) },
        uPlungeProgress: { value: 0.0 },
        uMaxSteps: { value: qConfig.maxSteps },
        uMilkyWayMap: { value: milkyWayTex ?? null },
        uHasMilkyWay: { value: milkyWayTex ? 1.0 : 0.0 },
      },
      vertexShader: blackHoleVertShader,
      fragmentShader: blackHoleFragShader,
      depthTest: false,
      depthWrite: false,
    });
    this.raymarchScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.raymarchMat));

    this.displayMat = new THREE.ShaderMaterial({
      uniforms: {
        tRaymarch: { value: this.raymarchTarget?.texture ?? null },
      },
      vertexShader: blackHoleVertShader,
      fragmentShader: /* glsl */ `
        uniform sampler2D tRaymarch;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(tRaymarch, vUv);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    const displayQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.displayMat);
    displayQuad.frustumCulled = false;
    this.scene.add(displayQuad);

    this.applyViewModeSettings();
    this.emitTelemetry();
  }

  private applyViewModeSettings(): void {
    this.context.engine.setSceneBloomOverride(getViewModeBloomConfig(this.viewMode));
  }

  private initRaymarchTarget(scale: number): void {
    const dpr = this.context.qualityManager.getEffectiveDpr();
    const w = Math.max(320, Math.round(window.innerWidth * dpr * scale));
    const h = Math.max(200, Math.round(window.innerHeight * dpr * scale));

    if (!this.raymarchTarget) {
      this.raymarchTarget = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      });
    } else {
      this.raymarchTarget.setSize(w, h);
    }
  }

  setSpin(spin: number): void {
    this.spin = Math.max(0, Math.min(0.998, spin));
    if (this.raymarchMat) {
      this.raymarchMat.uniforms.uSpin.value = this.spin;
    }
    this.emitTelemetry();
  }

  setDiskDensity(density: number): void {
    this.diskDensity = Math.max(0.25, Math.min(2.2, density));
    if (this.raymarchMat) {
      this.raymarchMat.uniforms.uDiskDensity.value = this.diskDensity;
    }
    this.emitTelemetry();
  }

  setShowJets(show: boolean): void {
    this.showJets = show;
    if (this.raymarchMat) {
      this.raymarchMat.uniforms.uShowJets.value = show ? 1.0 : 0.0;
    }
    this.emitTelemetry();
  }

  setViewMode(mode: BlackHoleViewMode): void {
    if (this.viewMode === mode) return;
    this.viewMode = mode;
    if (this.raymarchMat) {
      this.raymarchMat.uniforms.uViewMode.value = viewModeToFloat(mode);
    }
    if (this.context) {
      this.applyViewModeSettings();
    }
    this.emitTelemetry();
  }

  startHorizonPlunge(): void {
    if (this.isPlunging || this.plungeComplete) return;
    const a = 0.5 * this.spin;
    this.isPlunging = true;
    this.plungeComplete = false;
    this.plungeElapsed = 0;
    this.plungeStartRadius = Math.max(2.2, kerrRadius(this.camera.position, a));
    this.plungeStartAngle = Math.atan2(this.camera.position.z, this.camera.position.x);
    this.plungeStartHeight = Math.asin(
      Math.max(-0.95, Math.min(0.95, this.camera.position.y / this.plungeStartRadius)),
    );
    this.controls.enabled = false;
    this.emitTelemetry();
  }

  resetOrbit(): void {
    this.isPlunging = false;
    this.plungeComplete = false;
    this.plungeElapsed = 0;
    this.controls.enabled = true;
    this.camera.position.copy(DEFAULT_CAM_POS);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    if (this.raymarchMat) {
      this.raymarchMat.uniforms.uPlungeProgress.value = 0.0;
    }
    this.emitTelemetry();
  }

  override onQualityChange(tier: QualityTier): void {
    const qConfig = getRaymarchQualityConfig(tier);
    this.currentScale = qConfig.scale;
    this.initRaymarchTarget(qConfig.scale);
    if (this.raymarchMat) {
      this.raymarchMat.uniforms.uMaxSteps.value = qConfig.maxSteps;
    }
    this.emitTelemetry();
  }

  private emitTelemetry(): void {
    const a = 0.5 * this.spin;
    const rHorizon = kerrHorizonRs(this.spin);
    const rIsco = kerrIscoRs(this.spin);
    const rKerr = kerrRadius(this.camera.position, a);

    const insideHorizon = this.plungeComplete || rKerr <= rHorizon * 1.002;
    let factor = Infinity;
    if (!insideHorizon) {
      if (this.isPlunging) {
        // Free-falling observer from rest combines gravitational lapse sqrt(1 - r+/r) with infall Lorentz gamma
        factor = 1 / Math.max(0.012, 1 - rHorizon / Math.max(rHorizon + 0.002, rKerr));
      } else {
        // Exact Kerr ZAMO lapse alpha = sqrt(Delta * Sigma / A)
        const euclid = Math.max(1e-4, this.camera.position.length());
        const cosTheta = Math.max(-1, Math.min(1, this.camera.position.y / euclid));
        const sin2Theta = Math.max(0, 1 - cosTheta * cosTheta);
        const r2 = rKerr * rKerr;
        const a2 = a * a;
        const delta = Math.max(1e-5, r2 - rKerr + a2);
        const sigma = r2 + a2 * cosTheta * cosTheta;
        const metricA = (r2 + a2) * (r2 + a2) - a2 * delta * sin2Theta;
        const alpha = Math.sqrt(Math.max(1e-5, (delta * sigma) / metricA));
        factor = 1 / alpha;
      }
    }

    this.callbacks.onTelemetry({
      radiusRs: rKerr,
      horizonRs: rHorizon,
      iscoRs: rIsco,
      timeDilationFactor: factor,
      timeDilationLabel: formatTimeDilation(factor, this.isPlunging, insideHorizon),
      renderScale: this.currentScale,
      spin: this.spin,
      diskDensity: this.diskDensity,
      showJets: this.showJets,
      viewMode: this.viewMode,
      isPlunging: this.isPlunging,
      plungeComplete: this.plungeComplete,
    });
  }

  update(dt: number, elapsed: number): void {
    if (this.isPlunging && !this.plungeComplete) {
      this.plungeElapsed += dt;
      const t = Math.min(1, this.plungeElapsed / this.plungeDuration);
      const ease = Math.pow(t, 1.85);
      const a = 0.5 * this.spin;
      const rHorizon = kerrHorizonRs(this.spin);
      const rKerrTarget = THREE.MathUtils.lerp(this.plungeStartRadius, rHorizon * 0.91, ease);
      const elevAlpha = THREE.MathUtils.lerp(this.plungeStartHeight, 0.36, ease);
      const rhoXz = Math.sqrt(rKerrTarget * rKerrTarget + a * a) * Math.cos(elevAlpha);
      const spiralPhi = this.plungeStartAngle + ease * 2.55;
      const y = rKerrTarget * Math.sin(elevAlpha);

      this.camera.position.set(
        Math.cos(spiralPhi) * rhoXz,
        y,
        Math.sin(spiralPhi) * rhoXz,
      );
      // Tilt gaze upward above the black core at climax so both dark abyss & compressed Einstein sky ring frame cleanly
      this.plungeLookTarget.set(0, rHorizon * 0.78 * smoothstep(0.35, 1.0, ease), 0);
      this.camera.lookAt(this.plungeLookTarget);
      this.raymarchMat.uniforms.uPlungeProgress.value = smoothstep(0.15, 0.96, t);

      if (t >= 1) {
        this.plungeComplete = true;
        this.isPlunging = false;
        this.emitTelemetry();
      }
    } else if (!this.plungeComplete) {
      this.controls.update();
    }

    this.camera.updateMatrixWorld();
    this.camRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    this.camUp.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
    this.camForward.setFromMatrixColumn(this.camera.matrixWorld, 2).negate().normalize();

    const u = this.raymarchMat.uniforms;
    u.uCamPos.value.copy(this.camera.position);
    u.uCamRight.value.copy(this.camRight);
    u.uCamUp.value.copy(this.camUp);
    u.uCamForward.value.copy(this.camForward);
    u.uTime.value = elapsed;

    const renderer = this.context.engine.renderer;
    if (renderer && this.raymarchTarget) {
      const prevTarget = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(this.raymarchTarget);
        renderer.render(this.raymarchScene, this.raymarchCam);
      } finally {
        renderer.setRenderTarget(prevTarget);
      }
    }

    this.telemetryAccum += dt;
    if (this.telemetryAccum >= 0.1) {
      this.telemetryAccum = 0;
      this.emitTelemetry();
    }
  }

  resize(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    if (this.raymarchMat) {
      this.raymarchMat.uniforms.uAspect.value = aspect;
    }
    this.initRaymarchTarget(this.currentScale);
  }

  dispose(): void {
    this.context.engine.setSceneBloomOverride(null);
    this.controls.dispose();

    this.raymarchTarget?.dispose();
    this.raymarchTarget = null;

    if (this.raymarchScene) {
      disposeObject3D(this.raymarchScene, this.context.assetLoader.getCachedTextures());
    }
    disposeObject3D(this.scene, this.context.assetLoader.getCachedTextures());
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
