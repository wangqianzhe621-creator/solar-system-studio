import { CELESTIAL_DATA } from '../data/celestialData';
import type { EngineStats } from '../core/Engine';
import { QUALITY_CONFIGS, type QualityManager, type QualityTier } from '../core/QualityManager';
import type { OverviewSettingsSnapshot } from '../scenes/SolarOverviewScene';

import type { SceneId } from '../scenes/BaseScene';

export interface HudCallbacks {
  onSelectBody: (id: string) => void;
  onResetOverview: () => void;
  onTriggerSolarStorm?: () => void;
  onEnterSkySwap?: () => void;
  onEscape?: () => void;
  onSettingsChange: (settings: OverviewSettingsSnapshot) => void;
}

export class HudController {
  private readonly qualityManager: QualityManager;
  private readonly callbacks: HudCallbacks;

  private readonly perfBadge: HTMLElement;
  private readonly shortcutHint: HTMLElement;
  private readonly labelsLayer: HTMLElement;
  private readonly planetNav: HTMLElement;
  private readonly overviewDock: HTMLElement;
  private readonly btnPlayPause: HTMLButtonElement;
  private readonly iconPause: SVGElement;
  private readonly iconPlay: SVGElement;
  private readonly speedSlider: HTMLInputElement;
  private readonly speedValue: HTMLElement;
  private readonly btnOverview: HTMLButtonElement;
  private readonly btnSolarStorm: HTMLButtonElement;
  private readonly btnSolarStormLabel: HTMLElement;
  private readonly btnSkySwapEntry: HTMLButtonElement;
  private readonly btnOrbits: HTMLButtonElement;
  private readonly btnLabels: HTMLButtonElement;
  private readonly btnAsteroids: HTMLButtonElement;
  private readonly btnPureMode: HTMLButtonElement;
  private readonly restoreHudBtn: HTMLButtonElement;
  private readonly qualityButtons: HTMLButtonElement[];

  private readonly renderNotice: HTMLElement;
  private readonly renderNoticeTitle: HTMLElement;
  private readonly renderNoticeMsg: HTMLElement;
  private readonly renderNoticeClose: HTMLButtonElement;
  private readonly renderNoticeReload: HTMLButtonElement;

  private readonly navButtons = new Map<string, HTMLButtonElement>();
  private readonly unsubscribeQuality: () => void;

  private currentSceneMode: SceneId = 'overview';

  private state: OverviewSettingsSnapshot = {
    isPlaying: true,
    speedMultiplier: 1.0,
    showOrbits: true,
    showLabels: true,
    showAsteroids: true,
  };

  constructor(qualityManager: QualityManager, callbacks: HudCallbacks) {
    this.qualityManager = qualityManager;
    this.callbacks = callbacks;

    this.perfBadge = document.getElementById('perf-badge')!;
    this.shortcutHint = document.getElementById('overview-shortcut-hint')!;
    this.labelsLayer = document.getElementById('labels-layer')!;
    this.planetNav = document.getElementById('planet-nav')!;
    this.overviewDock = document.getElementById('overview-dock')!;
    this.btnPlayPause = document.getElementById('btn-play-pause') as HTMLButtonElement;
    this.iconPause = document.getElementById('icon-pause') as unknown as SVGElement;
    this.iconPlay = document.getElementById('icon-play') as unknown as SVGElement;
    this.speedSlider = document.getElementById('speed-slider') as HTMLInputElement;
    this.speedValue = document.getElementById('speed-value')!;
    this.btnOverview = document.getElementById('btn-overview') as HTMLButtonElement;
    this.btnSolarStorm = document.getElementById('btn-solar-storm') as HTMLButtonElement;
    this.btnSolarStormLabel = document.getElementById('btn-solar-storm-label')!;
    this.btnSkySwapEntry = document.getElementById('btn-sky-swap-entry') as HTMLButtonElement;
    this.btnOrbits = document.getElementById('btn-orbits') as HTMLButtonElement;
    this.btnLabels = document.getElementById('btn-labels') as HTMLButtonElement;
    this.btnAsteroids = document.getElementById('btn-asteroids') as HTMLButtonElement;
    this.btnPureMode = document.getElementById('btn-pure-mode') as HTMLButtonElement;
    this.restoreHudBtn = document.getElementById('restore-hud-btn') as HTMLButtonElement;
    this.qualityButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[data-quality-tier]'),
    );

    this.renderNotice = document.getElementById('render-notice')!;
    this.renderNoticeTitle = document.getElementById('render-notice-title')!;
    this.renderNoticeMsg = document.getElementById('render-notice-msg')!;
    this.renderNoticeClose = document.getElementById('render-notice-close') as HTMLButtonElement;
    this.renderNoticeReload = document.getElementById('render-notice-reload') as HTMLButtonElement;

