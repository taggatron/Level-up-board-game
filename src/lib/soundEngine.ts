export type BoardSoundType =
  | 'flip'
  | 'move'
  | 'turn_start'
  | 'correct'
  | 'wrong'
  | 'slide'
  | 'crash'
  | 'victory';

const MUTE_STORAGE_KEY = 'tiered_tactics_muted_v1';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;
  private appActive: boolean = true;

  constructor() {
    this.muted = this.readPersistedMute();
  }

  private readPersistedMute(): boolean {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx && this.ctx.state !== 'closed') {
      return this.ctx;
    }
    const AudioContextClass =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    try {
      this.ctx = new AudioContextClass();
      return this.ctx;
    } catch {
      return null;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(nextMuted: boolean): void {
    this.muted = Boolean(nextMuted);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(MUTE_STORAGE_KEY, this.muted ? '1' : '0');
      }
    } catch {
      // Ignore storage failures
    }
    if (this.muted && this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    } else if (!this.muted && this.appActive && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Unlocks Web Audio on the first user touch/click gesture (required on iOS WebKit).
   */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.appActive) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  /**
   * Immediately suspends audio when the app moves to background, and resumes when active.
   */
  public setAppActive(isActive: boolean): void {
    this.appActive = isActive;
    if (!this.ctx || this.ctx.state === 'closed') return;
    if (!isActive) {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (!this.muted && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public play(type: BoardSoundType): void {
    if (this.muted || !this.appActive) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'slide') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(450, now);
        osc.frequency.linearRampToValueAtTime(120, now + 1.2);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.08, now + 0.05);
        gain.gain.linearRampToValueAtTime(0.04, now + 0.8);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
        osc.start(now);
        osc.stop(now + 1.22);

        const scrapingOsc = ctx.createOscillator();
        const scrapingGain = ctx.createGain();
        scrapingOsc.type = 'triangle';
        scrapingOsc.frequency.setValueAtTime(90, now);
        scrapingOsc.frequency.setValueAtTime(70, now + 0.4);
        scrapingOsc.frequency.setValueAtTime(50, now + 0.8);
        scrapingOsc.connect(scrapingGain);
        scrapingGain.connect(ctx.destination);
        scrapingGain.gain.setValueAtTime(0.0001, now);
        scrapingGain.gain.linearRampToValueAtTime(0.12, now + 0.05);
        scrapingGain.gain.linearRampToValueAtTime(0.06, now + 0.6);
        scrapingGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
        scrapingOsc.start(now);
        scrapingOsc.stop(now + 1.22);
      } else if (type === 'crash') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(150, now);
        osc.frequency.linearRampToValueAtTime(40, now + 0.35);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.22, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.start(now);
        osc.stop(now + 0.37);

        const paperNoise = ctx.createOscillator();
        const paperGain = ctx.createGain();
        paperNoise.type = 'triangle';
        paperNoise.frequency.setValueAtTime(700, now);
        paperNoise.frequency.exponentialRampToValueAtTime(150, now + 0.4);
        paperNoise.connect(paperGain);
        paperGain.connect(ctx.destination);
        paperGain.gain.setValueAtTime(0.0001, now);
        paperGain.gain.linearRampToValueAtTime(0.14, now + 0.05);
        paperGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        paperNoise.start(now);
        paperNoise.stop(now + 0.42);
      } else if (type === 'flip') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(420, now + 0.1);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.1, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.12);
      } else if (type === 'move') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(300, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.15);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.start(now);
        osc.stop(now + 0.17);
      } else if (type === 'turn_start') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.1);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.09, now + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc.start(now);
        osc.stop(now + 0.32);
      } else if (type === 'correct') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(554.37, now + 0.1);
        osc.frequency.setValueAtTime(659.25, now + 0.2);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.start(now);
        osc.stop(now + 0.44);
      } else if (type === 'victory') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.12);
        osc.frequency.setValueAtTime(783.99, now + 0.24);
        osc.frequency.setValueAtTime(1046.5, now + 0.36);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.12, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
        osc.start(now);
        osc.stop(now + 0.68);
      } else if (type === 'wrong') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(200, now);
        osc.frequency.exponentialRampToValueAtTime(100, now + 0.3);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.09, now + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc.start(now);
        osc.stop(now + 0.32);
      }
    } catch {
      // Ignore Web Audio errors on locked contexts
    }
  }
}

export const soundEngine = new SoundEngine();
