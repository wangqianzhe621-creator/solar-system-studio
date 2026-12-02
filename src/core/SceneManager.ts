import type { AssetLoader } from './AssetLoader';
import type { Engine } from './Engine';
import type { QualityManager, QualityTier } from './QualityManager';
import type { BaseScene, SceneContext, SceneId, SceneSwitchParams } from '../scenes/BaseScene';

export type SceneFactory = () => BaseScene;

export class SceneManager {
  private readonly factories = new Map<SceneId, SceneFactory>();
  private readonly engine: Engine;
  private readonly assetLoader: AssetLoader;
  private readonly qualityManager: QualityManager;
  private readonly fadeOverlay: HTMLElement | null;

  private activeScene: BaseScene | null = null;
  private isSwitching = false;
  private readonly unsubscribeQuality: () => void;

  constructor(
    engine: Engine,
    assetLoader: AssetLoader,
    qualityManager: QualityManager,
    fadeOverlay: HTMLElement | null = null,
  ) {
    this.engine = engine;
    this.assetLoader = assetLoader;
    this.qualityManager = qualityManager;
    this.fadeOverlay = fadeOverlay;

    this.unsubscribeQuality = this.qualityManager.onChange((tier: QualityTier) => {
      this.activeScene?.onQualityChange(tier);
    });
  }

  register(id: SceneId, factory: SceneFactory): void {
    this.factories.set(id, factory);
  }

  getCurrentSceneId(): SceneId | null {
    return this.activeScene?.id ?? null;
  }

  getActiveScene(): BaseScene | null {
    return this.activeScene;
  }

  async switchTo(id: SceneId, params?: SceneSwitchParams): Promise<void> {
    if (this.isSwitching) return;
    const factory = this.factories.get(id);
    if (!factory) {
      throw new Error(`Scene "${id}" is not registered in SceneManager.`);
    }

    this.isSwitching = true;
    try {
      const hadActiveScene = this.activeScene !== null;
      if (hadActiveScene && this.fadeOverlay) {
        this.fadeOverlay.classList.add('active');
        await new Promise((resolve) => setTimeout(resolve, 220));
      }

      if (this.activeScene) {
        this.activeScene.dispose();
        if (this.activeScene.scene.children.length > 0) {
          this.activeScene.scene.clear();
        }
        this.activeScene = null;
      }

      const nextScene = factory();
      const context: SceneContext = {
        engine: this.engine,
        assetLoader: this.assetLoader,
        qualityManager: this.qualityManager,
        switchScene: (targetId, nextParams) => this.switchTo(targetId, nextParams),
      };

      await nextScene.mount(context, params);
      nextScene.resize(window.innerWidth, window.innerHeight);

      this.activeScene = nextScene;
      this.engine.setActiveScene(nextScene.scene, nextScene.camera);

      if (hadActiveScene && this.fadeOverlay) {
        requestAnimationFrame(() => {
          this.fadeOverlay?.classList.remove('active');
        });
      }
    } finally {
      this.isSwitching = false;
    }
  }

  update(dt: number, elapsed: number): void {
    this.activeScene?.update(dt, elapsed);
  }

  resize(width: number, height: number): void {
    this.activeScene?.resize(width, height);
  }

  dispose(): void {
    this.unsubscribeQuality();
    if (this.activeScene) {
      this.activeScene.dispose();
      this.activeScene = null;
    }
  }
}
