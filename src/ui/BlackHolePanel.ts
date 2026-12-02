import type { BlackHoleTelemetrySnapshot } from '../scenes/BlackHoleScene';

export interface BlackHolePanelCallbacks {
  onSpinChange: (spin: number) => void;
  onDensityChange: (density: number) => void;
  onToggleJets: (show: boolean) => void;
  onPlunge: () => void;
  onOrbitReset: () => void;
  onReturnOverview: () => void;
}

export class BlackHolePanel {
  private readonly toolbarEl: HTMLElement;
  private readonly infoPanelEl: HTMLElement;
  private readonly bottomHintEl: HTMLElement;

  private readonly spinSlider: HTMLInputElement;
  private readonly spinValueEl: HTMLElement;
  private readonly densitySlider: HTMLInputElement;
  private readonly densityValueEl: HTMLElement;
  private readonly jetsBtn: HTMLButtonElement;
  private readonly plungeBtn: HTMLButtonElement;
  private readonly orbitResetBtn: HTMLButtonElement;
  private readonly returnBtn: HTMLButtonElement;

  private readonly readoutRadiusEl: HTMLElement;
  private readonly readoutDilationEl: HTMLElement;
  private readonly readoutScaleEl: HTMLElement;
  private readonly readoutSpinEl: HTMLElement;
  private readonly plungeBannerEl: HTMLElement;

  private readonly callbacks: BlackHolePanelCallbacks;
  private showJets = false;

  constructor(callbacks: BlackHolePanelCallbacks) {
    this.callbacks = callbacks;

    this.toolbarEl = document.getElementById('blackhole-toolbar')!;
    this.infoPanelEl = document.getElementById('blackhole-info-panel')!;
    this.bottomHintEl = document.getElementById('blackhole-bottom-hint')!;

    this.spinSlider = document.getElementById('bh-spin-slider') as HTMLInputElement;
    this.spinValueEl = document.getElementById('bh-spin-value')!;
    this.densitySlider = document.getElementById('bh-density-slider') as HTMLInputElement;
    this.densityValueEl = document.getElementById('bh-density-value')!;
    this.jetsBtn = document.getElementById('btn-bh-jets') as HTMLButtonElement;
    this.plungeBtn = document.getElementById('btn-bh-plunge') as HTMLButtonElement;
    this.orbitResetBtn = document.getElementById('btn-bh-orbit-reset') as HTMLButtonElement;
    this.returnBtn = document.getElementById('btn-bh-return') as HTMLButtonElement;

    this.readoutRadiusEl = document.getElementById('bh-readout-radius')!;
    this.readoutDilationEl = document.getElementById('bh-readout-dilation')!;
    this.readoutScaleEl = document.getElementById('bh-readout-scale')!;
    this.readoutSpinEl = document.getElementById('bh-readout-spin')!;
    this.plungeBannerEl = document.getElementById('bh-plunge-banner')!;

    this.spinSlider.addEventListener('input', this.handleSpinInput);
    this.densitySlider.addEventListener('input', this.handleDensityInput);
    this.jetsBtn.addEventListener('click', this.handleJetsClick);
    this.plungeBtn.addEventListener('click', this.handlePlungeClick);
    this.orbitResetBtn.addEventListener('click', this.handleOrbitResetClick);
    this.returnBtn.addEventListener('click', this.handleReturnClick);
  }

  private readonly handleSpinInput = (e: Event): void => {
    const val = parseFloat((e.target as HTMLInputElement).value);
    this.spinValueEl.textContent = val.toFixed(2);
    this.callbacks.onSpinChange(val);
  };

  private readonly handleDensityInput = (e: Event): void => {
    const val = parseFloat((e.target as HTMLInputElement).value);
    this.densityValueEl.textContent = `${val.toFixed(2)}×`;
    this.callbacks.onDensityChange(val);
  };

  private readonly handleJetsClick = (): void => {
    this.showJets = !this.showJets;
    this.syncJetsStyle();
    this.callbacks.onToggleJets(this.showJets);
  };

  private readonly handlePlungeClick = (): void => {
    this.callbacks.onPlunge();
  };

  private readonly handleOrbitResetClick = (): void => {
    this.callbacks.onOrbitReset();
  };

  private readonly handleReturnClick = (): void => {
    this.callbacks.onReturnOverview();
  };

  private syncJetsStyle(): void {
    this.jetsBtn.classList.toggle('bg-violet-500/30', this.showJets);
    this.jetsBtn.classList.toggle('border-violet-400/60', this.showJets);
    this.jetsBtn.classList.toggle('text-violet-200', this.showJets);
    this.jetsBtn.classList.toggle('bg-slate-800/75', !this.showJets);
    this.jetsBtn.classList.toggle('border-slate-700/80', !this.showJets);
    this.jetsBtn.classList.toggle('text-slate-300', !this.showJets);
  }

  setVisible(visible: boolean): void {
    this.toolbarEl.classList.toggle('hidden', !visible);
    this.infoPanelEl.classList.toggle('hidden', !visible);
    this.bottomHintEl.classList.toggle('hidden', !visible);
  }

  update(snapshot: BlackHoleTelemetrySnapshot): void {
    this.showJets = snapshot.showJets;
    this.syncJetsStyle();

    this.spinSlider.value = snapshot.spin.toFixed(2);
    this.spinValueEl.textContent = snapshot.spin.toFixed(2);
    this.densitySlider.value = snapshot.diskDensity.toFixed(2);
    this.densityValueEl.textContent = `${snapshot.diskDensity.toFixed(2)}×`;

    this.readoutRadiusEl.textContent = `${snapshot.radiusRs.toFixed(2)} rₛ`;
    this.readoutDilationEl.textContent = snapshot.timeDilationLabel;
    this.readoutScaleEl.textContent = `${snapshot.renderScale.toFixed(2)}×`;
    this.readoutSpinEl.textContent = `a* = ${snapshot.spin.toFixed(2)}`;

    const plunging = snapshot.isPlunging || snapshot.plungeComplete;
    this.plungeBannerEl.classList.toggle('hidden', !plunging);
    if (snapshot.plungeComplete) {
      this.plungeBannerEl.textContent = '⚫ 已跨越事件视界：外部星空向奇点坍缩，请点击“重置轨道”';
    } else if (snapshot.isPlunging) {
      this.plungeBannerEl.textContent = '⚠ 自由落体坠入事件视界中：引力红移与光行差急剧增强...';
    }
    this.plungeBtn.disabled = plunging;
    this.plungeBtn.classList.toggle('opacity-50', plunging);
  }

  dispose(): void {
    this.spinSlider.removeEventListener('input', this.handleSpinInput);
    this.densitySlider.removeEventListener('input', this.handleDensityInput);
    this.jetsBtn.removeEventListener('click', this.handleJetsClick);
    this.plungeBtn.removeEventListener('click', this.handlePlungeClick);
    this.orbitResetBtn.removeEventListener('click', this.handleOrbitResetClick);
    this.returnBtn.removeEventListener('click', this.handleReturnClick);
  }
}
