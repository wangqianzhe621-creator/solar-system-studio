import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { disposeObject3D } from '../core/dispose';
import type { QualityTier } from '../core/QualityManager';
import { BaseScene, type SceneContext, type SceneSwitchParams } from './BaseScene';

import blackHoleVertShader from '../shaders/blackHole.vert.glsl?raw';
import blackHoleFragShader from '../shaders/blackHole.frag.glsl?raw';

export interface BlackHoleTelemetrySnapshot {
  radiusRs: number;
  timeDilationFactor: number;
  timeDilationLabel: string;
  renderScale: number;
  spin: number;
  diskDensity: number;
  showJets: boolean;
  isPlunging: boolean;
  plungeComplete: boolean;
}

export interface BlackHoleCallbacks {
  onTelemetry: (snapshot: BlackHoleTelemetrySnapshot) => void;
}

const DEFAULT_CAM_POS = new THREE.Vector3(0, 2.8, 15.5);

function getRaymarchQualityConfig(tier: QualityTier): { scale: number; maxSteps: number } {
  if (tier === 'eco') return { scale: 0.65, maxSteps: 95 };
  if (tier === 'cinema') return { scale: 1.0, maxSteps: 145 };
  return { scale: 0.8, maxSteps: 120 };
}

function formatTimeDilation(factor: number): string {
  if (!Number.isFinite(factor) || factor > 8760) return '时间停滞 (∞)';
  if (factor < 24) return `1h = ${factor.toFixed(2)} 小时`;
  const days = factor / 24;
  if (days < 365) return `1h = ${days.toFixed(1)} 天`;
  const years = days / 365.25;
  return `1h = ${years.toFixed(2)} 年`;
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

  private spin = 0.85;
  private diskDensity = 1.15;
  private showJets = false;
  private currentScale = 0.8;

  private isPlunging = false;
  private plungeComplete = false;
  private plungeElapsed = 0;
  private readonly plungeDuration = 6.5;
  private plungeStartRadius = 10.5;
  private plungeStartAngle = 0;
  private plungeStartHeight = 2.1;

  private telemetryAccum = 0;

  private readonly camRight = new THREE.Vector3();
  private readonly camUp = new THREE.Vector3();
  private readonly camForward = new THREE.Vector3();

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
    this.controls.minDistance = 2.8;
    this.controls.maxDistance = 32.0;
    this.controls.target.set(0, 0, 0);
    this.controls.update();

    const qConfig = getRaymarchQualityConfig(context.qualityManager.getTier());
    this.currentScale = qConfig.scale;
    this.initRaymarchTarget(qConfig.scale);

    const milkyWayTex = context.assetLoader.getTexture('milkyWay');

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
        uAberration: { value: 0.0 },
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

    // Fullscreen display quad in main scene passes linear HDR directly to UnrealBloomPass -> OutputPass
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

    context.engine.setSceneBloomOverride({
      forceBloom: true,
      strength: 0.45,
      radius: 0.42,
      threshold: 1.05,
    });

    this.emitTelemetry();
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
    this.spin = Math.max(0, Math.min(0.98, spin));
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

  startHorizonPlunge(): void {
    if (this.isPlunging) return;
    this.isPlunging = true;
    this.plungeComplete = false;
    this.plungeElapsed = 0;
    this.plungeStartRadius = Math.max(2.6, this.camera.position.length());
    this.plungeStartAngle = Math.atan2(this.camera.position.z, this.camera.position.x);
    this.plungeStartHeight = this.camera.position.y;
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
      this.raymarchMat.uniforms.uAberration.value = 0.0;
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
    const r = this.camera.position.length();
    const rHorizon = 1.0 - this.spin * 0.42 * 0.16;
    const clampedR = Math.max(rHorizon + 0.0004, r);
    const metricTerm = Math.max(1e-5, 1 - rHorizon / clampedR);
    const factor = this.plungeComplete ? Infinity : 1 / Math.sqrt(metricTerm);

    this.callbacks.onTelemetry({
      radiusRs: r,
      timeDilationFactor: factor,
      timeDilationLabel: formatTimeDilation(factor),
      renderScale: this.currentScale,
      spin: this.spin,
      diskDensity: this.diskDensity,
      showJets: this.showJets,
      isPlunging: this.isPlunging,
      plungeComplete: this.plungeComplete,
    });
  }

  update(dt: number, elapsed: number): void {
    if (this.isPlunging && !this.plungeComplete) {
      this.plungeElapsed += dt;
      const t = Math.min(1, this.plungeElapsed / this.plungeDuration);
      const ease = Math.pow(t, 1.85);
      const rHorizon = 1.0 - this.spin * 0.42 * 0.16;
      const targetR = THREE.MathUtils.lerp(this.plungeStartRadius, rHorizon + 0.004, ease);
      const spiralPhi = this.plungeStartAngle + ease * 2.4;
      const y = this.plungeStartHeight * (1 - ease * 0.78);

      this.camera.position.set(
        Math.cos(spiralPhi) * targetR,
        y,
        Math.sin(spiralPhi) * targetR,
      );
      this.camera.lookAt(0, 0, 0);
      this.raymarchMat.uniforms.uAberration.value = smoothstep(0.2, 0.98, t);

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
