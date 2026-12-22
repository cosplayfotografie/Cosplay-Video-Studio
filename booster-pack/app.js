/**
 * BoosterPack Studio — TCG Editor, Audio Sync & Offline WebCodecs MP4 Exporter
 */
(function () {
  'use strict';

  const R = window.BoosterRenderer;
  const A = window.BoosterAudio;
  const $ = id => document.getElementById(id);

  const stageCanvas = $('stageCanvas');
  const stageCtx = stageCanvas.getContext('2d');
  const canvasWrapper = $('canvasWrapper');

  const SAMPLE_NAMES = ['Astraea', 'Crimson', 'Neon', 'Celestia', 'Vesper', 'Lyra'];
  const SAMPLE_FRAN = ['STARLIGHT CHRONICLES', 'CRIMSON ECLIPSE', 'CYBER OVERDRIVE', 'CELESTIAL LEGENDS', 'MIDNIGHT ARCANA', 'SAKURA BLOOM'];
  const RARITY_BADGE = { common: 'C', rare: 'R', ultra: 'SR', holo: 'UR' };
  const RARITY_COLOR = { common: '#94a3b8', rare: '#38bdf8', ultra: '#fbbf24', holo: 'conic-gradient(#ff6bcb,#fde047,#4ade80,#38bdf8,#c084fc,#ff6bcb)' };

  let demoArtworks = [];

  function makeCard(i, total) {
    const art = demoArtworks[i % demoArtworks.length] || { canvas: null, thumb: '' };
    const isChase = i === total - 1;
    const rarity = isChase ? 'holo' : i === total - 2 ? 'ultra' : i === 0 ? 'common' : 'rare';
    return {
      id: `bc_${i}_${Math.random().toString(36).slice(2, 6)}`,
      photoImg: art.canvas,
      thumbUrl: art.thumb,
      charName: SAMPLE_NAMES[i % SAMPLE_NAMES.length],
      franchise: SAMPLE_FRAN[i % SAMPLE_FRAN.length],
      cosplayer: '@cosplayer',
      photoCredit: '@photo',
      element: isChase ? 'star' : ['moon', 'fire', 'bolt', 'leaf'][i % 4],
      rarity,
      badgeText: RARITY_BADGE[rarity],
      cardNum: `${String(i + 1).padStart(3, '0')}/${String(total).padStart(3, '0')}`,
      photoZoom: 100,
      photoOffsetX: 0,
      photoOffsetY: 0
    };
  }

  const state = {
    cards: [],
    activeCardIdx: 0,
    packLogoImg: null,
    musicFile: null,
    musicBuf: null,
    sfxCacheKey: '',
    sfxCacheBuf: null,
    liveAudioCtx: null,
    liveSfxSrc: null,
    liveMusicSrc: null,
    isPlaying: false,
    currentTime: 0,
    lastFrameTs: 0,
    rafId: null,
    exportCancel: false,
    panDrag: null,
    settings: {
      width: 720,
      height: 1280,
      fps: 30,
      exportFormat: 'auto',
      theme: 'astral',
      packTitle: 'COSPLAY LEGENDS',
      packSubtitle: 'VOL. 01 • FOIL EDITION',
      sfxEnabled: true,
      sfxVolume: 85,
      musicVolume: 45,
      foilStrength: 75,
      fogStrength: 40,
      showFog: true,
      showParticles: true,
      showRays: true,
      usePhotoBg: true,
      packIntroDur: 1.5,
      cardHoldDur: 1.8,
      chaseHoldDur: 3.8
    }
  };

  function activeCard() {
    if (!state.cards.length) state.cards = [makeCard(0, 2), makeCard(1, 2)];
    state.activeCardIdx = Math.max(0, Math.min(state.cards.length - 1, state.activeCardIdx));
    return state.cards[state.activeCardIdx];
  }

  function setPackCount(count) {
    count = Math.max(2, Math.min(6, Number(count) || 4));
    while (state.cards.length < count) {
      state.cards.push(makeCard(state.cards.length, count));
    }
    if (state.cards.length > count) state.cards.length = count;
    state.cards.forEach((c, idx) => {
      c.cardNum = `${String(idx + 1).padStart(3, '0')}/${String(count).padStart(3, '0')}`;
      if (idx === count - 1) { c.rarity = 'holo'; c.badgeText = 'UR'; }
    });
    if (state.activeCardIdx >= count) state.activeCardIdx = count - 1;
    state.sfxCacheKey = '';
    syncPackChips();
    syncCardsStrip();
    syncCardFields();
    updateTimelineUI();
    render();
  }

  let toastTimer = null;
  function showToast(msg, ms = 2600) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  function syncCanvasSize() {
    const w = state.settings.width, h = state.settings.height;
    if (stageCanvas.width !== w || stageCanvas.height !== h) {
      stageCanvas.width = w; stageCanvas.height = h;
    }
    const wr = canvasWrapper.getBoundingClientRect();
    const aw = Math.max(120, wr.width - 32), ah = Math.max(120, wr.height - 32);
    let dw = aw, dh = dw / (w / h);
    if (dh > ah) { dh = ah; dw = dh * (w / h); }
    stageCanvas.style.width = `${Math.floor(dw)}px`;
    stageCanvas.style.height = `${Math.floor(dh)}px`;
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const g = gcd(w, h);
    $('stageDimsLabel').textContent = `${w} × ${h} (${w / g}:${h / g})`;
  }

  function phaseLabel(p) {
    return { pack: 'Pack', tear: 'Aufreißen', slide: 'Ziehen', card: 'Karte', chase: '★ Chase' }[p] || 'Vorschau';
  }

  function render() {
    const p = R.renderFrameAtTime(stageCtx, stageCanvas.width, stageCanvas.height, state, state.currentTime);
    $('phaseBadge').textContent = state.isPlaying ? `▶ ${phaseLabel(p)}` : phaseLabel(p);
  }

  function updateTimelineUI() {
    const timing = R.computeTiming(state.settings, state.cards.length);
    const sc = $('timelineScrubber');
    sc.max = timing.totalDuration.toFixed(2);
    sc.value = Math.min(timing.totalDuration, state.currentTime).toFixed(2);
    $('currentTimeLabel').textContent = `${state.currentTime.toFixed(1)}s`;
    $('totalTimeLabel').textContent = `${timing.totalDuration.toFixed(1)}s`;
    $('exportTotalDurLabel').textContent = `${timing.totalDuration.toFixed(1)} s`;
    $('timelinePlayhead').style.left = `${Math.max(0, Math.min(100, (state.currentTime / timing.totalDuration) * 100))}%`;

    const wrap = $('timelineSegments');
    wrap.innerHTML = '';
    timing.segments.forEach(seg => {
      const el = document.createElement('div');
      el.className = `tl-seg ${seg.cls}`;
      el.style.flex = String(seg.duration);
      el.textContent = seg.label;
      el.title = `${seg.label} (${seg.duration.toFixed(1)}s)`;
      if (seg.cardIndex != null && seg.cardIndex === state.activeCardIdx) {
        el.style.boxShadow = 'inset 0 0 0 1.5px #fff';
      }
      el.addEventListener('click', () => {
        stopPlayback();
        if (seg.cardIndex != null) {
          state.activeCardIdx = seg.cardIndex;
          syncCardsStrip();
          syncCardFields();
          state.currentTime = seg.start + Math.min(0.8, seg.duration * 0.45);
        } else {
          state.currentTime = seg.start + seg.duration * 0.55;
        }
        updateTimelineUI();
        render();
      });
      wrap.appendChild(el);
    });
  }

  function syncPackChips() {
    $('cardCountBadge').textContent = String(state.cards.length);
    document.querySelectorAll('.pull-chip').forEach(b => b.classList.toggle('active', Number(b.dataset.count) === state.cards.length));
  }

  function syncCardsStrip() {
    const strip = $('cardsStrip');
    strip.innerHTML = '';
    state.cards.forEach((c, idx) => {
      const isChase = idx === state.cards.length - 1;
      const slot = document.createElement('div');
      slot.className = 'card-slot';
      if (idx === state.activeCardIdx) slot.classList.add('active');

      const th = document.createElement('div');
      th.className = 'card-slot-thumb';
      if (c.thumbUrl) th.style.backgroundImage = `url("${c.thumbUrl}")`;

      const meta = document.createElement('div');
      meta.className = 'card-slot-meta';
      const nm = document.createElement('div');
      nm.className = 'card-slot-name';
      nm.textContent = `${idx + 1}. ${c.charName || 'Card'}${isChase ? ' ★' : ''}`;
      const sub = document.createElement('div');
      sub.className = 'card-slot-sub';
      sub.textContent = `${RARITY_BADGE[c.rarity] || 'R'} · ${c.cardNum || ''}`;
      meta.appendChild(nm); meta.appendChild(sub);

      const dot = document.createElement('span');
      dot.className = 'card-slot-dot';
      dot.style.background = RARITY_COLOR[c.rarity] || '#38bdf8';

      slot.appendChild(th); slot.appendChild(meta); slot.appendChild(dot);
      slot.addEventListener('click', () => {
        stopPlayback();
        state.activeCardIdx = idx;
        syncCardsStrip();
        syncCardFields();
        const timing = R.computeTiming(state.settings, state.cards.length);
        const ct = timing.cardTimings[idx];
        if (ct) state.currentTime = ct.start + Math.min(0.8, ct.duration * 0.45);
        updateTimelineUI();
        render();
      });
      strip.appendChild(slot);
    });
  }

  function syncCardFields() {
    const c = activeCard();
    const isChase = state.activeCardIdx === state.cards.length - 1;
    $('editingCardLabel').textContent = `Karte #${state.activeCardIdx + 1}${isChase ? ' (★ Chase-Card)' : ''} bearbeiten`;
    $('photoThumb').style.backgroundImage = c.thumbUrl ? `url("${c.thumbUrl}")` : '';
    $('charNameInput').value = c.charName;
    $('franchiseInput').value = c.franchise;
    $('cosplayerInput').value = c.cosplayer;
    $('photoCreditInput').value = c.photoCredit;
    $('raritySelect').value = c.rarity;
    $('cardNumInput').value = c.cardNum || '';
    $('elementSelect').value = c.element;
    $('badgeTextInput').value = c.badgeText;
    $('photoZoomInput').value = c.photoZoom; $('photoZoomVal').textContent = `${c.photoZoom}%`;
    $('photoOffsetXInput').value = c.photoOffsetX; $('photoOffsetXVal').textContent = `${c.photoOffsetX}%`;
    $('photoOffsetYInput').value = c.photoOffsetY; $('photoOffsetYVal').textContent = `${c.photoOffsetY}%`;
  }

  function syncGlobalUI() {
    const s = state.settings;
    document.querySelectorAll('.theme-card').forEach(b => b.classList.toggle('active', b.dataset.theme === s.theme));
    $('packTitleInput').value = s.packTitle;
    $('packSubtitleInput').value = s.packSubtitle;
    $('sfxEnabledInput').checked = !!s.sfxEnabled;
    $('sfxVolumeInput').value = s.sfxVolume; $('sfxVolumeVal').textContent = `${s.sfxVolume}%`;
    $('musicVolumeInput').value = s.musicVolume; $('musicVolumeVal').textContent = `${s.musicVolume}%`;
    $('foilStrengthInput').value = s.foilStrength; $('foilStrengthVal').textContent = `${s.foilStrength}%`;
    $('fogStrengthInput').value = s.fogStrength; $('fogStrengthVal').textContent = `${s.fogStrength}%`;
    $('showFogInput').checked = !!s.showFog;
    $('showParticlesInput').checked = !!s.showParticles;
    $('showRaysInput').checked = !!s.showRays;
    $('usePhotoBgInput').checked = !!s.usePhotoBg;
    $('aspectSelect').value = `${s.width}x${s.height}`;
    $('fpsSelect').value = String(s.fps);
    $('exportFormatSelect').value = s.exportFormat;
    $('packIntroDurInput').value = s.packIntroDur; $('packIntroDurVal').textContent = `${s.packIntroDur.toFixed(1)}s`;
    $('cardHoldDurInput').value = s.cardHoldDur; $('cardHoldDurVal').textContent = `${s.cardHoldDur.toFixed(1)}s`;
    $('chaseHoldDurInput').value = s.chaseHoldDur; $('chaseHoldDurVal').textContent = `${s.chaseHoldDur.toFixed(1)}s`;
    updateCodecNote();
  }

  // --- Audio Synthesis Cache & Playback ---
  function getSfxCacheKey() {
    const s = state.settings;
    return [s.packIntroDur, s.cardHoldDur, s.chaseHoldDur, s.sfxVolume, state.cards.map(c => c.rarity).join(',')].join('|');
  }

  async function ensureSfxBuffer() {
    const key = getSfxCacheKey();
    if (state.sfxCacheKey === key && state.sfxCacheBuf) return state.sfxCacheBuf;
    const timing = R.computeTiming(state.settings, state.cards.length);
    const buf = await A.renderSfxBuffer(timing, state.settings, state.cards);
    state.sfxCacheKey = key;
    state.sfxCacheBuf = buf;
    return buf;
  }

  function stopLiveAudio() {
    try { if (state.liveSfxSrc) state.liveSfxSrc.stop(); } catch (_) {}
    try { if (state.liveMusicSrc) state.liveMusicSrc.stop(); } catch (_) {}
    state.liveSfxSrc = null; state.liveMusicSrc = null;
  }

  async function startLiveAudio(offsetSec) {
    stopLiveAudio();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!state.liveAudioCtx) state.liveAudioCtx = new AudioCtx();
    if (state.liveAudioCtx.state === 'suspended') {
      try { await state.liveAudioCtx.resume(); } catch (_) {}
    }
    const ctx = state.liveAudioCtx;
    if (state.settings.sfxEnabled) {
      const buf = await ensureSfxBuffer();
      if (buf && state.isPlaying) {
        const src = ctx.createBufferSource();
        src.buffer = buf; src.connect(ctx.destination);
        src.start(0, Math.max(0, Math.min(buf.duration - 0.05, offsetSec)));
        state.liveSfxSrc = src;
      }
    }
    if (state.musicBuf && state.isPlaying) {
      const mSrc = ctx.createBufferSource();
      mSrc.buffer = state.musicBuf;
      const mg = ctx.createGain();
      mg.gain.value = (state.settings.musicVolume ?? 45) / 100;
      mSrc.connect(mg); mg.connect(ctx.destination);
      mSrc.start(0, Math.max(0, Math.min(state.musicBuf.duration - 0.05, offsetSec)));
      state.liveMusicSrc = mSrc;
    }
  }

  function startPlayback() {
    const timing = R.computeTiming(state.settings, state.cards.length);
    if (state.currentTime >= timing.totalDuration - 0.08) state.currentTime = 0;
    state.isPlaying = true;
    state.lastFrameTs = performance.now();
    $('playIcon').hidden = true; $('pauseIcon').hidden = false;
    startLiveAudio(state.currentTime);

    const tick = now => {
      if (!state.isPlaying) return;
      state.currentTime += (now - state.lastFrameTs) / 1000;
      state.lastFrameTs = now;
      const info = R.computeTiming(state.settings, state.cards.length);
      if (state.currentTime >= info.totalDuration) {
        state.currentTime = info.totalDuration;
        render(); updateTimelineUI(); stopPlayback(); return;
      }
      render(); updateTimelineUI();
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function stopPlayback() {
    state.isPlaying = false;
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    stopLiveAudio();
    $('playIcon').hidden = false; $('pauseIcon').hidden = true;
    render();
  }

  function togglePlayback() { if (state.isPlaying) stopPlayback(); else startPlayback(); }

  // --- Offline Frame-by-Frame WebCodecs MP4 Export (+ MediaRecorder Fallback) ---
  function hasWebCodecs() {
    return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined' && typeof window.Mp4Muxer !== 'undefined';
  }

  async function pickWebCodecsVideoConfig(w, h, fps) {
    if (!hasWebCodecs()) return null;
    const ew = w & ~1, eh = h & ~1;
    const bitrate = ew * eh >= 3840 * 2160 ? 28_000_000 : ew * eh >= 1080 * 1920 ? 12_000_000 : 8_000_000;
    const codecs = ew * eh > 1920 * 1080
      ? ['avc1.640033', 'avc1.640034', 'avc1.4d0033', 'avc1.420033', 'avc1.640032']
      : ['avc1.640028', 'avc1.4d0028', 'avc1.420028', 'avc1.42001f'];
    for (const codec of codecs) {
      const cfg = { codec, width: ew, height: eh, bitrate, framerate: fps };
      try { const res = await VideoEncoder.isConfigSupported(cfg); if (res?.supported) return res.config || cfg; } catch (_) {}
    }
    return null;
  }

  async function pickWebCodecsAudioConfig() {
    if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return null;
    const cands = [
      { muxCodec: 'aac', codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192_000 },
      { muxCodec: 'aac', codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 192_000 },
      { muxCodec: 'opus', codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 }
    ];
    for (const c of cands) {
      try {
        const res = await AudioEncoder.isConfigSupported({ codec: c.codec, sampleRate: c.sampleRate, numberOfChannels: c.numberOfChannels, bitrate: c.bitrate });
        if (res?.supported) return c;
      } catch (_) {}
    }
    return null;
  }

  async function buildMixedAudioBuffer(timing, sampleRate) {
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return null;
    const offline = new OfflineCtx(2, Math.max(1, Math.ceil(timing.totalDuration * sampleRate)), sampleRate);
    let has = false;
    if (state.settings.sfxEnabled) { A.scheduleBoosterSfx(offline, offline.destination, timing, state.settings, state.cards); has = true; }
    if (state.musicBuf) {
      const mSrc = offline.createBufferSource(); mSrc.buffer = state.musicBuf;
      const mg = offline.createGain(); mg.gain.value = (state.settings.musicVolume ?? 45) / 100;
      mSrc.connect(mg); mg.connect(offline.destination); mSrc.start(0); has = true;
    }
    return has ? await offline.startRendering() : null;
  }

  async function encodeAudioOffline(enc, audioBuf) {
    const chs = [];
    for (let c = 0; c < audioBuf.numberOfChannels; c++) chs.push(audioBuf.getChannelData(c));
    for (let off = 0; off < audioBuf.length; off += 1024) {
      if (state.exportCancel) return;
      const n = Math.min(1024, audioBuf.length - off);
      const planar = new Float32Array(n * chs.length);
      for (let c = 0; c < chs.length; c++) planar.set(chs[c].subarray(off, off + n), c * n);
      const data = new AudioData({ format: 'f32-planar', sampleRate: audioBuf.sampleRate, numberOfFrames: n, numberOfChannels: chs.length, timestamp: Math.round((off / audioBuf.sampleRate) * 1_000_000), data: planar });
      enc.encode(data); data.close();
      while (enc.encodeQueueSize > 16) await new Promise(r => setTimeout(r, 4));
    }
  }

  function pickMimeType(pref) {
    const mp4 = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E', 'video/mp4'];
    const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'];
    const list = pref === 'webm' ? webm : [...mp4, ...webm];
    if (typeof MediaRecorder === 'undefined') return '';
    return list.find(m => MediaRecorder.isTypeSupported?.(m)) || '';
  }

  function updateCodecNote() {
    const el = $('codecSupportNote');
    if (state.settings.exportFormat !== 'webm' && hasWebCodecs()) {
      el.textContent = 'Export: Offline Frame-für-Frame MP4 (WebCodecs, 100 % flüssig)';
      return;
    }
    const mime = pickMimeType(state.settings.exportFormat);
    el.textContent = mime ? `Export: Echtzeit ${mime.startsWith('video/mp4') ? 'MP4' : 'WebM'} (${mime.split(';')[0]})` : 'Kein Codec verfügbar.';
  }

  function downloadBlob(blob, ext) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safe = (state.settings.packTitle || 'BoosterPack').replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.href = url; a.download = `Booster_${safe}.${ext}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast(`Fertig! ${a.download} (${(blob.size / (1024 * 1024)).toFixed(1)} MB)`);
  }

  async function exportWebCodecs(w, h, fps, timing) {
    const vCfg = await pickWebCodecsVideoConfig(w, h, fps);
    if (!vCfg) return false;
    const aCfg = (state.settings.sfxEnabled || state.musicBuf) ? await pickWebCodecsAudioConfig() : null;

    const modal = $('exportModal'), fill = $('exportProgressFill'), pctEl = $('exportProgressPct'), timeEl = $('exportProgressTime'), stEl = $('exportModalStatus');
    state.exportCancel = false; modal.hidden = false; fill.style.width = '0%'; pctEl.textContent = '0%';
    const totalFrames = Math.max(1, Math.ceil(timing.totalDuration * fps));
    timeEl.textContent = `Frame 0 / ${totalFrames}`;

    const target = new window.Mp4Muxer.ArrayBufferTarget();
    const mOpts = { target, video: { codec: 'avc', width: vCfg.width, height: vCfg.height }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' };
    if (aCfg) mOpts.audio = { codec: aCfg.muxCodec, numberOfChannels: aCfg.numberOfChannels, sampleRate: aCfg.sampleRate };
    const muxer = new window.Mp4Muxer.Muxer(mOpts);
    let err = null;

    const vEnc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { err = e; } });
    vEnc.configure(vCfg);

    let aEnc = null;
    if (aCfg) {
      aEnc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: e => { err = e; } });
      aEnc.configure({ codec: aCfg.codec, sampleRate: aCfg.sampleRate, numberOfChannels: aCfg.numberOfChannels, bitrate: aCfg.bitrate });
      stEl.textContent = 'Synthetisiere & enkodiere TCG-Audiospur…';
      await new Promise(r => setTimeout(r, 0));
      const mix = await buildMixedAudioBuffer(timing, aCfg.sampleRate);
      if (mix && !state.exportCancel) await encodeAudioOffline(aEnc, mix);
      if (aEnc.state === 'configured') await aEnc.flush();
    }

    const expC = document.createElement('canvas'); expC.width = vCfg.width; expC.height = vCfg.height;
    const expCtx = expC.getContext('2d');
    const frameDurUs = Math.round(1_000_000 / fps), keyEvery = Math.max(15, fps * 2);
    const t0 = performance.now();

    for (let i = 0; i < totalFrames; i++) {
      if (state.exportCancel || err) break;
      R.renderFrameAtTime(expCtx, expC.width, expC.height, state, i / fps);
      const frame = new VideoFrame(expC, { timestamp: Math.round((i * 1_000_000) / fps), duration: frameDurUs });
      vEnc.encode(frame, { keyFrame: i % keyEvery === 0 });
      frame.close();
      while (vEnc.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 6));
      if (i % 2 === 0 || i === totalFrames - 1) {
        stageCtx.drawImage(expC, 0, 0, stageCanvas.width, stageCanvas.height);
        const pct = ((i + 1) / totalFrames) * 100;
        const rate = ((i + 1) / Math.max(0.2, (performance.now() - t0) / 1000)).toFixed(1);
        fill.style.width = `${pct.toFixed(1)}%`; pctEl.textContent = `${Math.round(pct)}%`;
        timeEl.textContent = `Frame ${i + 1} / ${totalFrames} (${rate} fps)`;
        stEl.textContent = `Rendere ${vCfg.width}×${vCfg.height} @ ${fps} fps (Offline MP4)…`;
        await new Promise(r => setTimeout(r, 0));
      }
    }

    if (vEnc.state === 'configured') { try { await vEnc.flush(); } catch (e) { err = err || e; } vEnc.close(); }
    if (aEnc && aEnc.state === 'configured') { try { aEnc.close(); } catch (_) {} }
    modal.hidden = true; render();

    if (state.exportCancel) { showToast('Export abgebrochen.'); return true; }
    if (err) { console.warn('WebCodecs error:', err); return false; }

    muxer.finalize();
    downloadBlob(new Blob([target.buffer], { type: 'video/mp4' }), 'mp4');
    return true;
  }

  async function exportMediaRecorder(w, h, fps, timing) {
    const mimeType = pickMimeType(state.settings.exportFormat);
    if (!mimeType) { showToast('Kein unterstützter Codec gefunden.'); return; }
    const ext = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
    const expC = document.createElement('canvas'); expC.width = w; expC.height = h;
    const expCtx = expC.getContext('2d'); R.renderFrameAtTime(expCtx, w, h, state, 0);
    const stream = expC.captureStream(fps);
    let audioCtx = null; const srcs = [];
    if (state.settings.sfxEnabled || state.musicBuf) {
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const dest = audioCtx.createMediaStreamDestination();
        if (state.settings.sfxEnabled) { const b = await ensureSfxBuffer(); if (b) { const s = audioCtx.createBufferSource(); s.buffer = b; s.connect(dest); srcs.push(s); } }
        if (state.musicBuf) { const m = audioCtx.createBufferSource(); m.buffer = state.musicBuf; const g = audioCtx.createGain(); g.gain.value = (state.settings.musicVolume ?? 45) / 100; m.connect(g); g.connect(dest); srcs.push(m); }
        dest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
      } catch (_) {}
    }
    const bitrate = w * h >= 3840 * 2160 ? 28_000_000 : w * h >= 1080 * 1920 ? 12_000_000 : 8_000_000;
    let rec; try { rec = new MediaRecorder(stream, { videoBitsPerSecond: bitrate, mimeType }); } catch (_) { rec = new MediaRecorder(stream); }
    const chunks = []; rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    const modal = $('exportModal'), fill = $('exportProgressFill'), pctEl = $('exportProgressPct'), timeEl = $('exportProgressTime');
    state.exportCancel = false; modal.hidden = false; $('exportModalStatus').textContent = `Echtzeit-Fallback: ${w}×${h} (${ext.toUpperCase()})…`;
    const fin = new Promise(r => { rec.onstop = r; });
    rec.start(120); srcs.forEach(s => s.start(0));
    const t0 = performance.now();
    await new Promise(res => {
      function step(now) {
        if (state.exportCancel) { res(); return; }
        const el = (now - t0) / 1000, cl = Math.min(timing.totalDuration, el);
        R.renderFrameAtTime(expCtx, w, h, state, cl);
        stageCtx.drawImage(expC, 0, 0, stageCanvas.width, stageCanvas.height);
        const pct = (cl / timing.totalDuration) * 100;
        fill.style.width = `${pct.toFixed(1)}%`; pctEl.textContent = `${Math.round(pct)}%`; timeEl.textContent = `${cl.toFixed(1)}s / ${timing.totalDuration.toFixed(1)}s`;
        if (el >= timing.totalDuration + 0.12) { res(); return; }
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
    try { rec.stop(); } catch (_) {}
    srcs.forEach(s => { try { s.stop(); } catch (_) {} });
    await fin;
    if (audioCtx) { try { audioCtx.close(); } catch (_) {} }
    stream.getTracks().forEach(tr => tr.stop());
    modal.hidden = true; render();
    if (!state.exportCancel) downloadBlob(new Blob(chunks, { type: mimeType }), ext);
  }

  async function exportVideo() {
    stopPlayback();
    const timing = R.computeTiming(state.settings, state.cards.length);
    if (state.settings.exportFormat !== 'webm' && hasWebCodecs()) {
      if (await exportWebCodecs(state.settings.width, state.settings.height, state.settings.fps, timing)) return;
    }
    await exportMediaRecorder(state.settings.width, state.settings.height, state.settings.fps, timing);
  }

  // --- Image Loading ---
  function readImage(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => { const img = new Image(); img.onload = () => res({ img, url: r.result }); img.onerror = rej; img.src = r.result; };
      r.onerror = rej; r.readAsDataURL(file);
    });
  }

  async function loadImageFile(file, kind) {
    if (!file || !file.type.startsWith('image/')) { showToast('Bitte JPG/PNG/WebP wählen.'); return; }
    try {
      const { img, url } = await readImage(file);
      if (kind === 'photo') {
        const c = activeCard(); c.photoImg = img; c.thumbUrl = url;
        syncCardsStrip(); syncCardFields();
        const timing = R.computeTiming(state.settings, state.cards.length);
        const ct = timing.cardTimings[state.activeCardIdx];
        if (ct) state.currentTime = ct.start + Math.min(0.8, ct.duration * 0.45);
      } else {
        state.packLogoImg = img;
        const th = $('packLogoThumb');
        th.style.backgroundImage = `url("${url}")`;
        th.querySelector('.thumb-placeholder').hidden = true;
        $('clearPackLogoBtn').hidden = false;
        state.currentTime = Math.min(1.0, state.settings.packIntroDur * 0.7);
      }
      updateTimelineUI(); render();
      showToast(kind === 'photo' ? `Foto für Karte #${state.activeCardIdx + 1} geladen!` : 'Pack-Logo gesetzt!');
    } catch (_) { showToast('Bild konnte nicht geladen werden.'); }
  }

  async function loadBatch(files) {
    const imgs = Array.from(files).filter(f => f.type.startsWith('image/')).slice(0, 6);
    if (!imgs.length) return;
    if (imgs.length > state.cards.length) setPackCount(Math.max(2, imgs.length));
    for (let i = 0; i < imgs.length; i++) {
      try { const { img, url } = await readImage(imgs[i]); state.cards[i].photoImg = img; state.cards[i].thumbUrl = url; } catch (_) {}
    }
    state.activeCardIdx = imgs.length - 1;
    syncCardsStrip(); syncCardFields();
    const timing = R.computeTiming(state.settings, state.cards.length);
    state.currentTime = timing.cardTimings[state.activeCardIdx].start + 0.8;
    updateTimelineUI(); render();
    showToast(`${imgs.length} Fotos auf das Booster-Pack verteilt!`);
  }

  function setupDrop(zone, input, kind) {
    input.addEventListener('change', () => { if (input.files?.[0]) loadImageFile(input.files[0], kind); input.value = ''; });
    ['dragenter', 'dragover'].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.remove('dragover'); }));
    zone.addEventListener('drop', e => { if (e.dataTransfer?.files?.[0]) loadImageFile(e.dataTransfer.files[0], kind); });
  }

  // --- Save / Load JSON ---
  function saveJson() {
    const cleanCards = state.cards.map(({ photoImg, thumbUrl, ...rest }) => rest);
    const blob = new Blob([JSON.stringify({ version: 1, settings: state.settings, cards: cleanCards }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'BoosterPack_Vorlage.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('Vorlage gespeichert!');
  }

  function loadJson(file) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result);
        if (d.settings) state.settings = { ...state.settings, ...d.settings };
        if (Array.isArray(d.cards) && d.cards.length >= 2) {
          state.cards = d.cards.slice(0, 6).map((c, i) => ({
            ...makeCard(i, d.cards.length), ...c,
            photoImg: state.cards[i]?.photoImg || demoArtworks[i % demoArtworks.length].canvas,
            thumbUrl: state.cards[i]?.thumbUrl || demoArtworks[i % demoArtworks.length].thumb
          }));
          state.activeCardIdx = 0;
        }
        state.sfxCacheKey = ''; syncGlobalUI(); syncPackChips(); syncCardsStrip(); syncCardFields(); syncCanvasSize(); updateTimelineUI(); render();
        showToast('Vorlage geladen!');
      } catch (_) { showToast('Ungültige JSON-Datei.'); }
    };
    r.readAsText(file);
  }

  // --- Interactive Pan & Zoom up to 1000% ---
  stageCanvas.addEventListener('pointerdown', e => {
    if (state.isPlaying) return;
    const timing = R.computeTiming(state.settings, state.cards.length);
    const ct = timing.cardTimings[state.activeCardIdx];
    if (ct && (state.currentTime < ct.start || state.currentTime > ct.end)) {
      state.currentTime = ct.start + Math.min(0.8, ct.duration * 0.45);
      updateTimelineUI(); render();
    }
    const c = activeCard();
    stageCanvas.setPointerCapture(e.pointerId);
    state.panDrag = { x: e.clientX, y: e.clientY, ox: c.photoOffsetX, oy: c.photoOffsetY };
  });

  stageCanvas.addEventListener('pointermove', e => {
    if (!state.panDrag) return;
    const c = activeCard();
    const rect = stageCanvas.getBoundingClientRect();
    c.photoOffsetX = Math.max(-50, Math.min(50, Math.round(state.panDrag.ox + ((e.clientX - state.panDrag.x) / rect.width) * 140)));
    c.photoOffsetY = Math.max(-50, Math.min(50, Math.round(state.panDrag.oy + ((e.clientY - state.panDrag.y) / rect.height) * 140)));
    $('photoOffsetXInput').value = c.photoOffsetX; $('photoOffsetXVal').textContent = `${c.photoOffsetX}%`;
    $('photoOffsetYInput').value = c.photoOffsetY; $('photoOffsetYVal').textContent = `${c.photoOffsetY}%`;
    render();
  });
  stageCanvas.addEventListener('pointerup', () => { state.panDrag = null; });
  stageCanvas.addEventListener('pointercancel', () => { state.panDrag = null; });

  stageCanvas.addEventListener('wheel', e => {
    e.preventDefault();
    const c = activeCard();
    const step = c.photoZoom >= 300 ? 20 : 8;
    c.photoZoom = Math.max(100, Math.min(1000, c.photoZoom + (e.deltaY < 0 ? step : -step)));
    $('photoZoomInput').value = c.photoZoom; $('photoZoomVal').textContent = `${c.photoZoom}%`;
    render();
  }, { passive: false });

  function bindUI() {
    setupDrop($('photoDropzone'), $('photoInput'), 'photo');
    setupDrop($('packLogoDropzone'), $('packLogoInput'), 'logo');
    $('batchPhotosInput').addEventListener('change', e => { if (e.target.files?.length) loadBatch(e.target.files); e.target.value = ''; });
    document.querySelectorAll('.pull-chip').forEach(b => b.addEventListener('click', () => { stopPlayback(); setPackCount(Number(b.dataset.count)); }));
    $('resetDemoBtn').addEventListener('click', () => {
      const a = demoArtworks[state.activeCardIdx % demoArtworks.length];
      activeCard().photoImg = a.canvas; activeCard().thumbUrl = a.thumb;
      syncCardsStrip(); syncCardFields(); render();
    });
    $('clearPackLogoBtn').addEventListener('click', () => {
      state.packLogoImg = null; const th = $('packLogoThumb'); th.style.backgroundImage = ''; th.querySelector('.thumb-placeholder').hidden = false; $('clearPackLogoBtn').hidden = true; render();
    });
    $('musicInput').addEventListener('change', async e => {
      const f = e.target.files?.[0]; if (!f) return;
      try {
        const tmp = new (window.AudioContext || window.webkitAudioContext)();
        state.musicBuf = await tmp.decodeAudioData(await f.arrayBuffer()); tmp.close();
        state.musicFile = f; $('musicLabel').textContent = f.name; $('clearMusicBtn').hidden = false; showToast(`Musik geladen: ${f.name}`);
      } catch (_) { showToast('Musik konnte nicht dekodiert werden.'); }
      e.target.value = '';
    });
    $('clearMusicBtn').addEventListener('click', () => { state.musicFile = null; state.musicBuf = null; $('musicLabel').textContent = 'Eigene Musik (optional)'; $('clearMusicBtn').hidden = true; });

    document.querySelectorAll('.theme-card').forEach(b => b.addEventListener('click', () => { state.settings.theme = b.dataset.theme; syncGlobalUI(); render(); }));
    $('testSfxBtn').addEventListener('click', () => { stopPlayback(); state.currentTime = 0; updateTimelineUI(); startPlayback(); });
    $('saveProjectBtn').addEventListener('click', saveJson);
    $('loadProjectBtn').addEventListener('click', () => $('loadProjectInput').click());
    $('loadProjectInput').addEventListener('change', e => { if (e.target.files?.[0]) loadJson(e.target.files[0]); e.target.value = ''; });
    $('exportBtn').addEventListener('click', exportVideo);
    $('cancelExportBtn').addEventListener('click', () => { state.exportCancel = true; });

    $('jumpPackBtn').addEventListener('click', () => { stopPlayback(); state.currentTime = state.settings.packIntroDur * 0.72; updateTimelineUI(); render(); });
    $('jumpTearBtn').addEventListener('click', () => { stopPlayback(); const tm = R.computeTiming(state.settings, state.cards.length); state.currentTime = tm.tearStart + tm.tearDur * 0.5; updateTimelineUI(); render(); });
    $('jumpChaseBtn').addEventListener('click', () => {
      stopPlayback(); const tm = R.computeTiming(state.settings, state.cards.length);
      state.activeCardIdx = state.cards.length - 1; syncCardsStrip(); syncCardFields();
      state.currentTime = tm.cardTimings[state.activeCardIdx].start + 0.9; updateTimelineUI(); render();
    });

    $('playPauseBtn').addEventListener('click', togglePlayback);
    $('stopBtn').addEventListener('click', () => { stopPlayback(); state.currentTime = 0; updateTimelineUI(); render(); });
    $('timelineScrubber').addEventListener('input', e => { stopPlayback(); state.currentTime = parseFloat(e.target.value) || 0; updateTimelineUI(); render(); });

    document.querySelectorAll('.ins-tab').forEach(t => t.addEventListener('click', () => {
      document.querySelectorAll('.ins-tab').forEach(x => x.classList.remove('active'));
      document.querySelectorAll('.inspector-content').forEach(x => x.classList.remove('active'));
      t.classList.add('active'); $(t.dataset.tab).classList.add('active');
    }));

    const bindC = (id, key) => $(id).addEventListener('input', e => { activeCard()[key] = e.target.value; if (key === 'charName') syncCardsStrip(); render(); });
    bindC('charNameInput', 'charName'); bindC('franchiseInput', 'franchise'); bindC('cosplayerInput', 'cosplayer');
    bindC('photoCreditInput', 'photoCredit'); bindC('cardNumInput', 'cardNum'); bindC('badgeTextInput', 'badgeText');
    $('raritySelect').addEventListener('change', e => {
      const c = activeCard(); c.rarity = e.target.value; c.badgeText = RARITY_BADGE[c.rarity] || 'R';
      state.sfxCacheKey = ''; syncCardsStrip(); syncCardFields(); render();
    });
    $('elementSelect').addEventListener('change', e => { activeCard().element = e.target.value; render(); });

    const bindCR = (id, vid, key) => $(id).addEventListener('input', e => { const v = Number(e.target.value); activeCard()[key] = v; $(vid).textContent = `${v}%`; render(); });
    bindCR('photoZoomInput', 'photoZoomVal', 'photoZoom');
    bindCR('photoOffsetXInput', 'photoOffsetXVal', 'photoOffsetX');
    bindCR('photoOffsetYInput', 'photoOffsetYVal', 'photoOffsetY');
    $('resetCropBtn').addEventListener('click', () => { const c = activeCard(); c.photoZoom = 100; c.photoOffsetX = 0; c.photoOffsetY = 0; syncCardFields(); render(); });

    $('packTitleInput').addEventListener('input', e => { state.settings.packTitle = e.target.value; render(); });
    $('packSubtitleInput').addEventListener('input', e => { state.settings.packSubtitle = e.target.value; render(); });

    const bindGR = (id, vid, key, fmt, invSfx) => $(id).addEventListener('input', e => {
      const v = Number(e.target.value); state.settings[key] = v; $(vid).textContent = fmt(v);
      if (invSfx) state.sfxCacheKey = ''; updateTimelineUI(); render();
    });
    $('sfxEnabledInput').addEventListener('change', e => { state.settings.sfxEnabled = e.target.checked; });
    bindGR('sfxVolumeInput', 'sfxVolumeVal', 'sfxVolume', v => `${v}%`, true);
    bindGR('musicVolumeInput', 'musicVolumeVal', 'musicVolume', v => `${v}%`);
    bindGR('foilStrengthInput', 'foilStrengthVal', 'foilStrength', v => `${v}%`);
    bindGR('fogStrengthInput', 'fogStrengthVal', 'fogStrength', v => `${v}%`);
    $('showFogInput').addEventListener('change', e => { state.settings.showFog = e.target.checked; render(); });
    $('showParticlesInput').addEventListener('change', e => { state.settings.showParticles = e.target.checked; render(); });
    $('showRaysInput').addEventListener('change', e => { state.settings.showRays = e.target.checked; render(); });
    $('usePhotoBgInput').addEventListener('change', e => { state.settings.usePhotoBg = e.target.checked; render(); });

    $('aspectSelect').addEventListener('change', e => { const [w, h] = e.target.value.split('x').map(Number); state.settings.width = w; state.settings.height = h; syncCanvasSize(); render(); });
    $('fpsSelect').addEventListener('change', e => { state.settings.fps = Number(e.target.value); });
    $('exportFormatSelect').addEventListener('change', e => { state.settings.exportFormat = e.target.value; updateCodecNote(); });
    bindGR('packIntroDurInput', 'packIntroDurVal', 'packIntroDur', v => `${v.toFixed(1)}s`, true);
    bindGR('cardHoldDurInput', 'cardHoldDurVal', 'cardHoldDur', v => `${v.toFixed(1)}s`, true);
    bindGR('chaseHoldDurInput', 'chaseHoldDurVal', 'chaseHoldDur', v => `${v.toFixed(1)}s`, true);

    // Spacebar Play/Pause + Secret "florian" toggle on Social Media panel in FX & Sound tab
    let secretBuf = '';
    window.addEventListener('keydown', e => {
      const el = document.activeElement;
      const isText = el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes(el.type)));
      if (isText) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlayback(); return; }
      const fxOpen = $('fxTab')?.classList.contains('active');
      if (fxOpen && e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        secretBuf = (secretBuf + e.key.toLowerCase()).slice(-16);
        if (secretBuf.endsWith('florian')) {
          secretBuf = '';
          const panel = $('socialPanel');
          panel.hidden = !panel.hidden;
          showToast(panel.hidden ? 'Social-Media-Fläche ausgeblendet.' : 'Social-Media-Fläche eingeblendet.');
        }
      } else if (!fxOpen) {
        secretBuf = '';
      }
    });

    window.addEventListener('resize', () => { syncCanvasSize(); render(); });
  }

  function init() {
    demoArtworks = R.generateDemoArtworks();
    state.cards = [0, 1, 2, 3].map(i => makeCard(i, 4));
    state.activeCardIdx = 3; // highlight Chase Card fields on start while showing shiny Pack on canvas!
    state.currentTime = state.settings.packIntroDur * 0.78;
    bindUI();
    syncGlobalUI();
    syncPackChips();
    syncCardsStrip();
    syncCardFields();
    syncCanvasSize();
    updateTimelineUI();
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