    this.buildPlanetNav();
    this.bindEvents();
    this.syncQualityButtons(this.qualityManager.getTier());

    this.unsubscribeQuality = this.qualityManager.onChange((tier) => {
      this.syncQualityButtons(tier);
    });
  }

  private buildPlanetNav(): void {
    this.planetNav.innerHTML = '';
    for (const body of CELESTIAL_DATA) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.bodyId = body.id;
      btn.className =
        'nav-planet-btn flex-shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-slate-300 hover:text-white hover:bg-slate-700/60 border border-transparent transition flex items-center gap-1.5 cursor-pointer';
      btn.innerHTML = `<span class="w-2 h-2 rounded-full" style="background:${body.color}"></span>${body.nameCn}`;
      btn.addEventListener('click', () => this.callbacks.onSelectBody(body.id));
      this.planetNav.appendChild(btn);
      this.navButtons.set(body.id, btn);
    }
  }

  private bindEvents(): void {
    this.btnPlayPause.addEventListener('click', this.togglePlay);
    this.speedSlider.addEventListener('input', this.handleSpeedInput);
    this.btnOverview.addEventListener('click', this.handleOverviewClick);
    this.btnSolarStorm.addEventListener('click', this.handleSolarStormClick);
    this.btnSkySwapEntry.addEventListener('click', this.handleSkySwapClick);
    this.btnOrbits.addEventListener('click', this.handleOrbitsToggle);
    this.btnLabels.addEventListener('click', this.handleLabelsToggle);
    this.btnAsteroids.addEventListener('click', this.handleAsteroidsToggle);
    this.btnPureMode.addEventListener('click', this.handleEnterPureMode);
    this.restoreHudBtn.addEventListener('click', this.handleExitPureMode);
    this.renderNoticeClose.addEventListener('click', this.handleCloseNotice);
    this.renderNoticeReload.addEventListener('click', this.handleReload);

    for (const btn of this.qualityButtons) {
      btn.addEventListener('click', () => {
        const tier = btn.dataset.qualityTier as QualityTier | undefined;
        if (tier) {
          this.qualityManager.setTier(tier);
        }
      });
    }

    window.addEventListener('keydown', this.handleKeyDown);
  }

  private setToggleBtnStyle(btn: HTMLButtonElement, active: boolean): void {
    btn.classList.toggle('bg-sky-500/20', active);
    btn.classList.toggle('border-sky-400/40', active);
    btn.classList.toggle('text-sky-300', active);
    btn.classList.toggle('bg-slate-800/70', !active);
    btn.classList.toggle('border-slate-700/80', !active);
    btn.classList.toggle('text-slate-400', !active);
  }

  private syncQualityButtons(activeTier: QualityTier): void {
    for (const btn of this.qualityButtons) {
      btn.classList.toggle('active', btn.dataset.qualityTier === activeTier);
    }
  }

  private readonly togglePlay = (): void => {
    this.state = { ...this.state, isPlaying: !this.state.isPlaying };
    this.iconPause.classList.toggle('hidden', !this.state.isPlaying);
    this.iconPlay.classList.toggle('hidden', this.state.isPlaying);
    this.callbacks.onSettingsChange(this.getSettingsSnapshot());
  };

  private readonly handleSpeedInput = (e: Event): void => {
    const val = parseFloat((e.target as HTMLInputElement).value);
    this.state = { ...this.state, speedMultiplier: val };
    this.speedValue.textContent = `${val.toFixed(1)}x`;
    this.callbacks.onSettingsChange(this.getSettingsSnapshot());
  };

  private readonly handleOverviewClick = (): void => {
    this.callbacks.onResetOverview();
  };

  private readonly handleSolarStormClick = (): void => {
    this.callbacks.onTriggerSolarStorm?.();
  };

  private readonly handleSkySwapClick = (): void => {
    this.callbacks.onEnterSkySwap?.();
  };

  private readonly handleOrbitsToggle = (): void => {
    this.state = { ...this.state, showOrbits: !this.state.showOrbits };
    this.setToggleBtnStyle(this.btnOrbits, this.state.showOrbits);
    this.callbacks.onSettingsChange(this.getSettingsSnapshot());
  };

  private readonly handleLabelsToggle = (): void => {
    this.state = { ...this.state, showLabels: !this.state.showLabels };
    this.setToggleBtnStyle(this.btnLabels, this.state.showLabels);
    this.callbacks.onSettingsChange(this.getSettingsSnapshot());
  };

  private readonly handleAsteroidsToggle = (): void => {
    this.state = { ...this.state, showAsteroids: !this.state.showAsteroids };
    this.setToggleBtnStyle(this.btnAsteroids, this.state.showAsteroids);
    this.callbacks.onSettingsChange(this.getSettingsSnapshot());
  };

  private readonly handleEnterPureMode = (): void => {
    document.body.classList.add('pure-mode');
  };

  private readonly handleExitPureMode = (): void => {
    document.body.classList.remove('pure-mode');
  };

  private readonly handleCloseNotice = (): void => {
    this.renderNotice.classList.add('hidden');
  };

  private readonly handleReload = (): void => {
    window.location.reload();
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    if (e.code === 'Space') {
      if (this.currentSceneMode !== 'overview') return;
      e.preventDefault();
      this.togglePlay();
    } else if (e.code === 'Escape') {
      if (document.body.classList.contains('pure-mode')) {
        document.body.classList.remove('pure-mode');
      } else if (this.callbacks.onEscape) {
        this.callbacks.onEscape();
      } else {
        this.callbacks.onResetOverview();
      }
    }
  };

  getSettingsSnapshot(): OverviewSettingsSnapshot {
    return { ...this.state };
  }

  setSelectedNavBody(bodyId: string | null): void {
    this.navButtons.forEach((btn, id) => {
      const active = id === bodyId;
      btn.classList.toggle('bg-sky-500/25', active);
      btn.classList.toggle('border-sky-400/50', active);
      btn.classList.toggle('text-sky-300', active);
    });
  }

  setSceneMode(mode: SceneId): void {
    this.currentSceneMode = mode;
    const isOverview = mode === 'overview';
    const isSkySwap = mode === 'skyswap';
    this.overviewDock.classList.toggle('hidden', !isOverview);
    this.shortcutHint.classList.toggle('hidden', !isOverview);
    this.shortcutHint.classList.toggle('sm:block', isOverview);
    this.labelsLayer.style.display = isOverview && this.state.showLabels ? 'block' : 'none';
    this.btnSkySwapEntry.classList.toggle('bg-indigo-500/40', isSkySwap);
    this.btnSkySwapEntry.classList.toggle('border-indigo-300/75', isSkySwap);
    this.btnSkySwapEntry.classList.toggle('text-white', isSkySwap);
  }

  setOverviewDockVisible(visible: boolean): void {
    this.overviewDock.classList.toggle('hidden', !visible);
  }

  updateStats(stats: EngineStats): void {
    const label = QUALITY_CONFIGS[stats.tier].label;
    this.perfBadge.textContent = `${stats.fps} FPS · ${stats.dpr.toFixed(1)}x · ${label}`;
    this.perfBadge.dataset.geometries = String(stats.geometries);
    this.perfBadge.dataset.textures = String(stats.textures);
  }

  showRenderNotice(title: string, msg: string): void {
    this.renderNoticeTitle.textContent = title;
    this.renderNoticeMsg.textContent = msg;
    this.renderNotice.classList.remove('hidden');
  }

  hideRenderNotice(): void {
    this.renderNotice.classList.add('hidden');
  }

  setSolarStormState(active: boolean, phaseText?: string): void {
    this.btnSolarStormLabel.textContent =
      active && phaseText ? phaseText : '触发太阳风暴';
    this.btnSolarStorm.classList.toggle('bg-amber-500/35', active);
    this.btnSolarStorm.classList.toggle('border-amber-300/75', active);
    this.btnSolarStorm.classList.toggle('text-amber-100', active);
    this.btnSolarStorm.classList.toggle('animate-pulse', active);
    this.btnSolarStorm.classList.toggle('bg-amber-500/20', !active);
    this.btnSolarStorm.classList.toggle('border-amber-400/45', !active);
    this.btnSolarStorm.classList.toggle('text-amber-200', !active);
  }

  dispose(): void {
    this.unsubscribeQuality();
    this.btnPlayPause.removeEventListener('click', this.togglePlay);
    this.speedSlider.removeEventListener('input', this.handleSpeedInput);
    this.btnOverview.removeEventListener('click', this.handleOverviewClick);
    this.btnSolarStorm.removeEventListener('click', this.handleSolarStormClick);
    this.btnSkySwapEntry.removeEventListener('click', this.handleSkySwapClick);
    this.btnOrbits.removeEventListener('click', this.handleOrbitsToggle);
    this.btnLabels.removeEventListener('click', this.handleLabelsToggle);
    this.btnAsteroids.removeEventListener('click', this.handleAsteroidsToggle);
    this.btnPureMode.removeEventListener('click', this.handleEnterPureMode);
    this.restoreHudBtn.removeEventListener('click', this.handleExitPureMode);
    this.renderNoticeClose.removeEventListener('click', this.handleCloseNotice);
    this.renderNoticeReload.removeEventListener('click', this.handleReload);
    window.removeEventListener('keydown', this.handleKeyDown);
  }
}
