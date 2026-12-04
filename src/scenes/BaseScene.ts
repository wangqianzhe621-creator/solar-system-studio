import * as THREE from 'three';
import type { AssetLoader } from '../core/AssetLoader';
import type { Engine } from '../core/Engine';
import type { QualityManager, QualityTier } from '../core/QualityManager';

export type SceneId =
  | 'overview'
  | 'interior'
  | 'dive'
  | 'mars'
  | 'skyswap'
  | 'blackhole'
  | 'europa';

export interface SceneSwitchParams {
  bodyId?: string;
  europaStage?: 'surface' | 'drill' | 'ocean';
}

export interface SceneContext {
  engine: Engine;
  assetLoader: AssetLoader;
  qualityManager: QualityManager;
  switchScene: (id: SceneId, params?: SceneSwitchParams) => Promise<void>;
}

export abstract class BaseScene {
  abstract readonly id: SceneId;
  readonly scene = new THREE.Scene();
  abstract camera: THREE.PerspectiveCamera;

  abstract mount(context: SceneContext, params?: SceneSwitchParams): void | Promise<void>;
  abstract update(dt: number, elapsed: number): void;
  abstract resize(width: number, height: number): void;

  onQualityChange(_tier: QualityTier): void {
    // Subclasses override if they adjust particle counts or texture anisotropy dynamically.
  }

  abstract dispose(): void;
}
