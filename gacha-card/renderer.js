/**
 * GachaCard Studio — Cinematic 3D Gacha Pull Canvas2D Engine
 * Shared 1:1 between Editor preview, Timeline scrub, and MP4/WebM Video Export.
 */
(function (global) {
  'use strict';

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - clamp01(t), 3); }
  function easeInCubic(t) { t = clamp01(t); return t * t * t; }
  function easeInOutCubic(t) {
    t = clamp01(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  function easeOutBack(t) {
    t = clamp01(t);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  // Deterministic PRNG for repeatable particles & lightning across scrubs/exports
  function hash(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  function hslToRgba(h, s, l, a) {
    return `hsla(${((h % 360) + 360) % 360}, ${s}%, ${l}%, ${a})`;
  }

  /**
   * Compute timeline phase boundaries for 1 or N pulled cards.
   */
  function computeTiming(settings, pullCount) {
    const count = Math.max(1, Math.min(10, Number(pullCount) || Number(settings.pullCount) || 1));
    const introDur = Math.max(0.5, Number(settings.introDur) || 1.1);
    const chargeDur = Math.max(0.9, Number(settings.chargeDur) || 1.9);
    const flashDur = 0.52;
    const flipDur = 0.88;
    const revealDur = Math.max(1.8, Number(settings.revealDur) || 4.0);

    const cardTimings = [];
    const segments = [
      { id: 'intro', label: count > 1 ? '↓' : 'Start', cls: 'seg-intro', start: 0, end: introDur, duration: introDur }
    ];

    let cursor = introDur;
    for (let i = 0; i < count; i++) {
      const start = cursor;
      const chargeStart = start;
      const flashStart = chargeStart + chargeDur;
      const flipStart = flashStart + flashDur;
      const revealStart = flipStart + flipDur;
      const end = revealStart + revealDur;
      cardTimings.push({
        index: i,
        start,
        chargeStart,
        flashStart,
        flipStart,
        revealStart,
        end,
        chargeDur,
        flashDur,
        flipDur,
        revealDur
      });

      if (count === 1) {
        segments.push({ id: 'charge', label: 'Aufladen', cls: 'seg-charge', start: chargeStart, end: flashStart, duration: chargeDur });
        segments.push({ id: 'flash', label: 'Flash', cls: 'seg-flash', start: flashStart, end: flipStart, duration: flashDur });
        segments.push({ id: 'flip', label: '3D Flip', cls: 'seg-flip', start: flipStart, end: revealStart, duration: flipDur });
        segments.push({ id: 'reveal', label: 'Reveal', cls: 'seg-reveal', start: revealStart, end, duration: revealDur });
      } else {
        segments.push({
          id: `card-${i}`,
          cardIndex: i,
          label: `#${i + 1}`,
          cls: 'seg-card',
          start,
          end,
          duration: end - start
        });
      }
      cursor = end;
    }

    return {
      count,
      introStart: 0,
      introDur,
      introEnd: introDur,
      cardTimings,
      // Legacy top-level convenience pointing at first card
      chargeStart: cardTimings[0].chargeStart,
      chargeDur,
      flashStart: cardTimings[0].flashStart,
      flashDur,
      flipStart: cardTimings[0].flipStart,
      flipDur,
      revealStart: cardTimings[0].revealStart,
      revealDur,
      totalDuration: cursor,
      segments
    };
  }

  /**
   * Rarity color palettes.
   */
  function getRarityPalette(rarity, tSec) {
    if (rarity >= 6) {
      const hue = (tSec * 90 + 280) % 360;
      return {
        primary: hslToRgba(hue, 95, 72, 1),
        secondary: hslToRgba(hue + 110, 92, 68, 1),
        glow: hslToRgba(hue + 40, 100, 74, 0.9),
        dark: '#231032',
        borderA: hslToRgba(hue, 95, 76, 1),
        borderB: hslToRgba(hue + 140, 90, 72, 1),
        starFill: '#fff5b8',
        label: 'UR',
        stars: 6
      };
    }
    if (rarity === 5) {
      return {
        primary: '#fbbf24',
        secondary: '#fef08a',
        glow: 'rgba(251, 191, 36, 0.95)',
        dark: '#2e1d06',
        borderA: '#fff0a6',
        borderB: '#d97706',
        starFill: '#fde047',
        label: 'SSR',
        stars: 5
      };
    }
    if (rarity === 4) {
      return {
        primary: '#c084fc',
        secondary: '#f0abfc',
        glow: 'rgba(192, 132, 252, 0.95)',
        dark: '#220f38',
        borderA: '#f5d0fe',
        borderB: '#7e22ce',
        starFill: '#e879f9',
        label: 'SR',
        stars: 4
      };
    }
    return {
      primary: '#38bdf8',
      secondary: '#bae6fd',
      glow: 'rgba(56, 189, 248, 0.9)',
      dark: '#082338',
      borderA: '#e0f2fe',
      borderB: '#0284c7',
      starFill: '#7dd3fc',
      label: 'R',
      stars: 3
    };
  }

  function getThemeConfig(theme) {
    switch (theme) {
      case 'gothic':
        return { bgTop: '#16070d', bgBot: '#090306', backA: '#3d0d1d', backB: '#12060b', accent: '#f43f5e', trim: '#e2e8f0' };
      case 'cyber':
        return { bgTop: '#051526', bgBot: '#02070d', backA: '#0b3248', backB: '#060c1a', accent: '#22d3ee', trim: '#ec4899' };
      case 'sakura':
        return { bgTop: '#291522', bgBot: '#12090f', backA: '#5c2844', backB: '#220e1b', accent: '#f9a8d4', trim: '#fde68a' };
      case 'astral':
      default:
        return { bgTop: '#131b3d', bgBot: '#070914', backA: '#23295e', backB: '#0e1129', accent: '#fbbf24', trim: '#f8e3a3' };
    }
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawStarShape(ctx, cx, cy, outerR, innerR, points) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = (i * Math.PI) / points - Math.PI / 2;
      const rad = i % 2 === 0 ? outerR : innerR;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  /**
   * Compute base card geometry for any canvas aspect ratio.
   */
  function getCardRect(w, h) {
    const cardRatio = 0.64; // classic collectible card ratio
    let ch = h * 0.72;
    let cw = ch * cardRatio;
    if (cw > w * 0.76) {
      cw = w * 0.76;
      ch = cw / cardRatio;
    }
    return { cw, ch, cx: w / 2, cy: h / 2 };
  }

  /**
   * Draw rotating celestial / magic ring behind the card during charge & reveal.
   */
  function drawMagicCircle(ctx, cx, cy, radius, angle, color, alpha, theme) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, radius * 0.008);

    // Outer double circle
    ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, radius * 0.92, 0, Math.PI * 2); ctx.stroke();

    // Inner polygon / hexagram / star
    const sides = theme === 'cyber' ? 6 : 8;
    ctx.lineWidth = Math.max(1, radius * 0.005);
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      const off = k * (Math.PI / sides);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2 + off;
        const px = Math.cos(a) * radius * 0.88;
        const py = Math.sin(a) * radius * 0.88;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Tick marks around ring
    const ticks = 24;
    for (let i = 0; i < ticks; i++) {
      const a = (i / ticks) * Math.PI * 2;
      const r1 = radius * 0.92;
      const r2 = radius * (i % 3 === 0 ? 1.06 : 0.98);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draw rotating volumetric light rays behind card.
   */
  function drawLightRays(ctx, cx, cy, maxR, tSec, color, alpha, count = 14) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tSec * 0.22);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const spread = (Math.PI / count) * (0.28 + hash(i * 3.1) * 0.28);
      const len = maxR * (0.72 + hash(i * 7.3) * 0.35);
      const g = ctx.createRadialGradient(0, 0, 10, 0, 0, len);
      g.addColorStop(0, `rgba(255,255,255,${alpha * 0.55})`);
      g.addColorStop(0.45, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.globalAlpha = alpha * (0.45 + 0.35 * Math.sin(tSec * 3.5 + i));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, len, a - spread, a + spread);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Draw jagged crackling lightning bolts radiating around the card during charge.
   */
  function drawLightningArcs(ctx, cx, cy, cw, ch, tSec, color, intensity) {
    if (intensity <= 0.01) return;
    const frameBucket = Math.floor(tSec * 16);
    const numBolts = Math.floor(2 + intensity * 4);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let b = 0; b < numBolts; b++) {
      const seed = frameBucket * 17.3 + b * 41.7;
      if (hash(seed) > 0.3 + intensity * 0.65) continue;

      const angle = hash(seed + 1.1) * Math.PI * 2;
      const sx = cx + Math.cos(angle) * cw * 0.42;
      const sy = cy + Math.sin(angle) * ch * 0.42;
      const len = (cw * 0.35 + hash(seed + 2.2) * cw * 0.55) * (0.65 + intensity * 0.55);

      const pts = [{ x: sx, y: sy }];
      const segs = 6;
      for (let s = 1; s <= segs; s++) {
        const u = s / segs;
        const jx = (hash(seed + s * 5.3) - 0.5) * cw * 0.16;
        const jy = (hash(seed + s * 9.7) - 0.5) * cw * 0.16;
        pts.push({
          x: sx + Math.cos(angle) * len * u + jx,
          y: sy + Math.sin(angle) * len * u + jy
        });
      }

      // Outer colored glow
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.65 * intensity;
      ctx.lineWidth = Math.max(4, cw * 0.018);
      ctx.beginPath();
      pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
      ctx.stroke();

      // White hot core
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.92 * intensity;
      ctx.lineWidth = Math.max(1.5, cw * 0.006);
      ctx.beginPath();
      pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draw ambient drifting particles (stars, petals, embers, sparks).
   */
  function drawAmbientParticles(ctx, w, h, tSec, theme, pal, intensity) {
    const count = 34;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const seed = i * 13.7;
      const speed = 0.05 + hash(seed + 1) * 0.09;
      let px = hash(seed + 2) * w;
      let py = ((hash(seed + 3) - tSec * speed) % 1 + 1) % 1 * h;
      const sway = Math.sin(tSec * 1.4 + seed) * (14 + hash(seed + 4) * 24);
      const size = (2.5 + hash(seed + 5) * 5.5) * (w / 720);
      const alpha = (0.28 + 0.45 * Math.sin(tSec * 3.1 + seed)) * Math.min(1.2, intensity);
      if (alpha <= 0.03) continue;

      if (theme === 'sakura') {
        px = ((hash(seed + 2) + tSec * speed * 0.65) % 1) * w + sway * 0.5;
        py = ((hash(seed + 3) + tSec * speed * 1.1) % 1) * h;
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.translate(px, py);
        ctx.rotate(tSec * 1.3 + seed);
        ctx.fillStyle = `rgba(255, 198, 224, ${alpha * 0.9})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, size * 1.45, size * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (theme === 'gothic') {
        ctx.fillStyle = i % 2 === 0 ? `rgba(255,95,115,${alpha})` : `rgba(255,190,110,${alpha * 0.8})`;
        ctx.beginPath();
        ctx.arc(px + sway * 0.4, py, size * 0.75, 0, Math.PI * 2);
        ctx.fill();
      } else if (theme === 'cyber') {
        ctx.fillStyle = i % 2 === 0 ? `rgba(34,211,238,${alpha})` : `rgba(236,72,153,${alpha * 0.85})`;
        ctx.fillRect(px + sway * 0.3, py, size * 0.7, size * 2.2);
      } else {
        ctx.save();
        ctx.translate(px + sway, py);
        ctx.rotate(tSec * 0.8 + seed);
        ctx.fillStyle = i % 3 === 0 ? `rgba(255,255,255,${alpha})` : pal.secondary;
        ctx.globalAlpha = Math.max(0, alpha * 0.9);
        drawStarShape(ctx, 0, 0, size * 1.3, size * 0.32, 4);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /**
   * Draw explosive star/spark burst right when the card flips!
   */
  function drawFlipBurst(ctx, cx, cy, cw, localP, pal, theme) {
    if (localP <= 0 || localP >= 1) return;
    const e = easeOutCubic(localP);
    const fade = Math.pow(1 - localP, 1.3);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Expanding shockwave ring
    const ringR = cw * (0.28 + e * 1.85);
    ctx.strokeStyle = pal.secondary;
    ctx.globalAlpha = fade * 0.88;
    ctx.lineWidth = Math.max(2, (1 - e) * 26);
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Second crisp white inner ring
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = fade * 0.75;
    ctx.lineWidth = Math.max(1, (1 - e) * 9);
    ctx.beginPath();
    ctx.arc(cx, cy, ringR * 0.86, 0, Math.PI * 2);
    ctx.stroke();

    // Radial burst sparks
    const n = 42;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (hash(i * 9.1) - 0.5) * 0.25;
      const dist = cw * (0.18 + e * (0.9 + hash(i * 4.4) * 1.4));
      const px = cx + Math.cos(a) * dist;
      const py = cy + Math.sin(a) * dist;
      const sz = (5 + hash(i * 2.7) * 10) * (1 - e * 0.45) * (cw / 460);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);
      ctx.globalAlpha = fade * (0.65 + 0.35 * hash(i));
      if (theme === 'sakura') {
        ctx.fillStyle = i % 2 === 0 ? '#ffd1e6' : '#ffffff';
        ctx.beginPath(); ctx.ellipse(0, 0, sz * 1.4, sz * 0.65, 0, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : pal.primary;
        drawStarShape(ctx, 0, 0, sz * 1.45, sz * 0.35, 4);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Draw the ornate procedural Gacha Card Back in local coordinates (-cw/2..cw/2, -ch/2..ch/2).
   */
  function drawCardBack(ctx, cw, ch, theme, pal, backLogoImg, tSec) {
    const r = cw * 0.055;
    const tc = getThemeConfig(theme);

    // Metallic outer frame
    const frameGrad = ctx.createLinearGradient(-cw / 2, -ch / 2, cw / 2, ch / 2);
    frameGrad.addColorStop(0, pal.borderA);
    frameGrad.addColorStop(0.5, pal.primary);
    frameGrad.addColorStop(1, pal.borderB);

    roundRectPath(ctx, -cw / 2, -ch / 2, cw, ch, r);
    ctx.fillStyle = frameGrad;
    ctx.fill();

    // Inner deep card surface
    const pad = cw * 0.036;
    roundRectPath(ctx, -cw / 2 + pad, -ch / 2 + pad, cw - pad * 2, ch - pad * 2, r * 0.72);
    const bg = ctx.createRadialGradient(0, 0, cw * 0.06, 0, 0, ch * 0.6);
    bg.addColorStop(0, tc.backA);
    bg.addColorStop(1, tc.backB);
    ctx.fillStyle = bg;
    ctx.fill();

    // Subtle geometric lattice inside clip
    ctx.save();
    roundRectPath(ctx, -cw / 2 + pad, -ch / 2 + pad, cw - pad * 2, ch - pad * 2, r * 0.72);
    ctx.clip();

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = Math.max(1, cw * 0.004);
    const step = cw * 0.14;
    if (theme === 'cyber') {
      for (let y = -ch / 2; y < ch / 2; y += step * 0.86) {
        ctx.beginPath(); ctx.moveTo(-cw / 2, y); ctx.lineTo(cw / 2, y); ctx.stroke();
      }
      for (let x = -cw / 2; x < cw / 2; x += step) {
        ctx.beginPath(); ctx.moveTo(x, -ch / 2); ctx.lineTo(x + ch * 0.25, ch / 2); ctx.stroke();
      }
    } else {
      for (let i = -10; i <= 10; i++) {
        ctx.beginPath(); ctx.moveTo(i * step, -ch / 2); ctx.lineTo(i * step + ch * 0.4, ch / 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(i * step, -ch / 2); ctx.lineTo(i * step - ch * 0.4, ch / 2); ctx.stroke();
      }
    }

    // Inner ornamental frame line
    const p2 = cw * 0.075;
    roundRectPath(ctx, -cw / 2 + p2, -ch / 2 + p2, cw - p2 * 2, ch - p2 * 2, r * 0.5);
    ctx.strokeStyle = pal.borderA;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = Math.max(1.5, cw * 0.006);
    ctx.stroke();

    // Corner diamond ornaments
    const corners = [
      [-cw / 2 + p2, -ch / 2 + p2],
      [cw / 2 - p2, -ch / 2 + p2],
      [cw / 2 - p2, ch / 2 - p2],
      [-cw / 2 + p2, ch / 2 - p2]
    ];
    ctx.fillStyle = pal.secondary;
    corners.forEach(([kx, ky]) => {
      drawStarShape(ctx, kx, ky, cw * 0.036, cw * 0.011, 4);
      ctx.fill();
    });

    // Center Emblem Crest
    ctx.globalAlpha = 1;
    const emR = cw * 0.26;
    const glowG = ctx.createRadialGradient(0, 0, emR * 0.1, 0, 0, emR * 1.45);
    glowG.addColorStop(0, pal.glow);
    glowG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glowG;
    ctx.beginPath(); ctx.arc(0, 0, emR * 1.45, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = pal.borderA;
    ctx.lineWidth = Math.max(2, cw * 0.007);
    ctx.beginPath(); ctx.arc(0, 0, emR, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = Math.max(1, cw * 0.004);
    ctx.beginPath(); ctx.arc(0, 0, emR * 0.84, 0, Math.PI * 2); ctx.stroke();

    if (backLogoImg) {
      ctx.save();
      ctx.beginPath(); ctx.arc(0, 0, emR * 0.78, 0, Math.PI * 2); ctx.clip();
      const iw = backLogoImg.naturalWidth || backLogoImg.width;
      const ih = backLogoImg.naturalHeight || backLogoImg.height;
      const s = Math.max((emR * 1.56) / iw, (emR * 1.56) / ih);
      ctx.drawImage(backLogoImg, (-iw * s) / 2, (-ih * s) / 2, iw * s, ih * s);
      ctx.restore();
    } else {
      // Built-in celestial compass star emblem
      ctx.save();
      ctx.rotate(Math.sin(tSec * 0.9) * 0.06);
      ctx.fillStyle = pal.borderA;
      drawStarShape(ctx, 0, 0, emR * 0.82, emR * 0.18, 4);
      ctx.fill();
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = pal.primary;
      drawStarShape(ctx, 0, 0, emR * 0.56, emR * 0.14, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, emR * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Diagonal light sheen sweep over card back
    const sheenX = ((tSec * 0.55) % 2 - 0.5) * cw * 2.2;
    const sheen = ctx.createLinearGradient(sheenX - cw * 0.35, -ch / 2, sheenX + cw * 0.35, ch / 2);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(-cw / 2, -ch / 2, cw, ch);

    ctx.restore();
  }

  /**
   * Draw Element icon glyph cleanly.
   */
  function drawElementGlyph(ctx, x, y, r, element, color) {
    if (!element || element === 'none') return;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.font = `700 ${Math.round(r * 1.4)}px "Segoe UI Symbol", "Apple Color Emoji", "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const map = {
      star: '✦',
      fire: '🔥',
      ice: '❄',
      moon: '☾',
      bolt: '⚡',
      leaf: '✿',
      heart: '♥'
    };
    if (element === 'star') {
      drawStarShape(ctx, 0, 0, r * 0.72, r * 0.22, 4);
      ctx.fill();
    } else {
      ctx.fillText(map[element] || '✦', 0, r * 0.05);
    }
    ctx.restore();
  }

  /**
   * Draw the front Hero Gacha Character Card in local coordinates (-cw/2..cw/2, -ch/2..ch/2).
   */
  function drawCardFront(ctx, cw, ch, card, settings, pal, tSec, revealLocal) {
    const r = cw * 0.055;

    // Metallic ornate outer border
    const frameGrad = ctx.createLinearGradient(-cw / 2, -ch / 2, cw / 2, ch / 2);
    frameGrad.addColorStop(0, pal.borderA);
    frameGrad.addColorStop(0.5, pal.primary);
    frameGrad.addColorStop(1, pal.borderB);

    roundRectPath(ctx, -cw / 2, -ch / 2, cw, ch, r);
    ctx.fillStyle = frameGrad;
    ctx.fill();

    const pad = cw * 0.032;
    const ix = -cw / 2 + pad;
    const iy = -ch / 2 + pad;
    const iw = cw - pad * 2;
    const ih = ch - pad * 2;

    ctx.save();
    roundRectPath(ctx, ix, iy, iw, ih, r * 0.72);
    ctx.clip();

    // Draw Cosplay Photo with per-card Zoom & Pan!
    const img = card.photoImg;
    if (img) {
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      const coverScale = Math.max(iw / natW, ih / natH);
      const zoom = (card.photoZoom || 100) / 100;
      const drawW = natW * coverScale * zoom;
      const drawH = natH * coverScale * zoom;
      const ox = ((card.photoOffsetX || 0) / 100) * drawW;
      const oy = ((card.photoOffsetY || 0) / 100) * drawH;
      ctx.drawImage(img, -drawW / 2 + ox, -drawH / 2 + oy, drawW, drawH);
    } else {
      ctx.fillStyle = '#191c26';
      ctx.fillRect(ix, iy, iw, ih);
    }

    // Bottom dark cinematic gradient for readable Gacha Nameplate
    const gradBot = ctx.createLinearGradient(0, iy + ih * 0.44, 0, iy + ih);
    gradBot.addColorStop(0, 'rgba(6, 8, 14, 0)');
    gradBot.addColorStop(0.55, 'rgba(6, 8, 14, 0.58)');
    gradBot.addColorStop(1, 'rgba(5, 7, 12, 0.94)');
    ctx.fillStyle = gradBot;
    ctx.fillRect(ix, iy + ih * 0.44, iw, ih * 0.56);

    // Subtle top vignette
    const gradTop = ctx.createLinearGradient(0, iy, 0, iy + ih * 0.22);
    gradTop.addColorStop(0, 'rgba(0,0,0,0.45)');
    gradTop.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradTop;
    ctx.fillRect(ix, iy, iw, ih * 0.22);

    // Holographic foil diagonal sheen sweep!
    const foilAlpha = ((settings.foilStrength ?? 65) / 100) * 0.36;
    if (foilAlpha > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sweep = Math.sin(tSec * 1.15) * 0.65;
      const sx = sweep * cw;
      const foil = ctx.createLinearGradient(sx - cw * 0.5, -ch / 2, sx + cw * 0.5, ch / 2);
      const hBase = (tSec * 45) % 360;
      foil.addColorStop(0, 'rgba(255,255,255,0)');
      foil.addColorStop(0.32, hslToRgba(hBase, 95, 72, foilAlpha * 0.55));
      foil.addColorStop(0.5, `rgba(255,255,255,${foilAlpha * 0.9})`);
      foil.addColorStop(0.68, hslToRgba(hBase + 115, 95, 70, foilAlpha * 0.5));
      foil.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = foil;
      ctx.fillRect(ix, iy, iw, ih);
      ctx.restore();
    }

    // Fine inner decorative frame line
    const p2 = cw * 0.024;
    roundRectPath(ctx, ix + p2, iy + p2, iw - p2 * 2, ih - p2 * 2, r * 0.5);
    ctx.strokeStyle = pal.borderA;
    ctx.globalAlpha = 0.58;
    ctx.lineWidth = Math.max(1.2, cw * 0.0045);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Top-left Rarity Badge (SSR / SR / UR / R)
    const badgeText = (card.badgeText || pal.label).trim().toUpperCase();
    if (badgeText) {
      const bx = ix + cw * 0.06;
      const by = iy + cw * 0.06;
      const bh = cw * 0.088;
      ctx.font = `800 ${Math.round(cw * 0.048)}px "Inter", -apple-system, sans-serif`;
      const bw = Math.max(cw * 0.16, ctx.measureText(badgeText).width + cw * 0.07);
      roundRectPath(ctx, bx, by, bw, bh, bh * 0.35);
      ctx.fillStyle = 'rgba(10, 12, 20, 0.72)';
      ctx.fill();
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = Math.max(1.5, cw * 0.005);
      ctx.stroke();
      ctx.fillStyle = pal.secondary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx + bw / 2, by + bh / 2 + 0.5);
    }

    // Top-right Element Medallion
    if (card.element && card.element !== 'none') {
      const ex = ix + iw - cw * 0.105;
      const ey = iy + cw * 0.105;
      const er = cw * 0.056;
      ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10, 12, 20, 0.72)';
      ctx.fill();
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = Math.max(1.4, cw * 0.0045);
      ctx.stroke();
      drawElementGlyph(ctx, ex, ey, er * 0.92, card.element, pal.secondary);
    }

    // Bottom Gacha Nameplate & Animated Stars
    const starCount = pal.stars;
    const starY = iy + ih - cw * 0.36;
    const starSize = cw * 0.048;
    const starGap = cw * 0.082;
    const startSX = -((starCount - 1) * starGap) / 2;

    for (let i = 0; i < starCount; i++) {
      const sp = clamp01((revealLocal - (0.08 + i * 0.11)) / 0.24);
      if (sp <= 0) continue;
      const sc = easeOutBack(sp);
      ctx.save();
      ctx.translate(startSX + i * starGap, starY);
      ctx.scale(sc, sc);
      ctx.shadowColor = pal.glow;
      ctx.shadowBlur = cw * 0.032;
      ctx.fillStyle = pal.starFill;
      drawStarShape(ctx, 0, 0, starSize, starSize * 0.42, 5);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(0.8, cw * 0.0025);
      ctx.stroke();
      ctx.restore();
    }

    // Nameplate fade/slide in
    const infoAlpha = easeOutCubic(clamp01((revealLocal - 0.05) / 0.45));
    const slideY = (1 - infoAlpha) * cw * 0.045;
    ctx.save();
    ctx.globalAlpha = infoAlpha;
    ctx.translate(0, slideY);

    // Character Name
    const charName = (card.charName || 'Character').trim();
    const nameFont = Math.round(cw * 0.105);
    ctx.font = `800 ${nameFont}px "Montserrat", "Inter", -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = cw * 0.04;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(charName, 0, iy + ih - cw * 0.235, iw * 0.88);
    ctx.shadowColor = pal.glow;
    ctx.shadowBlur = cw * 0.025;
    ctx.fillText(charName, 0, iy + ih - cw * 0.235, iw * 0.88);
    ctx.shadowBlur = 0;

    // Franchise / Series subtitle with thin accent lines
    const fran = (card.franchise || '').trim().toUpperCase();
    if (fran) {
      const fSize = Math.round(cw * 0.034);
      ctx.font = `700 ${fSize}px "Inter", -apple-system, sans-serif`;
      const fy = iy + ih - cw * 0.145;
      ctx.fillStyle = pal.secondary;
      const fw = Math.min(iw * 0.65, ctx.measureText(fran).width);
      ctx.fillText(fran, 0, fy, iw * 0.66);

      ctx.strokeStyle = pal.primary;
      ctx.globalAlpha = infoAlpha * 0.65;
      ctx.lineWidth = Math.max(1, cw * 0.003);
      ctx.beginPath();
      ctx.moveTo(-fw / 2 - cw * 0.08, fy);
      ctx.lineTo(-fw / 2 - cw * 0.02, fy);
      ctx.moveTo(fw / 2 + cw * 0.02, fy);
      ctx.lineTo(fw / 2 + cw * 0.08, fy);
      ctx.stroke();
      ctx.globalAlpha = infoAlpha;
    }

    // Cosplayer & optional Photo Credit pill row
    const tags = [];
    if (card.cosplayer && card.cosplayer.trim()) tags.push(`COS ${card.cosplayer.trim()}`);
    if (card.photoCredit && card.photoCredit.trim()) tags.push(`FOTO ${card.photoCredit.trim()}`);
    if (tags.length) {
      const ty = iy + ih - cw * 0.068;
      const tFont = Math.round(cw * 0.031);
      ctx.font = `600 ${tFont}px "Inter", -apple-system, sans-serif`;
      const label = tags.join('   •   ');
      const tw = ctx.measureText(label).width + cw * 0.08;
      const th = cw * 0.064;
      roundRectPath(ctx, -tw / 2, ty - th / 2, tw, th, th / 2);
      ctx.fillStyle = 'rgba(0,0,0,0.58)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = Math.max(1, cw * 0.0028);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillText(label, 0, ty + 0.5, iw * 0.86);
    }

    ctx.restore();
    ctx.restore();
  }

  /**
   * Draw subtle layered drifting mist/fog that parts & dissipates as the card flips.
   * `layer` = 'back' (behind card) or 'front' (wisps lightly wrapping card edges).
   */
  function drawFogLayer(ctx, w, h, tSec, pal, theme, alpha, spread, layer) {
    if (alpha <= 0.008) return;
    const isFront = layer === 'front';
    const count = isFront ? 7 : 10;
    const tint = theme === 'sakura'
      ? [255, 224, 240]
      : theme === 'gothic'
        ? [235, 195, 205]
        : theme === 'cyber'
          ? [175, 235, 250]
          : [224, 228, 252];

    ctx.save();
    for (let i = 0; i < count; i++) {
      const seed = (isFront ? 91.3 : 19.7) + i * 23.1;
      const dir = i % 2 === 0 ? 1 : -1;
      const speed = (isFront ? 0.038 : 0.024) + hash(seed + 1) * 0.022;
      const baseX = ((hash(seed + 2) + tSec * speed * dir) % 1.5 + 1.5) % 1.5 - 0.25;
      const yBand = isFront
        ? 0.44 + hash(seed + 3) * 0.56
        : 0.16 + hash(seed + 3) * 0.80;

      // Push mist softly outward from center as card flips!
      const dxCenter = baseX - 0.5;
      const px = (0.5 + dxCenter * (1 + spread * 1.15)) * w;
      const py = (yBand + Math.sin(tSec * 0.7 + seed) * 0.03 + (yBand - 0.5) * spread * 0.45) * h;

      const radX = w * (0.38 + hash(seed + 4) * 0.34);
      const radY = h * (isFront ? (0.14 + hash(seed + 5) * 0.11) : (0.18 + hash(seed + 5) * 0.15));

      const puffAlpha = alpha * (isFront ? 0.20 : 0.26) * (0.72 + 0.28 * Math.sin(tSec * 1.1 + seed));
      if (puffAlpha <= 0.005) continue;

      ctx.save();
      ctx.translate(px, py);
      ctx.scale(radX, radY);
      const g = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
      g.addColorStop(0, `rgba(${tint[0]},${tint[1]},${tint[2]},${puffAlpha})`);
      g.addColorStop(0.55, `rgba(${tint[0]},${tint[1]},${tint[2]},${puffAlpha * 0.42})`);
      g.addColorStop(1, `rgba(${tint[0]},${tint[1]},${tint[2]},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Extra subtle rarity-tinted ground haze at bottom edge
    if (!isFront) {
      const hazeH = h * 0.46;
      const gBot = ctx.createLinearGradient(0, h - hazeH, 0, h);
      gBot.addColorStop(0, 'rgba(0,0,0,0)');
      gBot.addColorStop(1, `rgba(${tint[0]},${tint[1]},${tint[2]},${alpha * 0.24})`);
      ctx.fillStyle = gBot;
      ctx.fillRect(0, h - hazeH, w, hazeH);

      // Gentle glow kiss from active rarity in center of fog
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.18;
      const aura = ctx.createRadialGradient(w / 2, h * 0.54, 10, w / 2, h * 0.54, w * 0.72);
      aura.addColorStop(0, pal.glow);
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  /**
   * Draw full background (blurred photo backdrop OR deep themed gradient).
   */
  function drawBackground(ctx, w, h, photoImg, theme, pal, showPhotoBg) {
    const tc = getThemeConfig(theme);
    const bg = ctx.createRadialGradient(w / 2, h * 0.46, w * 0.05, w / 2, h / 2, Math.max(w, h) * 0.78);
    bg.addColorStop(0, tc.bgTop);
    bg.addColorStop(1, tc.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (showPhotoBg && photoImg) {
      ctx.save();
      ctx.globalAlpha = 0.24;
      try { ctx.filter = 'blur(26px) saturate(1.25)'; } catch (_) {}
      const iw = photoImg.naturalWidth || photoImg.width;
      const ih = photoImg.naturalHeight || photoImg.height;
      const s = Math.max(w / iw, h / ih) * 1.15;
      ctx.drawImage(photoImg, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
      ctx.restore();

      const ov = ctx.createRadialGradient(w / 2, h / 2, w * 0.1, w / 2, h / 2, h * 0.7);
      ov.addColorStop(0, 'rgba(6,8,14,0.38)');
      ov.addColorStop(1, 'rgba(4,5,10,0.88)');
      ctx.fillStyle = ov;
      ctx.fillRect(0, 0, w, h);
    }

    // Soft rarity atmospheric aura glow behind center
    const aura = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.75);
    aura.addColorStop(0, pal.glow);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  /**
   * Draw sleek pull counter pill (e.g. "2 / 5") during multi-card pulls.
   */
  function drawPullCounter(ctx, w, h, currentIdx, total, pal) {
    if (total <= 1) return;
    const text = `${currentIdx + 1} / ${total}`;
    const fs = Math.round(w * 0.033);
    ctx.save();
    ctx.font = `700 ${fs}px "Inter", -apple-system, sans-serif`;
    const tw = ctx.measureText(text).width + w * 0.065;
    const th = w * 0.064;
    const px = w / 2 - tw / 2;
    const py = h * 0.048;
    roundRectPath(ctx, px, py, tw, th, th / 2);
    ctx.fillStyle = 'rgba(10, 12, 20, 0.68)';
    ctx.fill();
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = Math.max(1.2, w * 0.003);
    ctx.stroke();
    ctx.fillStyle = pal.secondary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, py + th / 2 + 0.5);
    ctx.restore();
  }

  /**
   * Main frame render entry point (supports 1 to 10 pulled cards!).
   */
  function renderFrameAtTime(ctx, w, h, state, tSec) {
    const s = state.settings;
    const cards = (state.cards && state.cards.length) ? state.cards : [state.settings];
    const count = cards.length;
    const timing = computeTiming(s, count);
    const t = Math.max(0, Math.min(timing.totalDuration, tSec));
    const { cw, ch, cx, cy } = getCardRect(w, h);
    const fxInt = (s.fxIntensity ?? 100) / 100;
    const fogMaster = (s.showFog !== false ? ((s.fogStrength ?? 55) / 100) : 0);

    // ---- PHASE 0: INTRO (Single half-size fly-in OR Multi-card all-sides fly-in!) ----
    if (t < timing.introEnd && count > 1) {
      const u = t / timing.introDur;
      const firstCard = cards[0];
      const pal = getRarityPalette(firstCard.fakeOut && firstCard.rarity >= 5 ? 4 : firstCard.rarity, t);
      const theme = firstCard.theme || 'astral';

      drawBackground(ctx, w, h, null, theme, pal, false);
      if (s.showRays !== false) {
        drawLightRays(ctx, cx, cy, Math.max(w, h) * 0.7, t, pal.glow, (0.1 + 0.25 * u) * fxInt, 14);
        drawMagicCircle(ctx, cx, cy, cw * 0.78, t * 0.35, pal.primary, (0.12 + 0.28 * u) * fxInt, theme);
      }
      if (fogMaster > 0.008) {
        drawFogLayer(ctx, w, h, t, pal, theme, (0.88 + 0.14 * u) * fogMaster, 0, 'back');
      }
      if (s.showParticles !== false) {
        drawAmbientParticles(ctx, w, h, t, theme, pal, fxInt);
      }

      // Draw all N cards flying in from all directions around the viewport into a fanned center stack!
      const travelDist = Math.hypot(w, h) * 0.68;
      for (let i = count - 1; i >= 0; i--) {
        const card = cards[i];
        const cardPal = getRarityPalette(card.fakeOut && card.rarity >= 5 ? 4 : card.rarity, t);
        const startDelay = (i / count) * 0.42;
        const localU = clamp01((u - startDelay) / Math.max(0.32, 0.92 - startDelay));
        const flyE = easeOutCubic(localU);

        // Even 360° angular distribution around the screen with golden offset
        const angle = (i / count) * Math.PI * 2 + Math.PI * 0.22;
        const sx = cx + Math.cos(angle) * travelDist;
        const sy = cy + Math.sin(angle) * travelDist;

        // Subtle resting fan offset in the center deck
        const stackOffset = (i - (count - 1) / 2);
        const destX = cx + stackOffset * cw * (count > 5 ? 0.018 : 0.032);
        const destY = cy + Math.abs(stackOffset) * ch * 0.009;
        const destRot = stackOffset * (count > 5 ? 0.03 : 0.048);

        const px = lerp(sx, destX, flyE);
        const py = lerp(sy, destY, flyE);
        const rot = lerp((angle % Math.PI) - Math.PI / 2, destRot, flyE);
        const sc = lerp(0.46, 0.92 - Math.min(0.08, i * 0.012), flyE);
        const al = clamp01(0.25 + 0.75 * (localU / 0.22));

        ctx.save();
        ctx.globalAlpha = al;
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.scale(sc, sc);
        ctx.shadowColor = cardPal.glow;
        ctx.shadowBlur = cw * 0.08;
        drawCardBack(ctx, cw, ch, card.theme || 'astral', cardPal, state.backLogoImg, t + i * 0.3);
        ctx.restore();
      }

      if (fogMaster > 0.008) {
        drawFogLayer(ctx, w, h, t, pal, theme, (0.85 + 0.1 * u) * fogMaster, 0, 'front');
      }
      return 'intro';
    }

    // Determine active card index & per-card timing window
    let cardIdx = 0;
    let ct = timing.cardTimings[0];
    if (t >= timing.introEnd) {
      for (let i = 0; i < timing.cardTimings.length; i++) {
        if (t >= timing.cardTimings[i].start && t <= timing.cardTimings[i].end) {
          cardIdx = i;
          ct = timing.cardTimings[i];
          break;
        }
        if (i === timing.cardTimings.length - 1) {
          cardIdx = i;
          ct = timing.cardTimings[i];
        }
      }
    }

    const activeCard = cards[cardIdx];
    const theme = activeCard.theme || 'astral';
    const targetRarity = Number(activeCard.rarity) || 5;
    const fakeOutActive = !!activeCard.fakeOut && targetRarity >= 5;
    const fakeOutBreakT = ct.chargeStart + ct.chargeDur * 0.56;
    const activeRarity = (fakeOutActive && t < fakeOutBreakT) ? 4 : targetRarity;
    const pal = getRarityPalette(activeRarity, t);
    const targetPal = getRarityPalette(targetRarity, t);

    // Phase states
    let phase = 'intro';
    let shakeX = 0, shakeY = 0, tiltZ = 0;
    let scale = 1;
    let cardAlpha = 1;
    let flipAngle = 0; // 0 = back, Math.PI = front
    let whiteout = 0;
    let screenFlash = 0;
    let rayAlpha = 0.18;
    let circleAlpha = 0.15;
    let lightningInt = 0;
    let revealLocal = 0;
    let burstP = 0;
    let fogAlpha = 0;
    let fogSpread = 0;

    if (t < timing.introEnd) {
      // Single-card intro: ~half size flying out of deep mist!
      phase = 'intro';
      const u = t / timing.introDur;
      const flyE = easeOutCubic(clamp01(u / 0.92));
      const settle = easeOutCubic(clamp01(u));
      scale = 0.48 + 0.48 * flyE;
      const flyY = (1 - flyE) * h * 0.14;
      const hoverY = Math.sin(t * 2.2) * h * 0.01 * settle;
      shakeY = flyY + hoverY;
      tiltZ = (1 - flyE) * -0.14 + Math.sin(t * 1.4) * 0.03 * settle;
      cardAlpha = clamp01(0.32 + 0.68 * (u / 0.28));
      rayAlpha = 0.08 + 0.14 * flyE;
      circleAlpha = 0.08 + 0.17 * flyE;
      fogAlpha = 0.90 + 0.10 * settle;
    } else if (t < ct.flashStart) {
      phase = 'charge';
      const u = (t - ct.chargeStart) / ct.chargeDur;
      const e = easeInCubic(u);
      scale = 0.94 + 0.10 * easeOutCubic(Math.min(1, u * 1.3));
      const amp = cw * (0.004 + e * 0.036);
      shakeX = Math.sin(t * 58) * amp + Math.cos(t * 97) * amp * 0.4;
      shakeY = Math.cos(t * 64) * amp * 0.7;
      tiltZ = Math.sin(t * 32) * (0.015 + e * 0.06);
      rayAlpha = 0.22 + e * 0.65;
      circleAlpha = 0.26 + e * 0.65;
      lightningInt = (0.2 + e * 0.95) * fxInt;
      whiteout = e * 0.55;
      fogAlpha = 0.95 + e * 0.2;
      fogSpread = e * 0.12;

      if (fakeOutActive && t >= fakeOutBreakT && t < fakeOutBreakT + 0.26) {
        const fp = 1 - (t - fakeOutBreakT) / 0.26;
        screenFlash = fp * 0.62 * fxInt;
        whiteout = Math.max(whiteout, fp * 0.85);
      }
    } else if (t < ct.flipStart) {
      phase = 'flash';
      const u = (t - ct.flashStart) / ct.flashDur;
      const e = easeInCubic(u);
      scale = 1.04 + 0.14 * e;
      const amp = cw * 0.025 * (1 - u * 0.4);
      shakeX = Math.sin(t * 82) * amp;
      shakeY = Math.cos(t * 77) * amp;
      rayAlpha = 0.85 + u * 0.4;
      circleAlpha = 0.9;
      lightningInt = 1.0 * fxInt;
      whiteout = 0.55 + e * 0.45;
      screenFlash = e * 0.88 * fxInt;
      fogAlpha = 1.1 - e * 0.35;
      fogSpread = 0.12 + e * 0.28;
    } else if (t < ct.revealStart) {
      phase = 'flip';
      const u = (t - ct.flipStart) / ct.flipDur;
      flipAngle = Math.PI * easeOutBack(clamp01(u * 1.05));
      if (flipAngle > Math.PI * 1.06) flipAngle = Math.PI;
      scale = 1.18 - 0.14 * easeOutCubic(u);
      whiteout = Math.max(0, 1 - u * 2.4) * 0.88;
      screenFlash = Math.max(0, 1 - u * 2.2) * 0.92 * fxInt;
      rayAlpha = 0.95 - u * 0.48;
      circleAlpha = 0.85 - u * 0.55;
      burstP = u;
      const fogFade = clamp01(1 - u / 0.68);
      fogAlpha = 0.75 * fogFade * fogFade;
      fogSpread = 0.40 + easeOutCubic(u) * 0.95;
      if (u > 0.36) revealLocal = (u - 0.36) / 0.64 * 0.25;
    } else {
      phase = 'reveal';
      const u = (t - ct.revealStart) / ct.revealDur;
      flipAngle = Math.PI;
      scale = 1.04 + 0.018 * Math.sin((t - ct.revealStart) * 1.5);
      shakeY = Math.sin((t - ct.revealStart) * 1.7) * h * 0.006;
      tiltZ = Math.sin((t - ct.revealStart) * 0.9) * 0.018;
      rayAlpha = 0.38;
      circleAlpha = 0.26;
      revealLocal = (t - ct.revealStart) + 0.25;
      if (u < 0.08) burstP = 0.95;
      fogAlpha = 0;

      // Subtle card exit slide when another card follows in multi-pull
      if (cardIdx < count - 1 && u > 0.88) {
        const outP = (u - 0.88) / 0.12;
        const outE = easeInCubic(outP);
        shakeX -= outE * w * 0.95;
        tiltZ -= outE * 0.22;
        cardAlpha = 1 - outE;
      }
    }

    const effectiveFogAlpha = fogAlpha * fogMaster;

    // 1. Background
    drawBackground(ctx, w, h, activeCard.photoImg, theme, phase === 'reveal' ? targetPal : pal, s.usePhotoBg !== false);

    // 2. Rays & Magic Circle
    if (s.showRays !== false) {
      drawLightRays(ctx, cx, cy, Math.max(w, h) * 0.72, t, pal.glow, rayAlpha * fxInt, 14);
      drawMagicCircle(ctx, cx, cy, cw * 0.76, t * (phase === 'charge' ? 0.95 : 0.24), pal.primary, circleAlpha * fxInt, theme);
    }

    // 2b. Back Mist Layer
    if (effectiveFogAlpha > 0.008) {
      drawFogLayer(ctx, w, h, t, pal, theme, effectiveFogAlpha, fogSpread, 'back');
    }

    // 3. Remaining unpulled cards softly stacked behind active card during charge!
    if (count > 1 && cardIdx < count - 1 && (phase === 'charge' || phase === 'flash')) {
      const rem = Math.min(3, count - 1 - cardIdx);
      const backFade = phase === 'flash' ? clamp01(1 - (t - ct.flashStart) / (ct.flashDur * 0.6)) : 0.85;
      for (let r = rem; r >= 1; r--) {
        const nextCard = cards[cardIdx + r];
        const nextPal = getRarityPalette(nextCard.fakeOut && nextCard.rarity >= 5 ? 4 : nextCard.rarity, t);
        ctx.save();
        ctx.globalAlpha = backFade * (0.68 - r * 0.14);
        ctx.translate(cx + r * cw * 0.036, cy + r * ch * 0.015);
        ctx.rotate(r * 0.048);
        ctx.scale(0.90 - r * 0.03, 0.90 - r * 0.03);
        drawCardBack(ctx, cw, ch, nextCard.theme || 'astral', nextPal, state.backLogoImg, t + r * 0.4);
        ctx.restore();
      }
    }

    // 4. Ambient Particles
    if (s.showParticles !== false) {
      drawAmbientParticles(ctx, w, h, t, theme, pal, fxInt);
    }

    // 5. Lightning behind/around active card during charge/flash
    if (s.showLightning !== false && lightningInt > 0.01) {
      drawLightningArcs(ctx, cx + shakeX, cy + shakeY, cw * scale, ch * scale, t, pal.primary, lightningInt);
    }

    // 6. Active 3D Card Draw
    const cosA = Math.cos(flipAngle);
    const sinA = Math.sin(flipAngle);
    const isFront = cosA < 0;
    const faceScaleX = Math.max(0.02, Math.abs(cosA));
    const edgeThick = Math.max(6, cw * 0.032) * Math.abs(sinA);

    ctx.save();
    ctx.globalAlpha = cardAlpha;
    ctx.translate(cx + shakeX, cy + shakeY);
    ctx.rotate(tiltZ);
    ctx.scale(scale, scale);

    ctx.save();
    ctx.shadowColor = pal.glow;
    ctx.shadowBlur = cw * (0.1 + whiteout * 0.22);
    roundRectPath(ctx, (-cw * faceScaleX) / 2, -ch / 2, cw * faceScaleX, ch, cw * 0.055 * faceScaleX);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();
    ctx.restore();

    if (edgeThick > 1.2) {
      const sideX = sinA >= 0 ? -cw * faceScaleX / 2 - edgeThick * 0.45 : cw * faceScaleX / 2 - edgeThick * 0.55;
      roundRectPath(ctx, sideX, -ch / 2, edgeThick, ch, cw * 0.02);
      ctx.fillStyle = pal.borderA;
      ctx.fill();
    }

    ctx.save();
    ctx.scale(faceScaleX, 1);

    if (!isFront) {
      drawCardBack(ctx, cw, ch, theme, pal, state.backLogoImg, t);
    } else {
      drawCardFront(ctx, cw, ch, activeCard, s, targetPal, t, revealLocal);
    }

    if (whiteout > 0.01) {
      roundRectPath(ctx, -cw / 2, -ch / 2, cw, ch, cw * 0.055);
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, whiteout)})`;
      ctx.fill();
    }
    ctx.restore();
    ctx.restore();

    // 6b. Front Mist Wisps
    if (effectiveFogAlpha > 0.008) {
      drawFogLayer(ctx, w, h, t, pal, theme, effectiveFogAlpha, fogSpread, 'front');
    }

    // 7. Flip Burst Explosion
    if (s.showParticles !== false && burstP > 0 && burstP < 1) {
      drawFlipBurst(ctx, cx, cy, cw, burstP, targetPal, theme);
    }

    // 8. Pull Counter badge for multi-card pulls
    if (count > 1) {
      drawPullCounter(ctx, w, h, cardIdx, count, phase === 'reveal' ? targetPal : pal);
    }

    // 9. Full-screen Impact White Flash
    if (screenFlash > 0.01) {
      ctx.fillStyle = `rgba(255, 252, 240, ${Math.min(1, screenFlash)})`;
      ctx.fillRect(0, 0, w, h);
    }

    return phase;
  }

  /**
   * Procedural dreamy fantasy cosplay-style demo artwork (no external requests).
   */
  function generateDemoPhoto() {
    const w = 900;
    const h = 1350;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    // Twilight indigo sky to warm amber lantern horizon
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0c1330');
    sky.addColorStop(0.45, '#2b2454');
    sky.addColorStop(0.78, '#663a5f');
    sky.addColorStop(1, '#1a1126');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Huge luminous crescent moon behind silhouette
    const mx = w * 0.52, my = h * 0.34, mr = 215;
    const mg = ctx.createRadialGradient(mx, my, 20, mx, my, mr * 2.1);
    mg.addColorStop(0, 'rgba(255, 246, 205, 0.95)');
    mg.addColorStop(0.45, 'rgba(251, 191, 36, 0.25)');
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mg;
    ctx.beginPath(); ctx.arc(mx, my, mr * 2.1, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#fff5cf';
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f1d45';
    ctx.beginPath(); ctx.arc(mx + 62, my - 38, mr * 0.92, 0, Math.PI * 2); ctx.fill();

    // Soft floating celestial lanterns / bokeh
    for (let i = 0; i < 24; i++) {
      const lx = hash(i * 5.2) * w;
      const ly = hash(i * 8.1) * h * 0.9;
      const lr = 14 + hash(i * 2.9) * 34;
      const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
      lg.addColorStop(0, i % 3 === 0 ? 'rgba(255, 232, 160, 0.72)' : 'rgba(196, 181, 253, 0.45)');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.arc(lx, ly, lr, 0, Math.PI * 2); ctx.fill();
    }

    // Elegant dark fantasy cloaked figure silhouette (center hero)
    ctx.save();
    ctx.fillStyle = '#120f24';
    // Flowing cape
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.42);
    ctx.bezierCurveTo(w * 0.25, h * 0.55, w * 0.14, h * 0.85, w * 0.08, h);
    ctx.lineTo(w * 0.94, h);
    ctx.bezierCurveTo(w * 0.86, h * 0.82, w * 0.74, h * 0.55, w * 0.5, h * 0.42);
    ctx.closePath();
    ctx.fill();

    // Gold rim glow on shoulders & hair halo
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.35, 84, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();

    // Head silhouette + crown star halo
    ctx.fillStyle = '#181430';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.365, 76, 94, 0, 0, Math.PI * 2);
    ctx.fill();

    // Flowing hair locks
    ctx.beginPath();
    ctx.moveTo(w * 0.42, h * 0.34);
    ctx.quadraticCurveTo(w * 0.28, h * 0.58, w * 0.36, h * 0.78);
    ctx.quadraticCurveTo(w * 0.44, h * 0.62, w * 0.48, h * 0.45);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(w * 0.58, h * 0.34);
    ctx.quadraticCurveTo(w * 0.72, h * 0.58, w * 0.64, h * 0.78);
    ctx.quadraticCurveTo(w * 0.56, h * 0.62, w * 0.52, h * 0.45);
    ctx.fill();

    // Starlight staff / glowing crystal in foreground
    const sx = w * 0.5, sy = h * 0.56;
    const sg = ctx.createRadialGradient(sx, sy, 4, sx, sy, 145);
    sg.addColorStop(0, 'rgba(255,255,255,0.95)');
    sg.addColorStop(0.28, 'rgba(251,191,36,0.62)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(sx, sy, 145, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#fffce6';
    drawStarShape(ctx, sx, sy, 46, 12, 4);
    ctx.fill();

    // Subtle floating crown halo above head
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.235, 118, 22, -0.06, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Tiny subtle label so users know they can swap in their cosplay photo
    ctx.save();
    ctx.font = '600 22px "Inter", -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.52)';
    ctx.fillText('DEMO-BILD — EIGENES COSPLAY-FOTO LADEN', w / 2, h * 0.11);
    ctx.restore();

    return c;
  }

  global.GachaRenderer = {
    computeTiming,
    renderFrameAtTime,
    generateDemoPhoto,
    clamp01
  };
})(window);
