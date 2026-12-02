import { CELESTIAL_BY_ID } from '../data/celestialData';
import {
  INTERIOR_BODY_ORDER,
  type InteriorLayerData,
  type PlanetInteriorSpec,
} from '../data/interiorData';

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
