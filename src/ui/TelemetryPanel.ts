import { CELESTIAL_BY_ID } from '../data/celestialData';
import {
  DIVE_ATMOSPHERE_DATA,
  type AtmosphereSample,
  type DiveBodyId,
} from '../data/atmosphereData';
import {
  INTERIOR_BODY_ORDER,
  type InteriorLayerData,
  type PlanetInteriorSpec,
} from '../data/interiorData';
import { MARS_SCIENCE_SITES, type MarsScienceSite } from '../data/marsSurfaceData';
import type { DiveMotionMode } from '../scenes/GasGiantDiveScene';
import type { MarsCameraMode, MarsTelemetrySnapshot } from '../scenes/MarsSurfaceScene';

export interface TelemetryPanelCallbacks {
  onCutAngleChange: (deg: number) => void;
  onExplodeChange: (percent: number) => void;
  onLayerSelect: (layerId: string) => void;
  onLayerHover: (layerId: string | null) => void;
  onSwitchBody: (bodyId: string) => void;
  onReturnOrbit: () => void;
}

export class TelemetryPanel {
  private readonly toolbarEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly bottomBarEl: HTMLElement;

  private readonly cutSlider: HTMLInputElement;
  private readonly cutValueEl: HTMLElement;
  private readonly explodeSlider: HTMLInputElement;
  private readonly explodeValueEl: HTMLElement;
  private readonly returnBtn: HTMLButtonElement;

  private readonly planetCnEl: HTMLElement;
  private readonly planetEnEl: HTMLElement;
  private readonly planetSubtitleEl: HTMLElement;
  private readonly layerListEl: HTMLElement;
  private readonly bodyNavEl: HTMLElement;

  private readonly layerDotEl: HTMLElement;
  private readonly layerNameEl: HTMLElement;
  private readonly layerStateEl: HTMLElement;
  private readonly layerEnEl: HTMLElement;
  private readonly layerDepthEl: HTMLElement;
  private readonly layerTempEl: HTMLElement;
  private readonly layerPressureEl: HTMLElement;
  private readonly layerSpanEl: HTMLElement;
  private readonly layerCompEl: HTMLElement;
  private readonly layerDescEl: HTMLElement;

  private readonly callbacks: TelemetryPanelCallbacks;
  private readonly layerButtons = new Map<string, HTMLButtonElement>();
  private readonly bodyNavButtons = new Map<string, HTMLButtonElement>();

  private activeSpec: PlanetInteriorSpec | null = null;
  private selectedLayer: InteriorLayerData | null = null;
  private isCutDragging = false;

  constructor(callbacks: TelemetryPanelCallbacks) {
    this.callbacks = callbacks;

    this.toolbarEl = document.getElementById('interior-toolbar')!;
    this.panelEl = document.getElementById('interior-telemetry-panel')!;
    this.bottomBarEl = document.getElementById('interior-bottom-bar')!;

    this.cutSlider = document.getElementById('cut-angle-slider') as HTMLInputElement;
    this.cutValueEl = document.getElementById('cut-angle-value')!;
    this.explodeSlider = document.getElementById('explode-slider') as HTMLInputElement;
    this.explodeValueEl = document.getElementById('explode-value')!;
    this.returnBtn = document.getElementById('btn-return-orbit') as HTMLButtonElement;

    this.planetCnEl = document.getElementById('interior-planet-cn')!;
    this.planetEnEl = document.getElementById('interior-planet-en')!;
    this.planetSubtitleEl = document.getElementById('interior-planet-subtitle')!;
    this.layerListEl = document.getElementById('interior-layer-list')!;
    this.bodyNavEl = document.getElementById('interior-body-nav')!;

    this.layerDotEl = document.getElementById('interior-layer-dot')!;
    this.layerNameEl = document.getElementById('interior-layer-name')!;
    this.layerStateEl = document.getElementById('interior-layer-state')!;
    this.layerEnEl = document.getElementById('interior-layer-en')!;
    this.layerDepthEl = document.getElementById('interior-layer-depth')!;
    this.layerTempEl = document.getElementById('interior-layer-temp')!;
    this.layerPressureEl = document.getElementById('interior-layer-pressure')!;
    this.layerSpanEl = document.getElementById('interior-layer-span')!;
    this.layerCompEl = document.getElementById('interior-layer-comp')!;
    this.layerDescEl = document.getElementById('interior-layer-desc')!;

    this.buildBodyNav();
    this.bindEvents();
  }

