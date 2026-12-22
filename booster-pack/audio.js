/**
 * BoosterPack Studio — Synthesized Web Audio API TCG Booster SFX Engine
 * Foil crinkle, sharp zip-tear across top crimp, cardstock slide/flick,
 * mystery sparkles & huge Secret Holo Chase Card reveal fanfare.
 */
(function (global) {
  'use strict';

  function createNoiseBuffer(ctx, durationSec) {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * durationSec));
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  function createReverbImpulse(ctx, seconds = 1.9, decay = 2.6) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  function playFoilCrinkle(ctx, dest, noiseBuf, time, dur, gainPeak, centerHz = 4200) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(centerHz, time);
    bp.Q.setValueAtTime(2.6, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gainPeak, time + Math.min(0.012, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(bp); bp.connect(g); g.connect(dest);
    src.start(time, Math.random() * 0.8, dur + 0.04);
  }

  function playCardFlick(ctx, dest, noiseBuf, time, gainPeak = 0.28) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, time);
    bp.frequency.exponentialRampToValueAtTime(520, time + 0.16);
    bp.Q.setValueAtTime(1.4, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gainPeak, time + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);
    src.connect(bp); bp.connect(g); g.connect(dest);
    src.start(time, Math.random() * 0.4, 0.22);

    // Subtle crisp paper snap
    const snap = ctx.createOscillator();
    snap.type = 'triangle';
    snap.frequency.setValueAtTime(340, time);
    snap.frequency.exponentialRampToValueAtTime(95, time + 0.06);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(gainPeak * 0.25, time);
    sg.gain.exponentialRampToValueAtTime(0.0001, time + 0.065);
    snap.connect(sg); sg.connect(dest);
    snap.start(time); snap.stop(time + 0.08);
  }

  function playChime(ctx, dest, rev, time, freq, dur, gainPeak) {
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sine';
    o2.type = 'triangle';
    o1.frequency.setValueAtTime(freq, time);
    o2.frequency.setValueAtTime(freq * 2.0, time);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, time);
    g1.gain.linearRampToValueAtTime(gainPeak, time + 0.012);
    g1.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    const g2 = ctx.createGain();
    g2.gain.value = 0.22;

    o1.connect(g1);
    o2.connect(g2); g2.connect(g1);
    g1.connect(dest);
    if (rev) g1.connect(rev);
    o1.start(time); o2.start(time);
    o1.stop(time + dur + 0.05); o2.stop(time + dur + 0.05);
  }

  function scheduleBoosterSfx(ctx, destination, timing, settings, cards) {
    const masterVal = Math.max(0, Math.min(1.8, (settings.sfxVolume ?? 85) / 100));
    const master = ctx.createGain();
    master.gain.value = masterVal * 0.72;
    master.connect(destination);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.connect(master);

    const reverb = ctx.createConvolver();
    reverb.buffer = createReverbImpulse(ctx, 2.0, 2.5);
    const revG = ctx.createGain();
    revG.gain.value = 0.34;
    reverb.connect(revG);
    revG.connect(comp);

    const noise = createNoiseBuffer(ctx, 3.0);
    const base = ctx.currentTime + 0.02;

    // 1. Pack Intro — soft glossy foil crinkles & subtle hum
    for (let i = 0; i < 6; i++) {
      const t = base + timing.packStart + 0.14 + i * (timing.packDur * 0.14);
      playFoilCrinkle(ctx, comp, noise, t, 0.055 + (i % 2) * 0.025, 0.055, 3400 + i * 320);
    }
    playChime(ctx, comp, reverb, base + timing.packStart + 0.18, 523.25, 0.85, 0.06);
    playChime(ctx, comp, reverb, base + timing.packStart + 0.42, 783.99, 0.95, 0.05);

    // 2. Sharp Metallic Tear / Rip across top crimp!
    const tearT = base + timing.tearStart;
    const tearLen = timing.tearDur * 0.76;
    const ripSrc = ctx.createBufferSource();
    ripSrc.buffer = noise;
    ripSrc.loop = true;
    const ripBP = ctx.createBiquadFilter();
    ripBP.type = 'bandpass';
    ripBP.Q.setValueAtTime(2.4, tearT);
    ripBP.frequency.setValueAtTime(1100, tearT);
    ripBP.frequency.exponentialRampToValueAtTime(5600, tearT + tearLen);

    const ripG = ctx.createGain();
    ripG.gain.setValueAtTime(0.0001, tearT);
    ripG.gain.linearRampToValueAtTime(0.38, tearT + 0.04);
    for (let k = 1; k <= 8; k++) {
      const kt = tearT + (k / 9) * tearLen;
      ripG.gain.linearRampToValueAtTime(0.24 + (k % 2) * 0.2, kt);
    }
    ripG.gain.exponentialRampToValueAtTime(0.0001, tearT + tearLen + 0.12);
    ripSrc.connect(ripBP); ripBP.connect(ripG); ripG.connect(comp);
    ripSrc.start(tearT);
    ripSrc.stop(tearT + tearLen + 0.16);

    // Crisp pop & sparkle as top foil strip flies off
    const popT = tearT + tearLen;
    playFoilCrinkle(ctx, comp, noise, popT, 0.14, 0.34, 4800);
    playChime(ctx, comp, reverb, popT, 1046.5, 0.7, 0.14);
    playChime(ctx, comp, reverb, popT + 0.06, 1318.51, 0.85, 0.12);

    // 3. Cards Sliding Out of Pack
    const slideT = base + timing.slideStart;
    const slideSrc = ctx.createBufferSource();
    slideSrc.buffer = noise;
    const sBP = ctx.createBiquadFilter();
    sBP.type = 'bandpass';
    sBP.frequency.setValueAtTime(750, slideT);
    sBP.frequency.exponentialRampToValueAtTime(2600, slideT + timing.slideDur * 0.85);
    sBP.Q.setValueAtTime(1.6, slideT);
    const sG = ctx.createGain();
    sG.gain.setValueAtTime(0.0001, slideT);
    sG.gain.linearRampToValueAtTime(0.24, slideT + timing.slideDur * 0.35);
    sG.gain.exponentialRampToValueAtTime(0.0001, slideT + timing.slideDur);
    slideSrc.connect(sBP); sBP.connect(sG); sG.connect(comp);
    slideSrc.start(slideT, 0.1, timing.slideDur + 0.05);

    // 4. Individual Cards & Final Chase Hit Fanfare
    const count = timing.cardTimings.length;
    for (let i = 0; i < count; i++) {
      const ct = timing.cardTimings[i];
      const isChase = i === count - 1;
      const card = (cards && cards[i]) || {};
      const st = base + ct.start;

      if (i > 0) {
        // Tactile swipe off of previous card!
        playCardFlick(ctx, comp, noise, st - 0.1, isChase ? 0.32 : 0.24);
      }

      if (!isChase) {
        // Soft subtle reveal ding for regular/rare cards
        const baseFreq = card.rarity === 'ultra' ? 659.25 : card.rarity === 'rare' ? 587.33 : 493.88;
        playChime(ctx, comp, reverb, st + 0.05, baseFreq, 0.75, 0.11);
        if (card.rarity === 'ultra' || card.rarity === 'holo') {
          playChime(ctx, comp, reverb, st + 0.12, baseFreq * 1.25, 0.85, 0.10);
        }
      } else {
        // CHASE CARD HIT — Deep Boom + Sparkling Holo Fanfare!
        const sub = ctx.createOscillator();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(155, st);
        sub.frequency.exponentialRampToValueAtTime(36, st + 0.58);
        const subG = ctx.createGain();
        subG.gain.setValueAtTime(0.0001, st);
        subG.gain.linearRampToValueAtTime(0.75, st + 0.015);
        subG.gain.exponentialRampToValueAtTime(0.0001, st + 0.72);
        sub.connect(subG); subG.connect(comp);
        sub.start(st); sub.stop(st + 0.78);

        const burst = ctx.createBufferSource();
        burst.buffer = noise;
        const blp = ctx.createBiquadFilter();
        blp.type = 'lowpass';
        blp.frequency.setValueAtTime(9200, st);
        blp.frequency.exponentialRampToValueAtTime(480, st + 0.85);
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.0001, st);
        bg.gain.linearRampToValueAtTime(0.4, st + 0.01);
        bg.gain.exponentialRampToValueAtTime(0.0001, st + 0.9);
        burst.connect(blp); blp.connect(bg); bg.connect(comp); bg.connect(reverb);
        burst.start(st, 0, 0.95);

        const chord = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98, 2093.0];
        chord.forEach((f, idx) => {
          playChime(ctx, comp, reverb, st + 0.06 + idx * 0.055, f, 2.0 + idx * 0.1, 0.17);
        });

        // Warm sustain pad under chase card
        [261.63, 329.63, 392.0].forEach(f => {
          const pad = ctx.createOscillator();
          pad.type = 'triangle';
          pad.frequency.setValueAtTime(f, st + 0.08);
          const pg = ctx.createGain();
          pg.gain.setValueAtTime(0.0001, st + 0.08);
          pg.gain.linearRampToValueAtTime(0.065, st + 0.3);
          pg.gain.exponentialRampToValueAtTime(0.0001, base + ct.end);
          pad.connect(pg); pg.connect(comp); pg.connect(reverb);
          pad.start(st + 0.08); pad.stop(base + ct.end + 0.05);
        });
      }
    }

    return master;
  }

  async function renderSfxBuffer(timing, settings, cards) {
    const sr = 44100;
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return null;
    const offline = new OfflineCtx(2, Math.ceil(sr * (timing.totalDuration + 0.4)), sr);
    scheduleBoosterSfx(offline, offline.destination, timing, settings, cards);
    return await offline.startRendering();
  }

  global.BoosterAudio = {
    scheduleBoosterSfx,
    renderSfxBuffer
  };
})(window);
