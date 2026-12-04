import type {
  EuropaStage,
  EuropaTelemetrySnapshot,
  EuropaVirtualInput,
} from '../scenes/EuropaOceanScene';

export interface EuropaPanelCallbacks {
  onSelectStage: (stage: EuropaStage) => void;
  onStartDrill: () => void;
  onReplayDrill: () => void;
  onToggleFlashlight: () => void;
  onTriggerSonar: () => void;
  onToggleMute: () => void;
  onReturnOverview: () => void;
  onVirtualInput: (action: EuropaVirtualInput, active: boolean) => void;
}

const STAGE_COPY: Record<
  EuropaStage,
  { badge: string; title: string; subtitle: string; desc: string }
> = {
  surface: {
    badge: '阶段 I · 冰封荒原',
    title: '木卫二 · 混沌冰原与木星天幕',
    subtitle: 'EUROPA CRUST // CRYOBOT DEPLOYED',
    desc: '亿万年冻结的水冰表面裂开暗红色托林（Tholin）盐碱峡谷，低温水蒸气间歇泉在近真空中冲向百米高空。木星在漆黑天际反射出暖橘色微光——点击「启动热熔钻探」开始熔穿冰壳。',
  },
  drill: {
    badge: '阶段 II · 热熔破冰',
    title: '深层冰壳垂直熔穿下行',
    subtitle: 'THERMAL MELT-PROBE // -15,000M DESCENT',
    desc: '核热源熔融前缘正以超临界蒸汽脉冲穿透公里级蓝冰裂隙带，外压随深度迅速攀升至近 20 MPa。即将突破冰底界面进入液态深海！',
  },
  ocean: {
    badge: '阶段 III · 冰下深海',
    title: '万米冰下异星深海潜航',
    subtitle: 'ABYSSAL HYDROTHERMAL BASIN // 19.7 MPa',
    desc: '头顶倒悬千米冰盖与冰裂天光，海底矗立着喷吐热液烟尘与发光矿脉的“黑烟囱”。滑动视角用双束体积探照灯（F 键）穿刺黑暗，并发射 3D 主动声呐（Space 键）测绘隐藏地形与异常信号。',
  },
};

export class EuropaPanel {
  private readonly toolbarEl: HTMLElement;
  private readonly infoPanelEl: HTMLElement;
  private readonly bottomHintEl: HTMLElement;
  private readonly visorOverlayEl: HTMLElement;

  private readonly stageButtons: HTMLButtonElement[];
  private readonly startDrillBtn: HTMLButtonElement;
  private readonly replayDrillBtn: HTMLButtonElement;
  private readonly flashlightBtn: HTMLButtonElement;
  private readonly sonarBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly returnBtn: HTMLButtonElement;
  private readonly padFlashBtn: HTMLButtonElement | null;
  private readonly padSonarBtn: HTMLButtonElement | null;
  private readonly mobilePadButtons: HTMLButtonElement[];

  private readonly stageBadgeEl: HTMLElement;
  private readonly panelTitleEl: HTMLElement;
  private readonly panelSubtitleEl: HTMLElement;
  private readonly panelDescEl: HTMLElement;
  private readonly readoutDepthEl: HTMLElement;
  private readonly readoutPressureEl: HTMLElement;
  private readonly readoutTempEl: HTMLElement;
  private readonly readoutAnomaliesEl: HTMLElement;
  private readonly ventAlertEl: HTMLElement;
  private readonly drillWrapEl: HTMLElement;
  private readonly drillBarEl: HTMLElement;

  private readonly callbacks: EuropaPanelCallbacks;
  private lastStage: EuropaStage | null = null;

