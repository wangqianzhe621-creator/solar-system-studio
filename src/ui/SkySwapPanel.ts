import { SKY_SWAP_BODIES, type SkySwapBodyId } from '../data/skySwapData';
import type { SkySwapPreset, SkySwapSnapshot } from '../scenes/SkySwapScene';

export interface SkySwapPanelCallbacks {
  onSelectBody: (id: SkySwapBodyId) => void;
  onPhaseChange: (deg: number) => void;
  onElevationChange: (deg: number) => void;
  onPreset?: (preset: SkySwapPreset) => void;
  onReturnOverview: () => void;
}

export class SkySwapPanel {
  private readonly toolbarEl: HTMLElement;
  private readonly infoPanelEl: HTMLElement;
  private readonly bottomDockEl: HTMLElement;
  private readonly bodyNavEl: HTMLElement;

  private readonly phaseSlider: HTMLInputElement;
  private readonly phaseValueEl: HTMLElement;
  private readonly elevSlider: HTMLInputElement;
  private readonly elevValueEl: HTMLElement;
  private readonly presetRiseBtn: HTMLButtonElement;
  private readonly presetVistaBtn: HTMLButtonElement;
  private readonly returnBtn: HTMLButtonElement;

  private readonly titleCnEl: HTMLElement;
  private readonly titleEnEl: HTMLElement;
  private readonly ratioBadgeEl: HTMLElement;
  private readonly angularEl: HTMLElement;
  private readonly ringSpanRowEl: HTMLElement;
  private readonly ringSpanEl: HTMLElement;
  private readonly phaseReadoutEl: HTMLElement;
  private readonly elevReadoutEl: HTMLElement;
  private readonly rocheStatusEl: HTMLElement;
  private readonly rocheLimitEl: HTMLElement;
  private readonly scienceDescEl: HTMLElement;

  private readonly bodyButtons = new Map<SkySwapBodyId, HTMLButtonElement>();
  private readonly callbacks: SkySwapPanelCallbacks;

  constructor(callbacks: SkySwapPanelCallbacks) {
    this.callbacks = callbacks;

    this.toolbarEl = document.getElementById('skyswap-toolbar')!;
    this.infoPanelEl = document.getElementById('skyswap-info-panel')!;
    this.bottomDockEl = document.getElementById('skyswap-bottom-dock')!;
    this.bodyNavEl = document.getElementById('skyswap-body-nav')!;

    this.phaseSlider = document.getElementById('skyswap-phase-slider') as HTMLInputElement;
    this.phaseValueEl = document.getElementById('skyswap-phase-value')!;
    this.elevSlider = document.getElementById('skyswap-elev-slider') as HTMLInputElement;
    this.elevValueEl = document.getElementById('skyswap-elev-value')!;
    this.presetRiseBtn = document.getElementById('btn-skyswap-preset-rise') as HTMLButtonElement;
    this.presetVistaBtn = document.getElementById('btn-skyswap-preset-vista') as HTMLButtonElement;
    this.returnBtn = document.getElementById('btn-skyswap-return') as HTMLButtonElement;

    this.titleCnEl = document.getElementById('skyswap-body-cn')!;
    this.titleEnEl = document.getElementById('skyswap-body-en')!;
    this.ratioBadgeEl = document.getElementById('skyswap-ratio-badge')!;
    this.angularEl = document.getElementById('skyswap-readout-angular')!;
    this.ringSpanRowEl = document.getElementById('skyswap-ring-span-row')!;
    this.ringSpanEl = document.getElementById('skyswap-readout-rings')!;
    this.phaseReadoutEl = document.getElementById('skyswap-readout-phase')!;
    this.elevReadoutEl = document.getElementById('skyswap-readout-elev')!;
    this.rocheStatusEl = document.getElementById('skyswap-roche-status')!;
    this.rocheLimitEl = document.getElementById('skyswap-roche-limit')!;
    this.scienceDescEl = document.getElementById('skyswap-science-desc')!;

    this.buildBodyButtons();
    this.phaseSlider.addEventListener('input', this.handlePhaseInput);
    this.elevSlider.addEventListener('input', this.handleElevInput);
    this.presetRiseBtn.addEventListener('click', this.handlePresetRise);
    this.presetVistaBtn.addEventListener('click', this.handlePresetVista);
    this.returnBtn.addEventListener('click', this.handleReturnClick);
  }

