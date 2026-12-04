import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { QualityManager, QualityTier } from './QualityManager';
import lensingVertShader from '../shaders/gravitationalLensing.vert.glsl?raw';
import lensingFragShader from '../shaders/gravitationalLensing.frag.glsl?raw';
import underwaterVertShader from '../shaders/underwaterPost.vert.glsl?raw';
import underwaterFragShader from '../shaders/underwaterPost.frag.glsl?raw';

export interface SceneBloomOverride {
  forceBloom: boolean;
  strength?: number;
  radius?: number;
  threshold?: number;
  toneMapping?: THREE.ToneMapping;
  toneMappingExposure?: number;
}

export interface ScreenLensingState {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  strength: number;
  bhDepth?: number;
  bhCoreWorldRadius?: number;
  camNear?: number;
  camFar?: number;
}

export interface ScreenUnderwaterState {
  active: boolean;
  vignette?: number;
  aberration?: number;
  underwaterTint?: number;
  shockwaveProgress?: number;
  shockwaveStrength?: number;
  speedLines?: number;
  heatFlash?: number;
}

class LensingShaderPass extends ShaderPass {
  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    this.uniforms.tDepth.value = readBuffer.depthTexture ?? null;
    this.uniforms.uHasDepth.value = readBuffer.depthTexture ? 1.0 : 0.0;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

export interface ContextNoticePayload {
  visible: boolean;
  title?: string;
  message?: string;
}

export interface EngineStats {
  fps: number;
  dpr: number;
  tier: QualityTier;
  geometries: number;
  textures: number;
}

export interface EngineCallbacks {
  onFrame?: (dt: number, elapsed: number) => void;
  onResize?: (width: number, height: number) => void;
  onStats?: (stats: EngineStats) => void;
  onContextNotice?: (notice: ContextNoticePayload) => void;
}

function createSafeWebGLRenderer(): THREE.WebGLRenderer | null {
  const attempts: Array<() => THREE.WebGLRenderer> = [
    () =>
      new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: false,
      }),
    () =>
      new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      }),
    () =>
      new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      }),
    () => {
      const canvas = document.createElement('canvas');
      const attrs: WebGLContextAttributes = {
        antialias: false,
        alpha: false,
        depth: true,
        failIfMajorPerformanceCaveat: false,
      };
      const gl =
        (canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null) ||
        (canvas.getContext('webgl', attrs) as WebGLRenderingContext | null);
      if (!gl) {
        throw new Error('Browser declined WebGL context creation');
      }
      return new THREE.WebGLRenderer({ canvas, context: gl, antialias: false });
    },
  ];

  let lastError: unknown = null;
  for (const attempt of attempts) {
    try {
      const renderer = attempt();
      if (renderer.getContext()) {
        return renderer;
      }
    } catch (err) {
      lastError = err;
    }
  }
  console.error('Failed to initialize WebGLRenderer:', lastError);
  return null;
}

export class Engine {
  private readonly container: HTMLElement;
  private readonly qualityManager: QualityManager;
  private readonly callbacks: EngineCallbacks;
  private readonly clock = new THREE.Clock();

  readonly renderer: THREE.WebGLRenderer | null;
  private activeScene: THREE.Scene | null = null;
  private activeCamera: THREE.Camera | null = null;

  private composer: EffectComposer | null = null;
  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private renderPass: RenderPass | null = null;
  private lensingPass: LensingShaderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private underwaterPass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;

  private bloomOverride: SceneBloomOverride | null = null;
  private lensingState: ScreenLensingState | null = null;
  private underwaterState: ScreenUnderwaterState | null = null;

  private rafId: number | null = null;
  private isContextLost = false;
  private isPageHidden = document.hidden;

  private lastFrameTime = 0;
  private frameCount = 0;
  private statsAccum = 0;
  private currentFps = 60;

  private readonly unsubscribeQuality: () => void;

