// Wobblewheel Grand Prix — procedural WebAudio sound.
//
// Every sound is synthesised: a two-oscillator engine hum whose pitch tracks
// the player's speed, filtered noise for skids and boosts, and little
// oscillator jingles for pickups, countdown beeps and the finish fanfare.
// No audio files, no network. The context is created on the first user
// gesture (browser autoplay rules) and M / the speaker button mutes it.
'use strict';

(function (global) {
  let ctx = null, master = null, muted = false;
  let engineOsc = null, engineOsc2 = null, engineGain = null, engineFilter = null;
  let skidSource = null, skidGain = null;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);

    // Engine: saw + square an octave apart through a lowpass.
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass'; engineFilter.frequency.value = 700; engineFilter.Q.value = 2;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 70;
    engineOsc2 = ctx.createOscillator(); engineOsc2.type = 'square'; engineOsc2.frequency.value = 35;
    const g2 = ctx.createGain(); g2.gain.value = 0.5;
    engineOsc.connect(engineFilter);
    engineOsc2.connect(g2); g2.connect(engineFilter);
    engineFilter.connect(engineGain); engineGain.connect(master);
    engineOsc.start(); engineOsc2.start();

    // Skid: looped white noise through a bandpass, gain driven by drift.
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    skidSource = ctx.createBufferSource(); skidSource.buffer = buf; skidSource.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 1.2;
    skidGain = ctx.createGain(); skidGain.gain.value = 0;
    skidSource.connect(bp); bp.connect(skidGain); skidGain.connect(master);
    skidSource.start();
    return true;
  }

  function tone(freq, dur, type, vol, when, slideTo) {
    if (!ctx) return;
    const t0 = ctx.currentTime + (when || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol || 0.2, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  function noiseBurst(dur, freqFrom, freqTo, vol, type) {
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = type || 'bandpass'; f.Q.value = 1;
    f.frequency.setValueAtTime(freqFrom, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freqTo), t0 + dur);
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0);
  }

  const api = {
    unlock() { ensure(); },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.03);
      return muted;
    },
    // speed01: 0..1 of top speed; throttle: 0..1; running: engine audible.
    engine(speed01, throttle, running) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const rpm = 65 + speed01 * 210 + throttle * 35;
      engineOsc.frequency.setTargetAtTime(rpm, t, 0.06);
      engineOsc2.frequency.setTargetAtTime(rpm / 2, t, 0.06);
      engineFilter.frequency.setTargetAtTime(500 + speed01 * 1600, t, 0.08);
      engineGain.gain.setTargetAtTime(running ? 0.05 + throttle * 0.035 : 0, t, 0.09);
    },
    skid(amount) {
      if (!ctx) return;
      skidGain.gain.setTargetAtTime(Math.min(0.16, amount * 0.16), ctx.currentTime, 0.05);
    },
    click() { tone(660, 0.07, 'triangle', 0.12); },
    countBeep(final) {
      if (final) { tone(880, 0.5, 'square', 0.16); tone(1320, 0.5, 'triangle', 0.12); }
      else tone(440, 0.18, 'square', 0.14);
    },
    rouletteTick() { tone(1200, 0.04, 'square', 0.05); },
    pickup() { tone(784, 0.1, 'triangle', 0.16); tone(1047, 0.12, 'triangle', 0.16, 0.07); tone(1568, 0.16, 'triangle', 0.14, 0.14); },
    boost() { noiseBurst(0.55, 500, 3200, 0.22, 'bandpass'); tone(220, 0.5, 'sawtooth', 0.06, 0, 660); },
    launch() { noiseBurst(0.35, 1800, 500, 0.16, 'bandpass'); tone(520, 0.3, 'triangle', 0.1, 0, 180); },
    hit() { tone(160, 0.25, 'square', 0.2, 0, 60); noiseBurst(0.2, 900, 200, 0.18, 'lowpass'); },
    spin() { tone(900, 0.55, 'triangle', 0.14, 0, 220); },
    shieldUp() { tone(523, 0.2, 'sine', 0.14); tone(784, 0.3, 'sine', 0.12, 0.09); },
    shieldPop() { tone(1175, 0.18, 'sine', 0.16, 0, 587); },
    drop() { tone(392, 0.12, 'triangle', 0.1, 0, 262); },
    lap() { tone(659, 0.12, 'triangle', 0.15); tone(988, 0.2, 'triangle', 0.15, 0.1); },
    fanfare(win) {
      const notes = win ? [523, 659, 784, 1047, 784, 1047] : [392, 440, 523, 659];
      notes.forEach((f, i) => {
        tone(f, 0.34, 'triangle', 0.18, i * 0.16);
        tone(f / 2, 0.34, 'sine', 0.1, i * 0.16);
      });
    },
  };

  global.WW = global.WW || {};
  global.WW.audio = api;
})(typeof window !== 'undefined' ? window : globalThis);