  private buildBodyNav(): void {
    this.bodyNavEl.innerHTML = '';
    for (const bodyId of INTERIOR_BODY_ORDER) {
      const body = CELESTIAL_BY_ID[bodyId];
      if (!body) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.interiorBody = bodyId;
      btn.className =
        'px-2.5 py-1 rounded-xl text-[11px] font-medium text-slate-300 hover:text-white hover:bg-slate-700/60 border border-transparent transition flex items-center gap-1.5 cursor-pointer shrink-0';
      btn.innerHTML = `<span class="w-2 h-2 rounded-full" style="background:${body.color}"></span>${body.nameCn}`;
      btn.addEventListener('click', () => this.callbacks.onSwitchBody(bodyId));
      this.bodyNavEl.appendChild(btn);
      this.bodyNavButtons.set(bodyId, btn);
    }
  }

  private bindEvents(): void {
    this.cutSlider.addEventListener('pointerdown', this.handleCutStart);
    this.cutSlider.addEventListener('input', this.handleCutInput);
    this.cutSlider.addEventListener('pointerup', this.handleCutEnd);
    this.explodeSlider.addEventListener('input', this.handleExplodeInput);
    this.returnBtn.addEventListener('click', this.handleReturn);
  }

  private readonly handleCutStart = (): void => {
    this.isCutDragging = true;
  };

  private readonly handleCutInput = (e: Event): void => {
    this.isCutDragging = true;
    const deg = parseFloat((e.target as HTMLInputElement).value);
    this.cutValueEl.textContent = `${Math.round(deg)}°`;
    this.callbacks.onCutAngleChange(deg);
  };

  private readonly handleCutEnd = (): void => {
    this.isCutDragging = false;
  };

  private readonly handleExplodeInput = (e: Event): void => {
    const pct = parseFloat((e.target as HTMLInputElement).value);
    this.explodeValueEl.textContent = `${Math.round(pct)}%`;
    this.callbacks.onExplodeChange(pct);
  };

  private readonly handleReturn = (): void => {
    this.callbacks.onReturnOrbit();
  };

  setVisible(visible: boolean): void {
    this.toolbarEl.classList.toggle('hidden', !visible);
    this.panelEl.classList.toggle('hidden', !visible);
    this.bottomBarEl.classList.toggle('hidden', !visible);
  }

  resetSliders(): void {
    this.cutSlider.value = '90';
    this.cutValueEl.textContent = '90°';
    this.explodeSlider.value = '0';
    this.explodeValueEl.textContent = '0%';
  }

  syncCutAngleFromScene(deg: number): void {
    if (this.isCutDragging) return;
    this.cutSlider.value = String(deg);
    this.cutValueEl.textContent = `${deg}°`;
  }

  loadSpec(spec: PlanetInteriorSpec, initialLayer: InteriorLayerData): void {
    this.activeSpec = spec;
    this.selectedLayer = initialLayer;
    this.resetSliders();

    this.planetCnEl.textContent = spec.nameCn;
    this.planetEnEl.textContent = `${spec.nameEn} // INTERIOR`;
    this.planetSubtitleEl.textContent = spec.subtitle;

    this.bodyNavButtons.forEach((btn, id) => {
      const active = id === spec.bodyId;
      btn.classList.toggle('bg-sky-500/25', active);
      btn.classList.toggle('border-sky-400/50', active);
      btn.classList.toggle('text-sky-300', active);
    });

    this.layerListEl.innerHTML = '';
    this.layerButtons.clear();

    // Render outermost -> innermost so surface is at top and core at bottom
    const orderedLayers = [...spec.layers].reverse();
    for (const layer of orderedLayers) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.layerId = layer.id;
      btn.className =
        'w-full px-3 py-2 rounded-xl border border-slate-800/80 bg-slate-900/55 hover:bg-slate-800/75 text-left transition flex items-center justify-between gap-2 cursor-pointer';
      const pctSpan = Math.round((layer.outerRatio - layer.innerRatio) * 100);
      btn.innerHTML = `
        <span class="flex items-center gap-2 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${layer.badgeColor}"></span>
          <span class="text-xs font-medium text-slate-200 truncate">${layer.nameCn}</span>
        </span>
        <span class="font-display text-[10px] text-slate-400 shrink-0">${pctSpan}% R</span>
      `;
      btn.addEventListener('click', () => this.callbacks.onLayerSelect(layer.id));
      btn.addEventListener('mouseenter', () => this.callbacks.onLayerHover(layer.id));
      btn.addEventListener('mouseleave', () => this.callbacks.onLayerHover(null));
      this.layerListEl.appendChild(btn);
      this.layerButtons.set(layer.id, btn);
    }

