import { CELESTIAL_DATA } from '../data/celestialData';
import type { EngineStats } from '../core/Engine';
import { QUALITY_CONFIGS, type QualityManager, type QualityTier } from '../core/QualityManager';
import type { OverviewSettingsSnapshot } from '../scenes/SolarOverviewScene';
import type {
  BlackHolePresetId,
  CatastropheCameraMode,
  CatastropheStateSnapshot,
} from '../simulation/BlackHoleCatastrophe';

import type { SceneId } from '../scenes/BaseScene';

export type MobileDrawerState = 'none' | 'controls' | 'info';

export interface HudCallbacks {
  onSelectBody: (id: string) => void;
  onResetOverview: () => void;
  onTriggerSolarStorm?: () => void;
  onEnterSkySwap?: () => void;
  onEnterBlackHole?: () => void;
  onEnterEuropa?: () => void;
  onTriggerCatastrophe?: (preset: BlackHolePresetId) => void;
  onCatastropheSpeedChange?: (scale: number) => void;
  onCatastropheCameraToggle?: (mode: CatastropheCameraMode) => void;
  onResetCatastrophe?: () => void;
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
  private readonly btnBlackHoleEntry: HTMLButtonElement;
  private readonly btnEuropaEntry: HTMLButtonElement;
  private readonly europaProximityToast: HTMLElement;
  private readonly btnEuropaToastEnter: HTMLButtonElement;
  private readonly btnBhCatastrophe: HTMLButtonElement;
  private readonly catastrophePanel: HTMLElement;
  private readonly catastropheCloseBtn: HTMLButtonElement;
  private readonly catastropheResetBtn: HTMLButtonElement;
  private readonly catastropheTrackBtn: HTMLButtonElement;
  private readonly catastropheSpeedSlider: HTMLInputElement;
  private readonly catastropheSpeedValueEl: HTMLElement;
  private readonly catastropheSunPctEl: HTMLElement;
  private readonly catastropheCountsEl: HTMLElement;
  private readonly catastrophePhaseEl: HTMLElement;
  private readonly catastropheDistEl: HTMLElement;
  private readonly catastropheLogEl: HTMLElement;
  private readonly bhPresetButtons: HTMLButtonElement[];
  private readonly btnOrbits: HTMLButtonElement;
  private readonly btnLabels: HTMLButtonElement;
  private readonly btnAsteroids: HTMLButtonElement;
  private readonly btnPureMode: HTMLButtonElement;
  private readonly btnHeaderPureMode: HTMLButtonElement;
  private readonly btnBhPureMode: HTMLButtonElement;
  private readonly btnEuropaPureMode: HTMLButtonElement;
  private readonly btnMobileControls: HTMLButtonElement;
  private readonly btnMobileInfo: HTMLButtonElement;
  private readonly btnMobilePure: HTMLButtonElement;
  private readonly btnMobileReturn: HTMLButtonElement;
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
  private catastropheActive = false;
  private catastropheCamMode: CatastropheCameraMode = 'overview';
  private mobileDrawer: MobileDrawerState = 'none';
  private isCompactHud = false;
  private hasSelectedBody = false;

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
    this.btnBlackHoleEntry = document.getElementById('btn-black-hole-entry') as HTMLButtonElement;
    this.btnEuropaEntry = document.getElementById('btn-europa-entry') as HTMLButtonElement;
    this.europaProximityToast = document.getElementById('europa-proximity-toast')!;
    this.btnEuropaToastEnter = document.getElementById('btn-europa-toast-enter') as HTMLButtonElement;
    this.btnBhCatastrophe = document.getElementById('btn-bh-catastrophe') as HTMLButtonElement;
    this.catastrophePanel = document.getElementById('catastrophe-panel')!;
    this.catastropheCloseBtn = document.getElementById('btn-bh-close-panel') as HTMLButtonElement;
    this.catastropheResetBtn = document.getElementById('btn-bh-reset') as HTMLButtonElement;
    this.catastropheTrackBtn = document.getElementById('btn-bh-track-cam') as HTMLButtonElement;
    this.catastropheSpeedSlider = document.getElementById('catastrophe-speed-slider') as HTMLInputElement;
    this.catastropheSpeedValueEl = document.getElementById('catastrophe-speed-value')!;
    this.catastropheSunPctEl = document.getElementById('catastrophe-sun-pct')!;
    this.catastropheCountsEl = document.getElementById('catastrophe-counts')!;
    this.catastrophePhaseEl = document.getElementById('catastrophe-phase')!;
    this.catastropheDistEl = document.getElementById('catastrophe-dist')!;
    this.catastropheLogEl = document.getElementById('catastrophe-log')!;
    this.bhPresetButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[data-bh-preset]'),
    );
    this.btnOrbits = document.getElementById('btn-orbits') as HTMLButtonElement;
    this.btnLabels = document.getElementById('btn-labels') as HTMLButtonElement;
    this.btnAsteroids = document.getElementById('btn-asteroids') as HTMLButtonElement;
    this.btnPureMode = document.getElementById('btn-pure-mode') as HTMLButtonElement;
    this.btnHeaderPureMode = document.getElementById('btn-header-pure-mode') as HTMLButtonElement;
    this.btnBhPureMode = document.getElementById('btn-bh-pure-mode') as HTMLButtonElement;
    this.btnEuropaPureMode = document.getElementById('btn-europa-pure-mode') as HTMLButtonElement;
    this.btnMobileControls = document.getElementById('btn-mobile-controls') as HTMLButtonElement;
    this.btnMobileInfo = document.getElementById('btn-mobile-info') as HTMLButtonElement;
    this.btnMobilePure = document.getElementById('btn-mobile-pure') as HTMLButtonElement;
    this.btnMobileReturn = document.getElementById('btn-mobile-return') as HTMLButtonElement;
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
    this.syncCompactViewport();
    this.setMobileDrawer('none');
    this.syncMobileInfoButton();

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
    this.btnBlackHoleEntry.addEventListener('click', this.handleBlackHoleClick);
    this.btnEuropaEntry.addEventListener('click', this.handleEuropaClick);
    this.btnEuropaToastEnter.addEventListener('click', this.handleEuropaClick);
    this.btnBhCatastrophe.addEventListener('click', this.handleBhCatastropheClick);
    this.catastropheCloseBtn.addEventListener('click', this.handleCloseCatastrophePanel);
    this.catastropheResetBtn.addEventListener('click', this.handleResetCatastropheClick);
    this.catastropheTrackBtn.addEventListener('click', this.handleCatastropheTrackClick);
    this.catastropheSpeedSlider.addEventListener('input', this.handleCatastropheSpeedInput);
    for (const btn of this.bhPresetButtons) {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.bhPreset as BlackHolePresetId | undefined;
        if (preset) {
          this.catastrophePanel.classList.remove('hidden');
          this.callbacks.onTriggerCatastrophe?.(preset);
        }
      });
    }
    this.btnOrbits.addEventListener('click', this.handleOrbitsToggle);
    this.btnLabels.addEventListener('click', this.handleLabelsToggle);
    this.btnAsteroids.addEventListener('click', this.handleAsteroidsToggle);
    this.btnPureMode.addEventListener('click', this.handleEnterPureMode);
    this.btnHeaderPureMode.addEventListener('click', this.handleEnterPureMode);
    this.btnBhPureMode.addEventListener('click', this.handleEnterPureMode);
    this.btnEuropaPureMode.addEventListener('click', this.handleEnterPureMode);
    this.btnMobileControls.addEventListener('click', this.handleMobileControlsClick);
    this.btnMobileInfo.addEventListener('click', this.handleMobileInfoClick);
    this.btnMobilePure.addEventListener('click', this.handleEnterPureMode);
    this.btnMobileReturn.addEventListener('click', this.handleMobileReturnClick);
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
    window.addEventListener('resize', this.syncCompactViewport);
    window.addEventListener('orientationchange', this.syncCompactViewport);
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

  private readonly handleBlackHoleClick = (): void => {
    this.callbacks.onEnterBlackHole?.();
  };

  private readonly handleEuropaClick = (): void => {
    this.callbacks.onEnterEuropa?.();
  };

  setEuropaProximity(near: boolean): void {
    this.europaProximityToast.classList.toggle('hidden', !near || this.currentSceneMode !== 'overview');
  }

  private readonly syncCompactViewport = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.isCompactHud = w <= 960 || h <= 560;
    const isLandscape = this.isCompactHud && w > h && h <= 560;
    document.body.classList.toggle('compact-hud', this.isCompactHud);
    document.body.classList.toggle('compact-landscape', isLandscape);
  };

  setMobileDrawer(next: MobileDrawerState): void {
    this.mobileDrawer = next;
    document.body.dataset.mobileDrawer = next;
    this.btnMobileControls.classList.toggle('active', next === 'controls');
    this.btnMobileInfo.classList.toggle('active', next === 'info');
  }

  private syncMobileInfoButton(): void {
    const showInfo = this.currentSceneMode !== 'overview' || this.hasSelectedBody;
    this.btnMobileInfo.classList.toggle('hidden', !showInfo);
  }

  setHasSelectedBody(has: boolean): void {
    const changed = this.hasSelectedBody !== has;
    this.hasSelectedBody = has;
    this.syncMobileInfoButton();
    if (!changed) return;

    if (has && this.isCompactHud && this.currentSceneMode === 'overview') {
      this.setMobileDrawer('info');
    } else if (!has && this.mobileDrawer === 'info' && this.currentSceneMode === 'overview') {
      this.setMobileDrawer('none');
    }
  }

  private readonly handleMobileControlsClick = (): void => {
    this.setMobileDrawer(this.mobileDrawer === 'controls' ? 'none' : 'controls');
  };

  private readonly handleMobileInfoClick = (): void => {
    this.setMobileDrawer(this.mobileDrawer === 'info' ? 'none' : 'info');
  };

  private readonly handleMobileReturnClick = (): void => {
    this.callbacks.onEscape?.();
  };

  private readonly handleBhCatastropheClick = (): void => {
    const isHidden = this.catastrophePanel.classList.contains('hidden');
    if (isHidden) {
      this.catastrophePanel.classList.remove('hidden');
      document.body.classList.add('catastrophe-drawer-open');
      if (this.isCompactHud) {
        this.setMobileDrawer('controls');
      }
      if (!this.catastropheActive) {
        this.callbacks.onTriggerCatastrophe?.('intermediate');
      }
    } else if (!this.catastropheActive) {
      this.catastrophePanel.classList.add('hidden');
      document.body.classList.remove('catastrophe-drawer-open');
      if (this.isCompactHud && this.mobileDrawer === 'controls') {
        this.setMobileDrawer('none');
      }
    } else {
      this.catastrophePanel.classList.remove('hidden');
      document.body.classList.add('catastrophe-drawer-open');
      if (this.isCompactHud) {
        this.setMobileDrawer('controls');
      }
    }
  };

  private readonly handleCloseCatastrophePanel = (): void => {
    this.catastrophePanel.classList.add('hidden');
    document.body.classList.remove('catastrophe-drawer-open');
    if (this.isCompactHud && this.mobileDrawer === 'controls') {
      this.setMobileDrawer('none');
    }
  };

  private readonly handleResetCatastropheClick = (): void => {
    this.callbacks.onResetCatastrophe?.();
  };

  private readonly handleCatastropheTrackClick = (): void => {
    const next: CatastropheCameraMode = this.catastropheCamMode === 'overview' ? 'trackBh' : 'overview';
    this.catastropheCamMode = next;
    this.callbacks.onCatastropheCameraToggle?.(next);
  };

  private readonly handleCatastropheSpeedInput = (e: Event): void => {
    const val = parseFloat((e.target as HTMLInputElement).value);
    this.catastropheSpeedValueEl.textContent = `${val.toFixed(1)}x`;
    this.callbacks.onCatastropheSpeedChange?.(val);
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
    } else if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      document.body.classList.toggle('pure-mode');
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
    const isBlackHole = mode === 'blackhole';
    this.overviewDock.classList.toggle('hidden', !isOverview);
    this.shortcutHint.classList.toggle('hidden', !isOverview);
    this.shortcutHint.classList.toggle('sm:block', isOverview);
    if (!isOverview) {
      this.catastrophePanel.classList.add('hidden');
      this.europaProximityToast.classList.add('hidden');
      document.body.classList.remove('catastrophe-drawer-open');
      this.hasSelectedBody = false;
    }
    this.setMobileDrawer('none');
    this.btnMobileReturn.classList.toggle('hidden', isOverview);
    this.syncMobileInfoButton();
    this.labelsLayer.style.display = isOverview && this.state.showLabels ? 'block' : 'none';
    this.btnSkySwapEntry.classList.toggle('bg-indigo-500/40', isSkySwap);
    this.btnSkySwapEntry.classList.toggle('border-indigo-300/75', isSkySwap);
    this.btnSkySwapEntry.classList.toggle('text-white', isSkySwap);
    this.btnBlackHoleEntry.classList.toggle('bg-violet-500/45', isBlackHole);
    this.btnBlackHoleEntry.classList.toggle('border-violet-300/80', isBlackHole);
    this.btnBlackHoleEntry.classList.toggle('text-white', isBlackHole);
  }

  updateCatastropheState(snapshot: CatastropheStateSnapshot): void {
    this.catastropheActive = snapshot.active;
    this.catastropheCamMode = snapshot.cameraMode;
    this.catastropheSunPctEl.textContent = `${snapshot.sunRadiusPercent}%`;
    this.catastropheCountsEl.textContent = `${snapshot.shreddedCount} / ${snapshot.frozenCount}`;
    this.catastrophePhaseEl.textContent = snapshot.phaseLabel;
    this.catastropheDistEl.textContent = snapshot.active ? `${snapshot.sunBhDistance.toFixed(1)} u` : '--';
    this.catastropheSpeedSlider.value = snapshot.timeScale.toFixed(1);
    this.catastropheSpeedValueEl.textContent = `${snapshot.timeScale.toFixed(1)}x`;

    const isTrack = snapshot.cameraMode === 'trackBh';
    this.catastropheTrackBtn.textContent = isTrack ? '视角：追踪黑洞' : '视角：太阳系全景';
    this.catastropheTrackBtn.classList.toggle('bg-violet-500/35', isTrack);
    this.catastropheTrackBtn.classList.toggle('border-violet-400/60', isTrack);
    this.catastropheTrackBtn.classList.toggle('text-violet-100', isTrack);
    this.catastropheTrackBtn.classList.toggle('bg-slate-800/80', !isTrack);
    this.catastropheTrackBtn.classList.toggle('border-slate-700/80', !isTrack);
    this.catastropheTrackBtn.classList.toggle('text-slate-200', !isTrack);

    this.btnBhCatastrophe.classList.toggle('bg-fuchsia-500/35', snapshot.active);
    this.btnBhCatastrophe.classList.toggle('border-fuchsia-300/80', snapshot.active);
    this.btnBhCatastrophe.classList.toggle('animate-pulse', snapshot.active);

    for (const btn of this.bhPresetButtons) {
      const isSelected = snapshot.active && btn.dataset.bhPreset === snapshot.presetId;
      btn.classList.toggle('border-violet-300', isSelected);
      btn.classList.toggle('bg-violet-500/40', isSelected);
    }

    if (snapshot.events.length === 0) {
      this.catastropheLogEl.innerHTML =
        '<div class="text-slate-400">太阳系已恢复稳定轨道。选择质量预设观测系外掠入。</div>';
      return;
    }

    this.catastropheLogEl.innerHTML = snapshot.events
      .map((ev) => {
        const cls =
          ev.severity === 'danger'
            ? 'text-rose-300'
            : ev.severity === 'warn'
              ? 'text-amber-300'
              : 'text-sky-300';
        return `<div class="${cls} leading-snug"><span class="font-display text-[10px] text-slate-500 mr-1">[${ev.timeSec.toFixed(1)}s]</span>${ev.message}</div>`;
      })
      .join('');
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
    this.btnBlackHoleEntry.removeEventListener('click', this.handleBlackHoleClick);
    this.btnEuropaEntry.removeEventListener('click', this.handleEuropaClick);
    this.btnEuropaToastEnter.removeEventListener('click', this.handleEuropaClick);
    this.btnBhCatastrophe.removeEventListener('click', this.handleBhCatastropheClick);
    this.catastropheCloseBtn.removeEventListener('click', this.handleCloseCatastrophePanel);
    this.catastropheResetBtn.removeEventListener('click', this.handleResetCatastropheClick);
    this.catastropheTrackBtn.removeEventListener('click', this.handleCatastropheTrackClick);
    this.catastropheSpeedSlider.removeEventListener('input', this.handleCatastropheSpeedInput);
    this.btnOrbits.removeEventListener('click', this.handleOrbitsToggle);
    this.btnLabels.removeEventListener('click', this.handleLabelsToggle);
    this.btnAsteroids.removeEventListener('click', this.handleAsteroidsToggle);
    this.btnPureMode.removeEventListener('click', this.handleEnterPureMode);
    this.btnHeaderPureMode.removeEventListener('click', this.handleEnterPureMode);
    this.btnBhPureMode.removeEventListener('click', this.handleEnterPureMode);
    this.btnEuropaPureMode.removeEventListener('click', this.handleEnterPureMode);
    this.btnMobileControls.removeEventListener('click', this.handleMobileControlsClick);
    this.btnMobileInfo.removeEventListener('click', this.handleMobileInfoClick);
    this.btnMobilePure.removeEventListener('click', this.handleEnterPureMode);
    this.btnMobileReturn.removeEventListener('click', this.handleMobileReturnClick);
    this.restoreHudBtn.removeEventListener('click', this.handleExitPureMode);
    this.renderNoticeClose.removeEventListener('click', this.handleCloseNotice);
    this.renderNoticeReload.removeEventListener('click', this.handleReload);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('resize', this.syncCompactViewport);
    window.removeEventListener('orientationchange', this.syncCompactViewport);
  }
}