  private buildBodyButtons(): void {
    this.bodyNavEl.innerHTML = '';
    for (const spec of SKY_SWAP_BODIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.skyswapBody = spec.id;
      btn.className =
        'px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-slate-300 hover:text-white hover:bg-slate-700/60 border border-transparent transition flex items-center gap-1.5 flex-shrink-0 cursor-pointer';
      const ratioText = spec.diameterKm / SKY_SWAP_BODIES[0].diameterKm;
      const ratioTag = ratioText < 1.05 ? '1×' : `${ratioText.toFixed(ratioText >= 10 ? 0 : 1)}×`;
      btn.innerHTML = `<span class="w-2 h-2 rounded-full" style="background:${spec.color}"></span><span>${spec.nameCn}</span><span class="text-[10px] text-slate-400 font-display">${ratioTag}</span>`;
      btn.addEventListener('click', () => this.callbacks.onSelectBody(spec.id));
      this.bodyNavEl.appendChild(btn);
      this.bodyButtons.set(spec.id, btn);
    }
  }

  private readonly handlePhaseInput = (e: Event): void => {
    const val = parseFloat((e.target as HTMLInputElement).value);
    this.phaseValueEl.textContent = `${Math.round(val)}°`;
    this.callbacks.onPhaseChange(val);
  };

  private readonly handleElevInput = (e: Event): void => {
    const val = parseFloat((e.target as HTMLInputElement).value);
    this.elevValueEl.textContent = `${val.toFixed(0)}°`;
    this.callbacks.onElevationChange(val);
  };

  private readonly handlePresetRise = (): void => {
    this.callbacks.onPreset?.('horizonRise');
  };

  private readonly handlePresetVista = (): void => {
    this.callbacks.onPreset?.('zenithVista');
  };

  private readonly handleReturnClick = (): void => {
    this.callbacks.onReturnOverview();
  };

  setVisible(visible: boolean): void {
    this.toolbarEl.classList.toggle('hidden', !visible);
    this.infoPanelEl.classList.toggle('hidden', !visible);
    this.bottomDockEl.classList.toggle('hidden', !visible);
  }

  update(snapshot: SkySwapSnapshot): void {
    this.titleCnEl.textContent = snapshot.spec.nameCn;
    this.titleEnEl.textContent = snapshot.spec.nameEn;
    this.ratioBadgeEl.textContent = `${snapshot.moonScaleRatio.toFixed(snapshot.moonScaleRatio >= 10 ? 1 : 2)}× 月球直径`;
    this.angularEl.textContent = `${snapshot.angularDiameterDeg.toFixed(2)}°`;

    if (snapshot.ringAngularSpanDeg !== null) {
      this.ringSpanRowEl.classList.remove('hidden');
      this.ringSpanEl.textContent = `${snapshot.ringAngularSpanDeg.toFixed(1)}°`;
    } else {
      this.ringSpanRowEl.classList.add('hidden');
    }

    this.phaseSlider.value = String(Math.round(snapshot.phaseAngleDeg));
    this.phaseValueEl.textContent = `${Math.round(snapshot.phaseAngleDeg)}°`;
    this.phaseReadoutEl.textContent = snapshot.phaseName;

    this.elevSlider.value = String(Math.round(snapshot.elevationDeg));
    this.elevValueEl.textContent = `${Math.round(snapshot.elevationDeg)}°`;
    this.elevReadoutEl.textContent = `${snapshot.elevationDeg.toFixed(1)}°`;

    this.rocheLimitEl.textContent = `约 ${snapshot.spec.rocheLimitKm.toLocaleString()} km`;
    this.rocheStatusEl.textContent = snapshot.spec.rocheStatus;
    this.rocheStatusEl.className = snapshot.spec.rocheSafe
      ? 'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
      : 'text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-400/40';
    this.scienceDescEl.textContent = snapshot.spec.scienceSummary;

    this.bodyButtons.forEach((btn, id) => {
      const active = id === snapshot.bodyId;
      btn.classList.toggle('bg-indigo-500/25', active);
      btn.classList.toggle('border-indigo-400/50', active);
      btn.classList.toggle('text-indigo-200', active);
    });
  }

  dispose(): void {
    this.phaseSlider.removeEventListener('input', this.handlePhaseInput);
    this.elevSlider.removeEventListener('input', this.handleElevInput);
    this.presetRiseBtn.removeEventListener('click', this.handlePresetRise);
    this.presetVistaBtn.removeEventListener('click', this.handlePresetVista);
    this.returnBtn.removeEventListener('click', this.handleReturnClick);
  }
}