    this.setSelectedLayer(initialLayer);
  }

  setSelectedLayer(layer: InteriorLayerData): void {
    this.selectedLayer = layer;
    this.updateLayerButtonStyles(layer.id, null);
    this.renderLayerDetails(layer);
  }

  setHoveredLayer(layer: InteriorLayerData | null): void {
    if (!this.activeSpec) return;
    const displayLayer = layer ?? this.selectedLayer;
    if (displayLayer) {
      this.renderLayerDetails(displayLayer);
    }
    this.updateLayerButtonStyles(this.selectedLayer?.id ?? null, layer?.id ?? null);
  }

  private updateLayerButtonStyles(selectedId: string | null, hoveredId: string | null): void {
    this.layerButtons.forEach((btn, id) => {
      const isSelected = id === selectedId;
      const isHovered = id === hoveredId;
      btn.classList.toggle('bg-sky-500/20', isSelected);
      btn.classList.toggle('border-sky-400/55', isSelected);
      btn.classList.toggle('border-sky-300/35', !isSelected && isHovered);
      btn.classList.toggle('bg-slate-800/80', !isSelected && isHovered);
      btn.classList.toggle('border-slate-800/80', !isSelected && !isHovered);
      btn.classList.toggle('bg-slate-900/55', !isSelected && !isHovered);
    });
  }

  private renderLayerDetails(layer: InteriorLayerData): void {
    this.layerDotEl.style.background = layer.badgeColor;
    this.layerNameEl.textContent = layer.nameCn;
    this.layerStateEl.textContent = layer.stateLabel;
    this.layerEnEl.textContent = layer.nameEn;
    this.layerDepthEl.textContent = layer.depthRange;
    this.layerTempEl.textContent = layer.temperature;
    this.layerPressureEl.textContent = layer.pressure;

    const innerPct = Math.round(layer.innerRatio * 100);
    const outerPct = Math.round(layer.outerRatio * 100);
    this.layerSpanEl.textContent = `${innerPct}% ~ ${outerPct}% 半径`;

    this.layerCompEl.innerHTML = '';
    for (const comp of layer.composition) {
      const tag = document.createElement('span');
      tag.className =
        'text-[10px] px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-200 border border-slate-700/70';
      tag.textContent = comp;
      this.layerCompEl.appendChild(tag);
    }

    this.layerDescEl.textContent = layer.description;
  }

  dispose(): void {
    this.cutSlider.removeEventListener('pointerdown', this.handleCutStart);
    this.cutSlider.removeEventListener('input', this.handleCutInput);
    this.cutSlider.removeEventListener('pointerup', this.handleCutEnd);
    this.explodeSlider.removeEventListener('input', this.handleExplodeInput);
    this.returnBtn.removeEventListener('click', this.handleReturn);
  }
}

export interface DiveTelemetryCallbacks {
  onModeChange: (mode: DiveMotionMode) => void;
  onDepthScrub: (depthKm: number) => void;
  onSwitchBody: (bodyId: DiveBodyId) => void;
  onEmergencyAscend: () => void;
}

export class DiveTelemetryController {
  private readonly toolbarEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly vignetteEl: HTMLElement;
  private readonly dangerBannerEl: HTMLElement;

  private readonly bodyButtons: HTMLButtonElement[];
  private readonly modeButtons: Record<DiveMotionMode, HTMLButtonElement>;
  private readonly headlightBadge: HTMLElement;
  private readonly emergencyBtn: HTMLButtonElement;

  private readonly planetCnEl: HTMLElement;
  private readonly planetEnEl: HTMLElement;
  private readonly statusBadgeEl: HTMLElement;
  private readonly depthSlider: HTMLInputElement;
  private readonly depthValueEl: HTMLElement;
  private readonly quickZonesEl: HTMLElement;