  constructor(callbacks: EuropaPanelCallbacks) {
    this.callbacks = callbacks;

    this.toolbarEl = document.getElementById('europa-toolbar')!;
    this.infoPanelEl = document.getElementById('europa-info-panel')!;
    this.bottomHintEl = document.getElementById('europa-bottom-hint')!;
    this.visorOverlayEl = document.getElementById('europa-visor-overlay')!;

    this.stageButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-europa-stage]'));
    this.startDrillBtn = document.getElementById('btn-europa-start-drill') as HTMLButtonElement;
    this.replayDrillBtn = document.getElementById('btn-europa-replay-drill') as HTMLButtonElement;
    this.flashlightBtn = document.getElementById('btn-europa-flashlight') as HTMLButtonElement;
    this.sonarBtn = document.getElementById('btn-europa-sonar') as HTMLButtonElement;
    this.muteBtn = document.getElementById('btn-europa-mute') as HTMLButtonElement;
    this.returnBtn = document.getElementById('btn-europa-return') as HTMLButtonElement;
    this.padFlashBtn = document.getElementById('btn-europa-pad-flash') as HTMLButtonElement | null;
    this.padSonarBtn = document.getElementById('btn-europa-pad-sonar') as HTMLButtonElement | null;
    this.mobilePadButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-europa-move]'));

    this.stageBadgeEl = document.getElementById('europa-stage-badge')!;
    this.panelTitleEl = document.getElementById('europa-panel-title')!;
    this.panelSubtitleEl = document.getElementById('europa-panel-subtitle')!;
    this.panelDescEl = document.getElementById('europa-panel-desc')!;
    this.readoutDepthEl = document.getElementById('europa-readout-depth')!;
    this.readoutPressureEl = document.getElementById('europa-readout-pressure')!;
    this.readoutTempEl = document.getElementById('europa-readout-temp')!;
    this.readoutAnomaliesEl = document.getElementById('europa-readout-anomalies')!;
    this.ventAlertEl = document.getElementById('europa-vent-alert')!;
    this.drillWrapEl = document.getElementById('europa-drill-wrap')!;
    this.drillBarEl = document.getElementById('europa-drill-bar')!;

    for (const btn of this.stageButtons) {
      btn.addEventListener('click', this.handleStageClick);
    }
    this.startDrillBtn.addEventListener('click', this.handleStartDrill);
    this.replayDrillBtn.addEventListener('click', this.handleReplayDrill);
    this.flashlightBtn.addEventListener('click', this.handleFlashlight);
    this.sonarBtn.addEventListener('click', this.handleSonar);
    this.muteBtn.addEventListener('click', this.handleMute);
    this.returnBtn.addEventListener('click', this.handleReturn);
    this.padFlashBtn?.addEventListener('click', this.handleFlashlight);
    this.padSonarBtn?.addEventListener('click', this.handleSonar);

    for (const btn of this.mobilePadButtons) {
      btn.addEventListener('pointerdown', this.handlePadDown);
      btn.addEventListener('pointerup', this.handlePadUp);
      btn.addEventListener('pointerleave', this.handlePadUp);
      btn.addEventListener('pointercancel', this.handlePadUp);
    }
  }

  private readonly handleStageClick = (e: Event): void => {
    const stage = (e.currentTarget as HTMLButtonElement).dataset.europaStage as EuropaStage | undefined;
    if (stage) {
      this.callbacks.onSelectStage(stage);
    }
  };

  private readonly handleStartDrill = (): void => {
    this.callbacks.onStartDrill();
  };

  private readonly handleReplayDrill = (): void => {
    this.callbacks.onReplayDrill();
  };

  private readonly handleFlashlight = (): void => {
    this.callbacks.onToggleFlashlight();
  };

  private readonly handleSonar = (): void => {
    this.callbacks.onTriggerSonar();
  };

  private readonly handleMute = (): void => {
    this.callbacks.onToggleMute();
  };

  private readonly handleReturn = (): void => {
    this.callbacks.onReturnOverview();
  };

  private readonly handlePadDown = (e: Event): void => {
    e.preventDefault();
    const action = (e.currentTarget as HTMLButtonElement).dataset.europaMove as EuropaVirtualInput | undefined;
    if (action) {
      this.callbacks.onVirtualInput(action, true);
    }
  };

  private readonly handlePadUp = (e: Event): void => {
    const action = (e.currentTarget as HTMLButtonElement).dataset.europaMove as EuropaVirtualInput | undefined;
    if (action) {
      this.callbacks.onVirtualInput(action, false);
    }
  };

  setVisible(visible: boolean): void {
    this.toolbarEl.classList.toggle('hidden', !visible);
    this.infoPanelEl.classList.toggle('hidden', !visible);
    this.bottomHintEl.classList.toggle('hidden', !visible);
    this.visorOverlayEl.classList.toggle('hidden', !visible);
    if (!visible) {
      document.body.classList.remove('europa-ocean-active');
    }
  }

  update(snapshot: EuropaTelemetrySnapshot): void {
    document.body.classList.toggle('europa-ocean-active', snapshot.stage === 'ocean');

    if (this.lastStage !== snapshot.stage) {
      this.lastStage = snapshot.stage;
      const copy = STAGE_COPY[snapshot.stage];
      this.stageBadgeEl.textContent = copy.badge;
      this.panelTitleEl.textContent = copy.title;
      this.panelSubtitleEl.textContent = copy.subtitle;
      this.panelDescEl.textContent = copy.desc;

      for (const btn of this.stageButtons) {
        const active = btn.dataset.europaStage === snapshot.stage;
        btn.classList.toggle('bg-cyan-500/25', active);
        btn.classList.toggle('border-cyan-400/55', active);
        btn.classList.toggle('text-cyan-200', active);
        btn.classList.toggle('border-transparent', !active);
        btn.classList.toggle('text-slate-300', !active);
      }

      this.startDrillBtn.classList.toggle('hidden', snapshot.stage !== 'surface');
      this.replayDrillBtn.classList.toggle('hidden', snapshot.stage !== 'ocean');
      this.flashlightBtn.classList.toggle('hidden', snapshot.stage !== 'ocean');
      this.sonarBtn.classList.toggle('hidden', snapshot.stage !== 'ocean');
      this.drillWrapEl.classList.toggle('hidden', snapshot.stage !== 'drill');
    }

    this.readoutDepthEl.textContent = `${snapshot.depthMeters.toLocaleString('en-US')} m`;
    this.readoutPressureEl.textContent = `${snapshot.pressureMpa.toFixed(2)} MPa`;
    this.readoutTempEl.textContent = `${snapshot.waterTempC.toFixed(1)} °C`;
    this.readoutAnomaliesEl.textContent = `${snapshot.anomaliesFound} / ${snapshot.totalAnomalies}`;

    if (snapshot.stage === 'drill') {
      this.drillBarEl.style.width = `${Math.round(snapshot.drillProgress * 100)}%`;
    }

    if (snapshot.nearVentName) {
      this.ventAlertEl.classList.remove('hidden');
      this.ventAlertEl.textContent = `⚠ 靠近热液喷口：${snapshot.nearVentName}`;
    } else {
      this.ventAlertEl.classList.add('hidden');
    }

    // Flashlight style
    this.flashlightBtn.textContent = snapshot.flashlightOn ? '探照灯：开启 (F)' : '探照灯：关闭 (F)';
    this.flashlightBtn.classList.toggle('bg-sky-500/25', snapshot.flashlightOn);
    this.flashlightBtn.classList.toggle('border-sky-400/55', snapshot.flashlightOn);
    this.flashlightBtn.classList.toggle('text-sky-200', snapshot.flashlightOn);
    this.flashlightBtn.classList.toggle('bg-slate-800/75', !snapshot.flashlightOn);
    this.flashlightBtn.classList.toggle('border-slate-700/80', !snapshot.flashlightOn);
    this.flashlightBtn.classList.toggle('text-slate-400', !snapshot.flashlightOn);

    // Sonar cooldown & active pulse indicator
    if (snapshot.sonarCooldownSec > 0.05) {
      this.sonarBtn.disabled = true;
      this.sonarBtn.textContent = `声呐充能 ${snapshot.sonarCooldownSec.toFixed(1)}s`;
      this.sonarBtn.classList.add('opacity-70');
    } else {
      this.sonarBtn.disabled = false;
      this.sonarBtn.textContent = '发射 3D 声呐 (Space)';
      this.sonarBtn.classList.remove('opacity-70');
    }

    this.muteBtn.textContent = snapshot.audioMuted ? '音效：静音' : '音效：开启';
  }

  dispose(): void {
    for (const btn of this.stageButtons) {
      btn.removeEventListener('click', this.handleStageClick);
    }
    this.startDrillBtn.removeEventListener('click', this.handleStartDrill);
    this.replayDrillBtn.removeEventListener('click', this.handleReplayDrill);
    this.flashlightBtn.removeEventListener('click', this.handleFlashlight);
    this.sonarBtn.removeEventListener('click', this.handleSonar);
    this.muteBtn.removeEventListener('click', this.handleMute);
    this.returnBtn.removeEventListener('click', this.handleReturn);
    this.padFlashBtn?.removeEventListener('click', this.handleFlashlight);
    this.padSonarBtn?.removeEventListener('click', this.handleSonar);

    for (const btn of this.mobilePadButtons) {
      btn.removeEventListener('pointerdown', this.handlePadDown);
      btn.removeEventListener('pointerup', this.handlePadUp);
      btn.removeEventListener('pointerleave', this.handlePadUp);
      btn.removeEventListener('pointercancel', this.handlePadUp);
    }
  }
}
