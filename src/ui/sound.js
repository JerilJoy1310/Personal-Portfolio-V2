// Sound with the Web Audio API. Effects are made in code: an engine that revs with
// speed, tyre squeal, gravel rumble, impacts, the horn, waves, wind, rain and
// crickets. The music is three CC0 tracks by Kounine, written for Bruno Simon's
// portfolio, streamed one after another. Audio starts only after a click or key press.

const KEY = 'island-sound';
const TRACKS = ['assets/music/baguira.mp3', 'assets/music/boy.mp3', 'assets/music/sudo.mp3'];

export class Sound {
  constructor() {
    this.enabled = true;
    try { this.enabled = localStorage.getItem(KEY) !== 'off'; } catch { /* private mode */ }
    this.ctx = null;
    this.paused = false;
    this.last = {};
    this.voices = 0;
    this.nextChirp = 0;
    this.nextBird = 3;
    this.track = Math.floor(Math.random() * TRACKS.length);
    this.music = null;
    document.addEventListener('visibilitychange', () => this.#suspend(document.hidden));
  }

  get ready() {
    return !!this.ctx && this.enabled && !this.paused;
  }

  // Call from a click or key press: browsers only allow audio after a gesture.
  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.ctx) this.#build();
      if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume();
    } catch (err) {
      console.warn('Sound unavailable:', err);
      this.enabled = false;
    }
  }

  toggle() {
    this.enabled = !this.enabled;
    try { localStorage.setItem(KEY, this.enabled ? 'on' : 'off'); } catch { /* ignore */ }
    if (this.enabled) this.unlock();
    this.#level();
    return this.enabled;
  }

  // Silence everything while the classic page is open.
  pause(on) {
    this.paused = on;
    this.#level();
  }

  #level() {
    if (!this.ctx) return;
    const on = this.enabled && !this.paused;
    this.master.gain.setTargetAtTime(on ? 0.85 : 0, this.ctx.currentTime, 0.06);
    this.musicOut.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.15);
    this.#playMusic(on && !document.hidden);
  }

  #suspend(hidden) {
    if (!this.ctx) return;
    if (hidden) this.ctx.suspend();
    else if (this.enabled) this.ctx.resume();
    this.#playMusic(!hidden && this.enabled && !this.paused);
  }

  #playMusic(on) {
    const el = this.music;
    if (!el) return;
    if (on && el.paused) el.play().catch(() => { /* waits for the next gesture */ });
    else if (!on && !el.paused) el.pause();
  }

  // Music: a playlist streamed through its own gain, kept out of the effects
  // compressor so it never pumps when things crash.
  #buildMusic() {
    const ctx = this.ctx;
    this.musicOut = ctx.createGain();
    this.musicOut.gain.value = 0;
    this.musicOut.connect(ctx.destination);
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.musicOut);
    const el = new Audio();
    el.preload = 'auto';
    el.src = TRACKS[this.track];
    el.addEventListener('ended', () => {
      this.track = (this.track + 1) % TRACKS.length;
      el.src = TRACKS[this.track];
      this.#playMusic(this.enabled && !this.paused && !document.hidden);
    });
    try {
      ctx.createMediaElementSource(el).connect(this.musicGain);
    } catch {
      el.volume = 0.4; // plays without Web Audio routing
    }
    this.music = el;
    // fade in gently after the first click
    this.musicGain.gain.setTargetAtTime(0.42, ctx.currentTime + 0.4, 1.6);
  }

  #build() {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    this.master.connect(comp).connect(ctx.destination);
    this.#buildMusic();
    this.#level();

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < len; i++) {
      // a little low-frequency weight makes the noise less hissy
      brown = (brown + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = (Math.random() * 2 - 1) * 0.7 + brown * 3;
    }

    // Engine: two detuned saws and a sub-octave square through a resonant low-pass.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 1.4;
    this.engineFilter.frequency.value = 300;
    this.engA = this.#osc('sawtooth', 50);
    this.engB = this.#osc('sawtooth', 50, 14);
    this.engSub = this.#osc('square', 25);
    const sub = ctx.createGain();
    sub.gain.value = 0.4;
    this.engA.connect(this.engineFilter);
    this.engB.connect(this.engineFilter);
    this.engSub.connect(sub).connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);

    // Tyre squeal: a wobbling tone plus band-passed noise.
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    this.squealTone = this.#osc('triangle', 980);
    const vib = this.#osc('sine', 23);
    const vibAmt = ctx.createGain();
    vibAmt.gain.value = 35;
    vib.connect(vibAmt).connect(this.squealTone.frequency);
    const toneGain = ctx.createGain();
    toneGain.gain.value = 0.35;
    this.squealTone.connect(toneGain).connect(this.squealGain);
    this.#noiseLoop('bandpass', 2200, 3).connect(this.squealGain);
    this.squealGain.connect(this.master);

    // Gravel rumble under the tyres.
    this.rollGain = ctx.createGain();
    this.rollGain.gain.value = 0;
    this.#noiseLoop('lowpass', 380, 0.7).connect(this.rollGain).connect(this.master);

    // Waves on the beach: slow swells of filtered noise.
    this.waveGain = ctx.createGain();
    this.waveGain.gain.value = 0.02;
    const swell = this.#osc('sine', 0.09);
    const swellAmt = ctx.createGain();
    swellAmt.gain.value = 0.016;
    swell.connect(swellAmt).connect(this.waveGain.gain);
    this.#noiseLoop('lowpass', 520, 0.5).connect(this.waveGain).connect(this.master);

    // Wind through the trees, in slow gusts.
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.012;
    const gust = this.#osc('sine', 0.07);
    const gustAmt = ctx.createGain();
    gustAmt.gain.value = 0.009;
    gust.connect(gustAmt).connect(this.windGain.gain);
    this.#noiseLoop('bandpass', 520, 0.6).connect(this.windGain).connect(this.master);

    // Rain: a hiss on top of a softer patter.
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    this.#noiseLoop('highpass', 1800, 0.5).connect(this.rainGain);
    const patter = ctx.createGain();
    patter.gain.value = 0.7;
    this.#noiseLoop('bandpass', 700, 0.8).connect(patter).connect(this.rainGain);
    this.rainGain.connect(this.master);

    // Water churning round the wheels when the rover wades in.
    this.churnGain = ctx.createGain();
    this.churnGain.gain.value = 0;
    this.#noiseLoop('bandpass', 480, 1.2).connect(this.churnGain).connect(this.master);
  }

  #osc(type, freq, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    o.start();
    return o;
  }

  #noiseLoop(type, freq, q) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopStart = Math.random();
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f);
    src.start(0, Math.random() * 1.5);
    return f;
  }

  // Per-frame: engine pitch, squeal and rumble follow the rover; rain, wind and
  // birds follow the weather and the time of day.
  update(dt, rover, ctl, { night = 0, rain = 0 } = {}) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const speed = Math.abs(rover.speed);
    const throttle = Math.abs(ctl.throttle || 0);
    const freeSpin = rover.air ? 1.35 : 1;
    const f = (38 + speed * 4.6 + throttle * 9 + (rover.boosting ? 16 : 0)) * freeSpin;
    this.engA.frequency.setTargetAtTime(f, now, 0.06);
    this.engB.frequency.setTargetAtTime(f, now, 0.06);
    this.engSub.frequency.setTargetAtTime(f / 2, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(170 + speed * 32 + throttle * 200, now, 0.08);
    // kept low: a soft hum under the music, not a roar
    this.engineGain.gain.setTargetAtTime(0.014 + throttle * 0.012 + Math.min(0.01, speed * 0.0007), now, 0.1);
    const skid = rover.air ? 0 : Math.max(0, Math.min(1, (rover.slip - 2.4) / 4));
    this.squealGain.gain.setTargetAtTime(skid * 0.025, now, 0.05);
    this.squealTone.frequency.setTargetAtTime(900 + speed * 12, now, 0.1);
    const wading = rover.depth > 0.03;
    this.rollGain.gain.setTargetAtTime(rover.air || wading ? 0 : Math.min(0.045, speed * 0.003), now, 0.08);
    const churn = wading ? Math.min(1, speed / 7) * Math.min(1, rover.depth * 3) : 0;
    this.churnGain.gain.setTargetAtTime(churn * 0.14, now, 0.08);
    this.rainGain.gain.setTargetAtTime(rain * 0.12, now, 0.4);
    this.windGain.gain.setTargetAtTime(0.012 + rain * 0.03, now, 0.6);

    // birdsong by day
    this.nextBird -= dt;
    if (night < 0.35 && rain < 0.3 && this.nextBird <= 0) {
      this.nextBird = 2.5 + Math.random() * 6;
      const base = 2600 + Math.random() * 1600, notes = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < notes; i++) {
        const f = base * (1 + (Math.random() - 0.5) * 0.25);
        this.#blip(f, 0.07, 0.012 + Math.random() * 0.01, now + i * (0.09 + Math.random() * 0.06), 'sine', f * 1.35);
      }
    }

    // crickets after dark
    this.nextChirp -= dt;
    if (night > 0.6 && this.nextChirp <= 0) {
      this.nextChirp = 0.5 + Math.random() * 1.6;
      const base = 4200 + Math.random() * 600, count = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) this.#blip(base, 0.035, 0.006 * night, now + i * 0.07, 'sine');
    }
  }

  #limit(name, gap) {
    const now = this.ctx.currentTime;
    if ((this.last[name] ?? -Infinity) + gap > now || this.voices > 14) return false;
    this.last[name] = now;
    return true;
  }

  #env(gain, peak, at, decay) {
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  }

  #track(node, end) {
    this.voices++;
    node.onended = () => { this.voices--; };
    node.stop(end);
  }

  #blip(freq, decay, peak, at = this.ctx.currentTime, type = 'sine', endFreq = 0) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, at + decay);
    this.#env(g, peak, at, decay);
    o.connect(g).connect(this.master);
    o.start(at);
    this.#track(o, at + decay + 0.02);
  }

  #burst(type, freq, q, decay, peak, at = this.ctx.currentTime) {
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    src.buffer = this.noise;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    this.#env(g, peak, at, decay);
    src.connect(f).connect(g).connect(this.master);
    src.start(at, Math.random() * 1.5);
    this.#track(src, at + decay + 0.02);
  }

  // One-shots ----------------------------------------------------------------

  hit(kind, strength = 1) {
    if (!this.ready) return;
    const k = Math.min(1, strength / 10);
    if (kind === 'pin' || kind === 'clatter') {
      if (!this.#limit('pin', 0.045)) return;
      const f = 900 + Math.random() * 500;
      this.#blip(f, 0.09, 0.05 + k * 0.12, undefined, 'triangle');
      this.#blip(f * 1.52, 0.06, 0.03 + k * 0.06, undefined, 'sine');
      this.#burst('bandpass', 2600, 1.5, 0.05, 0.05 + k * 0.1);
    } else if (kind === 'cone') {
      if (!this.#limit('cone', 0.06)) return;
      this.#blip(420 + Math.random() * 120, 0.07, 0.05 + k * 0.1, undefined, 'square', 300);
      this.#burst('bandpass', 1400, 2, 0.06, 0.04 + k * 0.08);
    } else if (kind === 'ball') {
      if (!this.#limit('ball', 0.12)) return;
      this.#blip(170, 0.22, 0.12 + k * 0.2, undefined, 'sine', 90);
      this.#burst('lowpass', 500, 1, 0.12, 0.08 + k * 0.1);
    } else if (kind === 'block') {
      if (!this.#limit('block', 0.05)) return;
      this.#blip(620 + Math.random() * 260, 0.06, 0.04 + k * 0.08, undefined, 'triangle');
      this.#burst('bandpass', 1800, 2, 0.04, 0.03 + k * 0.06);
    } else if (kind === 'reset') {
      if (!this.#limit('reset', 0.3)) return;
      this.#blip(320, 0.18, 0.05, undefined, 'sine', 900);
    } else {
      if (!this.#limit('thud', 0.08)) return;
      this.#blip(120, 0.2, 0.08 + k * 0.25, undefined, 'sine', 45);
      this.#burst('lowpass', 420, 1, 0.1, 0.05 + k * 0.12);
    }
  }

  splash(strength = 5) {
    if (!this.ready || !this.#limit('splash', 0.15)) return;
    const k = Math.min(1, strength / 10);
    this.#burst('lowpass', 900, 0.7, 0.45, 0.12 + k * 0.25);
    this.#burst('bandpass', 2200, 0.9, 0.3, 0.05 + k * 0.12);
    this.#blip(220, 0.25, 0.05 + k * 0.1, undefined, 'sine', 70);
  }

  // a fish breaking the surface
  plop() {
    if (!this.ready || !this.#limit('plop', 0.4)) return;
    this.#blip(520, 0.09, 0.05, undefined, 'sine', 170);
    this.#burst('bandpass', 1300, 1.2, 0.08, 0.04);
  }

  thunder(power = 1, delay = 1) {
    if (!this.ready) return;
    const at = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    src.buffer = this.noise;
    src.loop = true;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(380, at);
    f.frequency.exponentialRampToValueAtTime(90, at + 3.5);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.35 * power, at + 0.09);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 4);
    src.connect(f).connect(g).connect(this.master);
    src.start(at, Math.random());
    this.#track(src, at + 4.1);
    if (delay < 1) this.#burst('bandpass', 1500, 0.7, 0.18, 0.12 * power, at);
  }

  land(impact) {
    if (!this.ready || !this.#limit('land', 0.2)) return;
    const k = Math.min(1, impact / 9);
    this.#blip(95, 0.32, 0.18 + k * 0.3, undefined, 'sine', 38);
    this.#burst('lowpass', 650, 1, 0.25, 0.12 + k * 0.2);
    this.#blip(70, 0.12, 0.05 + k * 0.05, this.ctx.currentTime + 0.04, 'sawtooth', 55);
  }

  horn() {
    if (!this.ready || !this.#limit('horn', 0.25)) return;
    const now = this.ctx.currentTime;
    for (const [f, d] of [[415, 0.34], [523, 0.34]]) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'square';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.045, now + 0.02);
      g.gain.setValueAtTime(0.045, now + d - 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + d);
      o.connect(g).connect(this.master);
      o.start(now);
      this.#track(o, now + d + 0.02);
    }
  }

  rocket() {
    if (!this.ready || !this.#limit('rocket', 3)) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    src.buffer = this.noise;
    src.loop = true;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(200, now);
    f.frequency.exponentialRampToValueAtTime(1400, now + 1.6);
    f.frequency.exponentialRampToValueAtTime(300, now + 5);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.22, now + 1.5);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 5.5);
    src.connect(f).connect(g).connect(this.master);
    src.start(now);
    this.#track(src, now + 5.6);
  }

  // A little rising chime for a good bowling throw.
  chime(notes = 3) {
    if (!this.ready || !this.#limit('chime', 0.5)) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].slice(0, notes + 1).forEach((f, i) => this.#blip(f, 0.45, 0.07, now + i * 0.09, 'triangle'));
  }
}
