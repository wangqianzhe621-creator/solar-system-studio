export type EuropaStage = 'surface' | 'drill' | 'ocean';

/**
 * Zero-dependency Web Audio synthesizer for Europa surface wind/ice creaks,
 * thermal melt-drilling rumble/steam, abyssal ocean drone, breach impact,
 * and echoing 3D active sonar pings.
 */
export class EuropaAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private surfaceGain: GainNode | null = null;
  private drillGain: GainNode | null = null;
  private oceanGain: GainNode | null = null;
  private ventCrackleGain: GainNode | null = null;

  private surfaceWindFilter: BiquadFilterNode | null = null;
  private oceanFilter: BiquadFilterNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private stage: EuropaStage = 'surface';
  private muted = false;
  private disposed = false;
  private creakTimer: number | null = null;
  private ventProximity = 0;

  private readonly oscs: OscillatorNode[] = [];
  private readonly sources: AudioBufferSourceNode[] = [];

  constructor() {
    window.addEventListener('pointerdown', this.handleUserUnlock, { passive: true });
    window.addEventListener('keydown', this.handleUserUnlock, { passive: true });
  }

  private readonly handleUserUnlock = (): void => {
    if (this.disposed || this.muted) return;
    this.ensureInitialized();
  };

  private ensureInitialized(): boolean {
    if (this.disposed) return false;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.buildAudioGraph(this.ctx);
      } catch {
        return false;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    return true;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = lastOut * 3.0;
    }
    return buffer;
  }

  private startNoiseLoop(ctx: AudioContext): AudioBufferSourceNode {
    if (!this.noiseBuffer) {
      this.noiseBuffer = this.createNoiseBuffer(ctx);
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.start();
    this.sources.push(src);
    return src;
  }

  private buildAudioGraph(ctx: AudioContext): void {
    const now = ctx.currentTime;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.65, now);
    this.masterGain.connect(ctx.destination);

    // 1. Surface ambience: thin icy cryogenic wind + subtle glacial drone
    this.surfaceGain = ctx.createGain();
    this.surfaceGain.gain.setValueAtTime(this.stage === 'surface' ? 0.5 : 0.0001, now);
    this.surfaceGain.connect(this.masterGain);

    this.surfaceWindFilter = ctx.createBiquadFilter();
    this.surfaceWindFilter.type = 'bandpass';
    this.surfaceWindFilter.frequency.setValueAtTime(240, now);
    this.surfaceWindFilter.Q.setValueAtTime(2.4, now);

    const windNoise = this.startNoiseLoop(ctx);
    windNoise.connect(this.surfaceWindFilter);
    this.surfaceWindFilter.connect(this.surfaceGain);

    const windLfo = ctx.createOscillator();
    const windLfoGain = ctx.createGain();
    windLfo.frequency.setValueAtTime(0.14, now);
    windLfoGain.gain.setValueAtTime(95, now);
    windLfo.connect(windLfoGain);
    windLfoGain.connect(this.surfaceWindFilter.frequency);
    windLfo.start();
    this.oscs.push(windLfo);

    // 2. Drill ambience: low thermal rumble + boiling steam hiss
    this.drillGain = ctx.createGain();
    this.drillGain.gain.setValueAtTime(this.stage === 'drill' ? 0.65 : 0.0001, now);
    this.drillGain.connect(this.masterGain);

    const drillSub = ctx.createOscillator();
    drillSub.type = 'sawtooth';
    drillSub.frequency.setValueAtTime(46, now);
    const drillSubFilter = ctx.createBiquadFilter();
    drillSubFilter.type = 'lowpass';
    drillSubFilter.frequency.setValueAtTime(115, now);
    const drillSubGain = ctx.createGain();
    drillSubGain.gain.setValueAtTime(0.45, now);
    drillSub.connect(drillSubFilter);
    drillSubFilter.connect(drillSubGain);
    drillSubGain.connect(this.drillGain);
    drillSub.start();
    this.oscs.push(drillSub);

    const steamNoise = this.startNoiseLoop(ctx);
    const steamFilter = ctx.createBiquadFilter();
    steamFilter.type = 'bandpass';
    steamFilter.frequency.setValueAtTime(1450, now);
    steamFilter.Q.setValueAtTime(0.85, now);
    const steamGain = ctx.createGain();
    steamGain.gain.setValueAtTime(0.55, now);
    steamNoise.connect(steamFilter);
    steamFilter.connect(steamGain);
    steamGain.connect(this.drillGain);

    // 3. Ocean ambience: deep abyssal low-pass rumble + vent boil crackle
    this.oceanGain = ctx.createGain();
    this.oceanGain.gain.setValueAtTime(this.stage === 'ocean' ? 0.62 : 0.0001, now);
    this.oceanGain.connect(this.masterGain);

    this.oceanFilter = ctx.createBiquadFilter();
    this.oceanFilter.type = 'lowpass';
    this.oceanFilter.frequency.setValueAtTime(145, now);
    this.oceanFilter.Q.setValueAtTime(1.2, now);

    const oceanNoise = this.startNoiseLoop(ctx);
    oceanNoise.connect(this.oceanFilter);
    this.oceanFilter.connect(this.oceanGain);

    const abyssSub = ctx.createOscillator();
    abyssSub.type = 'sine';
    abyssSub.frequency.setValueAtTime(38, now);
    const abyssSubGain = ctx.createGain();
    abyssSubGain.gain.setValueAtTime(0.28, now);
    abyssSub.connect(abyssSubGain);
    abyssSubGain.connect(this.oceanGain);
    abyssSub.start();
    this.oscs.push(abyssSub);

    this.ventCrackleGain = ctx.createGain();
    this.ventCrackleGain.gain.setValueAtTime(0.05, now);
    const ventFilter = ctx.createBiquadFilter();
    ventFilter.type = 'bandpass';
    ventFilter.frequency.setValueAtTime(620, now);
    ventFilter.Q.setValueAtTime(1.4, now);
    const ventNoise = this.startNoiseLoop(ctx);
    ventNoise.connect(ventFilter);
    ventFilter.connect(this.ventCrackleGain);
    this.ventCrackleGain.connect(this.oceanGain);

    this.scheduleIceCreak();
  }

  private scheduleIceCreak(): void {
    if (this.disposed || this.creakTimer !== null) return;
    const delayMs = 2600 + Math.random() * 4400;
    this.creakTimer = window.setTimeout(() => {
      this.creakTimer = null;
      if (this.disposed) return;
      if (this.stage === 'surface' && !this.muted && this.ctx?.state === 'running') {
        this.playIceCreak();
      }
      this.scheduleIceCreak();
    }, delayMs);
  }

  private playIceCreak(): void {
    if (!this.ctx || !this.surfaceGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    const baseFreq = 95 + Math.random() * 140;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + 0.35);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320 + Math.random() * 480, now);
    filter.Q.setValueAtTime(6.0, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.surfaceGain);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  setStage(stage: EuropaStage): void {
    this.stage = stage;
    if (!this.ctx || !this.surfaceGain || !this.drillGain || !this.oceanGain) return;
    const now = this.ctx.currentTime;
    const ramp = 0.65;
    this.surfaceGain.gain.cancelScheduledValues(now);
    this.drillGain.gain.cancelScheduledValues(now);
    this.oceanGain.gain.cancelScheduledValues(now);

    this.surfaceGain.gain.setTargetAtTime(stage === 'surface' ? 0.5 : 0.0001, now, ramp * 0.35);
    this.drillGain.gain.setTargetAtTime(stage === 'drill' ? 0.65 : 0.0001, now, ramp * 0.28);
    this.oceanGain.gain.setTargetAtTime(stage === 'ocean' ? 0.62 : 0.0001, now, ramp * 0.45);
  }

  setVentProximity(proximity01: number): void {
    this.ventProximity = Math.max(0, Math.min(1, proximity01));
    if (!this.ctx || !this.ventCrackleGain) return;
    this.ventCrackleGain.gain.setTargetAtTime(0.04 + this.ventProximity * 0.38, this.ctx.currentTime, 0.25);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted) {
      this.ensureInitialized();
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0.0 : 0.65, this.ctx.currentTime, 0.08);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  playBreachImpact(): void {
    if (this.muted || !this.ensureInitialized() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Deep sub-bass breach boom
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 1.15);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.85, now + 0.03);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 1.5);

    // Filtered ice shatter / plunge splash sweeping from bright to deep ocean stillness
    if (this.noiseBuffer) {
      const burst = this.ctx.createBufferSource();
      burst.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(3400, now);
      filter.frequency.exponentialRampToValueAtTime(120, now + 1.25);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.55, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);

      burst.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      burst.start(now);
      burst.stop(now + 1.4);
    }
  }

  playSonarPing(): void {
    if (this.muted || !this.ensureInitialized() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const pingBus = this.ctx.createGain();
    pingBus.gain.setValueAtTime(0.55, now);

    // Dry primary harmonic ping (classic 1320 Hz submarine sonar + subtle 2640 Hz shimmer)
    const dryGain = this.ctx.createGain();
    dryGain.gain.setValueAtTime(0.95, now);
    pingBus.connect(dryGain);
    dryGain.connect(this.masterGain);

    // Underwater delay echo taps
    const echoFilter = this.ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.setValueAtTime(1400, now);

    const delayA = this.ctx.createDelay(2.0);
    delayA.delayTime.setValueAtTime(0.42, now);
    const delayAGain = this.ctx.createGain();
    delayAGain.gain.setValueAtTime(0.42, now);

    const delayB = this.ctx.createDelay(2.0);
    delayB.delayTime.setValueAtTime(0.88, now);
    const delayBGain = this.ctx.createGain();
    delayBGain.gain.setValueAtTime(0.22, now);

    pingBus.connect(echoFilter);
    echoFilter.connect(delayA);
    delayA.connect(delayAGain);
    delayAGain.connect(this.masterGain);

    delayA.connect(delayB);
    delayB.connect(delayBGain);
    delayBGain.connect(this.masterGain);

    const playTone = (freq: number, amp: number, duration: number): void => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.992, now + duration);

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(g);
      g.connect(pingBus);
      osc.start(now);
      osc.stop(now + duration + 0.05);
    };

    playTone(1318.5, 0.55, 1.35);
    playTone(2637.0, 0.16, 0.75);
  }

  playFlashlightClick(): void {
    if (this.muted || !this.ensureInitialized() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.035);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('pointerdown', this.handleUserUnlock);
    window.removeEventListener('keydown', this.handleUserUnlock);

    if (this.creakTimer !== null) {
      window.clearTimeout(this.creakTimer);
      this.creakTimer = null;
    }

    for (const osc of this.oscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore already stopped oscillator
      }
    }
    this.oscs.length = 0;

    for (const src of this.sources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped source
      }
    }
    this.sources.length = 0;

    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.surfaceGain = null;
    this.drillGain = null;
    this.oceanGain = null;
    this.ventCrackleGain = null;
  }
}
