import type { CelestialBodyData } from '../data/celestialData';

export interface InfoCardCallbacks {
  onClose?: () => void;
  onOverview: () => void;
  onEnterInterior?: (bodyId: string) => void;
  onEnterDive?: (bodyId: string) => void;
  onEnterLanding?: (bodyId: string) => void;
  onTriggerSolarStorm?: () => void;
  onEnterEuropa?: () => void;
}

interface ExploreActionConfig {
  key: 'interior' | 'dive' | 'landing' | 'solarStorm' | 'europaOcean';
  label: string;
  stageTag: string;
  badgeText?: string;
  variant?: 'indigo' | 'amber' | 'europa';
  iconSvg: string;
  enabled: boolean;
}

export class InfoCard {
  private readonly cardEl: HTMLElement;
  private readonly dotEl: HTMLElement;
  private readonly nameCnEl: HTMLElement;
  private readonly nameEnEl: HTMLElement;
  private readonly typeEl: HTMLElement;
  private readonly diameterEl: HTMLElement;
  private readonly distanceEl: HTMLElement;
  private readonly orbitEl: HTMLElement;
  private readonly rotationEl: HTMLElement;
  private readonly tempEl: HTMLElement;
  private readonly descEl: HTMLElement;
  private readonly deepSectionEl: HTMLElement;
  private readonly deepListEl: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly overviewBtn: HTMLButtonElement;

  private readonly callbacks: InfoCardCallbacks;

  constructor(callbacks: InfoCardCallbacks) {
    this.callbacks = callbacks;

    this.cardEl = document.getElementById('info-card')!;
    this.dotEl = document.getElementById('card-dot')!;
    this.nameCnEl = document.getElementById('card-name-cn')!;
    this.nameEnEl = document.getElementById('card-name-en')!;
    this.typeEl = document.getElementById('card-type')!;
    this.diameterEl = document.getElementById('card-diameter')!;
    this.distanceEl = document.getElementById('card-distance')!;
    this.orbitEl = document.getElementById('card-orbit')!;
    this.rotationEl = document.getElementById('card-rotation')!;
    this.tempEl = document.getElementById('card-temp')!;
    this.descEl = document.getElementById('card-desc')!;
    this.deepSectionEl = document.getElementById('card-deep-explore-section')!;
    this.deepListEl = document.getElementById('card-deep-explore-list')!;
    this.closeBtn = document.getElementById('close-card-btn') as HTMLButtonElement;
    this.overviewBtn = document.getElementById('card-overview-btn') as HTMLButtonElement;

    this.closeBtn.addEventListener('click', this.handleClose);
    this.overviewBtn.addEventListener('click', this.handleOverview);
  }

  private readonly handleClose = (): void => {
    this.hide();
    this.callbacks.onClose?.();
  };

  private readonly handleOverview = (): void => {
    this.callbacks.onOverview();
  };

  show(body: CelestialBodyData | null): void {
    if (!body) {
      this.hide();
      return;
    }

    this.dotEl.style.background = body.color;
    this.nameCnEl.textContent = body.nameCn;
    this.nameEnEl.textContent = body.nameEn;
    this.typeEl.textContent = body.type;
    this.diameterEl.textContent = body.diameter;
    this.distanceEl.textContent = body.au;
    this.orbitEl.textContent = body.orbitPeriod;
    this.rotationEl.textContent = body.rotationPeriod;
    this.tempEl.textContent = body.temp;
    this.descEl.textContent = body.desc;

    this.renderDeepExploreButtons(body);
    this.cardEl.classList.remove('hidden-card');
  }

  hide(): void {
    this.cardEl.classList.add('hidden-card');
  }