  constructor(
    container: HTMLElement,
    qualityManager: QualityManager,
    callbacks: EngineCallbacks = {},
  ) {
    this.container = container;
    this.qualityManager = qualityManager;
    this.callbacks = callbacks;

    this.renderer = createSafeWebGLRenderer();
    if (this.renderer) {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.renderer.setPixelRatio(this.qualityManager.getEffectiveDpr());
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.domElement.style.transition = 'opacity 0.2s ease';
      this.container.appendChild(this.renderer.domElement);

      this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
      this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);
    } else {
      this.callbacks.onContextNotice?.({
        visible: true,
        title: 'WebGL 渲染上下文不可用',
        message: '无法初始化硬件 WebGL 上下文，请尝试重启浏览器或点击重试。',
      });
    }

    this.unsubscribeQuality = this.qualityManager.onChange(() => {
      this.applyQualitySettings();
    });

    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  get domElement(): HTMLElement {
    return this.renderer?.domElement ?? this.container;
  }

  getHardwareMaxAnisotropy(): number {
    return this.renderer?.capabilities.getMaxAnisotropy() ?? 4;
  }

  private isComposerActive(): boolean {
    return Boolean(
      this.bloomOverride?.forceBloom ||
        this.qualityManager.getConfig().enableBloom ||
        this.lensingState?.active ||
        this.underwaterState?.active,
    );
  }

  setSceneBloomOverride(opts: SceneBloomOverride | null): void {
    this.bloomOverride = opts;
    this.applyQualitySettings();
  }

  setScreenUnderwater(state: ScreenUnderwaterState | null): void {
    const prevActive = Boolean(this.underwaterState?.active);
    const nextActive = Boolean(state?.active);
    this.underwaterState = state && state.active ? { ...state } : null;

    if (prevActive !== nextActive) {
      this.applyQualitySettings();
    }
    if (this.underwaterPass) {
      this.syncUnderwaterUniforms();
    }
  }

  private syncUnderwaterUniforms(): void {
    if (!this.underwaterPass) return;
    const u = this.underwaterPass.uniforms;
    const active = Boolean(this.underwaterState?.active);
    this.underwaterPass.enabled = active;
    u.uActive.value = active ? 1.0 : 0.0;
    u.uAspect.value = window.innerWidth / Math.max(1, window.innerHeight);
    if (this.underwaterState && active) {
      u.uVignette.value = this.underwaterState.vignette ?? 0.35;
      u.uAberration.value = this.underwaterState.aberration ?? 0.0025;
      u.uUnderwaterTint.value = this.underwaterState.underwaterTint ?? 0.5;
      u.uShockwaveProgress.value = this.underwaterState.shockwaveProgress ?? 0.0;
      u.uShockwaveStrength.value = this.underwaterState.shockwaveStrength ?? 0.0;
      u.uSpeedLines.value = this.underwaterState.speedLines ?? 0.0;
      u.uHeatFlash.value = this.underwaterState.heatFlash ?? 0.0;
    }
  }

  setScreenLensing(state: ScreenLensingState | null): void {
    const prevActive = Boolean(this.lensingState?.active);
    const nextActive = Boolean(state?.active);
    this.lensingState = state && state.active ? { ...state } : null;

    if (prevActive !== nextActive) {
      this.applyQualitySettings();
    }
    if (this.lensingPass) {
      this.syncLensingUniforms();
    }
  }

  private syncLensingUniforms(): void {
    if (!this.lensingPass) return;
    const u = this.lensingPass.uniforms;
    const active = Boolean(this.lensingState?.active);
    this.lensingPass.enabled = active;
    u.uActive.value = active ? 1.0 : 0.0;
    u.uAspect.value = window.innerWidth / Math.max(1, window.innerHeight);
    if (this.lensingState && active) {
      u.uCenter.value.set(this.lensingState.x, this.lensingState.y);
      u.uRadius.value = this.lensingState.radius;
      u.uStrength.value = this.lensingState.strength;
      u.uBhDepth.value = this.lensingState.bhDepth ?? 100.0;
      u.uBhCoreWorldRadius.value = this.lensingState.bhCoreWorldRadius ?? 2.0;
      u.uCamNear.value = this.lensingState.camNear ?? 0.2;
      u.uCamFar.value = this.lensingState.camFar ?? 3600.0;
    }
  }

  setActiveScene(scene: THREE.Scene, camera: THREE.Camera): void {
    this.activeScene = scene;
    this.activeCamera = camera;

    if (this.renderPass) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
    }

