/**
 * GachaCard Studio — Multi-Pull Editor, Audio Sync & Video Exporter
 */
(function () {
  'use strict';

  const R = window.GachaRenderer;
  const A = window.GachaAudio;
  const $ = id => document.getElementById(id);

  const stageCanvas = $('stageCanvas');
  const stageCtx = stageCanvas.getContext('2d');
  const canvasWrapper = $('canvasWrapper');

  const SAMPLE_NAMES = [
    'Celestia', 'Astraea', 'Noctis', 'Seraphina', 'Valkyrie',
    'Lyra', 'Kurogane', 'Elysia', 'Vesper', 'Solstice'
  ];
  const SAMPLE_RARITIES = [5, 4, 5, 6, 4, 3, 5, 4, 6, 5];
  const SAMPLE_THEMES = ['astral', 'gothic', 'cyber', 'sakura'];
  const RARITY_COLOR = {
    3: '#38bdf8',
    4: '#c084fc',
    5: '#fbbf24',
    6: 'conic-gradient(#ff6bcb,#fde047,#4ade80,#38bdf8,#c084fc,#ff6bcb)'
  };
  const RARITY_BADGE = { 3: 'R', 4: 'SR', 5: 'SSR', 6: 'UR' };

  let demoPhotoCanvas = null;
  let demoPhotoThumbUrl = '';

  function makeCard(index, base) {
    const r = base ? base.rarity : (SAMPLE_RARITIES[index % SAMPLE_RARITIES.length] || 5);
    return {
      id: `card_${index + 1}_${Math.random().toString(36).slice(2, 6)}`,
      photoImg: (base && base.photoImg) || demoPhotoCanvas,
      thumbUrl: (base && base.thumbUrl) || demoPhotoThumbUrl,
      charName: SAMPLE_NAMES[index % SAMPLE_NAMES.length],
      franchise: base ? base.franchise : 'STARLIGHT CHRONICLES',
      cosplayer: base ? base.cosplayer : '@cosplayer',
      photoCredit: base ? base.photoCredit : '@photo',
      element: base ? base.element : 'star',
      rarity: r,
      badgeText: RARITY_BADGE[r] || 'SSR',
      fakeOut: index === 0 ? true : (r >= 5),
      theme: base ? base.theme : SAMPLE_THEMES[index % SAMPLE_THEMES.length],
      photoZoom: 100,
      photoOffsetX: 0,
      photoOffsetY: 0
    };
  }

  const state = {
    cards: [],
    activeCardIdx: 0,
    backLogoImg: null,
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
      pullCount: 1,
      sfxEnabled: true,
      sfxVolume: 85,
      musicVolume: 45,
      sfxStyle: 'fantasy',
      fxIntensity: 100,
      foilStrength: 65,
      showFog: true,
      fogStrength: 55,
      showRays: true,
      showParticles: true,
      showLightning: true,
      usePhotoBg: true,
      introDur: 1.1,
      chargeDur: 1.9,
      revealDur: 4.0
    }
  };

  function activeCard() {
    if (!state.cards.length) state.cards.push(makeCard(0, null));
    state.activeCardIdx = Math.max(0, Math.min(state.cards.length - 1, state.activeCardIdx));
    return state.cards[state.activeCardIdx];
  }

  function setPullCount(count) {
    count = Math.max(1, Math.min(10, Number(count) || 1));
    state.settings.pullCount = count;
    const base = state.cards[0] || null;
    while (state.cards.length < count) {
      state.cards.push(makeCard(state.cards.length, base));
    }
    if (state.cards.length > count) {
      state.cards.length = count;
    }
    if (state.activeCardIdx >= count) state.activeCardIdx = count - 1;
    state.sfxCacheKey = '';
    syncPullChips();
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
    const w = state.settings.width;
    const h = state.settings.height;
    if (stageCanvas.width !== w || stageCanvas.height !== h) {
      stageCanvas.width = w;
      stageCanvas.height = h;
    }
    const wr = canvasWrapper.getBoundingClientRect();
    const availW = Math.max(120, wr.width - 32);
    const availH = Math.max(120, wr.height - 32);
    const ratio = w / h;
    let dw = availW;
    let dh = dw / ratio;
    if (dh > availH) { dh = availH; dw = dh * ratio; }
    stageCanvas.style.width = `${Math.floor(dw)}px`;
    stageCanvas.style.height = `${Math.floor(dh)}px`;

    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const g = gcd(w, h);
    $('stageDimsLabel').textContent = `${w} × ${h} (${w / g}:${h / g})`;
  }

  function phaseLabel(phase) {
    const map = {
      intro: state.cards.length > 1 ? 'Einzug' : 'Start',
      charge: 'Aufladen',
      flash: 'Whiteout',
      flip: '3D Flip',
      reveal: 'Reveal'
    };
    return map[phase] || 'Vorschau';
  }

  function render() {
    const phase = R.renderFrameAtTime(stageCtx, stageCanvas.width, stageCanvas.height, state, state.currentTime);
    $('phaseBadge').textContent = state.isPlaying ? `▶ ${phaseLabel(phase)}` : phaseLabel(phase);
  }

  function updateTimelineUI() {
    const timing = R.computeTiming(state.settings, state.cards.length);
    const sc = $('timelineScrubber');
    sc.max = timing.totalDuration.toFixed(2);
    sc.value = Math.min(timing.totalDuration, state.currentTime).toFixed(2);

    $('currentTimeLabel').textContent = `${state.currentTime.toFixed(1)}s`;
    $('totalTimeLabel').textContent = `${timing.totalDuration.toFixed(1)}s`;
    $('exportTotalDurLabel').textContent = `${timing.totalDuration.toFixed(1)} s`;

    const pct = (state.currentTime / timing.totalDuration) * 100;
    $('timelinePlayhead').style.left = `${Math.max(0, Math.min(100, pct))}%`;

    const segWrap = $('timelineSegments');
    segWrap.innerHTML = '';
    timing.segments.forEach(seg => {
      const el = document.createElement('div');
      el.className = `tl-seg ${seg.cls}`;
      el.style.flex = String(seg.duration);
      el.textContent = seg.label;
      el.title = `${seg.label} (${seg.duration.toFixed(1)}s)`;
      if (seg.cardIndex != null) {
        const c = state.cards[seg.cardIndex];
        el.style.background = c.rarity >= 6 ? '#db2777' : c.rarity === 5 ? '#b45309' : c.rarity === 4 ? '#7e22ce' : '#0369a1';
        if (seg.cardIndex === state.activeCardIdx) {
          el.style.boxShadow = 'inset 0 0 0 1.5px #fff';
        }
        el.title = `Karte #${seg.cardIndex + 1}: ${c.charName}`;
      }
      el.addEventListener('click', () => {
        stopPlayback();
        if (seg.cardIndex != null) {
          state.activeCardIdx = seg.cardIndex;
          syncCardsStrip();
          syncCardFields();
          const ct = timing.cardTimings[seg.cardIndex];
          state.currentTime = ct.revealStart + Math.min(1.0, ct.revealDur * 0.35);
        } else if (seg.id === 'reveal') {
          state.currentTime = seg.start + 1.0;
        } else {
          state.currentTime = seg.start + seg.duration * 0.25;
        }
        updateTimelineUI();
        render();
      });
      segWrap.appendChild(el);
    });
  }

  function syncPullChips() {
    $('cardCountBadge').textContent = String(state.cards.length);
    document.querySelectorAll('.pull-chip').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.count) === state.cards.length);
    });
  }

  function syncCardsStrip() {
    const strip = $('cardsStrip');
    strip.innerHTML = '';
    state.cards.forEach((c, idx) => {
      const slot = document.createElement('div');
      slot.className = 'card-slot';
      if (idx === state.activeCardIdx) slot.classList.add('active');

      const th = document.createElement('div');
      th.className = 'card-slot-thumb';
      if (c.thumbUrl) th.style.backgroundImage = `url("${c.thumbUrl}")`;

      const meta = document.createElement('div');
      meta.className = 'card-slot-meta';
      const name = document.createElement('div');
      name.className = 'card-slot-name';
      name.textContent = `${idx + 1}. ${c.charName || 'Card'}`;
      const sub = document.createElement('div');
      sub.className = 'card-slot-sub';
      sub.textContent = `${RARITY_BADGE[c.rarity] || 'SSR'} · ${c.theme}`;
      meta.appendChild(name);
      meta.appendChild(sub);

      const dot = document.createElement('span');
      dot.className = 'card-slot-dot';
      dot.style.background = RARITY_COLOR[c.rarity] || '#fbbf24';

      slot.appendChild(th);
      slot.appendChild(meta);
      slot.appendChild(dot);

      slot.addEventListener('click', () => {
        stopPlayback();
        state.activeCardIdx = idx;
        syncCardsStrip();
        syncCardFields();
        const timing = R.computeTiming(state.settings, state.cards.length);
        const ct = timing.cardTimings[idx];
        if (ct) state.currentTime = ct.revealStart + Math.min(1.0, ct.revealDur * 0.35);
        updateTimelineUI();
        render();
      });

      strip.appendChild(slot);
    });
  }

  function syncCardFields() {
    const c = activeCard();
    $('photoThumb').style.backgroundImage = c.thumbUrl ? `url("${c.thumbUrl}")` : '';
    document.querySelectorAll('.rarity-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.rarity) === Number(c.rarity)));
    document.querySelectorAll('.theme-card').forEach(b => b.classList.toggle('active', b.dataset.theme === c.theme));
    $('fakeOutInput').checked = !!c.fakeOut;
    $('charNameInput').value = c.charName;
    $('franchiseInput').value = c.franchise;
    $('cosplayerInput').value = c.cosplayer;
    $('photoCreditInput').value = c.photoCredit;
    $('elementSelect').value = c.element;
    $('badgeTextInput').value = c.badgeText;
    $('photoZoomInput').value = c.photoZoom; $('photoZoomVal').textContent = `${c.photoZoom}%`;
    $('photoOffsetXInput').value = c.photoOffsetX; $('photoOffsetXVal').textContent = `${c.photoOffsetX}%`;
    $('photoOffsetYInput').value = c.photoOffsetY; $('photoOffsetYVal').textContent = `${c.photoOffsetY}%`;
  }

  function syncGlobalUI() {
    const s = state.settings;
    $('sfxEnabledInput').checked = !!s.sfxEnabled;
    $('sfxVolumeInput').value = s.sfxVolume; $('sfxVolumeVal').textContent = `${s.sfxVolume}%`;
    $('musicVolumeInput').value = s.musicVolume; $('musicVolumeVal').textContent = `${s.musicVolume}%`;
    $('sfxStyleSelect').value = s.sfxStyle;
    $('fxIntensityInput').value = s.fxIntensity; $('fxIntensityVal').textContent = `${s.fxIntensity}%`;
    $('foilStrengthInput').value = s.foilStrength; $('foilStrengthVal').textContent = `${s.foilStrength}%`;
    $('fogStrengthInput').value = s.fogStrength; $('fogStrengthVal').textContent = `${s.fogStrength}%`;
    $('showFogInput').checked = !!s.showFog;
    $('showRaysInput').checked = !!s.showRays;
    $('showParticlesInput').checked = !!s.showParticles;
    $('showLightningInput').checked = !!s.showLightning;
    $('usePhotoBgInput').checked = !!s.usePhotoBg;
    $('aspectSelect').value = `${s.width}x${s.height}`;
    $('fpsSelect').value = String(s.fps);
    $('exportFormatSelect').value = s.exportFormat;
    $('introDurInput').value = s.introDur; $('introDurVal').textContent = `${s.introDur.toFixed(1)}s`;
    $('chargeDurInput').value = s.chargeDur; $('chargeDurVal').textContent = `${s.chargeDur.toFixed(1)}s`;
    $('revealDurInput').value = s.revealDur; $('revealDurVal').textContent = `${s.revealDur.toFixed(1)}s`;
    updateCodecNote();
  }

  // --- Audio Synthesis Cache & Live Playback ---
  function getSfxCacheKey() {
    const s = state.settings;
    const cardKey = state.cards.map(c => `${c.rarity}:${c.fakeOut ? 1 : 0}`).join(',');
    return [s.introDur, s.chargeDur, s.revealDur, s.sfxStyle, s.sfxVolume, cardKey].join('|');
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
    state.liveSfxSrc = null;
    state.liveMusicSrc = null;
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
      const sfxBuf = await ensureSfxBuffer();
      if (sfxBuf && state.isPlaying) {
        const src = ctx.createBufferSource();
        src.buffer = sfxBuf;
        src.connect(ctx.destination);
        src.start(0, Math.max(0, Math.min(sfxBuf.duration - 0.05, offsetSec)));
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
    $('playIcon').hidden = true;
    $('pauseIcon').hidden = false;
    startLiveAudio(state.currentTime);

    const tick = now => {
      if (!state.isPlaying) return;
      const dt = (now - state.lastFrameTs) / 1000;
      state.lastFrameTs = now;
      state.currentTime += dt;
      const info = R.computeTiming(state.settings, state.cards.length);
      if (state.currentTime >= info.totalDuration) {
        state.currentTime = info.totalDuration;
        render();
        updateTimelineUI();
        stopPlayback();
        return;
      }
      render();
      updateTimelineUI();
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function stopPlayback() {
    state.isPlaying = false;
    if (state.rafId) { cancelAnimationFrame(state.rafId); state.rafId = null; }
    stopLiveAudio();
    $('playIcon').hidden = false;
    $('pauseIcon').hidden = true;
    render();
  }

  function togglePlayback() {
    if (state.isPlaying) stopPlayback();
    else startPlayback();
  }

  // --- Offline Frame-by-Frame Video Export (WebCodecs + Mp4Muxer) with MediaRecorder Fallback ---
  function hasWebCodecs() {
    return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined' && typeof window.Mp4Muxer !== 'undefined';
  }

  async function pickWebCodecsVideoConfig(w, h, fps) {
    if (!hasWebCodecs()) return null;
    const evenW = w & ~1;
    const evenH = h & ~1;
    const bitrate = evenW * evenH >= 3840 * 2160 ? 28_000_000 : evenW * evenH >= 1080 * 1920 ? 12_000_000 : 8_000_000;
    const codecs = (evenW * evenH > 1920 * 1080)
      ? ['avc1.640033', 'avc1.640034', 'avc1.4d0033', 'avc1.420033', 'avc1.640032']
      : ['avc1.640028', 'avc1.4d0028', 'avc1.420028', 'avc1.42001f'];

    for (const codec of codecs) {
      const cfg = {
        codec,
        width: evenW,
        height: evenH,
        bitrate,
        framerate: fps
      };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res && res.supported) return res.config || cfg;
      } catch (_) {}
    }
    return null;
  }

  async function pickWebCodecsAudioConfig() {
    if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return null;
    const candidates = [
      { muxCodec: 'aac', codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192_000 },
      { muxCodec: 'aac', codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 192_000 },
      { muxCodec: 'opus', codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 }
    ];
    for (const c of candidates) {
      try {
        const res = await AudioEncoder.isConfigSupported({
          codec: c.codec,
          sampleRate: c.sampleRate,
          numberOfChannels: c.numberOfChannels,
          bitrate: c.bitrate
        });
        if (res && res.supported) return c;
      } catch (_) {}
    }
    return null;
  }

  async function buildMixedAudioBuffer(timing, sampleRate) {
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return null;
    const length = Math.max(1, Math.ceil(timing.totalDuration * sampleRate));
    const offline = new OfflineCtx(2, length, sampleRate);
    let hasAny = false;

    if (state.settings.sfxEnabled) {
      A.scheduleGachaSfx(offline, offline.destination, timing, state.settings, state.cards);
      hasAny = true;
    }
    if (state.musicBuf) {
      const mSrc = offline.createBufferSource();
      mSrc.buffer = state.musicBuf;
      const mg = offline.createGain();
      mg.gain.value = (state.settings.musicVolume ?? 45) / 100;
      mSrc.connect(mg);
      mg.connect(offline.destination);
      mSrc.start(0);
      hasAny = true;
    }
    if (!hasAny) return null;
    return await offline.startRendering();
  }

  async function encodeAudioBufferOffline(audioEncoder, audioBuf) {
    const numChannels = audioBuf.numberOfChannels;
    const sampleRate = audioBuf.sampleRate;
    const totalFrames = audioBuf.length;
    const chunkSize = 1024;
    const channels = [];
    for (let ch = 0; ch < numChannels; ch++) channels.push(audioBuf.getChannelData(ch));

    for (let offset = 0; offset < totalFrames; offset += chunkSize) {
      if (state.exportCancel) return;
      const frames = Math.min(chunkSize, totalFrames - offset);
      const planar = new Float32Array(frames * numChannels);
      for (let ch = 0; ch < numChannels; ch++) {
        planar.set(channels[ch].subarray(offset, offset + frames), ch * frames);
      }
      const data = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: frames,
        numberOfChannels: numChannels,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar
      });
      audioEncoder.encode(data);
      data.close();

      while (audioEncoder.encodeQueueSize > 16) {
        await new Promise(r => setTimeout(r, 4));
      }
    }
  }

  function pickMimeType(pref) {
    const mp4 = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E', 'video/mp4'];
    const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'];
    let list = [...mp4, ...webm];
    if (pref === 'webm') list = webm;
    if (pref === 'mp4') list = [...mp4, ...webm];
    if (typeof MediaRecorder === 'undefined') return '';
    return list.find(m => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
  }

  function updateCodecNote() {
    const el = $('codecSupportNote');
    if (state.settings.exportFormat !== 'webm' && hasWebCodecs()) {
      el.textContent = 'Export: Offline Frame-für-Frame MP4 (WebCodecs, 100 % flüssig)';
      return;
    }
    const mime = pickMimeType(state.settings.exportFormat);
    if (!mime) {
      el.textContent = 'Kein Video-Codec verfügbar.';
      return;
    }
    const ext = mime.startsWith('video/mp4') ? 'MP4' : 'WebM';
    el.textContent = `Export: Echtzeit ${ext} (${mime.split(';')[0]}) + Sound`;
  }

  function downloadBlob(blob, ext) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const tag = state.cards.length > 1 ? `${state.cards.length}x_Pull` : (activeCard().charName || 'Card').replace(/\W+/g, '_');
    a.href = url;
    a.download = `Gacha_${tag}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast(`Fertig! ${a.download} (${(blob.size / (1024 * 1024)).toFixed(1)} MB)`);
  }

  async function exportVideoWebCodecs(w, h, fps, timing) {
    const videoCfg = await pickWebCodecsVideoConfig(w, h, fps);
    if (!videoCfg) return false;

    const wantAudio = state.settings.sfxEnabled || !!state.musicBuf;
    const audioCfg = wantAudio ? await pickWebCodecsAudioConfig() : null;

    const modal = $('exportModal');
    const fill = $('exportProgressFill');
    const pctEl = $('exportProgressPct');
    const timeEl = $('exportProgressTime');
    const statusEl = $('exportModalStatus');

    state.exportCancel = false;
    modal.hidden = false;
    fill.style.width = '0%';
    pctEl.textContent = '0%';
    const totalFrames = Math.max(1, Math.ceil(timing.totalDuration * fps));
    timeEl.textContent = `Frame 0 / ${totalFrames}`;
    statusEl.textContent = `Offline-Export (100 % flüssig): ${videoCfg.width}×${videoCfg.height} @ ${fps} fps…`;

    const target = new window.Mp4Muxer.ArrayBufferTarget();
    const muxOpts = {
      target,
      video: { codec: 'avc', width: videoCfg.width, height: videoCfg.height },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    };
    if (audioCfg) {
      muxOpts.audio = {
        codec: audioCfg.muxCodec,
        numberOfChannels: audioCfg.numberOfChannels,
        sampleRate: audioCfg.sampleRate
      };
    }

    const muxer = new window.Mp4Muxer.Muxer(muxOpts);
    let encodeError = null;

    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: err => { encodeError = err; }
    });
    videoEncoder.configure(videoCfg);

    let audioEncoder = null;
    if (audioCfg) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: err => { encodeError = err; }
      });
      audioEncoder.configure({
        codec: audioCfg.codec,
        sampleRate: audioCfg.sampleRate,
        numberOfChannels: audioCfg.numberOfChannels,
        bitrate: audioCfg.bitrate
      });

      statusEl.textContent = 'Synthetisiere & enkodiere Audiospur…';
      await new Promise(r => setTimeout(r, 0));
      const mixedBuf = await buildMixedAudioBuffer(timing, audioCfg.sampleRate);
      if (mixedBuf && !state.exportCancel) {
        await encodeAudioBufferOffline(audioEncoder, mixedBuf);
      }
      if (audioEncoder.state === 'configured') await audioEncoder.flush();
    }

    const expCanvas = document.createElement('canvas');
    expCanvas.width = videoCfg.width;
    expCanvas.height = videoCfg.height;
    const expCtx = expCanvas.getContext('2d');
    const frameDurationUs = Math.round(1_000_000 / fps);
    const keyframeEvery = Math.max(15, fps * 2);

    const startWall = performance.now();
    for (let i = 0; i < totalFrames; i++) {
      if (state.exportCancel || encodeError) break;

      const tSec = i / fps;
      R.renderFrameAtTime(expCtx, expCanvas.width, expCanvas.height, state, tSec);

      const frame = new VideoFrame(expCanvas, {
        timestamp: Math.round((i * 1_000_000) / fps),
        duration: frameDurationUs
      });
      videoEncoder.encode(frame, { keyFrame: i % keyframeEvery === 0 });
      frame.close();

      // Backpressure so memory stays low even on 4K slow machines
      while (videoEncoder.encodeQueueSize > 6) {
        await new Promise(r => setTimeout(r, 6));
      }

      // Update UI & mirror preview every frame (yield to browser so Cancel & progress bar stay responsive)
      if (i % 2 === 0 || i === totalFrames - 1) {
        stageCtx.drawImage(expCanvas, 0, 0, stageCanvas.width, stageCanvas.height);
        const pct = ((i + 1) / totalFrames) * 100;
        const elapsed = (performance.now() - startWall) / 1000;
        const rate = elapsed > 0.2 ? ((i + 1) / elapsed).toFixed(1) : '…';
        fill.style.width = `${pct.toFixed(1)}%`;
        pctEl.textContent = `${Math.round(pct)}%`;
        timeEl.textContent = `Frame ${i + 1} / ${totalFrames} (${rate} fps)`;
        statusEl.textContent = `Rendere ${videoCfg.width}×${videoCfg.height} @ ${fps} fps (Offline MP4)…`;
        await new Promise(r => setTimeout(r, 0));
      }
    }

    if (videoEncoder.state === 'configured') {
      try { await videoEncoder.flush(); } catch (e) { encodeError = encodeError || e; }
      videoEncoder.close();
    }
    if (audioEncoder && audioEncoder.state === 'configured') {
      try { audioEncoder.close(); } catch (_) {}
    }

    modal.hidden = true;
    render();

    if (state.exportCancel) {
      showToast('Export abgebrochen.');
      return true;
    }
    if (encodeError) {
      console.warn('WebCodecs export failed, falling back to MediaRecorder:', encodeError);
      showToast('WebCodecs-Fehler — wechsle auf MediaRecorder-Fallback.');
      return false;
    }

    muxer.finalize();
    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    downloadBlob(blob, 'mp4');
    return true;
  }

  async function exportVideoMediaRecorder(w, h, fps, timing) {
    if (typeof MediaRecorder === 'undefined') {
      showToast('Video-Export wird in diesem Browser nicht unterstützt.');
      return;
    }
    const mimeType = pickMimeType(state.settings.exportFormat);
    if (!mimeType) { showToast('Kein unterstützter Video-Codec gefunden.'); return; }
    const ext = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';

    const expCanvas = document.createElement('canvas');
    expCanvas.width = w;
    expCanvas.height = h;
    const expCtx = expCanvas.getContext('2d');
    R.renderFrameAtTime(expCtx, w, h, state, 0);

    const stream = expCanvas.captureStream(fps);
    let audioCtx = null;
    const audioSources = [];

    if (state.settings.sfxEnabled || state.musicBuf) {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioCtx();
        const dest = audioCtx.createMediaStreamDestination();
        if (state.settings.sfxEnabled) {
          const sfxBuf = await ensureSfxBuffer();
          if (sfxBuf) {
            const sSrc = audioCtx.createBufferSource();
            sSrc.buffer = sfxBuf;
            sSrc.connect(dest);
            audioSources.push(sSrc);
          }
        }
        if (state.musicBuf) {
          const mSrc = audioCtx.createBufferSource();
          mSrc.buffer = state.musicBuf;
          const mg = audioCtx.createGain();
          mg.gain.value = (state.settings.musicVolume ?? 45) / 100;
          mSrc.connect(mg); mg.connect(dest);
          audioSources.push(mSrc);
        }
        dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
      } catch (err) {
        console.warn('Audio mixing failed:', err);
        showToast('Ton konnte nicht gemischt werden — exportiere ohne Audio.');
      }
    }

    const bitrate = w * h >= 3840 * 2160 ? 28_000_000 : w * h >= 1080 * 1920 ? 12_000_000 : 8_000_000;
    let recorder;
    try { recorder = new MediaRecorder(stream, { videoBitsPerSecond: bitrate, mimeType }); }
    catch (_) { recorder = new MediaRecorder(stream); }

    const chunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    const modal = $('exportModal');
    const fill = $('exportProgressFill');
    const pctEl = $('exportProgressPct');
    const timeEl = $('exportProgressTime');
    state.exportCancel = false;
    modal.hidden = false;
    $('exportModalStatus').textContent = `Echtzeit-Fallback: ${w}×${h} @ ${fps} fps (${ext.toUpperCase()})…`;

    const finished = new Promise(r => { recorder.onstop = r; });
    recorder.start(120);
    audioSources.forEach(s => s.start(0));

    const startWall = performance.now();
    await new Promise(resolve => {
      function step(now) {
        if (state.exportCancel) { resolve(); return; }
        const elapsed = (now - startWall) / 1000;
        const clamped = Math.min(timing.totalDuration, elapsed);
        R.renderFrameAtTime(expCtx, w, h, state, clamped);
        stageCtx.drawImage(expCanvas, 0, 0, stageCanvas.width, stageCanvas.height);

        const pct = Math.min(100, (clamped / timing.totalDuration) * 100);
        fill.style.width = `${pct.toFixed(1)}%`;
        pctEl.textContent = `${Math.round(pct)}%`;
        timeEl.textContent = `${clamped.toFixed(1)}s / ${timing.totalDuration.toFixed(1)}s`;
        if (elapsed >= timing.totalDuration + 0.12) { resolve(); return; }
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });

    try { recorder.stop(); } catch (_) {}
    audioSources.forEach(s => { try { s.stop(); } catch (_) {} });
    await finished;
    if (audioCtx) { try { audioCtx.close(); } catch (_) {} }
    stream.getTracks().forEach(t => t.stop());

    modal.hidden = true;
    render();
    if (state.exportCancel) { showToast('Export abgebrochen.'); return; }

    downloadBlob(new Blob(chunks, { type: mimeType || 'video/webm' }), ext);
  }

  async function exportVideo() {
    stopPlayback();
    const w = state.settings.width;
    const h = state.settings.height;
    const fps = state.settings.fps;
    const timing = R.computeTiming(state.settings, state.cards.length);

    if (state.settings.exportFormat !== 'webm' && hasWebCodecs()) {
      const done = await exportVideoWebCodecs(w, h, fps, timing);
      if (done) return;
    }
    await exportVideoMediaRecorder(w, h, fps, timing);
  }

  // --- Photo & Logo Loading ---
  function readImageAsObj(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => resolve({ img, url: reader.result });
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function loadImageFile(file, kind) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Bitte eine Bilddatei (JPG, PNG, WebP) wählen.');
      return;
    }
    try {
      const { img, url } = await readImageAsObj(file);
      if (kind === 'photo') {
        const c = activeCard();
        c.photoImg = img;
        c.thumbUrl = url;
        syncCardsStrip();
        syncCardFields();
        const timing = R.computeTiming(state.settings, state.cards.length);
        const ct = timing.cardTimings[state.activeCardIdx];
        if (ct) state.currentTime = ct.revealStart + 1.0;
        updateTimelineUI();
      } else {
        state.backLogoImg = img;
        const th = $('backLogoThumb');
        th.style.backgroundImage = `url("${url}")`;
        th.querySelector('.thumb-placeholder').hidden = true;
        $('clearBackLogoBtn').hidden = false;
        state.currentTime = 0.2;
        updateTimelineUI();
      }
      render();
      showToast(kind === 'photo' ? `Foto für Karte #${state.activeCardIdx + 1} geladen!` : 'Rückseiten-Logo gesetzt!');
    } catch (_) {
      showToast('Bild konnte nicht geladen werden.');
    }
  }

  async function loadBatchPhotos(fileList) {
    const files = Array.from(fileList).filter(f => f.type.startsWith('image/')).slice(0, 10);
    if (!files.length) return;
    if (files.length > state.cards.length) {
      setPullCount(files.length);
    }
    for (let i = 0; i < files.length; i++) {
      try {
        const { img, url } = await readImageAsObj(files[i]);
        state.cards[i].photoImg = img;
        state.cards[i].thumbUrl = url;
      } catch (_) {}
    }
    state.activeCardIdx = 0;
    syncCardsStrip();
    syncCardFields();
    const timing = R.computeTiming(state.settings, state.cards.length);
    state.currentTime = timing.cardTimings[0].revealStart + 1.0;
    updateTimelineUI();
    render();
    showToast(`${files.length} Fotos auf Karten verteilt!`);
  }

  function setupDropzone(zone, input, kind) {
    input.addEventListener('change', () => {
      if (input.files?.[0]) loadImageFile(input.files[0], kind);
      input.value = '';
    });
    ['dragenter', 'dragover'].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.remove('dragover'); }));
    zone.addEventListener('drop', e => {
      const f = e.dataTransfer?.files?.[0];
      if (f) loadImageFile(f, kind);
    });
  }

  function loadDemo() {
    demoPhotoCanvas = R.generateDemoPhoto();
    demoPhotoThumbUrl = demoPhotoCanvas.toDataURL('image/jpeg', 0.72);
    state.cards = [makeCard(0, null)];
    state.activeCardIdx = 0;
    state.settings.pullCount = 1;
    const timing = R.computeTiming(state.settings, 1);
    state.currentTime = timing.cardTimings[0].revealStart + 1.15;
    syncPullChips();
    syncCardsStrip();
    syncCardFields();
    updateTimelineUI();
    render();
  }

  // --- Drag-to-Pan & Wheel Zoom on active card ---
  stageCanvas.addEventListener('pointerdown', e => {
    if (state.isPlaying) return;
    const timing = R.computeTiming(state.settings, state.cards.length);
    const ct = timing.cardTimings[state.activeCardIdx];
    if (ct && (state.currentTime < ct.revealStart || state.currentTime > ct.end)) {
      state.currentTime = ct.revealStart + 1.0;
      updateTimelineUI();
      render();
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

  // --- Save / Load JSON Templates ---
  function saveJson() {
    const cleanCards = state.cards.map(({ photoImg, thumbUrl, ...rest }) => rest);
    const blob = new Blob([JSON.stringify({ version: 2, settings: state.settings, cards: cleanCards }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `GachaCard_${state.cards.length}x_Vorlage.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('Vorlage gespeichert!');
  }

  function loadJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (data.settings) state.settings = { ...state.settings, ...data.settings };
        if (Array.isArray(data.cards) && data.cards.length) {
          state.cards = data.cards.map((c, idx) => ({
            ...makeCard(idx, null),
            ...c,
            photoImg: state.cards[idx]?.photoImg || demoPhotoCanvas,
            thumbUrl: state.cards[idx]?.thumbUrl || demoPhotoThumbUrl
          }));
          state.settings.pullCount = state.cards.length;
          state.activeCardIdx = 0;
        }
        state.sfxCacheKey = '';
        syncGlobalUI();
        syncPullChips();
        syncCardsStrip();
        syncCardFields();
        syncCanvasSize();
        updateTimelineUI();
        render();
        showToast('Vorlage geladen!');
      } catch (_) {
        showToast('Ungültige JSON-Datei.');
      }
    };
    reader.readAsText(file);
  }

  function bindUI() {
    setupDropzone($('photoDropzone'), $('photoInput'), 'photo');
    setupDropzone($('backLogoDropzone'), $('backLogoInput'), 'logo');

    $('batchPhotosInput').addEventListener('change', e => {
      if (e.target.files?.length) loadBatchPhotos(e.target.files);
      e.target.value = '';
    });

    document.querySelectorAll('.pull-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        stopPlayback();
        setPullCount(Number(btn.dataset.count));
        if (state.cards.length > 1) {
          state.currentTime = state.settings.introDur * 0.45;
          updateTimelineUI();
          render();
          showToast(`${state.cards.length}× Pull aktiviert — alle Karten fliegen aus jeder Richtung rein!`);
        }
      });
    });

    $('resetDemoBtn').addEventListener('click', () => {
      const c = activeCard();
      c.photoImg = demoPhotoCanvas;
      c.thumbUrl = demoPhotoThumbUrl;
      syncCardsStrip();
      syncCardFields();
      render();
    });

    $('clearBackLogoBtn').addEventListener('click', () => {
      state.backLogoImg = null;
      const th = $('backLogoThumb');
      th.style.backgroundImage = '';
      th.querySelector('.thumb-placeholder').hidden = false;
      $('clearBackLogoBtn').hidden = true;
      render();
    });

    $('musicInput').addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const arr = await f.arrayBuffer();
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const tmp = new AudioCtx();
        state.musicBuf = await tmp.decodeAudioData(arr);
        tmp.close();
        state.musicFile = f;
        $('musicLabel').textContent = f.name;
        $('clearMusicBtn').hidden = false;
        showToast(`Musik geladen: ${f.name}`);
      } catch (_) {
        showToast('Musik-Datei konnte nicht dekodiert werden.');
      }
      e.target.value = '';
    });

    $('clearMusicBtn').addEventListener('click', () => {
      state.musicFile = null;
      state.musicBuf = null;
      $('musicLabel').textContent = 'Eigene Musik (optional)';
      $('clearMusicBtn').hidden = true;
    });

    // Per-card Rarity & Theme
    document.querySelectorAll('.rarity-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const c = activeCard();
        c.rarity = Number(btn.dataset.rarity);
        c.badgeText = RARITY_BADGE[c.rarity] || 'SSR';
        state.sfxCacheKey = '';
        syncCardFields();
        syncCardsStrip();
        updateTimelineUI();
        render();
      });
    });

    document.querySelectorAll('.theme-card').forEach(cardEl => {
      cardEl.addEventListener('click', () => {
        activeCard().theme = cardEl.dataset.theme;
        syncCardFields();
        syncCardsStrip();
        render();
      });
    });

    $('fakeOutInput').addEventListener('change', e => {
      activeCard().fakeOut = e.target.checked;
      state.sfxCacheKey = '';
    });

    // Top Actions
    $('testSfxBtn').addEventListener('click', () => {
      stopPlayback();
      state.currentTime = 0;
      updateTimelineUI();
      startPlayback();
    });
    $('saveProjectBtn').addEventListener('click', saveJson);
    $('loadProjectBtn').addEventListener('click', () => $('loadProjectInput').click());
    $('loadProjectInput').addEventListener('change', e => {
      if (e.target.files?.[0]) loadJson(e.target.files[0]);
      e.target.value = '';
    });
    $('exportBtn').addEventListener('click', exportVideo);
    $('cancelExportBtn').addEventListener('click', () => { state.exportCancel = true; });

    $('jumpRevealBtn').addEventListener('click', () => {
      stopPlayback();
      const timing = R.computeTiming(state.settings, state.cards.length);
      const ct = timing.cardTimings[state.activeCardIdx] || timing.cardTimings[0];
      state.currentTime = ct.revealStart + 1.05;
      updateTimelineUI();
      render();
    });

    // Timeline
    $('playPauseBtn').addEventListener('click', togglePlayback);
    $('stopBtn').addEventListener('click', () => {
      stopPlayback();
      state.currentTime = 0;
      updateTimelineUI();
      render();
    });
    $('timelineScrubber').addEventListener('input', e => {
      stopPlayback();
      state.currentTime = parseFloat(e.target.value) || 0;
      updateTimelineUI();
      render();
    });

    // Inspector Tabs
    document.querySelectorAll('.ins-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.ins-tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.inspector-content').forEach(c => c.classList.remove('active'));
        tab.classList.add('active');
        $(tab.dataset.tab).classList.add('active');
      });
    });

    // Per-card text fields
    const bindCardText = (id, key) => $(id).addEventListener('input', e => {
      activeCard()[key] = e.target.value;
      if (key === 'charName') syncCardsStrip();
      render();
    });
    bindCardText('charNameInput', 'charName');
    bindCardText('franchiseInput', 'franchise');
    bindCardText('cosplayerInput', 'cosplayer');
    bindCardText('photoCreditInput', 'photoCredit');
    bindCardText('badgeTextInput', 'badgeText');
    $('elementSelect').addEventListener('change', e => { activeCard().element = e.target.value; render(); });

    const bindCardRange = (id, valId, key) => {
      $(id).addEventListener('input', e => {
        const v = Number(e.target.value);
        activeCard()[key] = v;
        $(valId).textContent = `${v}%`;
        render();
      });
    };
    bindCardRange('photoZoomInput', 'photoZoomVal', 'photoZoom');
    bindCardRange('photoOffsetXInput', 'photoOffsetXVal', 'photoOffsetX');
    bindCardRange('photoOffsetYInput', 'photoOffsetYVal', 'photoOffsetY');
    $('resetCropBtn').addEventListener('click', () => {
      const c = activeCard();
      c.photoZoom = 100; c.photoOffsetX = 0; c.photoOffsetY = 0;
      syncCardFields();
      render();
    });

    // Global FX & Sound
    const bindGlobalRange = (id, valId, key, fmt, invalidateSfx) => {
      $(id).addEventListener('input', e => {
        const v = Number(e.target.value);
        state.settings[key] = v;
        $(valId).textContent = fmt(v);
        if (invalidateSfx) state.sfxCacheKey = '';
        updateTimelineUI();
        render();
      });
    };
    $('sfxEnabledInput').addEventListener('change', e => { state.settings.sfxEnabled = e.target.checked; });
    bindGlobalRange('sfxVolumeInput', 'sfxVolumeVal', 'sfxVolume', v => `${v}%`, true);
    bindGlobalRange('musicVolumeInput', 'musicVolumeVal', 'musicVolume', v => `${v}%`);
    $('sfxStyleSelect').addEventListener('change', e => { state.settings.sfxStyle = e.target.value; state.sfxCacheKey = ''; });
    bindGlobalRange('fxIntensityInput', 'fxIntensityVal', 'fxIntensity', v => `${v}%`);
    bindGlobalRange('foilStrengthInput', 'foilStrengthVal', 'foilStrength', v => `${v}%`);
    bindGlobalRange('fogStrengthInput', 'fogStrengthVal', 'fogStrength', v => `${v}%`);
    $('showFogInput').addEventListener('change', e => { state.settings.showFog = e.target.checked; render(); });
    $('showRaysInput').addEventListener('change', e => { state.settings.showRays = e.target.checked; render(); });
    $('showParticlesInput').addEventListener('change', e => { state.settings.showParticles = e.target.checked; render(); });
    $('showLightningInput').addEventListener('change', e => { state.settings.showLightning = e.target.checked; render(); });
    $('usePhotoBgInput').addEventListener('change', e => { state.settings.usePhotoBg = e.target.checked; render(); });

    // Video settings
    $('aspectSelect').addEventListener('change', e => {
      const [w, h] = e.target.value.split('x').map(Number);
      state.settings.width = w; state.settings.height = h;
      syncCanvasSize(); render();
    });
    $('fpsSelect').addEventListener('change', e => { state.settings.fps = Number(e.target.value); });
    $('exportFormatSelect').addEventListener('change', e => { state.settings.exportFormat = e.target.value; updateCodecNote(); });
    bindGlobalRange('introDurInput', 'introDurVal', 'introDur', v => `${v.toFixed(1)}s`, true);
    bindGlobalRange('chargeDurInput', 'chargeDurVal', 'chargeDur', v => `${v.toFixed(1)}s`, true);
    bindGlobalRange('revealDurInput', 'revealDurVal', 'revealDur', v => `${v.toFixed(1)}s`, true);

    let secretBuf = '';
    window.addEventListener('keydown', e => {
      const el = document.activeElement;
      const isTextInput = el && (
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes(el.type))
      );
      if (isTextInput) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlayback(); return; }

      // Secret toggle for Social Media panel when "FX & Sound" tab is open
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
    bindUI();
    syncGlobalUI();
    syncCanvasSize();
    loadDemo();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
