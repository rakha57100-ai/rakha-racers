// Music and sound effects generated live with Tone.js (MIT). No audio files, no licensing issues.
const T = () => window.Tone;
export const Sound = {
  ready: false, music: 0.6, sfx: 0.8,
  async init() {
    if (this.ready || !T()) return;
    try {
      await T().start();
      const Tn = T();
      this.musicBus = new Tn.Volume(-10).toDestination();
      this.sfxBus = new Tn.Volume(-6).toDestination();
      const rev = new Tn.Reverb({ decay: 2.2, wet: 0.25 }).connect(this.musicBus);
      const delay = new Tn.FeedbackDelay('8n.', 0.3).connect(rev); delay.wet.value = 0.25;
      // drums
      this.kick = new Tn.MembraneSynth({ pitchDecay: 0.04, octaves: 6, envelope: { attack: 0.001, decay: 0.28, sustain: 0 } }).connect(this.musicBus);
      this.snare = new Tn.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.16, sustain: 0 } }).connect(new Tn.Filter(1800, 'highpass').connect(this.musicBus));
      this.hat = new Tn.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.04, sustain: 0 } }).connect(new Tn.Filter(7000, 'highpass').connect(this.musicBus));
      this.snare.volume.value = -8; this.hat.volume.value = -16; this.kick.volume.value = -4;
      // bass, pad, lead
      this.bass = new Tn.MonoSynth({ oscillator: { type: 'sawtooth' }, filter: { Q: 3, type: 'lowpass', rolloff: -24 }, envelope: { attack: 0.005, decay: 0.2, sustain: 0.4, release: 0.1 }, filterEnvelope: { attack: 0.01, decay: 0.2, sustain: 0.2, baseFrequency: 150, octaves: 2.5 } }).connect(this.musicBus);
      this.bass.volume.value = -8;
      this.pad = new Tn.PolySynth(Tn.Synth, { oscillator: { type: 'fatsawtooth', count: 3, spread: 25 }, envelope: { attack: 0.4, decay: 0.3, sustain: 0.7, release: 1.2 } }).connect(rev);
      this.pad.volume.value = -22;
      this.lead = new Tn.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.005, decay: 0.15, sustain: 0.2, release: 0.1 } }).connect(delay);
      this.lead.volume.value = -20;
      const chords = [['A2', 'E3', 'A3', 'C4'], ['F2', 'C3', 'F3', 'A3'], ['C3', 'G3', 'C4', 'E4'], ['G2', 'D3', 'G3', 'B3']];
      const roots = ['A1', 'F1', 'C2', 'G1'];
      const arp = [['A4', 'C5', 'E5', 'C5'], ['A4', 'C5', 'F5', 'C5'], ['G4', 'C5', 'E5', 'C5'], ['G4', 'B4', 'D5', 'B4']];
      let step = 0;
      Tn.Transport.bpm.value = 118;
      this.loop = new Tn.Loop(time => {
        const bar = Math.floor(step / 16) % 4, s = step % 16;
        if (s === 0) this.pad.triggerAttackRelease(chords[bar], '1m', time);
        if (s % 4 === 0) this.kick.triggerAttackRelease('C1', '8n', time);
        if (s % 8 === 4) this.snare.triggerAttackRelease('16n', time);
        if (s % 2 === 0 && this.intense) this.hat.triggerAttackRelease('32n', time + 0);
        if (s % 4 === 2 || s % 8 === 7 || s % 8 === 0) this.bass.triggerAttackRelease(roots[bar], '16n', time);
        if (this.intense && s % 2 === 0) this.lead.triggerAttackRelease(arp[bar][(s / 2) % 4], '16n', time);
        step++;
      }, '16n').start(0);
      // engine
      this.eng = new Tn.Oscillator({ type: 'sawtooth', frequency: 60 }).connect(new Tn.Filter(500, 'lowpass').connect(this.sfxBus));
      this.eng2 = new Tn.Oscillator({ type: 'square', frequency: 30 }).connect(this.sfxBus);
      this.eng.volume.value = -30; this.eng2.volume.value = -36;
      this.skid = new Tn.Noise('pink').connect(new Tn.Filter(1400, 'bandpass').connect(this.sfxBus));
      this.skid.volume.value = -80;
      this.wind = new Tn.Noise('brown').connect(this.sfxBus); this.wind.volume.value = -80;
      this.beep = new Tn.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.001, decay: 0.15, sustain: 0.1, release: 0.05 } }).connect(this.sfxBus);
      this.thud = new Tn.MembraneSynth({ pitchDecay: 0.05, octaves: 4 }).connect(this.sfxBus);
      this.click = new Tn.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.02 } }).connect(this.sfxBus);
      this.ready = true; this.apply();
    } catch (e) { console.warn('audio init failed', e); }
  },
  apply() {
    if (!this.ready) return;
    const db = v => v <= 0.001 ? -100 : -6 + 30 * Math.log10(Math.max(v, 0.001)) * 0.7 - 6 * (1 - v);
    this.musicBus.volume.value = this.music <= 0.001 ? -100 : -26 + 24 * this.music;
    this.sfxBus.volume.value = this.sfx <= 0.001 ? -100 : -22 + 20 * this.sfx;
  },
  startMusic(intense) { if (!this.ready) return; this.intense = !!intense; if (T().Transport.state !== 'started') T().Transport.start('+0.05'); },
  setIntense(v) { this.intense = !!v; },
  stopMusic() { if (this.ready) T().Transport.stop(); },
  engineOn() { if (!this.ready || this.engRunning) return; this.eng.start(); this.eng2.start(); this.skid.start(); this.wind.start(); this.engRunning = true; },
  engineOff() { if (!this.ready || !this.engRunning) return; this.eng.volume.rampTo(-80, .1); this.eng2.volume.rampTo(-80, .1); this.skid.volume.rampTo(-80, .1); this.wind.volume.rampTo(-80, .1); setTimeout(() => { try { this.eng.stop(); this.eng2.stop(); this.skid.stop(); this.wind.stop(); } catch (e) { } this.engRunning = false; }, 300); },
  engine(speed01, throttle, skid01) {
    if (!this.ready || !this.engRunning) return;
    const f = 48 + speed01 * 150 + throttle * 18;
    this.eng.frequency.rampTo(f, 0.08); this.eng2.frequency.rampTo(f / 2, 0.08);
    this.eng.volume.rampTo(-27 + throttle * 5, 0.1); this.eng2.volume.rampTo(-34 + throttle * 4, 0.1);
    this.skid.volume.rampTo(skid01 > 0.15 ? -26 + skid01 * 10 : -80, 0.08);
    this.wind.volume.rampTo(-48 + speed01 * 22, 0.2);
  },
  countdown(final) { if (!this.ready) return; this.beep.triggerAttackRelease(final ? 'A5' : 'A4', final ? '4n' : '8n'); },
  bump(v) { if (!this.ready) return; this.thud.triggerAttackRelease('C2', '16n', undefined, Math.min(1, v / 20)); },
  lap() { if (!this.ready) return; const n = T().now(); this.beep.triggerAttackRelease('E5', '16n', n); this.beep.triggerAttackRelease('A5', '8n', n + 0.12); },
  tap() { if (!this.ready) return; this.click.triggerAttackRelease('A5', '32n'); },
  fanfare() { if (!this.ready) return; const n = T().now(); ['C5', 'E5', 'G5', 'C6'].forEach((x, i) => this.beep.triggerAttackRelease(x, '8n', n + i * 0.11)); }
};
