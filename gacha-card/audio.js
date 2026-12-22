/**
 * GachaCard Studio — Synthesized Web Audio API Gacha SFX Engine
 * Supports single pulls AND multi-card pull sequences (fan-in swoosh + per-card riser,
 * lightning crackles, fake-out upgrade break, sub-bass flip impact, reveal chord & star pings).
 */
(function (global) {
  'use strict';

  function createNoiseBuffer(ctx, durationSec) {
    const sampleRate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sampleRate * durationSec));
    const buf = ctx.createBuffer(2, len, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return buf;
  }

  function createReverbImpulse(ctx, seconds = 2.0, decay = 2.8) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return buf;
  }

  function playChime(ctx, dest, reverbDest, time, freq, dur, gainPeak, style) {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();

    if (style === 'cyber') {
      osc1.type = 'triangle';
      osc2.type = 'square';
      osc3.type = 'sine';
    } else if (style === 'epic') {
      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc3.type = 'sine';
    } else {
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc3.type = 'sine';
    }

    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * (style === 'cyber' ? 2.005 : 2.0), time);
    osc3.frequency.setValueAtTime(freq * 3.004, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(style === 'epic' ? 2600 : 7500, time);
    filter.frequency.exponentialRampToValueAtTime(1400, time + dur);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, time);
    g1.gain.linearRampToValueAtTime(gainPeak, time + 0.012);
    g1.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    const g2 = ctx.createGain();
    g2.gain.value = style === 'cyber' ? 0.14 : 0.28;
    const g3 = ctx.createGain();
    g3.gain.value = 0.11;

    osc1.connect(filter);
    osc2.connect(g2); g2.connect(filter);
    osc3.connect(g3); g3.connect(filter);
    filter.connect(g1);
    g1.connect(dest);
    if (reverbDest) g1.connect(reverbDest);

    osc1.start(time);
    osc2.start(time);
    osc3.start(time);
    const stopAt = time + dur + 0.05;
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    osc3.stop(stopAt);
  }

  function playSpark(ctx, dest, noiseBuf, time, pitchHz, gainPeak) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(pitchHz, time);
    bp.Q.setValueAtTime(6.0, time);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gainPeak, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.065);

    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(time, Math.random() * 0.5, 0.09);
  }

  /**
   * Schedule one card pull cycle (charge -> fake-out -> flash -> flip boom -> chord -> stars).
   */
  function scheduleSinglePullCycle(ctx, comp, reverb, noiseBuf, baseTime, ct, card, style) {
    const rarity = Number(card.rarity) || 5;
    const fakeOut = !!card.fakeOut && rarity >= 5;

    const chargeStart = baseTime + ct.chargeStart;
    const flashStart = baseTime + ct.flashStart;
    const flipStart = baseTime + ct.flipStart;
    const revealStart = baseTime + ct.revealStart;
    const cycleEnd = baseTime + ct.end;
    const flipMid = flipStart + (revealStart - flipStart) * 0.48;
    const chargeLen = Math.max(0.2, ct.flashStart - ct.chargeStart);

    // Subtle rising pad bed during charge
    const padFreqs = style === 'epic' ? [110, 164.8, 220] : style === 'cyber' ? [146.8, 220, 293.7] : [196, 293.7, 392];
    padFreqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = style === 'epic' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, chargeStart);
      if (fakeOut) {
        const breakT = chargeStart + chargeLen * 0.56;
        osc.frequency.setValueAtTime(f, breakT);
        osc.frequency.exponentialRampToValueAtTime(f * 1.189, breakT + 0.14);
      }
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(320, chargeStart);
      lp.frequency.exponentialRampToValueAtTime(2400, flipStart);

      const g = ctx.createGain();
      const peak = idx === 0 ? 0.105 : 0.06;
      g.gain.setValueAtTime(0.0001, chargeStart);
      g.gain.linearRampToValueAtTime(peak * 1.15, flashStart);
      g.gain.exponentialRampToValueAtTime(0.0001, flipStart + 0.25);

      osc.connect(lp);
      lp.connect(g);
      g.connect(comp);
      g.connect(reverb);
      osc.start(chargeStart);
      osc.stop(flipStart + 0.3);
    });

    // Charging noise riser
    const riserNoise = ctx.createBufferSource();
    riserNoise.buffer = noiseBuf;
    riserNoise.loop = true;
    const riserFilter = ctx.createBiquadFilter();
    riserFilter.type = 'bandpass';
    riserFilter.Q.value = 3.2;
    riserFilter.frequency.setValueAtTime(260, chargeStart);
    riserFilter.frequency.exponentialRampToValueAtTime(4200, flipStart);

    const riserGain = ctx.createGain();
    riserGain.gain.setValueAtTime(0.0001, chargeStart);
    riserGain.gain.exponentialRampToValueAtTime(0.30, flashStart);
    riserGain.gain.linearRampToValueAtTime(0.44, flipStart - 0.03);
    riserGain.gain.exponentialRampToValueAtTime(0.0001, flipStart + 0.08);

    riserNoise.connect(riserFilter);
    riserFilter.connect(riserGain);
    riserGain.connect(comp);
    riserGain.connect(reverb);
    riserNoise.start(chargeStart);
    riserNoise.stop(flipStart + 0.12);

    // Harmonic rising whine
    const whine = ctx.createOscillator();
    whine.type = style === 'cyber' ? 'sawtooth' : 'sine';
    whine.frequency.setValueAtTime(style === 'epic' ? 140 : 220, chargeStart);
    whine.frequency.exponentialRampToValueAtTime(style === 'epic' ? 880 : 1320, flipStart);
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.0001, chargeStart);
    wg.gain.exponentialRampToValueAtTime(0.13, flipStart - 0.02);
    wg.gain.exponentialRampToValueAtTime(0.0001, flipStart + 0.06);
    whine.connect(wg);
    wg.connect(comp);
    whine.start(chargeStart);
    whine.stop(flipStart + 0.1);

    // Accelerating electric spark crackles
    let st = 0.05;
    let gap = 0.24;
    while (st < chargeLen) {
      const p = st / chargeLen;
      playSpark(ctx, comp, noiseBuf, chargeStart + st, 1800 + p * 3800, 0.06 + p * 0.15);
      st += gap;
      gap = Math.max(0.048, gap * 0.84);
    }

    // Fake-Out BREAK sound
    if (fakeOut) {
      const breakT = chargeStart + chargeLen * 0.56;
      playSpark(ctx, comp, noiseBuf, breakT, 4400, 0.34);
      playChime(ctx, comp, reverb, breakT, 1174.66, 0.85, 0.21, 'fantasy');
      playChime(ctx, comp, reverb, breakT + 0.06, 1567.98, 0.95, 0.17, 'fantasy');
      const pop = ctx.createOscillator();
      pop.type = 'sine';
      pop.frequency.setValueAtTime(240, breakT);
      pop.frequency.exponentialRampToValueAtTime(70, breakT + 0.18);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.26, breakT);
      pg.gain.exponentialRampToValueAtTime(0.0001, breakT + 0.2);
      pop.connect(pg);
      pg.connect(comp);
      pop.start(breakT);
      pop.stop(breakT + 0.22);
    }

    // Flip sub-bass impact boom
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(style === 'epic' ? 165 : 145, flipStart);
    sub.frequency.exponentialRampToValueAtTime(34, flipStart + 0.55);
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.0001, flipStart);
    subG.gain.linearRampToValueAtTime(0.72, flipStart + 0.015);
    subG.gain.exponentialRampToValueAtTime(0.0001, flipStart + 0.7);
    sub.connect(subG);
    subG.connect(comp);
    sub.start(flipStart);
    sub.stop(flipStart + 0.78);

    // Impact crisp air burst
    const burst = ctx.createBufferSource();
    burst.buffer = noiseBuf;
    const blp = ctx.createBiquadFilter();
    blp.type = 'lowpass';
    blp.frequency.setValueAtTime(9500, flipStart);
    blp.frequency.exponentialRampToValueAtTime(420, flipStart + 0.85);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, flipStart);
    bg.gain.linearRampToValueAtTime(0.42, flipStart + 0.01);
    bg.gain.exponentialRampToValueAtTime(0.0001, flipStart + 0.9);
    burst.connect(blp);
    blp.connect(bg);
    bg.connect(comp);
    bg.connect(reverb);
    burst.start(flipStart, 0, 0.95);

    // Rarity Reveal Chord & Shimmering Arpeggio
    let chord;
    if (rarity >= 6) {
      chord = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98, 2093.0];
    } else if (rarity === 5) {
      chord = [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51];
    } else if (rarity === 4) {
      chord = [440.0, 554.37, 659.25, 830.61, 1108.73];
    } else {
      chord = [392.0, 493.88, 587.33, 783.99];
    }
    if (style === 'epic') chord = chord.map(f => f * 0.75);

    chord.forEach((freq, i) => {
      playChime(ctx, comp, reverb, flipMid + i * 0.055, freq, 1.8 + i * 0.1, 0.17, style);
    });

    // Warm reveal sustain pad
    const padEnd = Math.min(cycleEnd + 0.15, revealStart + 3.8);
    [chord[0] * 0.5, chord[1] * 0.5, chord[2] * 0.5].forEach(f => {
      const pad = ctx.createOscillator();
      pad.type = 'triangle';
      pad.frequency.setValueAtTime(f, flipMid);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0001, flipMid);
      pg.gain.linearRampToValueAtTime(0.068, revealStart + 0.18);
      pg.gain.exponentialRampToValueAtTime(0.0001, padEnd);
      pad.connect(pg);
      pg.connect(comp);
      pg.connect(reverb);
      pad.start(flipMid);
      pad.stop(padEnd + 0.05);
    });

    // Per-star pop pings
    const starCount = rarity >= 6 ? 6 : rarity;
    const starScale = [1046.5, 1174.66, 1318.51, 1567.98, 1760.0, 2093.0];
    for (let s = 0; s < starCount; s++) {
      playChime(ctx, comp, reverb, revealStart + 0.08 + s * 0.11, starScale[s], 0.7, 0.115, 'fantasy');
    }
  }

  /**
   * Schedule full soundtrack (fan-in swooshes + all pulled cards) onto ctx.
   */
  function scheduleGachaSfx(ctx, destination, timing, settings, cards) {
    const style = settings.sfxStyle || 'fantasy';
    const masterGainVal = Math.max(0, Math.min(1.8, (settings.sfxVolume ?? 85) / 100));

    const master = ctx.createGain();
    master.gain.value = masterGainVal * 0.72;
    master.connect(destination);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.connect(master);

    const reverb = ctx.createConvolver();
    reverb.buffer = createReverbImpulse(ctx, 2.0, 2.6);
    const revGain = ctx.createGain();
    revGain.gain.value = style === 'cyber' ? 0.22 : 0.35;
    reverb.connect(revGain);
    revGain.connect(comp);

    const noiseBuf = createNoiseBuffer(ctx, 4.0);
    const baseTime = ctx.currentTime + 0.02;

    // Intro fan-in twinkling swooshes (especially cool when multiple cards fly in!)
    const introDur = timing.introDur;
    const count = Math.min(10, timing.cardTimings.length);
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0.15 : (i / count) * 0.65;
      const t = baseTime + introDur * u;
      playChime(ctx, comp, reverb, t, 660 * Math.pow(1.09, i), 0.55, 0.065, style);
      if (count > 1) {
        // Quick airy card-whoosh snap
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 2.0;
        bp.frequency.setValueAtTime(550 + i * 90, t);
        bp.frequency.exponentialRampToValueAtTime(2600, t + 0.24);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.09);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        src.connect(bp); bp.connect(g); g.connect(comp);
        src.start(t, Math.random() * 0.3, 0.3);
      }
    }

    // Schedule each card's full pull sound sequence
    for (let i = 0; i < timing.cardTimings.length; i++) {
      const ct = timing.cardTimings[i];
      const card = (cards && cards[i]) || settings;
      scheduleSinglePullCycle(ctx, comp, reverb, noiseBuf, baseTime, ct, card, style);
    }

    return master;
  }

  async function renderSfxBuffer(timing, settings, cards) {
    const sampleRate = 44100;
    const totalSec = Math.max(2, timing.totalDuration + 0.45);
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return null;
    const offline = new OfflineCtx(2, Math.ceil(sampleRate * totalSec), sampleRate);
    scheduleGachaSfx(offline, offline.destination, timing, settings, cards);
    return await offline.startRendering();
  }

  global.GachaAudio = {
    scheduleGachaSfx,
    renderSfxBuffer
  };
})(window);