  private renderDeepExploreButtons(body: CelestialBodyData): void {
    const actions: ExploreActionConfig[] = [];

    if (body.capabilities.interior) {
      actions.push({
        key: 'interior',
        label: '进入内部剖面',
        stageTag: '阶段 2 即将开放',
        enabled: Boolean(this.callbacks.onEnterInterior),
        iconSvg:
          '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3a9 9 0 109 9h-9V3z"/></svg>',
      });
    }

    if (body.capabilities.dive) {
      actions.push({
        key: 'dive',
        label: '大气层下潜',
        stageTag: '阶段 3 即将开放',
        enabled: Boolean(this.callbacks.onEnterDive),
        iconSvg:
          '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 14l-7 7m0 0l-7-7m7 7V3"/></svg>',
      });
    }

    if (body.capabilities.landing) {
      actions.push({
        key: 'landing',
        label: '着陆火星表面',
        stageTag: '阶段 4 即将开放',
        enabled: Boolean(this.callbacks.onEnterLanding),
        iconSvg:
          '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>',
      });
    }

    if (body.capabilities.solarStorm) {
      actions.push({
        key: 'solarStorm',
        label: '触发太阳风暴',
        stageTag: '即将开放',
        badgeText: 'CME + 极光',
        variant: 'amber',
        enabled: Boolean(this.callbacks.onTriggerSolarStorm),
        iconSvg:
          '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>',
      });
    }

    if (body.capabilities.europaOcean) {
      actions.push({
        key: 'europaOcean',
        label: '部署热熔潜航器',
        stageTag: '彩蛋场景',
        badgeText: '[异常热源信号 // EUROPA-07]',
        variant: 'europa',
        enabled: Boolean(this.callbacks.onEnterEuropa),
        iconSvg:
          '<svg class="w-3.5 h-3.5 text-cyan-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v3m0 12v3m9-9h-3M6 12H3m15.364 6.364l-2.121-2.121M8.757 8.757L6.636 6.636m11.728 0l-2.121 2.121M8.757 15.243l-2.121 2.121"/><circle cx="12" cy="12" r="3" stroke-width="2"/></svg>',
      });
    }

    this.deepListEl.innerHTML = '';
    if (actions.length === 0) {
      this.deepSectionEl.classList.add('hidden');
      return;
    }

    this.deepSectionEl.classList.remove('hidden');

    for (const action of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.disabled = !action.enabled;

      if (action.enabled) {
        const isAmber = action.variant === 'amber';
        const isEuropa = action.variant === 'europa';
        btn.className = isEuropa
          ? 'w-full px-3 py-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/55 text-cyan-100 text-xs font-medium transition flex flex-col gap-1.5 items-start cursor-pointer shadow-[0_0_18px_rgba(34,211,238,0.18)]'
          : isAmber
            ? 'w-full px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-medium transition flex items-center justify-between cursor-pointer'
            : 'w-full px-3 py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-indigo-200 text-xs font-medium transition flex items-center justify-between cursor-pointer';
        const pillClass = isAmber
          ? 'text-[10px] px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200'
          : 'text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-200';
        btn.innerHTML = isEuropa
          ? `
            <span class="w-full flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 font-semibold text-cyan-200">${action.iconSvg}<span>${action.label}</span></span>
              <span class="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_#fbbf24] animate-ping"></span>
            </span>
            <span class="font-display text-[10px] tracking-wider text-amber-300/95 bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 rounded-md animate-pulse">
              ${action.badgeText}
            </span>
          `
          : `
            <span class="flex items-center gap-2">${action.iconSvg}<span>${action.label}</span></span>
            <span class="${pillClass}">${action.badgeText ?? '探索'}</span>
          `;
        btn.addEventListener('click', () => {
          if (action.key === 'interior') this.callbacks.onEnterInterior?.(body.id);
          if (action.key === 'dive') this.callbacks.onEnterDive?.(body.id);
          if (action.key === 'landing') this.callbacks.onEnterLanding?.(body.id);
          if (action.key === 'solarStorm') this.callbacks.onTriggerSolarStorm?.();
          if (action.key === 'europaOcean') this.callbacks.onEnterEuropa?.();
        });
      } else {
        btn.title = `${action.label}（${action.stageTag}）`;
        btn.className =
          'w-full px-3 py-2 rounded-xl bg-slate-900/65 border border-slate-800 text-slate-400 text-xs font-medium flex items-center justify-between opacity-75 cursor-not-allowed';
        btn.innerHTML = `
          <span class="flex items-center gap-2 text-slate-300/80">${action.iconSvg}<span>${action.label}</span></span>
          <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-400 border border-slate-700/70">${action.stageTag}</span>
        `;
      }

      this.deepListEl.appendChild(btn);
    }
  }

  dispose(): void {
    this.closeBtn.removeEventListener('click', this.handleClose);
    this.overviewBtn.removeEventListener('click', this.handleOverview);
  }
}
