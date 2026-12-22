/**
 * MaskReveal Studio — Canvas2D Rendering Engine
 * Shared 1:1 between Editor, Live Preview, and Video Export.
 */
(function (global) {
  'use strict';

  // Easing helpers
  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - clamp01(t), 3);
  }

  function easeInOutCubic(t) {
    t = clamp01(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function hexToRgb(hex) {
    const clean = (hex || '#e01414').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const n = parseInt(full, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  /**
   * Compute the photo viewport rectangle inside the full output canvas.
   */
  function getViewport(canvasW, canvasH, settings) {
    if (settings.frameStyle === 'exif-bar') {
      const barH = Math.round(canvasH * (settings.barHeight / 100));
      return { vx: 0, vy: 0, vw: canvasW, vh: canvasH - barH, barY: canvasH - barH, barH };
    }
    return { vx: 0, vy: 0, vw: canvasW, vh: canvasH, barY: canvasH, barH: 0 };
  }

  /**
   * Draw an image into a rect with cover or contain fitting.
   */
  function drawFittedImage(ctx, img, x, y, w, h, fitMode) {
    if (!img) {
      ctx.fillStyle = '#181a20';
      ctx.fillRect(x, y, w, h);
      return;
    }
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;

    const imgRatio = iw / ih;
    const boxRatio = w / h;
    let dx = x, dy = y, dw = w, dh = h;

    if (fitMode === 'cover') {
      if (imgRatio > boxRatio) {
        dh = h;
        dw = h * imgRatio;
        dx = x + (w - dw) / 2;
      } else {
        dw = w;
        dh = w / imgRatio;
        dy = y + (h - dh) / 2;
      }
    } else {
      ctx.fillStyle = '#0a0b0d';
      ctx.fillRect(x, y, w, h);
      if (imgRatio > boxRatio) {
        dw = w;
        dh = w / imgRatio;
        dy = y + (h - dh) / 2;
      } else {
        dh = h;
        dw = h * imgRatio;
        dx = x + (w - dw) / 2;
      }
    }
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  /**
   * Compute timeline segments from current masks and settings.
   */
  function computeTimeline(masks, settings) {
    const segments = [];
    let t = 0;

    if (settings.introDuration > 0) {
      segments.push({
        type: 'intro',
        label: 'Vorher',
        start: t,
        end: t + settings.introDuration,
        duration: settings.introDuration
      });
      t += settings.introDuration;
    }

    const visibleMasks = masks.filter(m => m.visible !== false);
    for (let i = 0; i < visibleMasks.length; i++) {
      const m = visibleMasks[i];
      const dur = Math.max(0.3, Number(m.duration) || 2.0);
      segments.push({
        type: 'mask',
        maskId: m.id,
        maskIndex: i,
        mask: m,
        label: m.name || `Mask${i + 1}`,
        start: t,
        end: t + dur,
        duration: dur
      });
      t += dur;
    }

    const afterDur = Math.max(0.5, Number(settings.afterDuration) || 4.0);
    segments.push({
      type: 'after',
      label: 'Nachher',
      start: t,
      end: t + afterDur,
      duration: afterDur
    });
    t += afterDur;

    return { segments, totalDuration: t };
  }

  /**
   * Get animated linear gradient geometry for progress p in [0..1].
   */
  function getAnimatedLinearGeom(mask, p, animate) {
    const p1 = mask.p1 || { x: 0.75, y: 0.85 };
    const p2 = mask.p2 || { x: 0.35, y: 0.35 };
    if (!animate || p >= 0.999) {
      return { p1: { ...p1 }, p2: { ...p2 }, cursorPos: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }, showCursor: false };
    }
    const e = easeOutCubic(clamp01(p / 0.72));
    // Slide both feather width and center in smoothly from p1 side
    const scale = 0.08 + 0.92 * e;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const ap1 = {
      x: p1.x - dx * 0.12 * (1 - e),
      y: p1.y - dy * 0.12 * (1 - e)
    };
    const ap2 = {
      x: ap1.x + dx * scale,
      y: ap1.y + dy * scale
    };
    return {
      p1: ap1,
      p2: ap2,
      cursorPos: { x: (ap1.x + ap2.x) / 2, y: (ap1.y + ap2.y) / 2 },
      showCursor: p < 0.88
    };
  }

  /**
   * Get animated radial gradient geometry for progress p in [0..1].
   */
  function getAnimatedRadialGeom(mask, p, animate) {
    const cx = mask.cx ?? 0.5;
    const cy = mask.cy ?? 0.45;
    const rx = mask.rx ?? 0.28;
    const ry = mask.ry ?? 0.2;
    const rot = (mask.rotation || 0) * Math.PI / 180;
    if (!animate || p >= 0.999) {
      return { cx, cy, rx, ry, rot, handlePos: { x: cx, y: cy + ry }, showCursor: false };
    }
    // Grow from small center circle out to full ellipse (classic Lightroom feel)
    const e = easeOutCubic(clamp01(p / 0.74));
    const subtleAdjust = p > 0.74 ? Math.sin(((p - 0.74) / 0.26) * Math.PI) * 0.03 : 0;
    const scale = 0.12 + 0.88 * e + subtleAdjust;
    const driftX = (1 - e) * 0.02;
    const driftY = (1 - e) * -0.02;
    const acx = cx + driftX;
    const acy = cy + driftY;
    const arx = rx * scale;
    const ary = ry * scale;
    return {
      cx: acx,
      cy: acy,
      rx: arx,
      ry: ary,
      rot,
      handlePos: {
        x: acx + Math.sin(-rot) * ary,
        y: acy + Math.cos(rot) * ary
      },
      showCursor: p < 0.9
    };
  }

  // Reusable offscreen mask canvas pool
  const offscreenMask = document.createElement('canvas');
  const offscreenMaskCtx = offscreenMask.getContext('2d');
  const offscreenTemp = document.createElement('canvas');
  const offscreenTempCtx = offscreenTemp.getContext('2d');

  function ensureOffscreen(canvas, ctx, w, h) {
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    } else {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);
    }
  }

  /**
   * Build grayscale alpha coverage (0..255 alpha in white) onto offscreenMask.
   * Returns { tipPos } for brush animation cursor if applicable.
   */
  function buildMaskAlpha(mask, vw, vh, animProgress, animate) {
    ensureOffscreen(offscreenMask, offscreenMaskCtx, vw, vh);
    const mctx = offscreenMaskCtx;
    let tipPos = null;
    let tipSize = 0;

    if (mask.type === 'linear') {
      const g = getAnimatedLinearGeom(mask, animProgress, animate);
      const x1 = g.p1.x * vw;
      const y1 = g.p1.y * vh;
      const x2 = g.p2.x * vw;
      const y2 = g.p2.y * vh;

      const grad = mctx.createLinearGradient(x1, y1, x2, y2);
      const feather = clamp01((mask.feather ?? 50) / 100);
      const startStop = Math.max(0, 0.5 - feather * 0.5);
      const endStop = Math.min(1, 0.5 + feather * 0.5);

      if (mask.invert) {
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        if (startStop > 0) grad.addColorStop(startStop, 'rgba(255,255,255,0)');
        if (endStop < 1) grad.addColorStop(endStop, 'rgba(255,255,255,1)');
        grad.addColorStop(1, 'rgba(255,255,255,1)');
      } else {
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        if (startStop > 0) grad.addColorStop(startStop, 'rgba(255,255,255,1)');
        if (endStop < 1) grad.addColorStop(endStop, 'rgba(255,255,255,0)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
      }
      mctx.fillStyle = grad;
      mctx.fillRect(0, 0, vw, vh);
      if (g.showCursor) {
        tipPos = { x: g.cursorPos.x * vw, y: g.cursorPos.y * vh };
      }
    } else if (mask.type === 'radial') {
      const g = getAnimatedRadialGeom(mask, animProgress, animate);
      const cx = g.cx * vw;
      const cy = g.cy * vh;
      const rx = Math.max(2, g.rx * vw);
      const ry = Math.max(2, g.ry * vh);
      const feather = clamp01((mask.feather ?? 60) / 100);
      const innerFrac = clamp01(1 - feather * 0.88);

      mctx.save();
      mctx.translate(cx, cy);
      mctx.rotate(g.rot);
      mctx.scale(rx, ry);

      const grad = mctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      if (mask.invert) {
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(innerFrac, 'rgba(255,255,255,0)');
        grad.addColorStop(1, 'rgba(255,255,255,1)');
      } else {
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(innerFrac, 'rgba(255,255,255,1)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
      }
      mctx.fillStyle = grad;
      // Cover full viewport in local unit space
      const invR = Math.max(vw, vh) / Math.min(rx, ry) * 2.5;
      mctx.fillRect(-invR, -invR, invR * 2, invR * 2);
      mctx.restore();

      if (g.showCursor) {
        tipPos = { x: g.handlePos.x * vw, y: g.handlePos.y * vh };
      }
    } else if (mask.type === 'brush') {
      const strokes = mask.strokes || [];
      if (strokes.length > 0) {
        // Count total segments across all strokes for progressive reveal
        const segCounts = strokes.map(s => Math.max(1, s.points.length));
        const totalSteps = segCounts.reduce((a, b) => a + b, 0);
        const drawProgress = animate ? easeInOutCubic(clamp01(animProgress / 0.84)) : 1;
        let remaining = animate ? drawProgress * totalSteps : totalSteps;

        // Paint strokes onto a temporary canvas using max-alpha blend so overlaps stay smooth
        const stamp = (x, y, radiusPx, feather) => {
          const innerR = radiusPx * Math.max(0.08, 1 - feather * 0.82);
          const g = mctx.createRadialGradient(x, y, innerR * 0.4, x, y, radiusPx);
          g.addColorStop(0, 'rgba(255,255,255,0.85)');
          g.addColorStop(Math.min(0.95, Math.max(0.1, innerR / radiusPx)), 'rgba(255,255,255,0.75)');
          g.addColorStop(1, 'rgba(255,255,255,0)');
          mctx.fillStyle = g;
          mctx.beginPath();
          mctx.arc(x, y, radiusPx, 0, Math.PI * 2);
          mctx.fill();
        };

        const feather = clamp01((mask.feather ?? 55) / 100);
        for (let si = 0; si < strokes.length && remaining > 0; si++) {
          const stroke = strokes[si];
          const pts = stroke.points;
          if (!pts || pts.length === 0) continue;
          const radiusPx = ((stroke.size || mask.brushSize || 12) / 100) * Math.min(vw, vh) * 0.5;
          const spacing = Math.max(2, radiusPx * 0.22);
          tipSize = radiusPx;

          if (pts.length === 1) {
            stamp(pts[0].x * vw, pts[0].y * vh, radiusPx, feather);
            tipPos = { x: pts[0].x * vw, y: pts[0].y * vh };
            remaining -= 1;
            continue;
          }

          const limit = Math.min(pts.length, remaining);
          const fullIdx = Math.floor(limit);
          const frac = limit - fullIdx;

          for (let pi = 0; pi < Math.min(pts.length - 1, fullIdx); pi++) {
            const a = pts[pi];
            const b = pts[pi + 1];
            const ax = a.x * vw, ay = a.y * vh;
            const bx = b.x * vw, by = b.y * vh;
            const dist = Math.hypot(bx - ax, by - ay);
            const steps = Math.max(1, Math.ceil(dist / spacing));
            for (let k = 0; k <= steps; k++) {
              const u = k / steps;
              stamp(ax + (bx - ax) * u, ay + (by - ay) * u, radiusPx, feather);
            }
            tipPos = { x: bx, y: by };
          }

          if (frac > 0 && fullIdx > 0 && fullIdx < pts.length) {
            const a = pts[fullIdx - 1];
            const b = pts[fullIdx];
            const ax = a.x * vw, ay = a.y * vh;
            const bx = ax + (b.x * vw - ax) * frac;
            const by = ay + (b.y * vh - ay) * frac;
            const dist = Math.hypot(bx - ax, by - ay);
            const steps = Math.max(1, Math.ceil(dist / spacing));
            for (let k = 0; k <= steps; k++) {
              const u = k / steps;
              stamp(ax + (bx - ax) * u, ay + (by - ay) * u, radiusPx, feather);
            }
            tipPos = { x: bx, y: by };
          }

          remaining -= limit;
        }
      }

      if (mask.invert) {
        mctx.globalCompositeOperation = 'source-out';
        mctx.fillStyle = '#fff';
        mctx.fillRect(0, 0, vw, vh);
        mctx.globalCompositeOperation = 'source-over';
      }
      if (!animate || animProgress >= 0.92) {
        tipPos = null;
      }
    }

    return { tipPos, tipSize };
  }

  /**
   * Draw the colored mask tint onto the target ctx using offscreenMask alpha.
   */
  function drawTintedMask(ctx, vx, vy, vw, vh, colorHex, opacity) {
    ensureOffscreen(offscreenTemp, offscreenTempCtx, vw, vh);
    const tctx = offscreenTempCtx;
    tctx.drawImage(offscreenMask, 0, 0);
    tctx.globalCompositeOperation = 'source-in';
    const { r, g, b } = hexToRgb(colorHex);
    tctx.fillStyle = `rgb(${r},${g},${b})`;
    tctx.fillRect(0, 0, vw, vh);
    tctx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalAlpha = clamp01(opacity);
    ctx.drawImage(offscreenTemp, vx, vy);
    ctx.restore();
  }

  /**
   * Draw the After image clipped by offscreenMask (for progressive mode).
   */
  function drawMaskedImage(ctx, afterImg, vx, vy, vw, vh, fitMode) {
    ensureOffscreen(offscreenTemp, offscreenTempCtx, vw, vh);
    const tctx = offscreenTempCtx;
    drawFittedImage(tctx, afterImg, 0, 0, vw, vh, fitMode);
    tctx.globalCompositeOperation = 'destination-in';
    tctx.drawImage(offscreenMask, 0, 0);
    tctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(offscreenTemp, vx, vy);
  }

  /**
   * Draw an infinite-looking hairline across the viewport through (px, py) with direction (dx, dy).
   */
  function drawInfiniteLine(ctx, px, py, dirX, dirY, vx, vy, vw, vh) {
    const ext = Math.hypot(vw, vh) * 2;
    ctx.beginPath();
    ctx.moveTo(px - dirX * ext, py - dirY * ext);
    ctx.lineTo(px + dirX * ext, py + dirY * ext);
    ctx.stroke();
  }

  /**
   * Draw small Lightroom-style white hand icon (for linear drag animation).
   */
  function drawHandCursor(ctx, x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    // Stylized minimal grabbing hand matching Lightroom look
    ctx.moveTo(-4, 6);
    ctx.lineTo(-7, 1);
    ctx.arc(-5.5, -1, 1.8, Math.PI, 0);
    ctx.lineTo(-3.5, -5);
    ctx.arc(-2, -5.5, 1.6, Math.PI, 0);
    ctx.lineTo(-0.3, -6.5);
    ctx.arc(1.2, -6.5, 1.6, Math.PI, 0);
    ctx.lineTo(2.8, -5);
    ctx.arc(4.2, -5, 1.5, Math.PI, 0);
    ctx.lineTo(5.6, 2);
    ctx.quadraticCurveTo(5.6, 7, 1, 7.5);
    ctx.lineTo(-2.5, 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Draw Lightroom-style brush cursor (double concentric circle + center crosshair).
   */
  function drawBrushCursor(ctx, x, y, radiusPx, feather, colorHex) {
    const innerR = Math.max(4, radiusPx * Math.max(0.15, 1 - feather * 0.72));
    const { r, g, b } = hexToRgb(colorHex);
    ctx.save();
    // Very faint tinted halo
    const grad = ctx.createRadialGradient(x, y, 0, x, y, radiusPx);
    grad.addColorStop(0, `rgba(${r},${g},${b},0.22)`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, radiusPx, 0, Math.PI * 2);
    ctx.fill();

    // Outer feather circle
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = Math.max(1, radiusPx * 0.02);
    ctx.beginPath();
    ctx.arc(x, y, radiusPx, 0, Math.PI * 2);
    ctx.stroke();

    // Inner core circle
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = Math.max(1.2, radiusPx * 0.026);
    ctx.beginPath();
    ctx.arc(x, y, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // Center crosshair "+"
    const ch = Math.max(4, Math.min(8, radiusPx * 0.12));
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x - ch, y);
    ctx.lineTo(x + ch, y);
    ctx.moveTo(x, y - ch);
    ctx.lineTo(x, y + ch);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Draw small white Lightroom mask pin (pentagon/shield outline).
   */
  function drawMaskPin(ctx, x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.moveTo(-4.5, -5);
    ctx.lineTo(4.5, -5);
    ctx.lineTo(4.5, 1.5);
    ctx.lineTo(0, 6);
    ctx.lineTo(-4.5, 1.5);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Draw Lightroom-style overlay guides & handles for a mask.
   */
  function drawMaskGuides(ctx, mask, vx, vy, vw, vh, animProgress, animate, isEditor, tipInfo, showCursor) {
    const lineScale = Math.max(1, vw / 720);
    ctx.save();
    ctx.beginPath();
    ctx.rect(vx, vy, vw, vh);
    ctx.clip();

    if (mask.type === 'linear') {
      const g = getAnimatedLinearGeom(mask, animProgress, animate);
      const x1 = vx + g.p1.x * vw;
      const y1 = vy + g.p1.y * vh;
      const x2 = vx + g.p2.x * vw;
      const y2 = vy + g.p2.y * vh;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;

      const gx = x2 - x1;
      const gy = y2 - y1;
      const len = Math.hypot(gx, gy) || 1;
      // Parallel line direction is perpendicular to gradient vector
      const px = -gy / len;
      const py = gx / len;

      // Subtle dark outline under white hairline for readability
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2.6 * lineScale;
      drawInfiniteLine(ctx, x1, y1, px, py, vx, vy, vw, vh);
      drawInfiniteLine(ctx, mx, my, px, py, vx, vy, vw, vh);
      drawInfiniteLine(ctx, x2, y2, px, py, vx, vy, vw, vh);

      // Crisp white hairlines
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.15 * lineScale;
      drawInfiniteLine(ctx, x1, y1, px, py, vx, vy, vw, vh);
      drawInfiniteLine(ctx, mx, my, px, py, vx, vy, vw, vh);
      drawInfiniteLine(ctx, x2, y2, px, py, vx, vy, vw, vh);

      // Center square/circle handle + endpoint handles in editor
      const rCenter = 5.5 * lineScale;
      if (isEditor) {
        // Connect p1-p2 faintly
        ctx.setLineDash([4 * lineScale, 4 * lineScale]);
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);

        [
          { x: x1, y: y1, fill: '#e62e3d' },
          { x: x2, y: y2, fill: '#3b82f6' }
        ].forEach(h => {
          ctx.fillStyle = h.fill;
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2 * lineScale;
          ctx.beginPath();
          ctx.arc(h.x, h.y, 7 * lineScale, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }

      // Small center pin
      ctx.fillStyle = 'rgba(20,20,20,0.7)';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.6 * lineScale;
      ctx.beginPath();
      ctx.arc(mx, my, rCenter, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (showCursor && !isEditor && g.showCursor) {
        drawHandCursor(ctx, mx + 2 * lineScale, my + 2 * lineScale, lineScale * 1.15);
      }
    } else if (mask.type === 'radial') {
      const g = getAnimatedRadialGeom(mask, animProgress, animate);
      const cx = vx + g.cx * vw;
      const cy = vy + g.cy * vh;
      const rx = Math.max(2, g.rx * vw);
      const ry = Math.max(2, g.ry * vh);
      const feather = clamp01((mask.feather ?? 60) / 100);
      const innerScale = Math.max(0.14, 1 - feather * 0.72);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(g.rot);

      // Outer ellipse (dark shadow + white stroke)
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2.6 * lineScale;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,0.88)';
      ctx.lineWidth = 1.2 * lineScale;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Inner feather ellipse
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 2.4 * lineScale;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * innerScale, ry * innerScale, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.25 * lineScale;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * innerScale, ry * innerScale, 0, 0, Math.PI * 2);
      ctx.stroke();

      // 4 cardinal handle dots on outer ellipse
      const dotR = (isEditor ? 6.2 : 3.2) * lineScale;
      const pts = [
        [0, -ry],
        [rx, 0],
        [0, ry],
        [-rx, 0]
      ];
      pts.forEach(([px, py]) => {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 1 * lineScale;
        ctx.beginPath();
        ctx.arc(px, py, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      // Center pin
      ctx.fillStyle = 'rgba(15,15,15,0.82)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8 * lineScale;
      ctx.beginPath();
      ctx.arc(0, 0, (isEditor ? 6.5 : 4.2) * lineScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    } else if (mask.type === 'brush') {
      if (showCursor && !isEditor && tipInfo && tipInfo.tipPos) {
        drawBrushCursor(
          ctx,
          vx + tipInfo.tipPos.x,
          vy + tipInfo.tipPos.y,
          tipInfo.tipSize || (vw * 0.08),
          clamp01((mask.feather ?? 55) / 100),
          mask.color || '#e01414'
        );
      }
    }

    ctx.restore();
  }

  /**
   * Draw the glowing label text (e.g. "Mask1-Shadow").
   */
  function drawLabelText(ctx, text, vx, vy, vw, vh, settings, mask, alpha) {
    if (!text) return;
    const fontSize = Math.round(vw * (settings.labelSize / 100));
    const labelY = vy + vh * ((mask && mask.labelY != null ? mask.labelY : 18) / 100);

    ctx.save();
    ctx.globalAlpha = clamp01(alpha ?? 1);
    ctx.font = `700 ${fontSize}px "Montserrat", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (settings.labelGlow) {
      // Soft dark backing shadow for readability over white skies
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = fontSize * 0.55;
      ctx.fillStyle = settings.labelColor || '#ffffff';
      ctx.fillText(text, vx + vw / 2, labelY);

      // Characteristic bright white outer glow from reference video
      ctx.shadowColor = 'rgba(255,255,255,0.92)';
      ctx.shadowBlur = fontSize * 0.42;
      ctx.fillText(text, vx + vw / 2, labelY);

      ctx.shadowBlur = fontSize * 0.18;
      ctx.fillText(text, vx + vw / 2, labelY);
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = fontSize * 0.25;
      ctx.fillStyle = settings.labelColor || '#ffffff';
      ctx.fillText(text, vx + vw / 2, labelY);
    }
    ctx.restore();
  }

  /**
   * Draw the bottom EXIF bar (black during masking, white on final After reveal).
   */
  function drawExifBar(ctx, vw, barY, barH, isAfter, settings) {
    if (barH <= 0) return;
    ctx.save();
    if (!isAfter) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, barY, vw, barH);
      ctx.restore();
      return;
    }

    // White reveal bar with clean EXIF typography matching the reference video
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, barY, vw, barH);

    const line1 = (settings.exifLine1 || '').trim();
    const line2 = (settings.exifLine2 || '').trim();
    const cx = vw / 2;
    const cy = barY + barH * 0.32;
    const size1 = Math.max(12, Math.round(barH * 0.145));
    const size2 = Math.max(9, Math.round(barH * 0.098));

    ctx.textBaseline = 'middle';
    if (line1) {
      // Split prefix like "Shot on " so the camera model renders bold
      const match = line1.match(/^(Shot on|Aufgenommen mit|Foto:)\s+(.+)$/i);
      if (match) {
        const prefix = match[1] + ' ';
        const model = match[2];
        ctx.font = `400 ${size1}px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        const w1 = ctx.measureText(prefix).width;
        ctx.font = `700 ${size1}px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        const w2 = ctx.measureText(model).width;
        const startX = cx - (w1 + w2) / 2;
        ctx.textAlign = 'left';
        ctx.font = `400 ${size1}px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillStyle = '#6b7280';
        ctx.fillText(prefix, startX, cy);
        ctx.font = `700 ${size1}px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillStyle = '#111827';
        ctx.fillText(model, startX + w1, cy);
      } else {
        ctx.textAlign = 'center';
        ctx.font = `700 ${size1}px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillStyle = '#111827';
        ctx.fillText(line1, cx, cy);
      }
    }

    if (line2) {
      ctx.textAlign = 'center';
      ctx.font = `400 ${size2}px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.fillStyle = '#8b92a1';
      ctx.fillText(line2, cx, cy + size1 * 1.45);
    }

    ctx.restore();
  }

  /**
   * Draw previous mask pin icons faintly like Lightroom.
   */
  function drawPreviousPins(ctx, masks, upToIndex, vx, vy, vw, vh) {
    const scale = Math.max(0.85, vw / 720);
    for (let i = 0; i < upToIndex; i++) {
      const m = masks[i];
      if (!m || m.visible === false) continue;
      let px = 0.5, py = 0.5;
      if (m.type === 'linear') {
        px = ((m.p1?.x ?? 0.5) + (m.p2?.x ?? 0.5)) / 2;
        py = ((m.p1?.y ?? 0.5) + (m.p2?.y ?? 0.5)) / 2;
      } else if (m.type === 'radial') {
        px = m.cx ?? 0.5;
        py = m.cy ?? 0.5;
      } else if (m.type === 'brush' && m.strokes && m.strokes.length > 0 && m.strokes[0].points.length > 0) {
        px = m.strokes[0].points[0].x;
        py = m.strokes[0].points[0].y;
      } else {
        continue;
      }
      drawMaskPin(ctx, vx + px * vw, vy + py * vh, scale);
    }
  }

  /**
   * Render a complete video frame at time `tSec`.
   */
  function renderFrameAtTime(ctx, canvasW, canvasH, state, tSec) {
    const { beforeImg, afterImg, masks, settings } = state;
    const { segments, totalDuration } = computeTimeline(masks, settings);
    const vp = getViewport(canvasW, canvasH, settings);
    const { vx, vy, vw, vh, barY, barH } = vp;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Determine active segment
    const t = Math.max(0, Math.min(totalDuration, tSec));
    let seg = segments[segments.length - 1];
    for (let i = 0; i < segments.length; i++) {
      if (t >= segments[i].start && t < segments[i].end) {
        seg = segments[i];
        break;
      }
    }

    const fit = settings.fitMode || 'cover';

    if (seg.type === 'intro') {
      drawFittedImage(ctx, beforeImg, vx, vy, vw, vh, fit);
      drawExifBar(ctx, vw, barY, barH, false, settings);
      return;
    }

    if (seg.type === 'mask') {
      // Base photo
      drawFittedImage(ctx, beforeImg, vx, vy, vw, vh, fit);

      const visibleMasks = masks.filter(m => m.visible !== false);
      // In progressive mode, apply all previously completed masks using the After image!
      if (settings.revealMode === 'progressive' && afterImg) {
        for (let i = 0; i < seg.maskIndex; i++) {
          const pm = visibleMasks[i];
          buildMaskAlpha(pm, vw, vh, 1, false);
          drawMaskedImage(ctx, afterImg, vx, vy, vw, vh, fit);
        }
      }

      const activeMask = seg.mask;
      const localP = clamp01((t - seg.start) / Math.max(0.01, seg.duration));
      const doAnim = activeMask.animate !== false;
      const tipInfo = buildMaskAlpha(activeMask, vw, vh, localP, doAnim);

      // Show faint red overlay mask tint
      drawTintedMask(ctx, vx, vy, vw, vh, activeMask.color || '#e01414', (activeMask.opacity ?? 55) / 100);

      // Previous pins
      if (settings.showPins) {
        drawPreviousPins(ctx, visibleMasks, seg.maskIndex, vx, vy, vw, vh);
      }

      // Guides & animated cursor
      if (settings.showGuides) {
        drawMaskGuides(ctx, activeMask, vx, vy, vw, vh, localP, doAnim, false, tipInfo, settings.showCursor);
      }

      // Label with crisp quick fade-in
      const labelAlpha = Math.min(1, localP / 0.12);
      drawLabelText(ctx, activeMask.name || '', vx, vy, vw, vh, settings, activeMask, labelAlpha);

      drawExifBar(ctx, vw, barY, barH, false, settings);
      return;
    }

    // After segment (with optional transition from previous visual state)
    const transType = settings.transition || 'cut';
    const transDur = Math.min(seg.duration * 0.8, settings.transitionDuration || 0.6);
    const localAfter = t - seg.start;
    const isTransitioning = transType !== 'cut' && localAfter < transDur && beforeImg;

    if (!isTransitioning) {
      drawFittedImage(ctx, afterImg || beforeImg, vx, vy, vw, vh, fit);
      drawExifBar(ctx, vw, barY, barH, true, settings);
      return;
    }

    const u = easeInOutCubic(clamp01(localAfter / Math.max(0.05, transDur)));

    if (transType === 'crossfade') {
      drawFittedImage(ctx, beforeImg, vx, vy, vw, vh, fit);
      ctx.save();
      ctx.globalAlpha = u;
      drawFittedImage(ctx, afterImg || beforeImg, vx, vy, vw, vh, fit);
      ctx.restore();
      drawExifBar(ctx, vw, barY, barH, u > 0.35, settings);
    } else if (transType === 'wipe') {
      drawFittedImage(ctx, beforeImg, vx, vy, vw, vh, fit);
      const splitX = vx + vw * u;
      ctx.save();
      ctx.beginPath();
      ctx.rect(vx, vy, splitX - vx, vh);
      ctx.clip();
      drawFittedImage(ctx, afterImg || beforeImg, vx, vy, vw, vh, fit);
      ctx.restore();
      // Thin white divider line
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(splitX - 1.5, vy, 3, vh);
      drawExifBar(ctx, vw, barY, barH, u > 0.5, settings);
    } else if (transType === 'flash') {
      if (u < 0.45) {
        drawFittedImage(ctx, beforeImg, vx, vy, vw, vh, fit);
        ctx.fillStyle = `rgba(255,255,255,${u / 0.45})`;
        ctx.fillRect(vx, vy, vw, vh);
        drawExifBar(ctx, vw, barY, barH, false, settings);
      } else {
        drawFittedImage(ctx, afterImg || beforeImg, vx, vy, vw, vh, fit);
        ctx.fillStyle = `rgba(255,255,255,${1 - (u - 0.45) / 0.55})`;
        ctx.fillRect(vx, vy, vw, vh);
        drawExifBar(ctx, vw, barY, barH, true, settings);
      }
    }
  }

  /**
   * Render Editor View (interactive handles + selected mask + live brush editing).
   */
  function renderEditorView(ctx, canvasW, canvasH, state) {
    const { beforeImg, afterImg, masks, selectedMaskId, peekAfter, settings } = state;
    const vp = getViewport(canvasW, canvasH, settings);
    const { vx, vy, vw, vh, barY, barH } = vp;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const fit = settings.fitMode || 'cover';
    if (peekAfter && afterImg) {
      drawFittedImage(ctx, afterImg, vx, vy, vw, vh, fit);
      drawExifBar(ctx, vw, barY, barH, true, settings);
      return;
    }

    drawFittedImage(ctx, beforeImg, vx, vy, vw, vh, fit);

    const selectedIndex = masks.findIndex(m => m.id === selectedMaskId);
    const activeMask = selectedIndex >= 0 ? masks[selectedIndex] : null;

    if (activeMask && activeMask.visible !== false) {
      buildMaskAlpha(activeMask, vw, vh, 1, false);
      drawTintedMask(ctx, vx, vy, vw, vh, activeMask.color || '#e01414', (activeMask.opacity ?? 55) / 100);
      if (settings.showPins) {
        drawPreviousPins(ctx, masks, selectedIndex, vx, vy, vw, vh);
      }
      drawMaskGuides(ctx, activeMask, vx, vy, vw, vh, 1, false, true, null, false);
      drawLabelText(ctx, activeMask.name || '', vx, vy, vw, vh, settings, activeMask, 1);
    }

    drawExifBar(ctx, vw, barY, barH, false, settings);
  }

  /**
   * Procedural high-res demo images (moody botanical hydrangea portrait feel)
   * Zero external network dependencies, never taints the canvas.
   */
  function generateDemoImages() {
    const w = 900;
    const h = 1350;

    function paintScene(graded) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');

      // Deep foliage background
      const bg = ctx.createLinearGradient(0, 0, w, h);
      if (graded) {
        bg.addColorStop(0, '#0d2626');
        bg.addColorStop(0.5, '#091a1c');
        bg.addColorStop(1, '#061214');
      } else {
        bg.addColorStop(0, '#2a2b20');
        bg.addColorStop(0.5, '#201e18');
        bg.addColorStop(1, '#141510');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Soft warm/cool ambient bokeh behind subject
      const bokehColors = graded
        ? ['rgba(76,178,196,0.22)', 'rgba(42,110,120,0.28)', 'rgba(130,210,224,0.16)']
        : ['rgba(180,152,110,0.16)', 'rgba(110,130,90,0.22)', 'rgba(140,120,160,0.14)'];
      for (let i = 0; i < 18; i++) {
        const bx = ((i * 197) % w);
        const by = ((i * 263) % h);
        const br = 70 + (i % 5) * 42;
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        g.addColorStop(0, bokehColors[i % bokehColors.length]);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft atmospheric sunbeams & hydrangea/foliage still life (clean photographic demo)
      const lightGlow = ctx.createRadialGradient(w * 0.56, h * 0.42, 30, w * 0.56, h * 0.45, w * 0.72);
      if (graded) {
        lightGlow.addColorStop(0, 'rgba(182, 232, 240, 0.42)');
        lightGlow.addColorStop(0.45, 'rgba(72, 152, 170, 0.22)');
        lightGlow.addColorStop(1, 'rgba(6, 18, 22, 0)');
      } else {
        lightGlow.addColorStop(0, 'rgba(218, 198, 165, 0.28)');
        lightGlow.addColorStop(0.45, 'rgba(140, 130, 102, 0.14)');
        lightGlow.addColorStop(1, 'rgba(20, 20, 16, 0)');
      }
      ctx.fillStyle = lightGlow;
      ctx.fillRect(0, 0, w, h);

      // Subtle misty floating light orbs
      for (let i = 0; i < 16; i++) {
        const ox = w * (0.18 + ((i * 37) % 68) / 100);
        const oy = h * (0.14 + ((i * 53) % 72) / 100);
        const or = 18 + (i % 5) * 16;
        const og = ctx.createRadialGradient(ox, oy, 0, ox, oy, or);
        og.addColorStop(0, graded ? 'rgba(220,248,255,0.28)' : 'rgba(245,232,210,0.16)');
        og.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = og;
        ctx.beginPath();
        ctx.arc(ox, oy, or, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw lush leaves helper
      function drawLeaf(lx, ly, lr, angle, lightCol, darkCol) {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(angle);
        const lg = ctx.createLinearGradient(0, -lr, 0, lr);
        lg.addColorStop(0, lightCol);
        lg.addColorStop(1, darkCol);
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(0, -lr);
        ctx.quadraticCurveTo(lr * 0.85, -lr * 0.2, 0, lr);
        ctx.quadraticCurveTo(-lr * 0.85, -lr * 0.2, 0, -lr);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -lr * 0.85);
        ctx.lineTo(0, lr * 0.85);
        ctx.stroke();
        ctx.restore();
      }

      const lLight = graded ? '#2c685e' : '#56782e';
      const lDark = graded ? '#0d2b27' : '#213111';
      drawLeaf(w * 0.44, h * 0.22, 185, 0.35, lLight, lDark);
      drawLeaf(w * 0.16, h * 0.46, 200, -0.5, lLight, lDark);
      drawLeaf(w * 0.28, h * 0.72, 210, -0.22, lLight, lDark);
      drawLeaf(w * 0.24, h * 0.92, 165, 0.42, lLight, lDark);
      drawLeaf(w * 0.82, h * 0.18, 175, -0.58, lLight, lDark);
      drawLeaf(w * 0.88, h * 0.56, 195, 0.3, lLight, lDark);
      drawLeaf(w * 0.72, h * 0.68, 150, -0.45, lLight, lDark);

      // Draw lush hydrangea clusters helper
      function drawHydrangea(cx, cy, rad, palette) {
        for (let i = 0; i < 48; i++) {
          const a = i * 2.39996;
          const dist = Math.sqrt(i / 48) * rad;
          const px = cx + Math.cos(a) * dist;
          const py = cy + Math.sin(a) * dist;
          const fr = rad * (0.16 + (i % 3) * 0.032);
          ctx.fillStyle = palette[i % palette.length];
          for (let p = 0; p < 4; p++) {
            const pa = a + p * Math.PI * 0.5;
            ctx.beginPath();
            ctx.ellipse(
              px + Math.cos(pa) * fr * 0.52,
              py + Math.sin(pa) * fr * 0.52,
              fr * 0.62,
              fr * 0.44,
              pa,
              0,
              Math.PI * 2
            );
            ctx.fill();
          }
          ctx.fillStyle = 'rgba(255,255,255,0.42)';
          ctx.beginPath();
          ctx.arc(px, py, fr * 0.15, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const hydPal = graded
        ? ['#8be0f0', '#5eb3c9', '#3d829c', '#bcecf5', '#2a5f74']
        : ['#94a0c4', '#747fa6', '#a89ec4', '#5d668a', '#7c86ad'];
      drawHydrangea(w * 0.68, h * 0.06, 185, hydPal);
      drawHydrangea(w * 0.10, h * 0.05, 165, hydPal);
      drawHydrangea(w * 0.14, h * 0.34, 145, hydPal);
      drawHydrangea(w * 0.54, h * 0.46, 200, hydPal);
      drawHydrangea(w * 0.68, h * 0.88, 205, hydPal);

      // Center delicate highlight bloom for focal contrast
      if (graded) {
        const glow = ctx.createRadialGradient(w * 0.54, h * 0.46, 20, w * 0.54, h * 0.46, 330);
        glow.addColorStop(0, 'rgba(235,252,255,0.22)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, h);
      }

      // Subtle filmic vignette
      const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, h * 0.65);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, graded ? 'rgba(2,12,14,0.45)' : 'rgba(12,12,8,0.35)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // Tiny caption watermark inside demo so user knows they can load their own photos
      ctx.save();
      ctx.font = '600 22px "Inter", -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = graded ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.52)';
      ctx.fillText(graded ? 'DEMO • NACHHER' : 'DEMO • VORHER', w / 2, h - 38);
      ctx.restore();

      return c;
    }

    return {
      before: paintScene(false),
      after: paintScene(true)
    };
  }

  /**
   * Sample demo masks modeled directly after the reference video.
   */
  function createDemoMasks() {
    return [
      {
        id: 'demo-1',
        name: 'Mask1-Shadow',
        type: 'linear',
        duration: 1.8,
        feather: 58,
        opacity: 52,
        color: '#e01414',
        labelY: 18,
        invert: false,
        animate: true,
        visible: true,
        p1: { x: 0.96, y: 0.96 },
        p2: { x: 0.38, y: 0.42 }
      },
      {
        id: 'demo-2',
        name: 'Mask2-Shadow',
        type: 'linear',
        duration: 1.6,
        feather: 55,
        opacity: 54,
        color: '#e01414',
        labelY: 18,
        invert: false,
        animate: true,
        visible: true,
        p1: { x: 0.04, y: 0.06 },
        p2: { x: 0.58, y: 0.56 }
      },
      {
        id: 'demo-3',
        name: 'Mask3-LightGlow',
        type: 'radial',
        duration: 2.8,
        feather: 64,
        opacity: 50,
        color: '#e01414',
        labelY: 18,
        invert: false,
        animate: true,
        visible: true,
        cx: 0.67,
        cy: 0.40,
        rx: 0.34,
        ry: 0.28,
        rotation: 0
      },
      {
        id: 'demo-4',
        name: 'Mask4-Whitebalance',
        type: 'brush',
        duration: 2.8,
        feather: 55,
        brushSize: 18,
        opacity: 58,
        color: '#dc0f0f',
        labelY: 18,
        invert: false,
        animate: true,
        visible: true,
        strokes: [
          {
            size: 20,
            feather: 55,
            points: [
              { x: 0.26, y: 0.09 }, { x: 0.29, y: 0.16 }, { x: 0.32, y: 0.25 },
              { x: 0.33, y: 0.34 }, { x: 0.28, y: 0.42 }, { x: 0.22, y: 0.50 },
              { x: 0.16, y: 0.58 }, { x: 0.12, y: 0.67 }, { x: 0.12, y: 0.76 },
              { x: 0.15, y: 0.85 }, { x: 0.19, y: 0.92 }
            ]
          },
          {
            size: 16,
            feather: 55,
            points: [
              { x: 0.42, y: 0.14 }, { x: 0.43, y: 0.24 }, { x: 0.41, y: 0.34 },
              { x: 0.38, y: 0.42 }
            ]
          }
        ]
      },
      {
        id: 'demo-5',
        name: 'Mask5-Highlight',
        type: 'radial',
        duration: 1.9,
        feather: 52,
        opacity: 54,
        color: '#e01414',
        labelY: 18,
        invert: false,
        animate: true,
        visible: true,
        cx: 0.52,
        cy: 0.47,
        rx: 0.14,
        ry: 0.11,
        rotation: 0
      }
    ];
  }

  global.MaskRenderer = {
    getViewport,
    computeTimeline,
    renderFrameAtTime,
    renderEditorView,
    generateDemoImages,
    createDemoMasks,
    clamp01
  };
})(window);
