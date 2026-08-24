export class FeedbackSound {
  constructor() {
    this.context = null;
  }

  enable() {
    if (!this.context) {
      const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!AudioContext) return;
      this.context = new AudioContext();
    }
    if (this.context.state === "suspended") this.context.resume();
  }

  play(profile, enabled) {
    if (!enabled || !this.context || this.context.state !== "running") return;
    const now = this.context.currentTime;
    const master = this.context.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.11, now + 0.012);
    master.gain.exponentialRampToValueAtTime(0.0001, now + profile.duration);
    master.connect(this.context.destination);

    for (const [frequency, offset] of [[profile.frequency, 0], [profile.accentFrequency, 0.045]]) {
      const oscillator = this.context.createOscillator();
      oscillator.type = "triangle";
      oscillator.frequency.setValueAtTime(frequency, now + offset);
      oscillator.connect(master);
      oscillator.start(now + offset);
      oscillator.stop(now + profile.duration);
    }
  }
}
