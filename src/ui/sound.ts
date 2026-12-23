import type { Grade } from '../game/scoring';

const MUTE_KEY = 'blink-face:muted';

/** Every sound is synthesised, so there are no audio files to load. */
export class Sound {
  muted = read();
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private whistle: { osc: OscillatorNode; gain: GainNode } | null = null;

  /** Browsers only allow audio that starts from a click. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.muted ? 0 : 1;
      this.out.connect(this.ctx.destination);
    }
    void this.ctx.resume();
  }

  toggle() {
    this.muted = !this.muted;
    if (this.out) this.out.gain.value = this.muted ? 0 : 1;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '');
    } catch {
      // Private windows may refuse storage; the choice just will not be remembered.
    }
  }

  /** Slide whistle that follows a falling piece. `progress` null silences it. */
  slide(progress: number | null, rising: boolean) {
    const { ctx, out } = this;
    if (!ctx || !out) return;
    if (progress === null) {
      if (!this.whistle) return;
      const { osc, gain } = this.whistle;
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      osc.stop(ctx.currentTime + 0.15);
      this.whistle = null;
      return;
    }
    if (!this.whistle) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const vibrato = ctx.createOscillator();
      const depth = ctx.createGain();
      vibrato.frequency.value = 7;
      depth.gain.value = 9;
      vibrato.connect(depth).connect(osc.frequency);
      vibrato.start();
      osc.onended = () => vibrato.stop();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.05, ctx.currentTime, 0.08);
      osc.connect(gain).connect(out);
      osc.start();
      this.whistle = { osc, gain };
    }
    const height = rising ? progress : 1 - progress;
    this.whistle.osc.frequency.setTargetAtTime(280 + 720 * height, ctx.currentTime, 0.03);
  }

  grade(grade: Grade) {
    switch (grade) {
      case 'perfect':
        [784, 988, 1319].forEach((f, i) => this.note(f, i * 0.07, 0.22, 'triangle', 0.22));
        break;
      case 'great':
        [659, 880].forEach((f, i) => this.note(f, i * 0.08, 0.2, 'triangle', 0.2));
        break;
      case 'fine':
        this.note(523, 0, 0.18, 'triangle', 0.2);
        break;
      case 'bad':
        this.note(300, 0, 0.3, 'sine', 0.25, 190);
        break;
      default:
        [233, 220, 208, 175].forEach((f, i) =>
          this.note(f, i * 0.17, i === 3 ? 0.55 : 0.16, 'sawtooth', 0.07, f * 0.96),
        );
    }
  }

  armed() {
    this.note(1200, 0, 0.05, 'square', 0.03);
  }

  start() {
    [523, 659, 784].forEach((f, i) => this.note(f, i * 0.09, 0.16, 'triangle', 0.18));
  }

  shutter() {
    const { ctx, out } = this;
    if (!ctx || !out) return;
    for (const [at, level] of [
      [0, 0.3],
      [0.09, 0.2],
    ]) {
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.04, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
      }
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = level;
      source.buffer = buffer;
      source.connect(gain).connect(out);
      source.start(ctx.currentTime + at);
    }
  }

  private note(
    from: number,
    delay: number,
    length: number,
    type: OscillatorType,
    level: number,
    to = from,
  ) {
    const { ctx, out } = this;
    if (!ctx || !out) return;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
}

function read(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}
