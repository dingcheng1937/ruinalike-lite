export type PlaceholderSfxKind =
  | 'shot'
  | 'dry_fire'
  | 'hit'
  | 'crit'
  | 'wince'
  | 'stagger'
  | 'parry'
  | 'block'
  | 'kick'
  | 'slash'
  | 'stab'
  | 'windup_glint'
  | 'grab'
  | 'escape'
  | 'reload'
  | 'hurt';

/**
 * Low-cost procedural WebAudio placeholder cues for RE4R rhythm playtesting.
 * Defaults to muted (`enabled = false`); creates AudioContext lazily only after user enables it.
 * Zero external audio assets.
 */
export class PlaceholderSfx {
  enabled = false;
  private ctx: AudioContext | null = null;

  setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) this.ensureContext();
  }

  toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.08,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + durationSec);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.01);
  }

  play(kind: PlaceholderSfxKind): void {
    if (!this.enabled) return;
    switch (kind) {
      case 'shot':
        this.tone(240, 58, 0.09, 'sawtooth', 0.11);
        break;
      case 'dry_fire':
        this.tone(1100, 620, 0.03, 'square', 0.06);
        break;
      case 'hit':
        this.tone(150, 72, 0.06, 'triangle', 0.07);
        break;
      case 'crit':
        this.tone(320, 64, 0.12, 'sawtooth', 0.12);
        this.tone(860, 420, 0.05, 'triangle', 0.06);
        break;
      case 'wince':
        this.tone(185, 95, 0.07, 'triangle', 0.06);
        break;
      case 'stagger':
        this.tone(140, 52, 0.18, 'sawtooth', 0.1);
        break;
      case 'parry':
        // Crisp metallic clang placeholder
        this.tone(1980, 1280, 0.16, 'triangle', 0.12);
        this.tone(3120, 2100, 0.09, 'sine', 0.08);
        break;
      case 'block':
        this.tone(420, 190, 0.08, 'square', 0.08);
        break;
      case 'kick':
        this.tone(125, 38, 0.19, 'sawtooth', 0.14);
        break;
      case 'slash':
        this.tone(540, 220, 0.07, 'triangle', 0.07);
        break;
      case 'stab':
        this.tone(720, 160, 0.08, 'sawtooth', 0.09);
        break;
      case 'windup_glint':
        // Rising pitch wind-whoosh cue signaling perfect parry window
        this.tone(440, 1320, 0.11, 'sine', 0.065);
        break;
      case 'grab':
        this.tone(110, 46, 0.22, 'sawtooth', 0.12);
        break;
      case 'escape':
        this.tone(920, 420, 0.12, 'triangle', 0.1);
        break;
      case 'reload':
        this.tone(680, 460, 0.05, 'square', 0.05);
        break;
      case 'hurt':
        this.tone(95, 42, 0.18, 'sawtooth', 0.12);
        break;
    }
  }
}
