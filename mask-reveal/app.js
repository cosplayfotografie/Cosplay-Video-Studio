/**
 * MaskReveal Studio — Interactive Editor, Timeline & Video Exporter
 */
(function () {
  'use strict';

  const R = window.MaskRenderer;

  // --- Application State ---
  const state = {
    mode: 'edit', // 'edit' | 'preview'
    tool: 'radial', // 'linear' | 'radial' | 'brush' | 'select'
    beforeImg: null,
    afterImg: null,
    beforeDataUrl: null,
    afterDataUrl: null,
    audioFile: null,
    audioUrl: null,
    audioEl: null,
    masks: [],
    selectedMaskId: null,
    peekAfter: false,
    isPlaying: false,
    currentTime: 0,
    lastFrameTs: 0,
    rafId: null,
    exportCancel: false,
    drag: null, // active pointer drag context
    settings: {
      width: 720,
      height: 1280,
      fps: 30,
      exportFormat: 'auto',
      fitMode: 'cover',
      revealMode: 'reference', // 'reference' | 'progressive'
      frameStyle: 'exif-bar',  // 'exif-bar' | 'full'
      barHeight: 16,
      exifLine1: 'Shot on ILCE-7M4 SONY',
      exifLine2: '88mm  f/4.5  1/640s  ISO250',
      labelSize: 5.6,
      labelColor: '#ffffff',
      labelGlow: true,
      showGuides: true,
      showPins: true,
      showCursor: true,
      introDuration: 0,
      afterDuration: 4.0,
      transition: 'cut',
      transitionDuration: 0.6
    }
  };

  // --- DOM Helpers ---
  const $ = id => document.getElementById(id);
  const stageCanvas = $('stageCanvas');
  const stageCtx = stageCanvas.getContext('2d');
  const canvasFrame = $('canvasFrame');
  const canvasWrapper = $('canvasWrapper');
  const brushCursorPreview = $('brushCursorPreview');

  let toastTimer = null;
  function showToast(msg, ms = 2800) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  function uid() {
    return 'm_' + Math.random().toString(36).slice(2, 9) + '_' + Date.now().toString(36);
  }

  function getSelectedMask() {
    return state.masks.find(m => m.id === state.selectedMaskId) || null;
  }

  // --- Responsive Canvas Sizing ---
  function syncCanvasSize() {
    const w = state.settings.width;
    const h = state.settings.height;
    if (stageCanvas.width !== w || stageCanvas.height !== h) {
      stageCanvas.width = w;
      stageCanvas.height = h;
    }

    const wrapRect = canvasWrapper.getBoundingClientRect();
    const availW = Math.max(120, wrapRect.width - 32);
    const availH = Math.max(120, wrapRect.height - 32);
    const ratio = w / h;
    let dispW = availW;
    let dispH = dispW / ratio;
    if (dispH > availH) {
      dispH = availH;
      dispW = dispH * ratio;
    }
    stageCanvas.style.width = `${Math.floor(dispW)}px`;
    stageCanvas.style.height = `${Math.floor(dispH)}px`;

    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const g = gcd(w, h);
    $('stageDimsLabel').textContent = `${w} × ${h} (${w / g}:${h / g})`;
  }

  // --- Render Dispatch ---
  function render() {
    const ctx = stageCtx;
    const w = stageCanvas.width;
    const h = stageCanvas.height;

    if (state.mode === 'preview' || state.isPlaying) {
      R.renderFrameAtTime(ctx, w, h, state, state.currentTime);
    } else {
      R.renderEditorView(ctx, w, h, state);
    }
    updateUndoButtons();
  }

  function updateUndoButtons() {
    const m = getSelectedMask();
    const hasStrokes = m && m.type === 'brush' && m.strokes && m.strokes.length > 0;
    $('undoStrokeBtn').disabled = !hasStrokes || state.mode !== 'edit';
    $('clearStrokesBtn').disabled = !hasStrokes || state.mode !== 'edit';
  }

  // --- Timeline & Playback ---
  function updateTimelineUI() {
    const { segments, totalDuration } = R.computeTimeline(state.masks, state.settings);
    const scrubber = $('timelineScrubber');
    scrubber.max = Math.max(0.1, totalDuration).toFixed(2);
    scrubber.value = Math.min(totalDuration, state.currentTime).toFixed(2);

    $('currentTimeLabel').textContent = `${state.currentTime.toFixed(1)}s`;
    $('totalTimeLabel').textContent = `${totalDuration.toFixed(1)}s`;
    $('exportTotalDurLabel').textContent = `${totalDuration.toFixed(1)} s`;

    const pct = totalDuration > 0 ? (state.currentTime / totalDuration) * 100 : 0;
    $('timelinePlayhead').style.left = `${Math.max(0, Math.min(100, pct))}%`;

    const container = $('timelineSegments');
    container.innerHTML = '';
    segments.forEach(seg => {
      const el = document.createElement('div');
      el.className = 'tl-seg';
      el.style.flex = String(seg.duration);
      el.title = `${seg.label} (${seg.duration.toFixed(1)}s)`;
      el.textContent = seg.label;
      if (seg.type === 'intro') el.classList.add('seg-intro');
      if (seg.type === 'after') el.classList.add('seg-after');
      if (seg.type === 'mask') {
        el.classList.add('seg-mask');
        if (seg.maskId === state.selectedMaskId) el.classList.add('selected');
        if (seg.mask && seg.mask.color) {
          el.style.background = seg.maskId === state.selectedMaskId
            ? seg.mask.color
            : hexToRgba(seg.mask.color, 0.52);
        }
      }
      el.addEventListener('click', () => {
        if (seg.type === 'mask') {
          state.selectedMaskId = seg.maskId;
          syncMaskListUI();
          syncMaskPropsUI();
        }
        state.currentTime = seg.start + Math.min(0.05, seg.duration * 0.1);
        setMode('preview');
        updateTimelineUI();
        render();
      });
      container.appendChild(el);
    });
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || '#e01414').replace('#', '');
    const n = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }

  function setMode(mode) {
    state.mode = mode;
    $('modeEditBtn').classList.toggle('active', mode === 'edit');
    $('modeEditBtn').setAttribute('aria-selected', String(mode === 'edit'));
    $('modePreviewBtn').classList.toggle('active', mode === 'preview');
    $('modePreviewBtn').setAttribute('aria-selected', String(mode === 'preview'));

    const pill = $('stageStatusBadge');
    if (mode === 'preview') {
      pill.textContent = state.isPlaying ? 'Wiedergabe' : 'Vorschau';
      pill.classList.add('preview');
      brushCursorPreview.hidden = true;
    } else {
      pill.textContent = 'Editor';
      pill.classList.remove('preview');
      stopPlayback();
    }
    render();
  }

  function startPlayback() {
    const { totalDuration } = R.computeTimeline(state.masks, state.settings);
    if (state.currentTime >= totalDuration - 0.05) {
      state.currentTime = 0;
    }
    state.mode = 'preview';
    state.isPlaying = true;
    state.lastFrameTs = performance.now();

    $('modeEditBtn').classList.remove('active');
    $('modePreviewBtn').classList.add('active');
    const pill = $('stageStatusBadge');
    pill.textContent = 'Wiedergabe';
    pill.classList.add('preview');
    $('playIcon').hidden = true;
    $('pauseIcon').hidden = false;
    brushCursorPreview.hidden = true;

    if (state.audioEl) {
      try {
        state.audioEl.currentTime = Math.min(state.currentTime, state.audioEl.duration || 999);
        state.audioEl.play().catch(() => {});
      } catch (_) {}
    }

    const tick = now => {
      if (!state.isPlaying) return;
      const dt = (now - state.lastFrameTs) / 1000;
      state.lastFrameTs = now;
      state.currentTime += dt;
      const info = R.computeTimeline(state.masks, state.settings);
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
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.audioEl) {
      try { state.audioEl.pause(); } catch (_) {}
    }
    $('playIcon').hidden = false;
    $('pauseIcon').hidden = true;
    if (state.mode === 'preview') {
      $('stageStatusBadge').textContent = 'Vorschau';
    }
    render();
  }

  function togglePlayback() {
    if (state.isPlaying) {
      stopPlayback();
    } else {
      startPlayback();
    }
  }

  // --- UI Sync: Mask List & Props ---
  function typeLabel(type) {
    if (type === 'linear') return 'Linear';
    if (type === 'radial') return 'Radial';
    return 'Pinsel';
  }

  function typeIconChar(type) {
    if (type === 'linear') return '◩';
    if (type === 'radial') return '◎';
    return '✎';
  }

  function syncMaskListUI() {
    $('maskCountBadge').textContent = String(state.masks.length);
    const list = $('maskList');
    if (state.masks.length === 0) {
      list.innerHTML = `<div class="empty-state">Noch keine Masken.<br />Ziehe direkt auf dem Bild oder klicke <strong>Demo laden</strong>.</div>`;
      return;
    }

    list.innerHTML = '';
    state.masks.forEach((m, idx) => {
      const item = document.createElement('div');
      item.className = 'mask-item';
      if (m.id === state.selectedMaskId) item.classList.add('selected');
      if (m.visible === false) item.classList.add('hidden-mask');

      const swatch = document.createElement('div');
      swatch.className = 'mask-swatch';
      swatch.style.background = m.color || '#e01414';
      swatch.textContent = typeIconChar(m.type);

      const meta = document.createElement('div');
      meta.className = 'mask-item-meta';
      const name = document.createElement('div');
      name.className = 'mask-item-name';
      name.textContent = m.name || `Mask${idx + 1}`;
      const sub = document.createElement('div');
      sub.className = 'mask-item-sub';
      sub.textContent = `${typeLabel(m.type)} · ${(Number(m.duration) || 2).toFixed(1)}s`;
      meta.appendChild(name);
      meta.appendChild(sub);

      const acts = document.createElement('div');
      acts.className = 'mask-item-actions';

      const upBtn = document.createElement('button');
      upBtn.className = 'mini-btn';
      upBtn.title = 'Nach oben';
      upBtn.textContent = '↑';
      upBtn.disabled = idx === 0;
      upBtn.addEventListener('click', e => {
        e.stopPropagation();
        moveMask(idx, idx - 1);
      });

      const downBtn = document.createElement('button');
      downBtn.className = 'mini-btn';
      downBtn.title = 'Nach unten';
      downBtn.textContent = '↓';
      downBtn.disabled = idx === state.masks.length - 1;
      downBtn.addEventListener('click', e => {
        e.stopPropagation();
        moveMask(idx, idx + 1);
      });

      const eyeBtn = document.createElement('button');
      eyeBtn.className = 'mini-btn';
      eyeBtn.title = m.visible === false ? 'Einblenden' : 'Ausblenden';
      eyeBtn.textContent = m.visible === false ? '○' : '●';
      eyeBtn.addEventListener('click', e => {
        e.stopPropagation();
        m.visible = m.visible === false;
        syncMaskListUI();
        updateTimelineUI();
        render();
      });

      acts.appendChild(upBtn);
      acts.appendChild(downBtn);
      acts.appendChild(eyeBtn);

      item.appendChild(swatch);
      item.appendChild(meta);
      item.appendChild(acts);

      item.addEventListener('click', () => {
        state.selectedMaskId = m.id;
        syncMaskListUI();
        syncMaskPropsUI();
        if (state.mode === 'preview' && !state.isPlaying) {
          const info = R.computeTimeline(state.masks, state.settings);
          const seg = info.segments.find(s => s.maskId === m.id);
          if (seg) state.currentTime = seg.start + seg.duration * 0.82;
        }
        updateTimelineUI();
        render();
      });

      list.appendChild(item);
    });
  }

  function moveMask(fromIdx, toIdx) {
    if (toIdx < 0 || toIdx >= state.masks.length) return;
    const [m] = state.masks.splice(fromIdx, 1);
    state.masks.splice(toIdx, 0, m);
    syncMaskListUI();
    updateTimelineUI();
    render();
  }

  function syncMaskPropsUI() {
    const m = getSelectedMask();
    $('noMaskSelected').hidden = !!m;
    $('maskPropsForm').hidden = !m;
    if (!m) return;

    $('maskNameInput').value = m.name || '';
    $('maskTypeSelect').value = m.type;
    $('maskDurationInput').value = Number(m.duration || 2.0).toFixed(1);
    $('maskFeatherInput').value = m.feather ?? 55;
    $('maskFeatherVal').textContent = `${Math.round(m.feather ?? 55)}%`;

    $('brushSizeField').hidden = m.type !== 'brush';
    $('brushSizeInput').value = m.brushSize ?? 14;
    $('brushSizeVal').textContent = `${m.brushSize ?? 14}%`;

    $('radialRotationField').hidden = m.type !== 'radial';
    $('radialRotationInput').value = m.rotation ?? 0;
    $('radialRotationVal').textContent = `${Math.round(m.rotation ?? 0)}°`;

    $('maskOpacityInput').value = m.opacity ?? 55;
    $('maskOpacityVal').textContent = `${Math.round(m.opacity ?? 55)}%`;
    $('maskColorInput').value = m.color || '#e01414';

    $('maskLabelYInput').value = m.labelY ?? 18;
    $('maskLabelYVal').textContent = `${Math.round(m.labelY ?? 18)}%`;

    $('maskInvertInput').checked = !!m.invert;
    $('maskAnimateInput').checked = m.animate !== false;
    $('maskVisibleInput').checked = m.visible !== false;
  }

  function syncSettingsUI() {
    const s = state.settings;
    $('revealModeSelect').value = s.revealMode;
    $('frameStyleSelect').value = s.frameStyle;
    $('barHeightField').hidden = s.frameStyle !== 'exif-bar';
    $('barHeightInput').value = s.barHeight;
    $('barHeightVal').textContent = `${s.barHeight}%`;
    $('exifLine1Input').value = s.exifLine1;
    $('exifLine2Input').value = s.exifLine2;
    $('labelSizeInput').value = s.labelSize;
    $('labelSizeVal').textContent = `${s.labelSize}%`;
    $('labelColorInput').value = s.labelColor;
    $('labelGlowInput').checked = s.labelGlow;
    $('showGuidesInput').checked = s.showGuides;
    $('showPinsInput').checked = s.showPins;
    $('showCursorInput').checked = s.showCursor;
    $('aspectSelect').value = `${s.width}x${s.height}`;
    $('fpsSelect').value = String(s.fps);
    $('exportFormatSelect').value = s.exportFormat;
    $('fitModeSelect').value = s.fitMode;
    $('introDurationInput').value = s.introDuration;
    $('introDurationVal').textContent = `${s.introDuration.toFixed(1)}s`;
    $('afterDurationInput').value = s.afterDuration;
    $('afterDurationVal').textContent = `${s.afterDuration.toFixed(1)}s`;
    $('transitionSelect').value = s.transition;
    $('transitionDurField').hidden = s.transition === 'cut';
    $('transitionDurInput').value = s.transitionDuration;
    $('transitionDurVal').textContent = `${s.transitionDuration.toFixed(1)}s`;
    updateCodecNote();
  }

  function setTool(tool) {
    state.tool = tool;
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });
    const hints = {
      linear: 'Auf dem Bild klicken & ziehen, um einen linearen Verlauf anzulegen (oder Anfasser verschieben).',
      radial: 'Auf dem Bild klicken & ziehen, um eine radiale Maske zu erstellen (oder Anfasser verschieben).',
      brush: 'Direkt auf dem Bild malen! Jeder Pinselstrich wird später im Video live nachgezeichnet.',
      select: 'Anfasser der gewählten Maske ziehen oder auf einen Masken-Pin klicken.'
    };
    $('toolHint').textContent = hints[tool] || '';
    if (tool !== 'brush') brushCursorPreview.hidden = true;
    if (state.mode !== 'edit') setMode('edit');
  }

  function createMaskOfType(type) {
    const idx = state.masks.length + 1;
    const base = {
      id: uid(),
      name: `Mask${idx}-${type === 'linear' ? 'Shadow' : type === 'radial' ? 'Highlight' : 'Adjust'}`,
      type,
      duration: type === 'brush' ? 2.6 : 2.0,
      feather: 55,
      opacity: 55,
      color: '#e01414',
      labelY: 18,
      invert: false,
      animate: true,
      visible: true
    };
    if (type === 'linear') {
      base.p1 = { x: 0.85, y: 0.90 };
      base.p2 = { x: 0.35, y: 0.40 };
    } else if (type === 'radial') {
      base.cx = 0.50;
      base.cy = 0.46;
      base.rx = 0.24;
      base.ry = 0.18;
      base.rotation = 0;
    } else {
      base.brushSize = 14;
      base.strokes = [];
    }
    return base;
  }

  // --- Coordinate Mapping (Pointer <-> Normalized Photo Viewport) ---
  function getPointerCoords(evt) {
    const rect = stageCanvas.getBoundingClientRect();
    const canvasX = ((evt.clientX - rect.left) / rect.width) * stageCanvas.width;
    const canvasY = ((evt.clientY - rect.top) / rect.height) * stageCanvas.height;
    const vp = R.getViewport(stageCanvas.width, stageCanvas.height, state.settings);
    const nx = (canvasX - vp.vx) / vp.vw;
    const ny = (canvasY - vp.vy) / vp.vh;
    return {
      canvasX,
      canvasY,
      nx,
      ny,
      inViewport: nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1,
      vp,
      cssRect: rect
    };
  }

  /**
   * Hit-test handles of the currently selected mask.
   */
  function hitTestSelectedMask(canvasX, canvasY, vp) {
    const m = getSelectedMask();
    if (!m || m.visible === false) return null;
    const thresh = Math.max(16, vp.vw * 0.032);

    if (m.type === 'linear') {
      const p1x = vp.vx + m.p1.x * vp.vw, p1y = vp.vy + m.p1.y * vp.vh;
      const p2x = vp.vx + m.p2.x * vp.vw, p2y = vp.vy + m.p2.y * vp.vh;
      const mx = (p1x + p2x) / 2, my = (p1y + p2y) / 2;
      if (Math.hypot(canvasX - p1x, canvasY - p1y) < thresh) return { kind: 'linear-p1' };
      if (Math.hypot(canvasX - p2x, canvasY - p2y) < thresh) return { kind: 'linear-p2' };
      if (Math.hypot(canvasX - mx, canvasY - my) < thresh) return { kind: 'linear-move' };
    } else if (m.type === 'radial') {
      const cx = vp.vx + m.cx * vp.vw;
      const cy = vp.vy + m.cy * vp.vh;
      const rx = m.rx * vp.vw;
      const ry = m.ry * vp.vh;
      const rot = (m.rotation || 0) * Math.PI / 180;
      const cos = Math.cos(rot), sin = Math.sin(rot);

      if (Math.hypot(canvasX - cx, canvasY - cy) < thresh) return { kind: 'radial-move' };

      const handles = [
        { kind: 'radial-ry', lx: 0, ly: -ry },
        { kind: 'radial-rx', lx: rx, ly: 0 },
        { kind: 'radial-ry', lx: 0, ly: ry },
        { kind: 'radial-rx', lx: -rx, ly: 0 }
      ];
      for (const h of handles) {
        const hx = cx + h.lx * cos - h.ly * sin;
        const hy = cy + h.lx * sin + h.ly * cos;
        if (Math.hypot(canvasX - hx, canvasY - hy) < thresh) return { kind: h.kind };
      }
    }
    return null;
  }

  function updateBrushCursorPreview(evt, p) {
    if (state.mode !== 'edit' || state.tool !== 'brush' || !p.inViewport) {
      brushCursorPreview.hidden = true;
      return;
    }
    const sel = getSelectedMask();
    const sizePct = (sel && sel.type === 'brush' ? sel.brushSize : 14) || 14;
    const scaleCss = p.cssRect.width / stageCanvas.width;
    const diamPx = (sizePct / 100) * Math.min(p.vp.vw, p.vp.vh) * scaleCss;
    const frameRect = canvasFrame.getBoundingClientRect();
    brushCursorPreview.style.width = `${diamPx}px`;
    brushCursorPreview.style.height = `${diamPx}px`;
    brushCursorPreview.style.left = `${evt.clientX - frameRect.left}px`;
    brushCursorPreview.style.top = `${evt.clientY - frameRect.top}px`;
    brushCursorPreview.hidden = false;
  }

  stageCanvas.addEventListener('pointerdown', evt => {
    if (state.mode !== 'edit' || state.peekAfter) return;
    const p = getPointerCoords(evt);
    if (!p.inViewport) return;

    stageCanvas.setPointerCapture(evt.pointerId);

    // 1. Check handle drag on selected mask first
    const hit = hitTestSelectedMask(p.canvasX, p.canvasY, p.vp);
    if (hit) {
      const m = getSelectedMask();
      state.drag = {
        ...hit,
        mask: m,
        startNx: p.nx,
        startNy: p.ny,
        orig: JSON.parse(JSON.stringify(m))
      };
      return;
    }

    // 2. Select mode: check clicking another mask's center pin
    if (state.tool === 'select') {
      const thresh = 0.055;
      for (let i = state.masks.length - 1; i >= 0; i--) {
        const m = state.masks[i];
        if (m.visible === false) continue;
        let mx = 0.5, my = 0.5;
        if (m.type === 'linear') {
          mx = (m.p1.x + m.p2.x) / 2;
          my = (m.p1.y + m.p2.y) / 2;
        } else if (m.type === 'radial') {
          mx = m.cx;
          my = m.cy;
        } else continue;
        if (Math.hypot(p.nx - mx, p.ny - my) < thresh) {
          state.selectedMaskId = m.id;
          syncMaskListUI();
          syncMaskPropsUI();
          render();
          return;
        }
      }
      return;
    }

    // 3. Create / draw according to active tool
    if (state.tool === 'linear') {
      const m = createMaskOfType('linear');
      m.p1 = { x: R.clamp01(p.nx), y: R.clamp01(p.ny) };
      m.p2 = { x: R.clamp01(p.nx + 0.02), y: R.clamp01(p.ny + 0.02) };
      state.masks.push(m);
      state.selectedMaskId = m.id;
      state.drag = { kind: 'linear-p2', mask: m, startNx: p.nx, startNy: p.ny };
      syncMaskListUI();
      syncMaskPropsUI();
      updateTimelineUI();
      render();
    } else if (state.tool === 'radial') {
      const m = createMaskOfType('radial');
      m.cx = R.clamp01(p.nx);
      m.cy = R.clamp01(p.ny);
      m.rx = 0.04;
      m.ry = 0.04;
      state.masks.push(m);
      state.selectedMaskId = m.id;
      state.drag = { kind: 'radial-create', mask: m, startNx: p.nx, startNy: p.ny };
      syncMaskListUI();
      syncMaskPropsUI();
      updateTimelineUI();
      render();
    } else if (state.tool === 'brush') {
      let m = getSelectedMask();
      if (!m || m.type !== 'brush') {
        m = createMaskOfType('brush');
        state.masks.push(m);
        state.selectedMaskId = m.id;
        syncMaskListUI();
        syncMaskPropsUI();
        updateTimelineUI();
      }
      const stroke = {
        size: m.brushSize ?? 14,
        feather: m.feather ?? 55,
        points: [{ x: R.clamp01(p.nx), y: R.clamp01(p.ny) }]
      };
      m.strokes = m.strokes || [];
      m.strokes.push(stroke);
      state.drag = { kind: 'brush-paint', mask: m, stroke };
      render();
    }
  });

  stageCanvas.addEventListener('pointermove', evt => {
    const p = getPointerCoords(evt);
    updateBrushCursorPreview(evt, p);

    if (!state.drag) {
      if (state.mode === 'edit') {
        const hit = hitTestSelectedMask(p.canvasX, p.canvasY, p.vp);
        if (hit) {
          stageCanvas.style.cursor = hit.kind.endsWith('move') ? 'move' : 'grab';
        } else {
          stageCanvas.style.cursor = state.tool === 'brush' ? 'none' : state.tool === 'select' ? 'default' : 'crosshair';
        }
      } else {
        stageCanvas.style.cursor = 'default';
      }
      return;
    }

    const d = state.drag;
    const m = d.mask;

    if (d.kind === 'linear-p1') {
      m.p1 = { x: p.nx, y: p.ny };
    } else if (d.kind === 'linear-p2') {
      m.p2 = { x: p.nx, y: p.ny };
    } else if (d.kind === 'linear-move') {
      const dx = p.nx - d.startNx;
      const dy = p.ny - d.startNy;
      m.p1 = { x: d.orig.p1.x + dx, y: d.orig.p1.y + dy };
      m.p2 = { x: d.orig.p2.x + dx, y: d.orig.p2.y + dy };
    } else if (d.kind === 'radial-move') {
      m.cx = d.orig.cx + (p.nx - d.startNx);
      m.cy = d.orig.cy + (p.ny - d.startNy);
    } else if (d.kind === 'radial-create') {
      m.rx = Math.max(0.04, Math.abs(p.nx - d.startNx));
      m.ry = Math.max(0.04, Math.abs(p.ny - d.startNy));
      if (evt.shiftKey) {
        const rAvg = Math.max(m.rx, m.ry * (p.vp.vh / p.vp.vw));
        m.rx = rAvg;
        m.ry = rAvg * (p.vp.vw / p.vp.vh);
      }
    } else if (d.kind === 'radial-rx' || d.kind === 'radial-ry') {
      const rot = -(m.rotation || 0) * Math.PI / 180;
      const dx = (p.nx - m.cx) * p.vp.vw;
      const dy = (p.ny - m.cy) * p.vp.vh;
      const lx = dx * Math.cos(rot) - dy * Math.sin(rot);
      const ly = dx * Math.sin(rot) + dy * Math.cos(rot);
      if (d.kind === 'radial-rx') {
        m.rx = Math.max(0.03, Math.abs(lx) / p.vp.vw);
      } else {
        m.ry = Math.max(0.03, Math.abs(ly) / p.vp.vh);
      }
    } else if (d.kind === 'brush-paint') {
      const pts = d.stroke.points;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p.nx - last.x, p.ny - last.y) > 0.008) {
        pts.push({ x: R.clamp01(p.nx), y: R.clamp01(p.ny) });
      }
    }

    render();
  });

  function endDrag() {
    if (!state.drag) return;
    state.drag = null;
    updateTimelineUI();
    syncMaskListUI();
    render();
  }

  stageCanvas.addEventListener('pointerup', endDrag);
  stageCanvas.addEventListener('pointercancel', endDrag);
  stageCanvas.addEventListener('pointerleave', () => {
    brushCursorPreview.hidden = true;
  });

  // --- Image Loading + Compact EXIF Reader ---
  function readImageFile(file, target) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Bitte eine Bilddatei (JPG, PNG, WebP) wählen.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        if (target === 'before') {
          state.beforeImg = img;
          state.beforeDataUrl = dataUrl;
          $('beforeThumb').style.backgroundImage = `url("${dataUrl}")`;
        } else {
          state.afterImg = img;
          state.afterDataUrl = dataUrl;
          $('afterThumb').style.backgroundImage = `url("${dataUrl}")`;
        }
        render();
        showToast(`${target === 'before' ? 'Vorher' : 'Nachher'}-Bild geladen!`);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);

    // Attempt lightweight JPEG EXIF extraction for the After (or Before) image
    if (file.type === 'image/jpeg' && (target === 'after' || !state.afterImg)) {
      extractExifFromJpeg(file);
    }
  }

  function extractExifFromJpeg(file) {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const view = new DataView(e.target.result);
        if (view.getUint16(0, false) !== 0xFFD8) return;
        let offset = 2;
        while (offset < view.byteLength - 4) {
          const marker = view.getUint16(offset, false);
          offset += 2;
          if (marker === 0xFFE1) {
            const len = view.getUint16(offset, false);
            if (view.getUint32(offset + 2, false) !== 0x45786966) return;
            const tiff = offset + 8;
            const little = view.getUint16(tiff, false) === 0x4949;
            const readStr = (pos, cnt) => {
              let out = '';
              for (let i = 0; i < cnt; i++) {
                const c = view.getUint8(pos + i);
                if (c === 0) break;
                out += String.fromCharCode(c);
              }
              return out.trim();
            };
            const readRat = pos => {
              const num = view.getUint32(pos, little);
              const den = view.getUint32(pos + 4, little);
              return den ? num / den : 0;
            };
            let make = '', model = '', exifIfd = 0;
            const ifd0 = tiff + view.getUint32(tiff + 4, little);
            const entries = view.getUint16(ifd0, little);
            for (let i = 0; i < entries; i++) {
              const ep = ifd0 + 2 + i * 12;
              const tag = view.getUint16(ep, little);
              const count = view.getUint32(ep + 4, little);
              const valOff = count > 4 ? tiff + view.getUint32(ep + 8, little) : ep + 8;
              if (tag === 0x010F) make = readStr(valOff, count);
              if (tag === 0x0110) model = readStr(valOff, count);
              if (tag === 0x8769) exifIfd = tiff + view.getUint32(ep + 8, little);
            }
            let focal = '', fnum = '', shutter = '', iso = '';
            if (exifIfd && exifIfd < view.byteLength - 4) {
              const ec = view.getUint16(exifIfd, little);
              for (let i = 0; i < ec; i++) {
                const ep = exifIfd + 2 + i * 12;
                const tag = view.getUint16(ep, little);
                const valOff = tiff + view.getUint32(ep + 8, little);
                if (tag === 0x829A) {
                  const v = readRat(valOff);
                  if (v > 0) shutter = v < 1 ? `1/${Math.round(1 / v)}s` : `${v.toFixed(1)}s`;
                }
                if (tag === 0x829D) {
                  const v = readRat(valOff);
                  if (v > 0) fnum = `f/${Number(v.toFixed(1))}`;
                }
                if (tag === 0x8827) {
                  iso = `ISO${view.getUint16(ep + 8, little)}`;
                }
                if (tag === 0x920A) {
                  const v = readRat(valOff);
                  if (v > 0) focal = `${Math.round(v)}mm`;
                }
              }
            }
            if (model || make) {
              const label = `${model}${make && !model.toUpperCase().includes(make.toUpperCase()) ? ' ' + make.toUpperCase() : ''}`.trim();
              state.settings.exifLine1 = `Shot on ${label}`;
            }
            const parts = [focal, fnum, shutter, iso].filter(Boolean);
            if (parts.length) {
              state.settings.exifLine2 = parts.join('  ');
            }
            syncSettingsUI();
            render();
            return;
          } else {
            if ((marker & 0xFF00) !== 0xFF00) break;
            offset += view.getUint16(offset, false);
          }
        }
      } catch (_) {}
    };
    reader.readAsArrayBuffer(file.slice(0, 65536));
  }

  function setupDropzone(el, inputEl, target) {
    inputEl.addEventListener('change', () => {
      if (inputEl.files && inputEl.files[0]) readImageFile(inputEl.files[0], target);
      inputEl.value = '';
    });
    ['dragenter', 'dragover'].forEach(ev => {
      el.addEventListener(ev, e => {
        e.preventDefault();
        el.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(ev => {
      el.addEventListener(ev, e => {
        e.preventDefault();
        el.classList.remove('dragover');
      });
    });
    el.addEventListener('drop', e => {
      const f = e.dataTransfer?.files?.[0];
      if (f) readImageFile(f, target);
    });
  }

  // --- Audio Upload ---
  $('audioInput').addEventListener('change', e => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
    state.audioFile = f;
    state.audioUrl = URL.createObjectURL(f);
    state.audioEl = new Audio(state.audioUrl);
    state.audioEl.preload = 'auto';
    $('audioLabel').textContent = f.name;
    $('clearAudioBtn').hidden = false;
    showToast(`Audio geladen: ${f.name}`);
  });

  $('clearAudioBtn').addEventListener('click', () => {
    if (state.audioEl) {
      state.audioEl.pause();
      state.audioEl = null;
    }
    if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
    state.audioUrl = null;
    state.audioFile = null;
    $('audioLabel').textContent = 'Audio hinzufügen (optional)';
    $('clearAudioBtn').hidden = true;
    $('audioInput').value = '';
  });

  // --- Video Export (MediaRecorder + optional Audio Mixing) ---
  function pickMimeType(pref) {
    const mp4List = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4'
    ];
    const webmList = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    let candidates = [...mp4List, ...webmList];
    if (pref === 'webm') candidates = webmList;
    if (pref === 'mp4') candidates = [...mp4List, ...webmList];

    if (typeof MediaRecorder === 'undefined') return '';
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(mime)) return mime;
    }
    return '';
  }

  function updateCodecNote() {
    const mime = pickMimeType(state.settings.exportFormat);
    const el = $('codecSupportNote');
    if (!mime) {
      el.textContent = 'Dieser Browser unterstützt kein MediaRecorder-Export.';
      return;
    }
    const ext = mime.startsWith('video/mp4') ? 'MP4' : 'WebM';
    el.textContent = `Export-Format: ${ext} (${mime.split(';')[0]})`;
  }

  async function exportVideo() {
    if (typeof MediaRecorder === 'undefined') {
      showToast('MediaRecorder wird in diesem Browser nicht unterstützt.');
      return;
    }
    stopPlayback();

    const w = state.settings.width;
    const h = state.settings.height;
    const fps = state.settings.fps;
    const { totalDuration } = R.computeTimeline(state.masks, state.settings);
    const mimeType = pickMimeType(state.settings.exportFormat);
    if (!mimeType) {
      showToast('Kein unterstützter Video-Codec gefunden.');
      return;
    }
    const ext = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';

    const expCanvas = document.createElement('canvas');
    expCanvas.width = w;
    expCanvas.height = h;
    const expCtx = expCanvas.getContext('2d');

    // Prepare first frame before starting recorder
    R.renderFrameAtTime(expCtx, w, h, state, 0);

    const stream = expCanvas.captureStream(fps);
    let audioCtx = null;
    let audioSource = null;

    if (state.audioFile) {
      try {
        const arrayBuf = await state.audioFile.arrayBuffer();
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const audioBuf = await audioCtx.decodeAudioData(arrayBuf);
        const dest = audioCtx.createMediaStreamDestination();
        audioSource = audioCtx.createBufferSource();
        audioSource.buffer = audioBuf;
        audioSource.connect(dest);
        dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
      } catch (err) {
        console.warn('Audio export skipped:', err);
        showToast('Audio konnte nicht gemischt werden — exportiere ohne Ton.');
      }
    }

    const bitrate = w * h >= 1920 * 1080 ? 12_000_000 : w * h >= 1080 * 1350 ? 9_000_000 : 6_000_000;
    const recOpts = { videoBitsPerSecond: bitrate };
    if (mimeType) recOpts.mimeType = mimeType;

    let recorder;
    try {
      recorder = new MediaRecorder(stream, recOpts);
    } catch (_) {
      recorder = new MediaRecorder(stream);
    }

    const chunks = [];
    recorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const modal = $('exportModal');
    const fill = $('exportProgressFill');
    const pctEl = $('exportProgressPct');
    const timeEl = $('exportProgressTime');
    const statusEl = $('exportModalStatus');

    state.exportCancel = false;
    modal.hidden = false;
    fill.style.width = '0%';
    pctEl.textContent = '0%';
    timeEl.textContent = `0.0s / ${totalDuration.toFixed(1)}s`;
    statusEl.textContent = `Nehme ${w}×${h} @ ${fps} fps (${ext.toUpperCase()}) auf…`;

    const finished = new Promise(resolve => {
      recorder.onstop = () => resolve();
    });

    recorder.start(120);
    if (audioSource) audioSource.start(0);

    const startWall = performance.now();
    await new Promise(resolve => {
      function step(now) {
        if (state.exportCancel) {
          resolve();
          return;
        }
        const elapsed = (now - startWall) / 1000;
        const clamped = Math.min(totalDuration, elapsed);
        R.renderFrameAtTime(expCtx, w, h, state, clamped);

        // Mirror progress subtly onto main canvas too
        stageCtx.drawImage(expCanvas, 0, 0, stageCanvas.width, stageCanvas.height);

        const pct = Math.min(100, (clamped / totalDuration) * 100);
        fill.style.width = `${pct.toFixed(1)}%`;
        pctEl.textContent = `${Math.round(pct)}%`;
        timeEl.textContent = `${clamped.toFixed(1)}s / ${totalDuration.toFixed(1)}s`;

        if (elapsed >= totalDuration + 0.08) {
          resolve();
          return;
        }
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });

    try { recorder.stop(); } catch (_) {}
    if (audioSource) {
      try { audioSource.stop(); } catch (_) {}
    }
    await finished;
    if (audioCtx) {
      try { audioCtx.close(); } catch (_) {}
    }
    stream.getTracks().forEach(t => t.stop());

    modal.hidden = true;
    render();

    if (state.exportCancel) {
      showToast('Export abgebrochen.');
      return;
    }

    const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
    a.href = url;
    a.download = `MaskReveal_${stamp}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast(`Video heruntergeladen (${(blob.size / (1024 * 1024)).toFixed(1)} MB, .${ext})!`);
  }

  // --- Save / Load JSON Project ---
  function saveProjectJson() {
    const payload = {
      version: 1,
      settings: state.settings,
      masks: state.masks
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MaskReveal_Projekt_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('Projekt (Masken & Einstellungen) gespeichert.');
  }

  function loadProjectJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (data.settings) {
          state.settings = { ...state.settings, ...data.settings };
        }
        if (Array.isArray(data.masks)) {
          state.masks = data.masks;
          state.selectedMaskId = state.masks[0]?.id || null;
        }
        syncSettingsUI();
        syncCanvasSize();
        syncMaskListUI();
        syncMaskPropsUI();
        updateTimelineUI();
        render();
        showToast('Projekt geladen!');
      } catch (_) {
        showToast('Ungültige Projekt-Datei.');
      }
    };
    reader.readAsText(file);
  }

  // --- Load Demo Scene ---
  function loadDemo() {
    const demo = R.generateDemoImages();
    state.beforeImg = demo.before;
    state.afterImg = demo.after;
    $('beforeThumb').style.backgroundImage = `url("${demo.before.toDataURL('image/jpeg', 0.72)}")`;
    $('afterThumb').style.backgroundImage = `url("${demo.after.toDataURL('image/jpeg', 0.72)}")`;
    state.masks = R.createDemoMasks();
    state.selectedMaskId = state.masks[0].id;
    state.currentTime = 0;
    syncMaskListUI();
    syncMaskPropsUI();
    updateTimelineUI();
    render();
    showToast('Demo-Fotos & 5 Masken geladen — klicke Play oder Export!');
  }

  // --- Wire UI Events ---
  function bindUI() {
    setupDropzone($('beforeDropzone'), $('beforeInput'), 'before');
    setupDropzone($('afterDropzone'), $('afterInput'), 'after');

    $('modeEditBtn').addEventListener('click', () => setMode('edit'));
    $('modePreviewBtn').addEventListener('click', () => setMode('preview'));
    $('loadDemoBtn').addEventListener('click', loadDemo);
    $('exportBtn').addEventListener('click', exportVideo);
    $('cancelExportBtn').addEventListener('click', () => { state.exportCancel = true; });
    $('saveProjectBtn').addEventListener('click', saveProjectJson);
    $('loadProjectBtn').addEventListener('click', () => $('loadProjectInput').click());
    $('loadProjectInput').addEventListener('change', e => {
      if (e.target.files?.[0]) loadProjectJson(e.target.files[0]);
      e.target.value = '';
    });

    // Tools
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.addEventListener('click', () => setTool(btn.dataset.tool));
    });

    $('addMaskQuickBtn').addEventListener('click', () => {
      const t = state.tool === 'select' ? 'radial' : state.tool;
      const m = createMaskOfType(t);
      state.masks.push(m);
      state.selectedMaskId = m.id;
      setMode('edit');
      syncMaskListUI();
      syncMaskPropsUI();
      updateTimelineUI();
      render();
    });

    $('peekAfterToggle').addEventListener('change', e => {
      state.peekAfter = e.target.checked;
      render();
    });

    $('undoStrokeBtn').addEventListener('click', () => {
      const m = getSelectedMask();
      if (m && m.type === 'brush' && m.strokes?.length) {
        m.strokes.pop();
        render();
      }
    });

    $('clearStrokesBtn').addEventListener('click', () => {
      const m = getSelectedMask();
      if (m && m.type === 'brush') {
        m.strokes = [];
        render();
      }
    });

    // Timeline controls
    $('playPauseBtn').addEventListener('click', togglePlayback);
    $('stopBtn').addEventListener('click', () => {
      stopPlayback();
      state.currentTime = 0;
      updateTimelineUI();
      render();
    });
    $('timelineScrubber').addEventListener('input', e => {
      stopPlayback();
      state.mode = 'preview';
      $('modeEditBtn').classList.remove('active');
      $('modePreviewBtn').classList.add('active');
      $('stageStatusBadge').textContent = 'Vorschau';
      $('stageStatusBadge').classList.add('preview');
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

    // Selected Mask Props
    $('maskNameInput').addEventListener('input', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.name = e.target.value;
      syncMaskListUI();
      updateTimelineUI();
      render();
    });

    $('maskTypeSelect').addEventListener('change', e => {
      const m = getSelectedMask();
      if (!m) return;
      const nt = e.target.value;
      m.type = nt;
      if (nt === 'linear' && !m.p1) {
        m.p1 = { x: 0.85, y: 0.9 };
        m.p2 = { x: 0.35, y: 0.4 };
      } else if (nt === 'radial' && m.cx == null) {
        m.cx = 0.5; m.cy = 0.46; m.rx = 0.24; m.ry = 0.18; m.rotation = 0;
      } else if (nt === 'brush' && !m.strokes) {
        m.brushSize = 14; m.strokes = [];
      }
      syncMaskListUI();
      syncMaskPropsUI();
      render();
    });

    $('maskDurationInput').addEventListener('input', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.duration = Math.max(0.3, Math.min(15, parseFloat(e.target.value) || 2.0));
      syncMaskListUI();
      updateTimelineUI();
    });

    $('maskFeatherInput').addEventListener('input', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.feather = Number(e.target.value);
      $('maskFeatherVal').textContent = `${m.feather}%`;
      render();
    });

    $('brushSizeInput').addEventListener('input', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.brushSize = Number(e.target.value);
      $('brushSizeVal').textContent = `${m.brushSize}%`;
      render();
    });

    $('radialRotationInput').addEventListener('input', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.rotation = Number(e.target.value);
      $('radialRotationVal').textContent = `${m.rotation}°`;
      render();
    });

    $('maskOpacityInput').addEventListener('input', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.opacity = Number(e.target.value);
      $('maskOpacityVal').textContent = `${m.opacity}%`;
      render();
    });

    $('maskColorInput').addEventListener('input', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.color = e.target.value;
      syncMaskListUI();
      updateTimelineUI();
      render();
    });

    $('maskLabelYInput').addEventListener('input', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.labelY = Number(e.target.value);
      $('maskLabelYVal').textContent = `${m.labelY}%`;
      render();
    });

    $('maskInvertInput').addEventListener('change', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.invert = e.target.checked;
      render();
    });

    $('maskAnimateInput').addEventListener('change', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.animate = e.target.checked;
      render();
    });

    $('maskVisibleInput').addEventListener('change', e => {
      const m = getSelectedMask();
      if (!m) return;
      m.visible = e.target.checked;
      syncMaskListUI();
      updateTimelineUI();
      render();
    });

    $('duplicateMaskBtn').addEventListener('click', () => {
      const m = getSelectedMask();
      if (!m) return;
      const copy = JSON.parse(JSON.stringify(m));
      copy.id = uid();
      copy.name = `${m.name || 'Mask'}-Kopie`;
      if (copy.type === 'radial') { copy.cx = R.clamp01(copy.cx + 0.04); copy.cy = R.clamp01(copy.cy + 0.04); }
      state.masks.push(copy);
      state.selectedMaskId = copy.id;
      syncMaskListUI();
      syncMaskPropsUI();
      updateTimelineUI();
      render();
    });

    $('deleteMaskBtn').addEventListener('click', () => {
      const idx = state.masks.findIndex(m => m.id === state.selectedMaskId);
      if (idx < 0) return;
      state.masks.splice(idx, 1);
      state.selectedMaskId = state.masks[Math.max(0, idx - 1)]?.id || null;
      syncMaskListUI();
      syncMaskPropsUI();
      updateTimelineUI();
      render();
    });

    // Global Style & EXIF settings
    $('revealModeSelect').addEventListener('change', e => { state.settings.revealMode = e.target.value; render(); });
    $('frameStyleSelect').addEventListener('change', e => {
      state.settings.frameStyle = e.target.value;
      $('barHeightField').hidden = e.target.value !== 'exif-bar';
      render();
    });
    $('barHeightInput').addEventListener('input', e => {
      state.settings.barHeight = Number(e.target.value);
      $('barHeightVal').textContent = `${state.settings.barHeight}%`;
      render();
    });
    $('exifLine1Input').addEventListener('input', e => { state.settings.exifLine1 = e.target.value; render(); });
    $('exifLine2Input').addEventListener('input', e => { state.settings.exifLine2 = e.target.value; render(); });
    $('labelSizeInput').addEventListener('input', e => {
      state.settings.labelSize = Number(e.target.value);
      $('labelSizeVal').textContent = `${state.settings.labelSize}%`;
      render();
    });
    $('labelColorInput').addEventListener('input', e => { state.settings.labelColor = e.target.value; render(); });
    $('labelGlowInput').addEventListener('change', e => { state.settings.labelGlow = e.target.checked; render(); });
    $('showGuidesInput').addEventListener('change', e => { state.settings.showGuides = e.target.checked; render(); });
    $('showPinsInput').addEventListener('change', e => { state.settings.showPins = e.target.checked; render(); });
    $('showCursorInput').addEventListener('change', e => { state.settings.showCursor = e.target.checked; render(); });

    // Video settings
    $('aspectSelect').addEventListener('change', e => {
      const [w, h] = e.target.value.split('x').map(Number);
      state.settings.width = w;
      state.settings.height = h;
      syncCanvasSize();
      render();
    });
    $('fpsSelect').addEventListener('change', e => { state.settings.fps = Number(e.target.value); });
    $('exportFormatSelect').addEventListener('change', e => {
      state.settings.exportFormat = e.target.value;
      updateCodecNote();
    });
    $('fitModeSelect').addEventListener('change', e => { state.settings.fitMode = e.target.value; render(); });
    $('introDurationInput').addEventListener('input', e => {
      state.settings.introDuration = Number(e.target.value);
      $('introDurationVal').textContent = `${state.settings.introDuration.toFixed(1)}s`;
      updateTimelineUI();
      render();
    });
    $('afterDurationInput').addEventListener('input', e => {
      state.settings.afterDuration = Number(e.target.value);
      $('afterDurationVal').textContent = `${state.settings.afterDuration.toFixed(1)}s`;
      updateTimelineUI();
      render();
    });
    $('transitionSelect').addEventListener('change', e => {
      state.settings.transition = e.target.value;
      $('transitionDurField').hidden = e.target.value === 'cut';
      render();
    });
    $('transitionDurInput').addEventListener('input', e => {
      state.settings.transitionDuration = Number(e.target.value);
      $('transitionDurVal').textContent = `${state.settings.transitionDuration.toFixed(1)}s`;
      render();
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', e => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayback();
      } else if (e.key === '1') {
        setTool('linear');
      } else if (e.key === '2') {
        setTool('radial');
      } else if (e.key === '3') {
        setTool('brush');
      } else if (e.key === 'v' || e.key === 'V') {
        setTool('select');
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
        const m = getSelectedMask();
        if (m && m.type === 'brush' && m.strokes?.length) {
          e.preventDefault();
          m.strokes.pop();
          render();
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.selectedMaskId) {
          e.preventDefault();
          $('deleteMaskBtn').click();
        }
      }
    });

    window.addEventListener('resize', () => {
      syncCanvasSize();
      render();
    });
  }

  // --- Boot ---
  function init() {
    bindUI();
    syncSettingsUI();
    syncCanvasSize();
    loadDemo();
    // Jump preview briefly to show everything crisp? Stay in edit mode on Mask1 so user sees handles right away.
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
