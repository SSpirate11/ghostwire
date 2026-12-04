/**
 * Synthesized telegraph sounds with the Web Audio API: no audio files.
 * The AudioContext is created lazily on the first sound, which always follows a user
 * gesture, so browsers' autoplay policies are respected and SSR never touches it.
 */
export class TelegraphAudio {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;
  private suppressed = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  /** Temporarily silence output (e.g. while the mic switch listens, to avoid feedback). */
  setSuppressed(suppressed: boolean): void {
    this.suppressed = suppressed;
  }

  get silent(): boolean {
    return this.muted || this.suppressed;
  }

  /** Mechanical relay click: a short filtered noise burst. Press and release differ in pitch. */
  click(down: boolean): void {
    const ctx = this.context();
    if (!ctx || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = down ? 2400 : 1500;
    band.Q.value = 6;
    const body = ctx.createBiquadFilter();
    body.type = "peaking";
    body.frequency.value = down ? 180 : 140;
    body.gain.value = 10;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(down ? 0.9 : 0.5, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + (down ? 0.045 : 0.03));
    src.connect(band).connect(body).connect(gain).connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.06);
  }

  /** Two-partial brass-bell chime for a confirmed dispatch. */
  chime(): void {
    const ctx = this.context();
    if (!ctx) return;
    const t = ctx.currentTime;
    [
      [880, 0],
      [1318.5, 0.09],
    ].forEach(([freq, delay]) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq!;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t + delay!);
      gain.gain.exponentialRampToValueAtTime(0.25, t + delay! + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + delay! + 0.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + delay!);
      osc.stop(t + delay! + 1);
    });
  }

  /** Low buzz for an aborted intent. */
  abort(): void {
    const ctx = this.context();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.3);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 600;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    osc.connect(lp).connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.4);
  }

  dispose(): void {
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  private context(): AudioContext | null {
    if (this.silent || typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      const len = Math.floor(this.ctx.sampleRate * 0.06);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len / 6));
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }
}
