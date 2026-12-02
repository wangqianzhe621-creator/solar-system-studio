import type {
  BlackHoleTelemetrySnapshot,
  BlackHoleViewMode,
} from '../scenes/BlackHoleScene';

export interface BlackHolePanelCallbacks {
  onSpinChange: (spin: number) => void;
  onDensityChange: (density: number) => void;
  onToggleJets: (show: boolean) => void;
  onViewModeChange: (mode: BlackHoleViewMode) => void;
  onPlunge: () => void;
  onOrbitReset: () => void;
  onReturnOverview: () => void;
}

const MODE_COPY: Record<
  BlackHoleViewMode,
  { title: string; subtitle: string; badge: string; descA: string; descB: string }
> = {
  physical: {
    title: '黑洞视界 · 物理写实 Kerr',
    subtitle: 'EXACT KERR-SCHILD // RK4 GEODESICS',
    badge: '广义相对论',
    descA:
      '真实 Kerr 阴影呈特征性非对称 D 形，并受 Novikov-Thorne 温度分布（峰值位于 1.36×ISCO）与 n=1, 2 锐利光子亚环支配。',
    descB:
      '引力红移与相对论多普勒频移共同驱动黑体色温（蓝白强集束接近侧 vs 暗红退行侧），配合 AgX 保色映射避免高光过曝。',
  },
  cinema: {
    title: '黑洞视界 · 卡冈图雅美学',
    subtitle: 'GARGANTUA // CINEMA VOLUMETRIC',
    badge: '电影视觉',
    descA:
      '在真实 Kerr 测地线弯折基础上柔化多普勒反差与日冕分层，呈现《星际穿越》标志性的暖金双侧吸积弧与立体光感。',
    descB:
      '开启极轴喷流可观察磁流体抛物线准直与朝向镜头一侧的相对论聚束增亮。',
  },
  eht: {
    title: '黑洞视界 · EHT 毫米波射电',
    subtitle: '230 GHz VLBI // M87* SYNCHROTRON',
    badge: '射电天文',
    descA:
      '模拟事件视界望远镜在 1.3mm 波段观测的光学薄同步辐射环：该波段光学恒星消失，高温磁化等离子体环呈特征性新月状亮斑。',
    descB:
      '使用射电天文标准 afmhot 伪彩映射真实辐射亮度梯度，可直观对比科研成像与人眼写实视角的差异。',
  },
};

export class BlackHolePanel {
  private readonly toolbarEl: HTMLElement;
  private readonly infoPanelEl: HTMLElement;
  private readonly bottomHintEl: HTMLElement;

  private readonly spinSlider: HTMLInputElement;
  private readonly spinValueEl: HTMLElement;
  private readonly densitySlider: HTMLInputElement;
  private readonly densityValueEl: HTMLElement;
  private readonly jetsBtn: HTMLButtonElement;
  private readonly modeButtons: HTMLButtonElement[];
  private readonly plungeBtn: HTMLButtonElement;
  private readonly orbitResetBtn: HTMLButtonElement;
  private readonly returnBtn: HTMLButtonElement;

  private readonly titleEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly badgeEl: HTMLElement;
  private readonly descEl: HTMLElement;

  private readonly readoutRadiusEl: HTMLElement;
  private readonly readoutHorizonEl: HTMLElement;
  private readonly readoutIscoEl: HTMLElement;
  private readonly readoutDilationEl: HTMLElement;
  private readonly readoutScaleEl: HTMLElement;
  private readonly readoutSpinEl: HTMLElement;
  private readonly plungeBannerEl: HTMLElement;

