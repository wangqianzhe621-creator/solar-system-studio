export type QualityTier = 'eco' | 'balanced' | 'cinema';

export interface QualityConfig {
  tier: QualityTier;
  label: string;
  maxDpr: number;
  maxFps: number;
  enableBloom: boolean;
  anisotropy: number;
  starMultiplier: number;
}

export const QUALITY_CONFIGS: Record<QualityTier, QualityConfig> = {
  eco: {
    tier: 'eco',
    label: '节能',
    maxDpr: 1.0,
    maxFps: 45,
    enableBloom: false,
    anisotropy: 2,
    starMultiplier: 0.7,
  },
  balanced: {
    tier: 'balanced',
    label: '均衡',
    maxDpr: 1.5,
    maxFps: 75,
    enableBloom: false,
    anisotropy: 4,
    starMultiplier: 1.0,
  },
  cinema: {
    tier: 'cinema',
    label: '电影',
    maxDpr: 2.0,
    maxFps: 0,
    enableBloom: true,
    anisotropy: 8,
    starMultiplier: 1.0,
  },
};

export type QualityChangeListener = (tier: QualityTier, config: QualityConfig) => void;

export class QualityManager {
  private currentTier: QualityTier;
  private readonly listeners = new Set<QualityChangeListener>();

  constructor(initialTier: QualityTier = 'balanced') {
    this.currentTier = initialTier;
  }

  getTier(): QualityTier {
    return this.currentTier;
  }

  getConfig(): QualityConfig {
    return QUALITY_CONFIGS[this.currentTier];
  }

  getEffectiveDpr(): number {
    const deviceDpr = window.devicePixelRatio || 1;
    return Math.min(deviceDpr, this.getConfig().maxDpr);
  }

  setTier(tier: QualityTier): void {
    if (tier === this.currentTier) return;
    this.currentTier = tier;
    const config = this.getConfig();
    this.listeners.forEach((listener) => listener(tier, config));
  }

  onChange(listener: QualityChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
