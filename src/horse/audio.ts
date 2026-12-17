/**
 * Synthesised horse vocalisations (WebAudio, no assets).
 */

export class HorseAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private enabled = true;

  get isReady(): boolean {
    return this.context !== null;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.master) this.master.gain.value = enabled ? 0.9 : 0;
  }

  /** Must be called from a user gesture before any sound can play. */
  async unlock(): Promise<void> {
    if (!this.context) {
      const AudioContextClass =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;
      this.context = new AudioContextClass();
      this.master = this.context.createGain();
      this.master.gain.value = this.enabled ? 0.9 : 0;
      this.master.connect(this.context.destination);
      this.noise = this.createNoise(this.context);
    }
    if (this.context.state === 'suspended') {
      try {
        await this.context.resume();
      } catch (error) {
        // Autoplay policy: the context stays suspended until the next user gesture.
        console.warn('HorseAudio: resume blocked by the browser until the next gesture.', error);
      }
    }
  }

  /** Releases the AudioContext (HMR / teardown). */
  dispose(): void {
    void this.context?.close();
    this.context = null;
    this.master = null;
    this.noise = null;
  }

  private createNoise(context: AudioContext): AudioBuffer {
    const length = context.sampleRate * 1.2;
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /** Whinny: rising, wavering call with a breathy noise layer. */
  neigh(): void {
    const context = this.context;
    const master = this.master;
    if (!context || !master || !this.enabled) return;
    const now = context.currentTime;

    const duration = 1.15;
    const oscillatorA = context.createOscillator();
    const oscillatorB = context.createOscillator();
    const oscillatorC = context.createOscillator();
    oscillatorA.type = 'sawtooth';
    oscillatorB.type = 'sawtooth';
    oscillatorC.type = 'triangle';
    oscillatorA.frequency.value = 300;
    oscillatorB.frequency.value = 455;
    oscillatorC.frequency.value = 150;

    const vibrato = context.createOscillator();
    const vibratoGain = context.createGain();
    vibrato.frequency.value = 6.2;
    vibratoGain.gain.value = 22;
    vibrato.connect(vibratoGain);
    for (const oscillator of [oscillatorA, oscillatorB, oscillatorC]) {
      vibratoGain.connect(oscillator.frequency);
    }

    const pitchEnvelope = (oscillator: OscillatorNode, base: number, peak: number) => {
      oscillator.frequency.setValueAtTime(base * 0.72, now);
      oscillator.frequency.exponentialRampToValueAtTime(peak, now + 0.16);
      oscillator.frequency.exponentialRampToValueAtTime(base * 0.86, now + duration);
    };
    pitchEnvelope(oscillatorA, 300, 520);
    pitchEnvelope(oscillatorB, 455, 760);
    pitchEnvelope(oscillatorC, 150, 250);

    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(750, now);
    filter.frequency.exponentialRampToValueAtTime(1500, now + 0.18);
    filter.frequency.exponentialRampToValueAtTime(620, now + duration);

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.5, now + 0.06);
    gain.gain.setValueAtTime(0.42, now + 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    oscillatorA.connect(filter);
    oscillatorB.connect(filter);
    oscillatorC.connect(filter);
    filter.connect(gain);
    gain.connect(master);

    // Breathy layer.
    if (this.noise) {
      const source = context.createBufferSource();
      source.buffer = this.noise;
      const noiseFilter = context.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.value = 1900;
      noiseFilter.Q.value = 0.8;
      const noiseGain = context.createGain();
      noiseGain.gain.setValueAtTime(0.0001, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.09, now + 0.1);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.9);
      source.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(master);
      source.start(now);
      source.stop(now + duration);
    }

    for (const oscillator of [oscillatorA, oscillatorB, oscillatorC, vibrato]) {
      oscillator.start(now);
      oscillator.stop(now + duration + 0.05);
    }
  }

  /** Short snort used for idle fidgeting. */
  snort(): void {
    const context = this.context;
    const master = this.master;
    if (!context || !master || !this.enabled || !this.noise) return;
    const now = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(now);
    source.stop(now + 0.35);
  }
}
