// The 48K beeper plays one square wave. The ROM arguments are the delay (HL)
// and the number of complete periods minus one (DE).
(() => {
  class Beeper {
    constructor() {
      this.enabled = true;
      this.context = null;
      this.scheduled = new Map();
      this.endTime = 0;
    }

    unlock() {
      if (!this.enabled) return;
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Audio) return;
      this.context ??= new Audio();
      if (this.context.state !== 'running') this.context.resume().catch(() => {});
    }

    setEnabled(enabled) {
      this.enabled = enabled;
      if (enabled) this.unlock();
      else {
        this.stop();
        this.context?.suspend().catch(() => {});
      }
    }

    stop() {
      for (const [oscillator, gain] of this.scheduled) {
        oscillator.onended = null;
        oscillator.stop();
        oscillator.disconnect();
        gain.disconnect();
      }
      this.scheduled.clear();
      this.endTime = 0;
    }

    get playing() {
      return this.enabled && this.context?.state === 'running' && this.context.currentTime < this.endTime;
    }

    tone(delay, count, repeats = 1) {
      const halfPeriod = 4 * delay + 118; // T-states between speaker edges
      const frequency = 3500000 / (2 * halfPeriod);
      const duration = (count + 1) / frequency;
      const spacing = duration + 0.001;
      if (this.enabled && this.context && this.context.state !== 'closed') {
        const start = Math.max(this.context.currentTime, this.endTime);
        for (let i = 0; i < repeats; i++) {
          this.schedulePulseTrain(frequency, start + i * spacing, duration);
        }
        this.endTime = start + repeats * spacing;
      }
      return repeats * spacing * 1000;
    }

    schedulePulseTrain(frequency, start, duration) {
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.type = 'square';
      oscillator.frequency.value = frequency;
      gain.gain.value = 0.045;
      oscillator.connect(gain).connect(this.context.destination);
      this.scheduled.set(oscillator, gain);
      oscillator.onended = () => {
        this.scheduled.delete(oscillator);
        oscillator.disconnect();
        gain.disconnect();
      };
      oscillator.start(start);
      oscillator.stop(start + duration);
    }
  }
  Labyrinth.Beeper = Beeper;
})();