  private readonly readoutDepthEl: HTMLElement;
  private readonly readoutPressureEl: HTMLElement;
  private readonly readoutTempEl: HTMLElement;
  private readonly readoutWindEl: HTMLElement;

  private readonly layerDotEl: HTMLElement;
  private readonly layerNameEl: HTMLElement;
  private readonly layerEnEl: HTMLElement;
  private readonly layerPhenomenonEl: HTMLElement;
  private readonly layerCompEl: HTMLElement;
  private readonly layerDescEl: HTMLElement;
  private readonly lightningBadgeEl: HTMLElement;

  private readonly callbacks: DiveTelemetryCallbacks;
  private isDepthDragging = false;
  private renderedBodyId: DiveBodyId | null = null;
  private renderedLayerId: string | null = null;

  constructor(callbacks: DiveTelemetryCallbacks) {
    this.callbacks = callbacks;

    this.toolbarEl = document.getElementById('dive-toolbar')!;
    this.panelEl = document.getElementById('dive-telemetry-panel')!;
    this.vignetteEl = document.getElementById('dive-danger-vignette')!;
    this.dangerBannerEl = document.getElementById('dive-danger-banner')!;

    this.bodyButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[data-dive-body]'),
    );
    this.modeButtons = {
      ascend: document.getElementById('dive-mode-ascend') as HTMLButtonElement,
      hover: document.getElementById('dive-mode-hover') as HTMLButtonElement,
      dive: document.getElementById('dive-mode-dive') as HTMLButtonElement,
    };
    this.headlightBadge = document.getElementById('dive-headlight-badge')!;
    this.emergencyBtn = document.getElementById('btn-emergency-ascend') as HTMLButtonElement;

    this.planetCnEl = document.getElementById('dive-planet-cn')!;
    this.planetEnEl = document.getElementById('dive-planet-en')!;
    this.statusBadgeEl = document.getElementById('dive-status-badge')!;
    this.depthSlider = document.getElementById('dive-depth-slider') as HTMLInputElement;
    this.depthValueEl = document.getElementById('dive-depth-value')!;
    this.quickZonesEl = document.getElementById('dive-quick-zones')!;

    this.readoutDepthEl = document.getElementById('dive-readout-depth')!;
    this.readoutPressureEl = document.getElementById('dive-readout-pressure')!;
    this.readoutTempEl = document.getElementById('dive-readout-temp')!;
    this.readoutWindEl = document.getElementById('dive-readout-wind')!;

    this.layerDotEl = document.getElementById('dive-layer-dot')!;
    this.layerNameEl = document.getElementById('dive-layer-name')!;
    this.layerEnEl = document.getElementById('dive-layer-en')!;
    this.layerPhenomenonEl = document.getElementById('dive-layer-phenomenon')!;
    this.layerCompEl = document.getElementById('dive-layer-comp')!;
    this.layerDescEl = document.getElementById('dive-layer-desc')!;
    this.lightningBadgeEl = document.getElementById('dive-lightning-badge')!;