  private readonly callbacks: BlackHolePanelCallbacks;
  private showJets = false;
  private lastMode: BlackHoleViewMode | null = null;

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
    this.modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-bh-mode]'));
    this.plungeBtn = document.getElementById('btn-bh-plunge') as HTMLButtonElement;
    this.orbitResetBtn = document.getElementById('btn-bh-orbit-reset') as HTMLButtonElement;
    this.returnBtn = document.getElementById('btn-bh-return') as HTMLButtonElement;

    this.titleEl = document.getElementById('bh-panel-title')!;
    this.subtitleEl = document.getElementById('bh-panel-subtitle')!;
    this.badgeEl = document.getElementById('bh-panel-badge')!;
    this.descEl = document.getElementById('bh-panel-desc')!;

    this.readoutRadiusEl = document.getElementById('bh-readout-radius')!;
    this.readoutHorizonEl = document.getElementById('bh-readout-horizon')!;
    this.readoutIscoEl = document.getElementById('bh-readout-isco')!;
    this.readoutDilationEl = document.getElementById('bh-readout-dilation')!;
    this.readoutScaleEl = document.getElementById('bh-readout-scale')!;
    this.readoutSpinEl = document.getElementById('bh-readout-spin')!;
    this.plungeBannerEl = document.getElementById('bh-plunge-banner')!;

    this.spinSlider.addEventListener('input', this.handleSpinInput);
    this.densitySlider.addEventListener('input', this.handleDensityInput);
    this.jetsBtn.addEventListener('click', this.handleJetsClick);
    for (const btn of this.modeButtons) {
      btn.addEventListener('click', this.handleModeClick);
    }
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

  private readonly handleModeClick = (e: Event): void => {
    const btn = e.currentTarget as HTMLButtonElement;
    const mode = btn.dataset.bhMode as BlackHoleViewMode | undefined;
    if (mode) {
      this.callbacks.onViewModeChange(mode);
    }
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

  private syncModeUI(mode: BlackHoleViewMode): void {
    for (const btn of this.modeButtons) {
      const active = btn.dataset.bhMode === mode;
      btn.classList.toggle('bg-sky-500/25', active);
      btn.classList.toggle('text-sky-200', active);
      btn.classList.toggle('border-sky-400/50', active);
      btn.classList.toggle('text-slate-300', !active);
      btn.classList.toggle('border-transparent', !active);
    }

    if (this.lastMode !== mode) {
      this.lastMode = mode;
      const copy = MODE_COPY[mode];
      this.titleEl.textContent = copy.title;
      this.subtitleEl.textContent = copy.subtitle;
      this.badgeEl.textContent = copy.badge;
      this.descEl.innerHTML = `<p><strong class="text-amber-300">Kerr 光线偏折与光子环：</strong>${copy.descA}</p><p><strong class="text-sky-300">相对论多普勒与红移：</strong>${copy.descB}</p>`;
    }
  }

  setVisible(visible: boolean): void {
    this.toolbarEl.classList.toggle('hidden', !visible);
    this.infoPanelEl.classList.toggle('hidden', !visible);
    this.bottomHintEl.classList.toggle('hidden', !visible);
  }

  update(snapshot: BlackHoleTelemetrySnapshot): void {
    this.showJets = snapshot.showJets;
    this.syncJetsStyle();
    this.syncModeUI(snapshot.viewMode);

    this.spinSlider.value = snapshot.spin.toFixed(2);
    this.spinValueEl.textContent = snapshot.spin.toFixed(2);
    this.densitySlider.value = snapshot.diskDensity.toFixed(2);
    this.densityValueEl.textContent = `${snapshot.diskDensity.toFixed(2)}×`;

    this.readoutRadiusEl.textContent = `${snapshot.radiusRs.toFixed(2)} rₛ`;
    this.readoutHorizonEl.textContent = `${snapshot.horizonRs.toFixed(3)} rₛ`;
    this.readoutIscoEl.textContent = `${snapshot.iscoRs.toFixed(2)} rₛ`;
    this.readoutDilationEl.textContent = snapshot.timeDilationLabel;
    this.readoutScaleEl.textContent = `${snapshot.renderScale.toFixed(2)}×`;
    this.readoutSpinEl.textContent = `a* = ${snapshot.spin.toFixed(2)}`;

    const plunging = snapshot.isPlunging || snapshot.plungeComplete;
    this.plungeBannerEl.classList.toggle('hidden', !plunging);
    if (snapshot.plungeComplete) {
      this.plungeBannerEl.textContent =
        '⚫ 已跨越事件视界 (r < r₊)：外部宇宙收缩为上方高亮环，点击“重置轨道”返回';
    } else if (snapshot.isPlunging) {
      this.plungeBannerEl.textContent =
        '⚠ 自由落体跨越视界中：运动多普勒与引力红移剧烈重构外部天穹...';
    }
    this.plungeBtn.disabled = plunging;
    this.plungeBtn.classList.toggle('opacity-50', plunging);
  }

  dispose(): void {
    this.spinSlider.removeEventListener('input', this.handleSpinInput);
    this.densitySlider.removeEventListener('input', this.handleDensityInput);
    this.jetsBtn.removeEventListener('click', this.handleJetsClick);
    for (const btn of this.modeButtons) {
      btn.removeEventListener('click', this.handleModeClick);
    }
    this.plungeBtn.removeEventListener('click', this.handlePlungeClick);
    this.orbitResetBtn.removeEventListener('click', this.handleOrbitResetClick);
    this.returnBtn.removeEventListener('click', this.handleReturnClick);
  }
}
