import type { EngineSoundEvent } from '../engine/types';

export interface AudioSettings {
  volume: number; // 0..1
  muted: boolean;
  musicEnabled: boolean;
  sfxEnabled: boolean;
}

const STORAGE_KEY = 'irontide_audio_v1';

const DEFAULT_SETTINGS: AudioSettings = {
  volume: 0.55,
  muted: false,
  musicEnabled: true,
  sfxEnabled: true,
};

function loadSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      volume:
        typeof parsed.volume === 'number'
          ? Math.min(1, Math.max(0, parsed.volume))
          : DEFAULT_SETTINGS.volume,
      muted: Boolean(parsed.muted),
      musicEnabled: parsed.musicEnabled !== false,
      sfxEnabled: parsed.sfxEnabled !== false,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Zero-asset procedural Web Audio engine for IronTide.
 * Synthesizes an industrial war-room ambient soundtrack + crisp tactical combat SFX.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private inCombat = false;
  private settings: AudioSettings = loadSettings();
  private lastPlayed = new Map<string, number>();

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  updateSettings(patch: Partial<AudioSettings>): AudioSettings {
    this.settings = {
      ...this.settings,
      ...patch,
      volume:
        patch.volume !== undefined
          ? Math.min(1, Math.max(0, patch.volume))
          : this.settings.volume,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage quota errors
    }
    this.applyGains();
    return this.getSettings();
  }

  setCombatIntensity(active: boolean): void {
    this.inCombat = active;
  }

  /** Must be called from a user gesture to satisfy browser autoplay policies. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;

      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Build shared white-noise buffer for flak bursts & jet whoosh
      const len = this.ctx.sampleRate * 1.2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this.applyGains();
      this.startMusicLoop();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private applyGains(): void {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const master = this.settings.muted ? 0 : this.settings.volume;
    this.masterGain.gain.setTargetAtTime(master, now, 0.04);
    this.musicGain.gain.setTargetAtTime(this.settings.musicEnabled ? 0.3 : 0, now, 0.08);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfxEnabled ? 0.72 : 0, now, 0.05);
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null) return;
    // D minor / dieselpunk war-room harmonic progression
    const bassRoots = [73.42, 73.42, 65.41, 58.27, 73.42, 87.31, 65.41, 55.0]; // D2, C2, Bb1, D2, F2, C2, A1
    const padChords: number[][] = [
      [146.83, 174.61, 220.0], // Dm
      [130.81, 164.81, 196.0], // C
      [116.54, 146.83, 174.61], // Bb
      [110.0, 146.83, 164.81], // Asus/Am
    ];

    const stepMs = 460; // ~130 BPM 8th-note industrial pulse
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || this.ctx.state !== 'running') return;
      if (this.settings.muted || !this.settings.musicEnabled) return;

      const now = this.ctx.currentTime;
      const step = this.musicStep++;
      const bar = Math.floor(step / 8);

      // Slow ambient brass/steel pad on start of every 2 bars
      if (step % 16 === 0) {
        const chord = padChords[Math.floor(bar / 2) % padChords.length];
        for (const freq of chord) {
          const osc = this.ctx.createOscillator();
          const filter = this.ctx.createBiquadFilter();
          const g = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, now);
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(this.inCombat ? 620 : 380, now);
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(0.06, now + 0.9);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 7.2);
          osc.connect(filter);
          filter.connect(g);
          g.connect(this.musicGain);
          osc.start(now);
          osc.stop(now + 7.3);
        }
      }

      // Low sub pulse on quarter notes
      if (step % 2 === 0) {
        const root = bassRoots[bar % bassRoots.length];
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(root, now);
        g.gain.setValueAtTime(this.inCombat ? 0.22 : 0.12, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
        osc.connect(g);
        g.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + 0.42);
      }

      // Extra muted war-drum tick during active front combat
      if (this.inCombat && (step % 4 === 0 || step % 8 === 6)) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(115, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        g.gain.setValueAtTime(0.28, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        osc.connect(g);
        g.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + 0.18);
      }
    }, stepMs);
  }

  private canPlay(key: string, cooldownMs: number): boolean {
    const now = performance.now();
    const prev = this.lastPlayed.get(key) ?? 0;
    if (now - prev < cooldownMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  play(event: EngineSoundEvent | 'click'): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    if (this.settings.muted || !this.settings.sfxEnabled) return;

    const now = this.ctx.currentTime;
    const out = this.sfxGain;

    switch (event) {
      case 'click': {
        if (!this.canPlay('click', 40)) return;
        this.tone(540, 420, 0.045, 'triangle', 0.12, out, now);
        break;
      }
      case 'spawn': {
        this.tone(196, 293.66, 0.25, 'triangle', 0.25, out, now);
        this.tone(293.66, 440, 0.35, 'sawtooth', 0.09, out, now + 0.08);
        break;
      }
      case 'attack': {
        if (!this.canPlay('attack', 140)) return;
        this.tone(180, 92, 0.14, 'sawtooth', 0.18, out, now);
        break;
      }
      case 'naval': {
        if (!this.canPlay('naval', 250)) return;
        this.tone(110, 98, 0.45, 'sawtooth', 0.16, out, now);
        this.tone(165, 147, 0.45, 'triangle', 0.12, out, now);
        break;
      }
      case 'build': {
        if (!this.canPlay('build', 90)) return;
        this.tone(220, 330, 0.09, 'square', 0.1, out, now);
        this.tone(440, 587, 0.14, 'triangle', 0.14, out, now + 0.06);
        break;
      }
      case 'air_sortie': {
        if (!this.canPlay('air_sortie', 900)) return;
        this.noiseBurst(0.32, 950, 2.2, 0.14, out, now);
        break;
      }
      case 'aa_flak': {
        if (!this.canPlay('aa_flak', 420)) return;
        this.noiseBurst(0.11, 420, 0.9, 0.22, out, now);
        break;
      }
      case 'factory_captured': {
        if (!this.canPlay('factory_captured', 250)) return;
        this.tone(392, 523.25, 0.16, 'triangle', 0.2, out, now);
        break;
      }
      case 'factory_destroyed': {
        if (!this.canPlay('factory_destroyed', 250)) return;
        this.noiseBurst(0.28, 240, 0.7, 0.28, out, now);
        this.tone(95, 38, 0.26, 'sawtooth', 0.2, out, now);
        break;
      }
      case 'victory': {
        const notes = [293.66, 369.99, 440, 587.33];
        notes.forEach((f, idx) => this.tone(f, f, 0.38, 'triangle', 0.2, out, now + idx * 0.11));
        break;
      }
      case 'defeat': {
        const notes = [293.66, 261.63, 220, 146.83];
        notes.forEach((f, idx) => this.tone(f, f * 0.98, 0.42, 'sawtooth', 0.1, out, now + idx * 0.15));
        break;
      }
    }
  }

  private tone(
    f0: number,
    f1: number,
    dur: number,
    type: OscillatorType,
    peak: number,
    dest: AudioNode,
    startTime: number
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, startTime);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), startTime + dur);
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peak, startTime + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  private noiseBurst(
    dur: number,
    filterFreq: number,
    q: number,
    peak: number,
    dest: AudioNode,
    startTime: number
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, startTime);
    filter.Q.setValueAtTime(q, startTime);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peak, startTime + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(startTime);
    src.stop(startTime + dur + 0.02);
  }

  dispose(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