    if (this.isComposerActive() && !this.composer) {
      this.initComposer();
    }
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    this.clock.getDelta();
    this.rafId = requestAnimationFrame(this.loop);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private initComposer(): void {
    if (!this.renderer || !this.activeScene || !this.activeCamera) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = this.qualityManager.getEffectiveDpr();

    const rtW = Math.max(1, Math.floor(width * dpr));
    const rtH = Math.max(1, Math.floor(height * dpr));
    const supportsDepthTex =
      this.renderer.capabilities.isWebGL2 || this.renderer.extensions.has('WEBGL_depth_texture');

    const rtOptions: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      samples: 0,
    };
    if (supportsDepthTex) {
      const depthTex = new THREE.DepthTexture(rtW, rtH, THREE.UnsignedIntType);
      depthTex.format = THREE.DepthFormat;
      depthTex.minFilter = THREE.NearestFilter;
      depthTex.magFilter = THREE.NearestFilter;
      rtOptions.depthTexture = depthTex;
    }

    this.renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, rtOptions);

    this.composer = new EffectComposer(this.renderer, this.renderTarget);
    if (supportsDepthTex && this.composer.renderTarget2) {
      const depthTex2 = new THREE.DepthTexture(rtW, rtH, THREE.UnsignedIntType);
      depthTex2.format = THREE.DepthFormat;
      depthTex2.minFilter = THREE.NearestFilter;
      depthTex2.magFilter = THREE.NearestFilter;
      this.composer.renderTarget2.depthTexture = depthTex2;
    }
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    this.renderPass = new RenderPass(this.activeScene, this.activeCamera);
    this.lensingPass = new LensingShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        uHasDepth: { value: 0.0 },
        uCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uRadius: { value: 0.04 },
        uStrength: { value: 0.9 },
        uAspect: { value: width / Math.max(1, height) },
        uActive: { value: 0.0 },
        uBhDepth: { value: 100.0 },
        uBhCoreWorldRadius: { value: 2.0 },
        uCamNear: { value: 0.2 },
        uCamFar: { value: 3600.0 },
      },
      vertexShader: lensingVertShader,
      fragmentShader: lensingFragShader,
    });
    this.lensingPass.material.depthTest = false;
    this.lensingPass.material.depthWrite = false;
    this.syncLensingUniforms();

    // Threshold > 1.02 ensures only HDR emissive surfaces (Sun plasma / corona) bloom by default.
    const strength = this.bloomOverride?.strength ?? 0.55;
    const radius = this.bloomOverride?.radius ?? 0.45;
    const threshold = this.bloomOverride?.threshold ?? 1.02;
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), strength, radius, threshold);
    this.bloomPass.enabled = Boolean(
      this.bloomOverride?.forceBloom || this.qualityManager.getConfig().enableBloom,
    );

    this.underwaterPass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uActive: { value: 0.0 },
        uAspect: { value: width / Math.max(1, height) },
        uTime: { value: 0.0 },
        uVignette: { value: 0.35 },
        uAberration: { value: 0.0025 },
        uUnderwaterTint: { value: 0.5 },
        uShockwaveProgress: { value: 0.0 },
        uShockwaveStrength: { value: 0.0 },
        uSpeedLines: { value: 0.0 },
        uHeatFlash: { value: 0.0 },
      },
      vertexShader: underwaterVertShader,
      fragmentShader: underwaterFragShader,
    });
    this.underwaterPass.material.depthTest = false;
    this.underwaterPass.material.depthWrite = false;
    this.syncUnderwaterUniforms();

    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.lensingPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.underwaterPass);
    this.composer.addPass(this.outputPass);
  }

  private disposeComposer(): void {
    if (this.lensingPass) {
      this.lensingPass.dispose();
      this.lensingPass = null;
    }
    if (this.bloomPass) {
      this.bloomPass.dispose();
      this.bloomPass = null;
    }
    if (this.underwaterPass) {
      this.underwaterPass.dispose();
      this.underwaterPass = null;
    }
    if (this.outputPass) {
      this.outputPass.dispose();
      this.outputPass = null;
    }
    if (this.composer) {
      this.composer.renderTarget1?.depthTexture?.dispose();
      this.composer.renderTarget2?.depthTexture?.dispose();
      this.composer.dispose();
      this.composer = null;
    }
    if (this.renderTarget) {
      this.renderTarget.depthTexture?.dispose();
      this.renderTarget.dispose();
      this.renderTarget = null;
    }
    this.renderPass = null;
  }

  private applyQualitySettings(): void {
    if (!this.renderer) return;
    const config = this.qualityManager.getConfig();
    const dpr = this.qualityManager.getEffectiveDpr();
    const width = window.innerWidth;
    const height = window.innerHeight;

    this.renderer.toneMapping = this.bloomOverride?.toneMapping ?? THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.bloomOverride?.toneMappingExposure ?? 1.08;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);

    if (this.isComposerActive()) {
      if (!this.composer) {
        this.initComposer();
      } else {
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(width, height);
        this.bloomPass?.setSize(width, height);
        if (this.bloomPass) {
          this.bloomPass.enabled = Boolean(this.bloomOverride?.forceBloom || config.enableBloom);
          this.bloomPass.strength = this.bloomOverride?.strength ?? 0.55;
          this.bloomPass.radius = this.bloomOverride?.radius ?? 0.45;
          this.bloomPass.threshold = this.bloomOverride?.threshold ?? 1.02;
        }
        this.syncLensingUniforms();
        this.syncUnderwaterUniforms();
      }
    } else if (this.composer) {
      this.disposeComposer();
    }

    this.callbacks.onStats?.({
      fps: this.currentFps,
      dpr,
      tier: config.tier,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    });
  }

  private readonly handleResize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = this.qualityManager.getEffectiveDpr();

    if (this.renderer) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(width, height);
    }
    if (this.composer && this.isComposerActive()) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
      this.bloomPass?.setSize(width, height);
      if (this.lensingPass) {
        this.lensingPass.uniforms.uAspect.value = width / Math.max(1, height);
      }
      if (this.underwaterPass) {
        this.underwaterPass.uniforms.uAspect.value = width / Math.max(1, height);
      }
    }
    this.callbacks.onResize?.(width, height);
  };

  private readonly handleVisibilityChange = (): void => {
    this.isPageHidden = document.hidden;
    if (!this.isPageHidden) {
      this.lastFrameTime = performance.now();
      this.clock.getDelta();
    }
  };

  private readonly handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.isContextLost = true;
    if (this.renderer) {
      this.renderer.domElement.style.opacity = '0';
    }
    this.callbacks.onContextNotice?.({
      visible: true,
      title: 'WebGL 上下文已暂停（显卡重置）',
      message: '检测到 GPU 上下文丢失，已暂停渲染以保护浏览器。可等待自动恢复或点击“重试 WebGL”。',
    });
  };

  private readonly handleContextRestored = (): void => {
    this.isContextLost = false;
    if (this.renderer) {
      this.renderer.domElement.style.opacity = '1';
    }
    this.lastFrameTime = performance.now();
    this.clock.getDelta();
    this.callbacks.onContextNotice?.({ visible: false });
  };

  private readonly loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    if (this.isContextLost || this.isPageHidden || !this.renderer) return;

    const maxFps = this.qualityManager.getConfig().maxFps;
    if (maxFps > 0 && this.lastFrameTime > 0) {
      const minInterval = 1000 / maxFps - 1.5;
      if (now - this.lastFrameTime < minInterval) return;
    }
    this.lastFrameTime = now;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.getElapsedTime();

    if (this.underwaterPass && this.underwaterPass.enabled) {
      this.underwaterPass.uniforms.uTime.value = elapsed;
    }

    this.callbacks.onFrame?.(dt, elapsed);

    if (this.activeScene && this.activeCamera) {
      if (this.isComposerActive() && this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.activeScene, this.activeCamera);
      }
    }

    this.frameCount += 1;
    this.statsAccum += dt;
    if (this.statsAccum >= 0.5) {
      this.currentFps = Math.round(this.frameCount / this.statsAccum);
      this.frameCount = 0;
      this.statsAccum = 0;
      this.callbacks.onStats?.({
        fps: this.currentFps,
        dpr: this.qualityManager.getEffectiveDpr(),
        tier: this.qualityManager.getTier(),
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
      });
    }
  };

  dispose(): void {
    this.stop();
    this.unsubscribeQuality();
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
      this.disposeComposer();
      this.renderer.dispose();
    }
  }
}
