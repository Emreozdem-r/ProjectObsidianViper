import * as THREE from 'three';
import { Music } from './Music';

/**
 * Fully synthesized Web Audio sound engine – no audio files.
 * Positional one-shots use distance attenuation + stereo panning relative to the listener.
 */
export class SoundEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private amb!: GainNode;
  private noiseBuf!: AudioBuffer;
  private listenerPos = new THREE.Vector3();
  private listenerYaw = 0;
  volume = 0.8;
  music: Music | null = null;

  // continuous voices
  private engine: { o1: OscillatorNode; o2: OscillatorNode; sub: OscillatorNode; g: GainNode; f: BiquadFilterNode; turb: AudioBufferSourceNode; tg: GainNode; tf: BiquadFilterNode } | null = null;
  private boost: { g: GainNode; f: BiquadFilterNode } | null = null;
  private siren: { o: OscillatorNode; lfo: OscillatorNode; g: GainNode } | null = null;
  private hack: { o: OscillatorNode; g: GainNode } | null = null;
  private stepFlip = false;

  /** Must be called from a user gesture. */
  unlock(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx: AudioContext = new Ctx();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.amb = ctx.createGain(); this.amb.gain.value = 0.5; this.amb.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startAmbience();
    this.music = new Music(ctx, this.master);
    this.music.start();
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
    this.music?.setVolume(v);
  }

  setListener(pos: THREE.Vector3, yaw: number): void {
    this.listenerPos.copy(pos);
    this.listenerYaw = yaw;
  }

  private get t(): number { return this.ctx ? this.ctx.currentTime : 0; }

  /** Output node for a sound at a world position (or null pos = 2D). */
  private out(pos: THREE.Vector3 | null, gain = 1, maxDist = 60): AudioNode | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const g = ctx.createGain();
    if (!pos) { g.gain.value = gain; g.connect(this.sfx); return g; }
    const dx = pos.x - this.listenerPos.x, dz = pos.z - this.listenerPos.z, dy = pos.y - this.listenerPos.y;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > maxDist) return null;
    const att = 1 / (1 + (d / 6) * (d / 6) * 0.5) * (1 - d / maxDist);
    g.gain.value = gain * att;
    const pan = ctx.createStereoPanner();
    // right vector of listener
    const rx = Math.cos(this.listenerYaw), rz = -Math.sin(this.listenerYaw);
    pan.pan.value = d > 0.1 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / d)) * 0.85 : 0;
    g.connect(pan); pan.connect(this.sfx);
    return g;
  }

  private noise(dur: number, dest: AudioNode, startOffset = 0): AudioBufferSourceNode {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.connect(dest);
    s.start(this.t + startOffset, Math.random() * 1.5, dur);
    return s;
  }

  private env(g: GainNode, a: number, peak: number, decay: number, start = 0): void {
    const t = this.t + start;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + decay);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, peak: number, dest: AudioNode, start = 0): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = type;
    const g = ctx.createGain();
    o.frequency.setValueAtTime(f0, this.t + start);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), this.t + start + dur);
    this.env(g, 0.005, peak, dur, start);
    o.connect(g); g.connect(dest);
    o.start(this.t + start); o.stop(this.t + start + dur + 0.05);
  }

  private filtered(type: BiquadFilterType, freq: number, q: number, dest: AudioNode): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    f.connect(dest);
    return f;
  }

  // ------------------------------------------------------------------ one-shots
  silencedShot(pos: THREE.Vector3 | null = null): void {
    const o = this.out(pos, 0.9); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o);
    this.env(g, 0.002, 0.8, 0.09);
    const f = this.filtered('bandpass', 1800, 1.2, g);
    this.noise(0.12, f);
    this.tone('square', 220, 60, 0.06, 0.25, o);
    // slide clack
    this.tone('triangle', 2400, 1200, 0.03, 0.15, o, 0.05);
  }

  loudShot(pos: THREE.Vector3 | null, loud = 1): void {
    const o = this.out(pos, 1.2 * loud, 120); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o);
    this.env(g, 0.002, 1, 0.35);
    const f = this.filtered('lowpass', 3500, 0.7, g);
    this.noise(0.4, f);
    this.tone('sawtooth', 160, 40, 0.18, 0.5, o);
  }

  bulletWhizz(pos: THREE.Vector3): void {
    const o = this.out(pos, 0.55, 20); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.005, 0.7, 0.12);
    const f = this.filtered('bandpass', 3000, 6, g);
    f.frequency.setValueAtTime(5200, this.t); f.frequency.exponentialRampToValueAtTime(1400, this.t + 0.14);
    this.noise(0.15, f);
  }

  tranqShot(): void {
    const o = this.out(null, 0.6)!; if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o);
    this.env(g, 0.003, 0.5, 0.15);
    this.noise(0.16, this.filtered('highpass', 2500, 0.8, g));
    this.tone('sine', 900, 300, 0.12, 0.2, o);
  }

  dartHit(pos: THREE.Vector3): void {
    const o = this.out(pos, 0.5); if (!o) return;
    this.tone('triangle', 1400, 700, 0.06, 0.3, o);
  }

  coinClink(pos: THREE.Vector3): void {
    const o = this.out(pos, 0.9, 50); if (!o) return;
    for (let i = 0; i < 3; i++) {
      this.tone('sine', 3200 + Math.random() * 600, 3000, 0.25, 0.25 / (i + 1), o, i * 0.09);
      this.tone('sine', 5100 + Math.random() * 400, 4800, 0.18, 0.12 / (i + 1), o, i * 0.09);
    }
  }

  throwWhoosh(): void {
    const o = this.out(null, 0.3)!; if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.03, 0.4, 0.2);
    this.noise(0.25, this.filtered('bandpass', 900, 2, g));
  }

  emp(pos: THREE.Vector3 | null): void {
    const o = this.out(pos, 0.8); if (!o) return;
    this.tone('sawtooth', 80, 1800, 0.35, 0.3, o);
    this.tone('square', 1200, 50, 0.5, 0.2, o, 0.1);
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.01, 0.4, 0.5);
    this.noise(0.6, this.filtered('bandpass', 4000, 4, g));
  }

  footstep(loud: number): void {
    if (!this.ctx) return;
    const o = this.out(null, 0.18 * loud); if (!o) return;
    this.stepFlip = !this.stepFlip;
    const g = this.ctx.createGain(); g.connect(o); this.env(g, 0.004, 1, 0.08);
    this.noise(0.1, this.filtered('lowpass', this.stepFlip ? 700 : 850, 1, g));
    // wet splash from the rain
    const g2 = this.ctx.createGain(); g2.connect(o); this.env(g2, 0.01, 0.3, 0.12, 0.01);
    this.noise(0.14, this.filtered('highpass', 3000, 0.5, g2));
  }

  jump(): void {
    const o = this.out(null, 0.15); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.01, 1, 0.1);
    this.noise(0.12, this.filtered('lowpass', 500, 1, g));
  }

  punch(pos: THREE.Vector3 | null = null): void {
    const o = this.out(pos, 0.7); if (!o) return;
    this.tone('sine', 140, 50, 0.12, 0.8, o);
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.002, 0.6, 0.06);
    this.noise(0.08, this.filtered('lowpass', 1500, 1, g));
  }

  takedown(): void {
    this.punch();
    const o = this.out(null, 0.4); if (!o) return;
    this.tone('sine', 90, 40, 0.3, 0.6, o, 0.12);
  }

  bodyDrop(pos: THREE.Vector3): void {
    const o = this.out(pos, 0.6); if (!o) return;
    this.tone('sine', 80, 35, 0.25, 0.8, o);
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.005, 0.4, 0.2);
    this.noise(0.2, this.filtered('lowpass', 600, 1, g));
  }

  hurt(): void {
    const o = this.out(null, 0.5); if (!o) return;
    this.tone('sawtooth', 300, 120, 0.15, 0.25, o);
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.003, 0.5, 0.1);
    this.noise(0.12, this.filtered('bandpass', 1200, 1, g));
  }

  hitMarker(): void {
    const o = this.out(null, 0.25); if (!o) return;
    this.tone('square', 1800, 1700, 0.04, 0.2, o);
  }

  bulletImpact(pos: THREE.Vector3, metal = false): void {
    const o = this.out(pos, 0.5, 40); if (!o) return;
    if (metal) this.tone('triangle', 2600 + Math.random() * 800, 1500, 0.12, 0.25, o);
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.002, 0.4, 0.05);
    this.noise(0.06, this.filtered('highpass', 1500, 1, g));
  }

  glassBreak(pos: THREE.Vector3): void {
    const o = this.out(pos, 0.7); if (!o) return;
    for (let i = 0; i < 6; i++) this.tone('sine', 3000 + Math.random() * 4000, 2000, 0.15, 0.12, o, i * 0.025);
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.002, 0.5, 0.25);
    this.noise(0.3, this.filtered('highpass', 4000, 1, g));
  }

  explosion(pos: THREE.Vector3 | null, size = 1): void {
    const o = this.out(pos, 1.4 * size, 200); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.005, 1, 1.4 * size);
    const f = this.filtered('lowpass', 900, 0.8, g);
    f.frequency.setValueAtTime(2500, this.t); f.frequency.exponentialRampToValueAtTime(120, this.t + 1.2);
    this.noise(1.6, f);
    this.tone('sine', 90, 25, 0.9 * size, 1, o);
  }

  crash(pos: THREE.Vector3 | null, intensity = 1): void {
    const o = this.out(pos, Math.min(1.2, 0.5 + intensity), 120); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.003, 0.9, 0.45);
    this.noise(0.5, this.filtered('lowpass', 1800, 0.7, g));
    for (let i = 0; i < 4; i++) this.tone('triangle', 400 + Math.random() * 1500, 200, 0.3, 0.12, o, Math.random() * 0.1);
  }

  woodSmash(pos: THREE.Vector3 | null): void {
    const o = this.out(pos, 1, 100); if (!o) return;
    for (let i = 0; i < 5; i++) {
      const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.002, 0.6, 0.12, i * 0.04);
      this.noise(0.15, this.filtered('bandpass', 400 + Math.random() * 600, 3, g), i * 0.04);
    }
  }

  cannon(): void {
    const o = this.out(null, 0.5); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.002, 0.7, 0.08);
    this.noise(0.1, this.filtered('bandpass', 1100, 1.5, g));
    this.tone('square', 120, 60, 0.07, 0.3, o);
  }

  missile(): void {
    const o = this.out(null, 0.6); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.02, 0.6, 0.9);
    const f = this.filtered('bandpass', 600, 1.5, g);
    f.frequency.setValueAtTime(400, this.t); f.frequency.exponentialRampToValueAtTime(3000, this.t + 0.8);
    this.noise(1, f);
  }

  lockOn(): void {
    const o = this.out(null, 0.25); if (!o) return;
    this.tone('square', 1600, 1600, 0.05, 0.2, o);
    this.tone('square', 2200, 2200, 0.05, 0.2, o, 0.07);
  }

  smoke(): void {
    const o = this.out(null, 0.6); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.05, 0.6, 1.4);
    this.noise(1.5, this.filtered('highpass', 1200, 0.5, g));
  }

  oilDrop(): void {
    const o = this.out(null, 0.4); if (!o) return;
    this.tone('sine', 300, 80, 0.3, 0.5, o);
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.02, 0.4, 0.4);
    this.noise(0.4, this.filtered('lowpass', 700, 2, g));
  }

  carDoor(): void {
    const o = this.out(null, 0.5); if (!o) return;
    this.tone('sine', 160, 60, 0.12, 0.8, o);
    this.tone('triangle', 900, 500, 0.05, 0.15, o, 0.02);
  }

  podDeploy(): void {
    const o = this.out(null, 0.4); if (!o) return;
    this.tone('sawtooth', 200, 700, 0.35, 0.15, o);
    this.tone('square', 900, 900, 0.04, 0.2, o, 0.38);
  }

  alertStinger(): void {
    const o = this.out(null, 0.5); if (!o) return;
    this.tone('sawtooth', 220, 220, 0.35, 0.3, o);
    this.tone('sawtooth', 233, 233, 0.35, 0.3, o);
    this.tone('square', 880, 440, 0.25, 0.15, o, 0.05);
  }

  suspiciousTick(): void {
    const o = this.out(null, 0.12); if (!o) return;
    this.tone('sine', 1300, 1300, 0.05, 0.3, o);
  }

  ui(): void {
    const o = this.out(null, 0.2); if (!o) return;
    this.tone('square', 1200, 1500, 0.04, 0.2, o);
  }

  objective(): void {
    const o = this.out(null, 0.35); if (!o) return;
    [523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.25, 0.3, o, i * 0.1));
  }

  disguise(): void {
    const o = this.out(null, 0.35); if (!o) return;
    const g = this.ctx!.createGain(); g.connect(o); this.env(g, 0.05, 0.4, 0.35);
    this.noise(0.4, this.filtered('bandpass', 2500, 0.8, g));
    this.tone('sine', 400, 600, 0.3, 0.1, o, 0.25);
  }

  hackBeep(): void {
    const o = this.out(null, 0.12); if (!o) return;
    this.tone('square', 1800 + Math.random() * 800, 1800, 0.04, 0.2, o);
  }

  missionComplete(): void {
    const o = this.out(null, 0.5); if (!o) return;
    [392, 494, 587, 740, 784].forEach((f, i) => this.tone('triangle', f, f, 0.6, 0.25, o, i * 0.14));
  }

  // ------------------------------------------------------------------ ambience & loops
  /** Daytime operation: no rain bed (set before the audio is unlocked). */
  daytime = false;

  private startAmbience(): void {
    const ctx = this.ctx!;
    // rain bed
    const rain = ctx.createBufferSource(); rain.buffer = this.noiseBuf; rain.loop = true;
    const rf = ctx.createBiquadFilter(); rf.type = 'highpass'; rf.frequency.value = 1500;
    const rf2 = ctx.createBiquadFilter(); rf2.type = 'lowpass'; rf2.frequency.value = 9000;
    const rg = ctx.createGain(); rg.gain.value = this.daytime ? 0 : 0.16;
    rain.connect(rf); rf.connect(rf2); rf2.connect(rg); rg.connect(this.amb);
    rain.start();
    // distant surf with slow swell
    const sea = ctx.createBufferSource(); sea.buffer = this.noiseBuf; sea.loop = true; sea.playbackRate.value = 0.5;
    const sf = ctx.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 380;
    const sg = ctx.createGain(); sg.gain.value = 0.25;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lg = ctx.createGain(); lg.gain.value = 0.18;
    lfo.connect(lg); lg.connect(sg.gain);
    sea.connect(sf); sf.connect(sg); sg.connect(this.amb);
    sea.start(); lfo.start();
    // low noir drone
    const dr = ctx.createOscillator(); dr.type = 'sawtooth'; dr.frequency.value = 55;
    const df = ctx.createBiquadFilter(); df.type = 'lowpass'; df.frequency.value = 160;
    const dg = ctx.createGain(); dg.gain.value = 0.035;
    dr.connect(df); df.connect(dg); dg.connect(this.amb); dr.start();
  }

  /** Engine voice: rpm 0..1, throttle 0..1, active toggles audibility. */
  setEngine(active: boolean, rpm: number, throttle: number, boosting: boolean, vol = 1): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.engine) {
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
      const o2 = ctx.createOscillator(); o2.type = 'square';
      const sub = ctx.createOscillator(); sub.type = 'sine';
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3;
      const g = ctx.createGain(); g.gain.value = 0;
      o1.connect(f); o2.connect(f); sub.connect(g); f.connect(g); g.connect(this.sfx);
      const turb = ctx.createBufferSource(); turb.buffer = this.noiseBuf; turb.loop = true;
      const tf = ctx.createBiquadFilter(); tf.type = 'bandpass'; tf.Q.value = 6;
      const tg = ctx.createGain(); tg.gain.value = 0;
      turb.connect(tf); tf.connect(tg); tg.connect(this.sfx);
      o1.start(); o2.start(); sub.start(); turb.start();
      this.engine = { o1, o2, sub, g, f, turb, tg, tf };
      const bf = ctx.createBiquadFilter(); bf.type = 'bandpass'; bf.Q.value = 0.8; bf.frequency.value = 900;
      const bg = ctx.createGain(); bg.gain.value = 0;
      const bs = ctx.createBufferSource(); bs.buffer = this.noiseBuf; bs.loop = true;
      bs.connect(bf); bf.connect(bg); bg.connect(this.sfx); bs.start();
      this.boost = { g: bg, f: bf };
    }
    const e = this.engine, t = this.t;
    const base = 38 + rpm * 120;
    e.o1.frequency.setTargetAtTime(base, t, 0.05);
    e.o2.frequency.setTargetAtTime(base * 0.5 + 3, t, 0.05);
    e.sub.frequency.setTargetAtTime(base * 0.25, t, 0.05);
    e.f.frequency.setTargetAtTime(300 + rpm * 1400 + throttle * 600, t, 0.05);
    e.g.gain.setTargetAtTime(active ? (0.05 + throttle * 0.08 + rpm * 0.04) * vol : 0, t, 0.08);
    e.tf.frequency.setTargetAtTime(1500 + rpm * 4000, t, 0.05);
    e.tg.gain.setTargetAtTime(active ? (0.015 + rpm * 0.04) * vol : 0, t, 0.08);
    const b = this.boost!;
    b.g.gain.setTargetAtTime(active && boosting ? 0.5 * vol : 0, t, boosting ? 0.05 : 0.2);
    b.f.frequency.setTargetAtTime(boosting ? 600 + rpm * 1200 : 400, t, 0.1);
  }

  setSiren(on: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (on && !this.siren) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 700;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.55;
      const lg = ctx.createGain(); lg.gain.value = 260;
      lfo.connect(lg); lg.connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      g.gain.exponentialRampToValueAtTime(0.07, this.t + 0.6);
      o.connect(f); f.connect(g); g.connect(this.amb);
      o.start(); lfo.start();
      this.siren = { o, lfo, g };
    } else if (!on && this.siren) {
      const s = this.siren; this.siren = null;
      s.g.gain.setTargetAtTime(0, this.t, 0.3);
      s.o.stop(this.t + 1.5); s.lfo.stop(this.t + 1.5);
    }
  }

  setSirenDistance(gain: number): void {
    if (this.siren) this.siren.g.gain.setTargetAtTime(0.02 + 0.07 * gain, this.t, 0.3);
  }

  setHackHum(on: boolean, progress = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (on && !this.hack) {
      const o = ctx.createOscillator(); o.type = 'triangle';
      const g = ctx.createGain(); g.gain.value = 0.04;
      o.connect(g); g.connect(this.sfx); o.start();
      this.hack = { o, g };
    }
    if (this.hack) {
      if (on) this.hack.o.frequency.setTargetAtTime(110 + progress * 330, this.t, 0.1);
      else { const h = this.hack; this.hack = null; h.g.gain.setTargetAtTime(0, this.t, 0.1); h.o.stop(this.t + 0.5); }
    }
  }
}