    this.bindEvents();
  }

  private bindEvents(): void {
    for (const btn of this.bodyButtons) {
      btn.addEventListener('click', () => {
        const bodyId = btn.dataset.diveBody as DiveBodyId | undefined;
        if (bodyId) this.callbacks.onSwitchBody(bodyId);
      });
    }

    this.modeButtons.ascend.addEventListener('click', () => this.callbacks.onModeChange('ascend'));
    this.modeButtons.hover.addEventListener('click', () => this.callbacks.onModeChange('hover'));
    this.modeButtons.dive.addEventListener('click', () => this.callbacks.onModeChange('dive'));

    this.depthSlider.addEventListener('pointerdown', this.handleDepthStart);
    this.depthSlider.addEventListener('input', this.handleDepthInput);
    this.depthSlider.addEventListener('pointerup', this.handleDepthEnd);
    this.emergencyBtn.addEventListener('click', this.handleEmergency);
  }

  private readonly handleDepthStart = (): void => {
    this.isDepthDragging = true;
  };

  private readonly handleDepthInput = (e: Event): void => {
    this.isDepthDragging = true;
    const km = parseFloat((e.target as HTMLInputElement).value);
    this.depthValueEl.textContent = `${Math.round(km)} km`;
    this.callbacks.onDepthScrub(km);
  };

  private readonly handleDepthEnd = (): void => {
    this.isDepthDragging = false;
  };

  private readonly handleEmergency = (): void => {
    this.callbacks.onEmergencyAscend();
  };

  setVisible(visible: boolean): void {
    this.toolbarEl.classList.toggle('hidden', !visible);
    this.panelEl.classList.toggle('hidden', !visible);
    this.vignetteEl.classList.toggle('hidden', !visible);
    if (!visible) {
      this.vignetteEl.style.opacity = '0';
      this.renderedBodyId = null;
      this.renderedLayerId = null;
    }
  }

  private renderQuickZones(bodyId: DiveBodyId): void {
    const spec = DIVE_ATMOSPHERE_DATA[bodyId];
    this.quickZonesEl.innerHTML = '';
    for (const zone of spec.quickZones) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.diveZoneDepth = String(zone.depthKm);
      btn.className =
        'px-2.5 py-1.5 rounded-xl bg-slate-900/65 hover:bg-slate-800/80 border border-slate-800 text-[11px] text-slate-300 hover:text-white transition text-center cursor-pointer';
      btn.textContent = zone.label;
      btn.addEventListener('click', () => {
        this.depthSlider.value = String(zone.depthKm);
        this.depthValueEl.textContent = `${zone.depthKm} km`;
        this.callbacks.onDepthScrub(zone.depthKm);
      });
      this.quickZonesEl.appendChild(btn);
    }
  }

  private formatPressure(bar: number): string {
    if (bar < 10) return `${bar.toFixed(2)} bar`;
    if (bar < 100) return `${bar.toFixed(1)} bar`;
    return `${Math.round(bar).toLocaleString()} bar`;
  }

  update(sample: AtmosphereSample, mode: DiveMotionMode, lightningActive: boolean): void {
    if (this.renderedBodyId !== sample.bodyId) {
      this.renderedBodyId = sample.bodyId;
      this.planetCnEl.textContent = sample.bodyNameCn;
      this.planetEnEl.textContent = `${sample.bodyNameEn} // ATMOSPHERE DIVE`;
      this.renderQuickZones(sample.bodyId);

      for (const btn of this.bodyButtons) {
        const active = btn.dataset.diveBody === sample.bodyId;
        btn.classList.toggle('bg-amber-500/25', active);
        btn.classList.toggle('text-amber-200', active);
        btn.classList.toggle('text-slate-300', !active);
      }
    }

    (Object.keys(this.modeButtons) as DiveMotionMode[]).forEach((k) => {
      const active = k === mode;
      const btn = this.modeButtons[k];
      btn.classList.toggle('bg-sky-500/25', active);
      btn.classList.toggle('text-sky-300', active);
      btn.classList.toggle('text-slate-300', !active);
    });

    const depthRounded = Math.round(sample.depthKm);
    if (!this.isDepthDragging) {
      this.depthSlider.value = String(depthRounded);
    }
    this.depthValueEl.textContent = `${depthRounded} km`;

    this.readoutDepthEl.textContent = `${depthRounded.toLocaleString()} km`;
    this.readoutPressureEl.textContent = this.formatPressure(sample.pressureBar);
    this.readoutTempEl.textContent = `${Math.round(sample.tempC).toLocaleString()} °C`;
    this.readoutWindEl.textContent = `${Math.round(sample.windKmh).toLocaleString()} km/h`;

    const hlOn = sample.headlightStrength > 0.25;
    this.headlightBadge.textContent = hlOn ? '探照灯：已开启' : '探照灯：待机';
    this.headlightBadge.classList.toggle('text-sky-200', hlOn);
    this.headlightBadge.classList.toggle('bg-sky-500/20', hlOn);
    this.headlightBadge.classList.toggle('border-sky-400/45', hlOn);
    this.headlightBadge.classList.toggle('text-slate-400', !hlOn);

    this.lightningBadgeEl.classList.toggle(
      'hidden',
      !lightningActive && sample.lightningProbability < 0.2,
    );

    const isDanger = sample.dangerLevel > 0.15;
    this.dangerBannerEl.classList.toggle('hidden', !isDanger);
    this.vignetteEl.style.opacity = isDanger ? String(0.18 + sample.dangerLevel * 0.72) : '0';

    if (isDanger) {
      this.statusBadgeEl.textContent = '临界警报';
      this.statusBadgeEl.className =
        'text-[10px] px-2 py-0.5 rounded-full bg-red-500/25 text-red-200 border border-red-400/50';
    } else if (hlOn) {
      this.statusBadgeEl.textContent = '深渊探测';
      this.statusBadgeEl.className =
        'text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/25 text-indigo-200 border border-indigo-400/40';
    } else {
      this.statusBadgeEl.textContent = '下潜正常';
      this.statusBadgeEl.className =
        'text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-400/30';
    }

    if (this.renderedLayerId !== sample.activeLayer.id) {
      this.renderedLayerId = sample.activeLayer.id;
      const layer = sample.activeLayer;
      this.layerDotEl.style.background = layer.badgeColor;
      this.layerNameEl.textContent = layer.nameCn;
      this.layerEnEl.textContent = layer.nameEn;
      this.layerPhenomenonEl.textContent = layer.phenomenonHint;
      this.layerDescEl.textContent = layer.description;

      this.layerCompEl.innerHTML = '';
      for (const comp of layer.composition) {
        const tag = document.createElement('span');
        tag.className =
          'text-[10px] px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-200 border border-slate-700/70';
        tag.textContent = comp;
        this.layerCompEl.appendChild(tag);
      }
    }
  }

  dispose(): void {
    this.depthSlider.removeEventListener('pointerdown', this.handleDepthStart);
    this.depthSlider.removeEventListener('input', this.handleDepthInput);
    this.depthSlider.removeEventListener('pointerup', this.handleDepthEnd);
    this.emergencyBtn.removeEventListener('click', this.handleEmergency);
  }
}

