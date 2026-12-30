import type { DuelStrike } from './duel-impact';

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
  private knock?: AudioBufferSourceNode;

  setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) this.ensureContext();
    else this.stopContact();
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

  stopContact() {
    this.knock?.stop();
    this.knock = undefined;
  }

  private contact(seconds: number, sample: (t: number) => number) {
    const ctx = this.enabled && this.ensureContext();
    if (!ctx) return;
    this.stopContact();
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, Math.round(rate * seconds), rate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = sample(i / rate) * Math.min(1, i / 15);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    this.knock = source;
    source.start();
  }

  // A short dry attack and three damped, inharmonic modes of a hollow stave.
  playWood(heavy: boolean, power: number) {
    const hz = heavy ? 154 - power * 31 : 213;
    const weight = heavy ? .64 + power * .25 : .51;
    this.contact(heavy ? .23 : .15, t => {
      const phase = 2 * Math.PI * hz * t;
      const tap = (Math.random() - .5) * Math.exp(-t * 190);
      const ring = .34 * Math.sin(phase * 2.74) * Math.exp(-t * 55)
        + .18 * Math.sin(phase * 5.62) * Math.exp(-t * 87);
      const body = .52 * Math.sin(phase) * Math.exp(-t * (heavy ? 21 : 34));
      return weight * (tap + ring + body);
    });
  }

  // One short, interruptible buffer per contact. A stop on the bracer
  // has a metallic ring but none of the low body punch of a landed blow.
  playImpact(s: DuelStrike) {
    if (!this.enabled) return;
    const metal = s.guarded || s.kind === 'break';
    const edge = s.tool === 'knife' || (s.tool === 'axe' && s.zone !== 'haft');
    const pitch = .96 + Math.random() * .08;
    const bass = s.strong ? 68 : s.tool === 'fist' ? 96 : 113;
    let filtered = 0;
    this.contact(s.strong ? .245 : metal ? .19 : .135, t => {
      const phase = 2 * Math.PI * pitch * t;
      const noise = Math.random() * 2 - 1;
      filtered += .34 * (noise - filtered);
      const snap = noise * .29 * Math.exp(-225 * t);
      const ring = metal ? (.19 * Math.sin(phase * 1747) + .1 * Math.sin(phase * 2951)) * Math.exp(-27 * t) : 0;
      const tear = s.guarded ? 0 : (edge ? noise * .23 : filtered * .46) * Math.exp(-42 * t);
      const thump = s.damage ? .39 * Math.sin(phase * (bass + 110 * Math.exp(-58 * t))) *
        Math.exp(-(s.strong ? 22 : 39) * t) : 0;
      return Math.tanh((snap + ring + tear + thump) * s.weight);
    });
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
