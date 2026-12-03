/**
 * Background score: the player-supplied track in public/audio/theme.mp3, looped.
 * Adaptive mix instead of separate stems:
 *   0 stealth : low-passed, quieter, wide reverb-ish feel
 *   1 alert   : filter opens, a little louder
 *   2 action  : full-range, full volume
 */
const TRACK_URL = `${import.meta.env.BASE_URL}audio/theme.mp3`;
const BASE_GAIN = 0.6;
const MIX = [
  { cutoff: 1300, gain: 0.62 },
  { cutoff: 4200, gain: 0.8 },
  { cutoff: 20000, gain: 1.0 },
];

export class Music {
  private out: GainNode;
  private mix: GainNode;
  private filter: BiquadFilterNode;
  private src: AudioBufferSourceNode | null = null;
  private loading = false;
  target = 0;
  private enabled = true;
  private vol = 0.8;

  constructor(private ctx: AudioContext, dest: AudioNode) {
    this.out = ctx.createGain();
    this.out.gain.value = BASE_GAIN;
    this.out.connect(dest);
    this.mix = ctx.createGain();
    this.mix.gain.value = MIX[0].gain;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 0.5;
    this.filter.frequency.value = MIX[0].cutoff;
    this.filter.connect(this.mix);
    this.mix.connect(this.out);
  }

  start(): void {
    if (this.src || this.loading) return;
    this.loading = true;
    fetch(TRACK_URL)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then((buf) => this.ctx.decodeAudioData(buf))
      .then((audio) => {
        const s = this.ctx.createBufferSource();
        s.buffer = audio;
        s.loop = true;
        s.connect(this.filter);
        // fade in
        const t = this.ctx.currentTime;
        this.mix.gain.setValueAtTime(0.0001, t);
        this.mix.gain.exponentialRampToValueAtTime(MIX[this.target].gain, t + 2.5);
        s.start();
        this.src = s;
      })
      .catch((e) => console.warn('Music track could not be loaded:', e))
      .finally(() => { this.loading = false; });
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    this.out.gain.setTargetAtTime(this.enabled ? BASE_GAIN * this.vol / 0.8 : 0, this.ctx.currentTime, 0.3);
    return this.enabled;
  }

  setVolume(v: number): void {
    this.vol = v;
    if (this.enabled) this.out.gain.setTargetAtTime(BASE_GAIN * v / 0.8, this.ctx.currentTime, 0.1);
  }

  /** 0 stealth · 1 alert · 2 action – opens the filter and raises the level smoothly. */
  setIntensity(i: number): void {
    if (i === this.target) return;
    const up = i > this.target;
    this.target = i;
    const m = MIX[Math.max(0, Math.min(2, i))];
    const t = this.ctx.currentTime;
    const tc = up ? 0.5 : 2.5;
    this.filter.frequency.setTargetAtTime(m.cutoff, t, tc);
    if (this.src) this.mix.gain.setTargetAtTime(m.gain, t, tc);
  }
}