export interface MarsTelemetryCallbacks {
  onCameraModeChange: (mode: MarsCameraMode) => void;
  onTimeChange: (hours: number) => void;
  onBlueSunsetPreset: () => void;
  onSelectSite: (siteId: string) => void;
  onLaunchOrbit: () => void;
}

function formatMarsSolTime(hours: number): string {
  const hNorm = ((hours % 24) + 24) % 24;
  const hh = Math.floor(hNorm);
  const mm = Math.floor((hNorm - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} Sol`;
}

function getCardinalCn(deg: number): { code: string; label: string } {
  const dirs = [
    { code: 'N', label: '正北' },
    { code: 'NE', label: '东北' },
    { code: 'E', label: '正东' },
    { code: 'SE', label: '东南' },
    { code: 'S', label: '正南' },
    { code: 'SW', label: '西南' },
    { code: 'W', label: '正西' },
    { code: 'NW', label: '西北' },
  ];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export class MarsTelemetryController {
  private readonly toolbarEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly bottomHintEl: HTMLElement;

  private readonly camRoverBtn: HTMLButtonElement;
  private readonly camFreeBtn: HTMLButtonElement;
  private readonly timeSlider: HTMLInputElement;
  private readonly timeValueEl: HTMLElement;
  private readonly blueSunsetBtn: HTMLButtonElement;
  private readonly launchBtn: HTMLButtonElement;

  private readonly statusBadgeEl: HTMLElement;
  private readonly compassHeadingEl: HTMLElement;
  private readonly compassCardinalEl: HTMLElement;
  private readonly altLabelEl: HTMLElement;
  private readonly readoutAltEl: HTMLElement;
  private readonly readoutSlopeEl: HTMLElement;
  private readonly readoutSpeedEl: HTMLElement;
  private readonly readoutTimeEl: HTMLElement;

  private readonly sitesListEl: HTMLElement;
  private readonly siteCardEl: HTMLElement;
  private readonly siteTitleEl: HTMLElement;
  private readonly siteEnEl: HTMLElement;
  private readonly siteCoordsEl: HTMLElement;
  private readonly siteMineralsEl: HTMLElement;
  private readonly siteDescEl: HTMLElement;

  private readonly callbacks: MarsTelemetryCallbacks;
  private readonly siteButtons = new Map<string, HTMLButtonElement>();
  private isTimeDragging = false;
  private activeSiteId: string | null = null;

  constructor(callbacks: MarsTelemetryCallbacks) {
    this.callbacks = callbacks;

    this.toolbarEl = document.getElementById('mars-toolbar')!;
    this.panelEl = document.getElementById('mars-telemetry-panel')!;
    this.bottomHintEl = document.getElementById('mars-bottom-hint')!;

    this.camRoverBtn = document.getElementById('mars-cam-rover') as HTMLButtonElement;
    this.camFreeBtn = document.getElementById('mars-cam-free') as HTMLButtonElement;
    this.timeSlider = document.getElementById('mars-time-slider') as HTMLInputElement;
    this.timeValueEl = document.getElementById('mars-time-value')!;
    this.blueSunsetBtn = document.getElementById('btn-mars-blue-sunset') as HTMLButtonElement;
    this.launchBtn = document.getElementById('btn-mars-launch') as HTMLButtonElement;

    this.statusBadgeEl = document.getElementById('mars-status-badge')!;
    this.compassHeadingEl = document.getElementById('mars-compass-heading')!;
    this.compassCardinalEl = document.getElementById('mars-compass-cardinal')!;
    this.altLabelEl = document.getElementById('mars-alt-label')!;
    this.readoutAltEl = document.getElementById('mars-readout-alt')!;
    this.readoutSlopeEl = document.getElementById('mars-readout-slope')!;
    this.readoutSpeedEl = document.getElementById('mars-readout-speed')!;
    this.readoutTimeEl = document.getElementById('mars-readout-time')!;

    this.sitesListEl = document.getElementById('mars-sites-list')!;
    this.siteCardEl = document.getElementById('mars-site-card')!;
    this.siteTitleEl = document.getElementById('mars-site-title')!;
    this.siteEnEl = document.getElementById('mars-site-en')!;
    this.siteCoordsEl = document.getElementById('mars-site-coords')!;
    this.siteMineralsEl = document.getElementById('mars-site-minerals')!;
    this.siteDescEl = document.getElementById('mars-site-desc')!;

    this.buildSitesList();
    this.bindEvents();
  }

  private buildSitesList(): void {
    this.sitesListEl.innerHTML = '';
    this.siteButtons.clear();
    for (const site of MARS_SCIENCE_SITES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.marsSite = site.id;
      btn.className =
        'w-full px-3 py-2 rounded-xl border border-slate-800/80 bg-slate-900/55 hover:bg-slate-800/75 text-left transition flex items-center justify-between gap-2 cursor-pointer';
      btn.innerHTML = `
        <span class="flex items-center gap-2 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${site.color}"></span>
          <span class="text-xs font-medium text-slate-200 truncate">${site.nameCn}</span>
        </span>
        <span data-site-dist="${site.id}" class="font-display text-[10px] text-slate-400 shrink-0">-- m</span>
      `;
      btn.addEventListener('click', () => this.callbacks.onSelectSite(site.id));
      this.sitesListEl.appendChild(btn);
      this.siteButtons.set(site.id, btn);
    }
  }

  private bindEvents(): void {
    this.camRoverBtn.addEventListener('click', this.handleCamRover);
    this.camFreeBtn.addEventListener('click', this.handleCamFree);
    this.timeSlider.addEventListener('pointerdown', this.handleTimeStart);
    this.timeSlider.addEventListener('input', this.handleTimeInput);
    this.timeSlider.addEventListener('pointerup', this.handleTimeEnd);
    this.blueSunsetBtn.addEventListener('click', this.handleBlueSunset);
    this.launchBtn.addEventListener('click', this.handleLaunch);
  }

  private readonly handleCamRover = (): void => {
    this.callbacks.onCameraModeChange('rover');
  };

  private readonly handleCamFree = (): void => {
    this.callbacks.onCameraModeChange('free');
  };

  private readonly handleTimeStart = (): void => {
    this.isTimeDragging = true;
  };

  private readonly handleTimeInput = (e: Event): void => {
    this.isTimeDragging = true;
    const h = parseFloat((e.target as HTMLInputElement).value);
    this.timeValueEl.textContent = formatMarsSolTime(h);
    this.callbacks.onTimeChange(h);
  };

  private readonly handleTimeEnd = (): void => {
    this.isTimeDragging = false;
  };

  private readonly handleBlueSunset = (): void => {
    this.timeSlider.value = '18.12';
    this.timeValueEl.textContent = formatMarsSolTime(18.12);
    this.callbacks.onBlueSunsetPreset();
  };

  private readonly handleLaunch = (): void => {
    this.callbacks.onLaunchOrbit();
  };

  setVisible(visible: boolean): void {
    this.toolbarEl.classList.toggle('hidden', !visible);
    this.panelEl.classList.toggle('hidden', !visible);
    this.bottomHintEl.classList.toggle('hidden', !visible);
    if (!visible) {
      this.activeSiteId = null;
      this.siteCardEl.classList.add('hidden');
    }
  }

  showSite(site: MarsScienceSite): void {
    this.activeSiteId = site.id;
    this.siteTitleEl.textContent = site.nameCn;
    this.siteEnEl.textContent = `${site.nameEn} · ${site.category}`;
    this.siteCoordsEl.textContent = site.coordsLabel;
    this.siteDescEl.textContent = site.description;

    this.siteMineralsEl.innerHTML = '';
    for (const mineral of site.minerals) {
      const tag = document.createElement('span');
      tag.className =
        'text-[10px] px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-200 border border-slate-700/70';
      tag.textContent = mineral;
      this.siteMineralsEl.appendChild(tag);
    }

    this.siteCardEl.classList.remove('hidden');
  }

  update(snapshot: MarsTelemetrySnapshot): void {
    const roverActive = snapshot.cameraMode === 'rover';
    this.camRoverBtn.classList.toggle('bg-sky-500/25', roverActive);
    this.camRoverBtn.classList.toggle('text-sky-300', roverActive);
    this.camRoverBtn.classList.toggle('text-slate-300', !roverActive);

    this.camFreeBtn.classList.toggle('bg-sky-500/25', !roverActive);
    this.camFreeBtn.classList.toggle('text-sky-300', !roverActive);
    this.camFreeBtn.classList.toggle('text-slate-300', roverActive);

    if (snapshot.isLanding) {
      this.statusBadgeEl.textContent = '降落伞着陆中';
      this.statusBadgeEl.className =
        'text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40 animate-pulse';
      this.altLabelEl.textContent = '着陆离地高度';
    } else {
      this.statusBadgeEl.textContent = '漫游就绪';
      this.statusBadgeEl.className =
        'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/35';
      this.altLabelEl.textContent = '局部高程';
    }

    const headingRounded = Math.round(snapshot.headingDeg) % 360;
    const cardinal = getCardinalCn(headingRounded);
    this.compassHeadingEl.textContent = `${String(headingRounded).padStart(3, '0')}° ${cardinal.code}`;
    this.compassCardinalEl.textContent = cardinal.label;

    this.readoutAltEl.textContent = `${snapshot.altitudeMeters.toFixed(1)} m`;
    this.readoutSlopeEl.textContent = `${snapshot.slopeDeg.toFixed(1)}°`;
    this.readoutSpeedEl.textContent = `${snapshot.speedKmh.toFixed(1)} km/h`;

    const timeLabel = formatMarsSolTime(snapshot.marsTimeHours);
    if (!this.isTimeDragging) {
      this.timeSlider.value = snapshot.marsTimeHours.toFixed(2);
    }
    this.timeValueEl.textContent = timeLabel;
    this.readoutTimeEl.textContent = timeLabel;

    const visitedSet = new Set(snapshot.visitedSites);
    this.siteButtons.forEach((btn, siteId) => {
      const isActive = siteId === this.activeSiteId;
      const isVisited = visitedSet.has(siteId);
      btn.classList.toggle('bg-sky-500/20', isActive);
      btn.classList.toggle('border-sky-400/55', isActive);
      btn.classList.toggle('border-slate-800/80', !isActive);
      btn.classList.toggle('bg-slate-900/55', !isActive);

      const distEl = btn.querySelector<HTMLElement>(`[data-site-dist="${siteId}"]`);
      if (distEl) {
        const dist = snapshot.siteDistances[siteId] ?? 0;
        distEl.textContent = isVisited ? `✓ ${Math.round(dist)} m` : `${Math.round(dist)} m`;
        distEl.classList.toggle('text-emerald-300', isVisited);
        distEl.classList.toggle('text-slate-400', !isVisited);
      }
    });
  }

  dispose(): void {
    this.camRoverBtn.removeEventListener('click', this.handleCamRover);
    this.camFreeBtn.removeEventListener('click', this.handleCamFree);
    this.timeSlider.removeEventListener('pointerdown', this.handleTimeStart);
    this.timeSlider.removeEventListener('input', this.handleTimeInput);
    this.timeSlider.removeEventListener('pointerup', this.handleTimeEnd);
    this.blueSunsetBtn.removeEventListener('click', this.handleBlueSunset);
    this.launchBtn.removeEventListener('click', this.handleLaunch);
  }
}
