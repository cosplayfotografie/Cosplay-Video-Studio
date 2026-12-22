/**
 * BoosterPack Studio — TCG Foil Booster Pack Tear & Card Reveal Canvas2D Engine
 * Shared 1:1 between live preview, timeline scrubbing, and offline WebCodecs MP4 export.
 */
(function (global) {
  'use strict';

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - clamp01(t), 3); }
  function easeInCubic(t) { t = clamp01(t); return t * t * t; }
  function easeInOutCubic(t) { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOutBack(t) { t = clamp01(t); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return s - Math.floor(s); }
  function hsl(h, s, l, a = 1) { return `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`; }

  function computeTiming(settings, cardCount) {
    const count = Math.max(2, Math.min(6, Number(cardCount) || 4));
    const packDur = Math.max(0.8, Number(settings.packIntroDur) || 1.5);
    const tearDur = 0.85;
    const slideDur = 0.78;
    const holdDur = Math.max(0.9, Number(settings.cardHoldDur) || 1.8);
    const chaseDur = Math.max(2.0, Number(settings.chaseHoldDur) || 3.8);

    const packStart = 0;
    const tearStart = packStart + packDur;
    const slideStart = tearStart + tearDur;
    let cursor = slideStart + slideDur;

    const segments = [
      { id: 'pack', label: 'Pack', cls: 'seg-pack', start: packStart, end: tearStart, duration: packDur },
      { id: 'tear', label: 'Riss', cls: 'seg-tear', start: tearStart, end: slideStart, duration: tearDur },
      { id: 'slide', label: 'Ziehen', cls: 'seg-slide', start: slideStart, end: cursor, duration: slideDur }
    ];

    const cardTimings = [];
    for (let i = 0; i < count; i++) {
      const isChase = i === count - 1;
      const dur = isChase ? chaseDur : holdDur;
      const ct = { index: i, isChase, start: cursor, end: cursor + dur, duration: dur };
      cardTimings.push(ct);
      segments.push({
        id: `card-${i}`,
        cardIndex: i,
        label: isChase ? '★ Chase' : `#${i + 1}`,
        cls: isChase ? 'seg-chase' : 'seg-card',
        start: ct.start,
        end: ct.end,
        duration: dur
      });
      cursor += dur;
    }

    return {
      count,
      packStart, packDur,
      tearStart, tearDur,
      slideStart, slideDur,
      cardTimings,
      totalDuration: cursor,
      segments
    };
  }

  function getTheme(name) {
    switch (name) {
      case 'crimson':
        return {
          bgTop: '#1a0710', bgBot: '#090306',
          packA: '#4c0519', packB: '#881337', packC: '#1f0610',
          accent: '#fb7185', accent2: '#fde047', foilHue: 345
        };
      case 'cyber':
        return {
          bgTop: '#041d2e', bgBot: '#02070d',
          packA: '#083344', packB: '#0284c7', packC: '#1e1b4b',
          accent: '#22d3ee', accent2: '#f472b6', foilHue: 195
        };
      case 'sakura':
        return {
          bgTop: '#2e1425', bgBot: '#12080f',
          packA: '#831843', packB: '#db2777', packC: '#3b0724',
          accent: '#fbcfe8', accent2: '#fde68a', foilHue: 325
        };
      case 'astral':
      default:
        return {
          bgTop: '#111d42', bgBot: '#060812',
          packA: '#172554', packB: '#1d4ed8', packC: '#0f172a',
          accent: '#fbbf24', accent2: '#93c5fd', foilHue: 42
        };
    }
  }

  function getRarityStyle(rarity, tSec) {
    if (rarity === 'holo') {
      const h = (tSec * 95 + 260) % 360;
      return {
        label: 'UR', stars: 5,
        borderA: hsl(h, 96, 76), borderB: hsl(h + 135, 92, 68),
        primary: hsl(h + 45, 96, 72), secondary: '#fff6c2',
        glow: hsl(h + 30, 100, 72, 0.92), foilMult: 1.0
      };
    }
    if (rarity === 'ultra') {
      return {
        label: 'SR', stars: 4,
        borderA: '#fde68a', borderB: '#d97706',
        primary: '#fbbf24', secondary: '#fef08a',
        glow: 'rgba(251,191,36,0.9)', foilMult: 0.72
      };
    }
    if (rarity === 'rare') {
      return {
        label: 'R', stars: 3,
        borderA: '#bae6fd', borderB: '#0284c7',
        primary: '#38bdf8', secondary: '#e0f2fe',
        glow: 'rgba(56,189,248,0.82)', foilMult: 0.45
      };
    }
    return {
      label: 'C', stars: 2,
      borderA: '#e2e8f0', borderB: '#64748b',
      primary: '#cbd5e1', secondary: '#f8fafc',
      glow: 'rgba(203,213,225,0.55)', foilMult: 0.18
    };
  }

  function roundRect(ctx, x, y, w, h, r) {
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

  function drawStar(ctx, cx, cy, outerR, innerR, pts) {
    ctx.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const a = (i * Math.PI) / pts - Math.PI / 2;
      const rad = i % 2 === 0 ? outerR : innerR;
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function getCardRect(w, h) {
    const ratio = 0.65;
    let ch = h * 0.72;
    let cw = ch * ratio;
    if (cw > w * 0.76) { cw = w * 0.76; ch = cw / ratio; }
    return { cw, ch, cx: w / 2, cy: h / 2 };
  }

  function drawBackground(ctx, w, h, photoImg, theme, showPhotoBg) {
    const tc = getTheme(theme);
    const bg = ctx.createRadialGradient(w / 2, h * 0.46, w * 0.05, w / 2, h / 2, Math.max(w, h) * 0.8);
    bg.addColorStop(0, tc.bgTop);
    bg.addColorStop(1, tc.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (showPhotoBg && photoImg) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      try { ctx.filter = 'blur(26px) saturate(1.25)'; } catch (_) {}
      const iw = photoImg.naturalWidth || photoImg.width;
      const ih = photoImg.naturalHeight || photoImg.height;
      const s = Math.max(w / iw, h / ih) * 1.15;
      ctx.drawImage(photoImg, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
      ctx.restore();

      const ov = ctx.createRadialGradient(w / 2, h / 2, w * 0.12, w / 2, h / 2, h * 0.72);
      ov.addColorStop(0, 'rgba(6,8,14,0.35)');
      ov.addColorStop(1, 'rgba(3,5,10,0.88)');
      ctx.fillStyle = ov;
      ctx.fillRect(0, 0, w, h);
    }
  }

  function drawFog(ctx, w, h, tSec, theme, alpha) {
    if (alpha <= 0.01) return;
    const tint = theme === 'sakura' ? [255, 224, 240] : theme === 'crimson' ? [240, 196, 208] : [206, 225, 255];
    ctx.save();
    for (let i = 0; i < 8; i++) {
      const seed = 31.7 + i * 19.3;
      const dir = i % 2 === 0 ? 1 : -1;
      const x = (((hash(seed) + tSec * 0.028 * dir) % 1.4 + 1.4) % 1.4 - 0.2) * w;
      const y = (0.28 + hash(seed + 1) * 0.65) * h;
      const rx = w * (0.42 + hash(seed + 2) * 0.3);
      const ry = h * (0.16 + hash(seed + 3) * 0.12);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(rx, ry);
      const g = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
      g.addColorStop(0, `rgba(${tint[0]},${tint[1]},${tint[2]},${alpha * 0.24})`);
      g.addColorStop(1, `rgba(${tint[0]},${tint[1]},${tint[2]},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawRays(ctx, cx, cy, maxR, tSec, color, alpha) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tSec * 0.18);
    ctx.globalCompositeOperation = 'lighter';
    const n = 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = (Math.PI / n) * 0.34;
      const g = ctx.createRadialGradient(0, 0, 12, 0, 0, maxR);
      g.addColorStop(0, `rgba(255,255,255,${alpha * 0.45})`);
      g.addColorStop(0.45, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = alpha * (0.4 + 0.3 * Math.sin(tSec * 3 + i));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, maxR, a - sp, a + sp);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawParticles(ctx, w, h, tSec, theme, alpha) {
    if (alpha <= 0.01) return;
    const tc = getTheme(theme);
    ctx.save();
    for (let i = 0; i < 28; i++) {
      const seed = i * 17.3;
      const sp = 0.05 + hash(seed + 1) * 0.08;
      let px = hash(seed + 2) * w + Math.sin(tSec * 1.2 + seed) * 20;
      let py = ((hash(seed + 3) - tSec * sp) % 1 + 1) % 1 * h;
      const sz = (2.5 + hash(seed + 4) * 5) * (w / 720);
      const a = alpha * (0.28 + 0.42 * Math.sin(tSec * 2.8 + seed));
      if (theme === 'sakura') {
        py = ((hash(seed + 3) + tSec * sp) % 1) * h;
        ctx.save(); ctx.translate(px, py); ctx.rotate(tSec + seed);
        ctx.fillStyle = `rgba(255,198,224,${a})`;
        ctx.beginPath(); ctx.ellipse(0, 0, sz * 1.4, sz * 0.7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = i % 2 === 0 ? '#ffffff' : tc.accent;
        drawStar(ctx, px, py, sz * 1.2, sz * 0.3, 4);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function drawBurst(ctx, cx, cy, cw, localP, color, isTear) {
    if (localP <= 0 || localP >= 1) return;
    const e = easeOutCubic(localP);
    const fade = Math.pow(1 - localP, 1.3);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    if (!isTear) {
      const r = cw * (0.3 + e * 1.85);
      ctx.strokeStyle = color;
      ctx.globalAlpha = fade * 0.85;
      ctx.lineWidth = Math.max(2, (1 - e) * 24);
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    }

    const n = isTear ? 28 : 40;
    for (let i = 0; i < n; i++) {
      const a = isTear
        ? (-Math.PI + hash(i * 3.9) * Math.PI)
        : (i / n) * Math.PI * 2 + (hash(i * 5.1) - 0.5) * 0.25;
      const dist = cw * (0.1 + e * (0.65 + hash(i * 7.2) * (isTear ? 0.8 : 1.3)));
      const px = cx + Math.cos(a) * dist;
      const py = cy + Math.sin(a) * dist + (isTear ? e * e * cw * 0.45 : 0);
      const sz = (4 + hash(i * 2.1) * 9) * (1 - e * 0.4) * (cw / 460);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a + e * 3);
      ctx.globalAlpha = fade;
      ctx.fillStyle = i % 3 === 0 ? '#ffffff' : color;
      if (isTear) {
        ctx.fillRect(-sz, -sz * 0.45, sz * 2, sz * 0.9);
      } else {
        drawStar(ctx, 0, 0, sz * 1.4, sz * 0.35, 4);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Draw realistic glossy metallic TCG Booster Pack wrapper.
   * Split at `tearY` so the top crimped strip can lift/fly off cleanly!
   */
  function drawBoosterPack(ctx, pw, ph, settings, cardCount, backLogoImg, tSec, options) {
    const tc = getTheme(settings.theme);
    const crimpH = ph * 0.088;
    const tearY = -ph / 2 + crimpH * 1.18;
    const tearCutP = options.tearCutP ?? 0; // 0..1 glowing slice left->right
    const topLiftP = options.topLiftP ?? 0; // 0..1 top strip flying away

    function drawCrimpRidges(y0, h0) {
      const ridges = 26;
      const rw = pw / ridges;
      for (let i = 0; i < ridges; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.24)';
        ctx.fillRect(-pw / 2 + i * rw, y0, rw * 0.55, h0);
      }
    }

    function drawFoilGradient(y0, h0) {
      const g = ctx.createLinearGradient(-pw / 2, 0, pw / 2, 0);
      g.addColorStop(0, tc.packC);
      g.addColorStop(0.14, tc.packB);
      g.addColorStop(0.32, tc.packA);
      g.addColorStop(0.5, tc.packB);
      g.addColorStop(0.76, tc.packA);
      g.addColorStop(0.9, tc.packB);
      g.addColorStop(1, tc.packC);
      ctx.fillStyle = g;
      ctx.fillRect(-pw / 2, y0, pw, h0);
    }

    // --- BODY (below tear line) ---
    ctx.save();
    // Jagged teeth along top edge when opened
    ctx.beginPath();
    ctx.moveTo(-pw / 2, ph / 2);
    ctx.lineTo(pw / 2, ph / 2);
    ctx.lineTo(pw / 2, tearY);
    if (topLiftP > 0.01) {
      const teeth = 18;
      for (let i = teeth; i >= 0; i--) {
        const tx = -pw / 2 + (i / teeth) * pw;
        const ty = tearY + (i % 2 === 0 ? -pw * 0.012 : pw * 0.012);
        ctx.lineTo(tx, ty);
      }
    } else {
      ctx.lineTo(-pw / 2, tearY);
    }
    ctx.closePath();
    ctx.clip();

    drawFoilGradient(tearY - 10, ph / 2 - tearY + 12);

    // Subtle metallic crinkle/pouch vertical sheen
    const sheen1 = ctx.createLinearGradient(-pw / 2, 0, pw / 2, 0);
    sheen1.addColorStop(0, 'rgba(255,255,255,0)');
    sheen1.addColorStop(0.18, 'rgba(255,255,255,0.22)');
    sheen1.addColorStop(0.28, 'rgba(0,0,0,0.22)');
    sheen1.addColorStop(0.5, 'rgba(255,255,255,0.08)');
    sheen1.addColorStop(0.74, 'rgba(0,0,0,0.24)');
    sheen1.addColorStop(0.85, 'rgba(255,255,255,0.26)');
    sheen1.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen1;
    ctx.fillRect(-pw / 2, -ph / 2, pw, ph);

    // Gold/accent seal stripes
    ctx.fillStyle = tc.accent;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(-pw / 2, ph / 2 - crimpH - 3, pw, 3);
    ctx.fillRect(-pw / 2, tearY + 4, pw, 2.5);
    ctx.globalAlpha = 1;

    // Bottom crimp ridges
    drawCrimpRidges(ph / 2 - crimpH, crimpH);

    // Center Emblem Art Circle
    const emY = ph * 0.01;
    const emR = pw * 0.285;
    const halo = ctx.createRadialGradient(0, emY, emR * 0.2, 0, emY, emR * 1.45);
    halo.addColorStop(0, tc.accent);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.globalAlpha = 0.42; ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, emY, emR * 1.45, 0, Math.PI * 2); ctx.fill(); ctx.restore();

    ctx.beginPath(); ctx.arc(0, emY, emR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8,10,20,0.55)';
    ctx.fill();
    ctx.strokeStyle = tc.accent;
    ctx.lineWidth = Math.max(2, pw * 0.009);
    ctx.stroke();

    if (backLogoImg) {
      ctx.save();
      ctx.beginPath(); ctx.arc(0, emY, emR * 0.88, 0, Math.PI * 2); ctx.clip();
      const iw = backLogoImg.naturalWidth || backLogoImg.width;
      const ih = backLogoImg.naturalHeight || backLogoImg.height;
      const sc = Math.max((emR * 1.76) / iw, (emR * 1.76) / ih);
      ctx.drawImage(backLogoImg, (-iw * sc) / 2, emY - (ih * sc) / 2, iw * sc, ih * sc);
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(0, emY);
      ctx.rotate(tSec * 0.14);
      ctx.fillStyle = tc.accent2;
      drawStar(ctx, 0, 0, emR * 0.72, emR * 0.2, 4);
      ctx.fill();
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = tc.accent;
      drawStar(ctx, 0, 0, emR * 0.5, emR * 0.16, 4);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(0, 0, emR * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Pack Title & Subtitle
    const title = (settings.packTitle || 'COSPLAY LEGENDS').trim().toUpperCase();
    ctx.save();
    ctx.font = `900 ${Math.round(pw * 0.095)}px "Montserrat", "Inter", -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = pw * 0.04;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, 0, -ph * 0.26, pw * 0.86);
    ctx.strokeStyle = tc.accent;
    ctx.lineWidth = Math.max(1.2, pw * 0.004);
    ctx.strokeText(title, 0, -ph * 0.26, pw * 0.86);
    ctx.restore();

    const sub = (settings.packSubtitle || 'VOL. 01 • FOIL EDITION').trim().toUpperCase();
    ctx.font = `700 ${Math.round(pw * 0.036)}px "Inter", -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = tc.accent2;
    ctx.fillText(sub, 0, -ph * 0.205, pw * 0.84);

    // Bottom card-count seal badge
    const badgeY = ph * 0.315;
    roundRect(ctx, -pw * 0.27, badgeY - pw * 0.048, pw * 0.54, pw * 0.096, pw * 0.048);
    ctx.fillStyle = 'rgba(6,8,16,0.72)';
    ctx.fill();
    ctx.strokeStyle = tc.accent;
    ctx.lineWidth = Math.max(1.4, pw * 0.005);
    ctx.stroke();
    ctx.font = `800 ${Math.round(pw * 0.039)}px "Inter", -apple-system, sans-serif`;
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${cardCount} COSPLAY CARDS`, 0, badgeY + 0.5);

    // Sweeping holographic foil reflection
    const foilInt = ((settings.foilStrength ?? 75) / 100) * 0.35;
    if (foilInt > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sw = Math.sin(tSec * 1.4) * pw * 0.8;
      const fg = ctx.createLinearGradient(sw - pw * 0.35, -ph / 2, sw + pw * 0.35, ph / 2);
      fg.addColorStop(0, 'rgba(255,255,255,0)');
      fg.addColorStop(0.35, hsl(tc.foilHue + tSec * 30, 95, 72, foilInt * 0.6));
      fg.addColorStop(0.5, `rgba(255,255,255,${foilInt})`);
      fg.addColorStop(0.65, hsl(tc.foilHue + 120 + tSec * 30, 95, 70, foilInt * 0.5));
      fg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
      ctx.restore();
    }

    // Dotted cut guide before tear
    if (tearCutP < 0.99 && topLiftP <= 0.01) {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.setLineDash([pw * 0.025, pw * 0.02]);
      ctx.lineWidth = Math.max(1.2, pw * 0.004);
      ctx.beginPath();
      ctx.moveTo(-pw / 2 + 8, tearY);
      ctx.lineTo(pw / 2 - 8, tearY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();

    // Glowing inner rim once pack is open!
    if (topLiftP > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glowG = ctx.createLinearGradient(0, tearY - 18, 0, tearY + 26);
      glowG.addColorStop(0, `rgba(255,255,255,${Math.min(1, topLiftP * 1.4)})`);
      glowG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glowG;
      ctx.fillRect(-pw / 2, tearY - 18, pw, 44);
      ctx.restore();
    }

    // --- TOP CRIMPED STRIP (lifts & flies away on tear!) ---
    if (topLiftP < 1) {
      ctx.save();
      const le = easeInCubic(topLiftP);
      ctx.translate(le * pw * 0.55, -le * ph * 0.42);
      ctx.rotate(le * 0.85);
      ctx.globalAlpha = 1 - le;

      ctx.beginPath();
      ctx.rect(-pw / 2, -ph / 2, pw, tearY - (-ph / 2));
      ctx.clip();
      drawFoilGradient(-ph / 2, crimpH * 1.3);
      drawCrimpRidges(-ph / 2, crimpH);
      ctx.fillStyle = tc.accent;
      ctx.fillRect(-pw / 2, tearY - 3, pw, 3);
      ctx.restore();
    }

    // Glowing laser slice spark racing left -> right across the tear seam!
    if (tearCutP > 0 && tearCutP < 1) {
      const cutX = lerp(-pw / 2, pw / 2, tearCutP);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(3, pw * 0.014);
      ctx.beginPath();
      ctx.moveTo(-pw / 2, tearY);
      ctx.lineTo(cutX, tearY);
      ctx.stroke();

      const sg = ctx.createRadialGradient(cutX, tearY, 2, cutX, tearY, pw * 0.16);
      sg.addColorStop(0, '#ffffff');
      sg.addColorStop(0.35, tc.accent);
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(cutX, tearY, pw * 0.16, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawElementGlyph(ctx, x, y, r, element, color) {
    if (!element || element === 'none') return;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.font = `700 ${Math.round(r * 1.4)}px "Segoe UI Symbol", "Apple Color Emoji", "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (element === 'star') {
      drawStar(ctx, 0, 0, r * 0.72, r * 0.22, 4);
      ctx.fill();
    } else {
      const map = { fire: '🔥', ice: '❄', moon: '☾', bolt: '⚡', leaf: '✿', heart: '♥' };
      ctx.fillText(map[element] || '✦', 0, r * 0.05);
    }
    ctx.restore();
  }

  /**
   * Draw one TCG Cosplay Card in local coordinates (-cw/2..cw/2, -ch/2..ch/2).
   */
  function drawTcgCard(ctx, cw, ch, card, settings, tSec, revealP, isChase) {
    const rs = getRarityStyle(card.rarity, tSec);
    const r = cw * 0.052;

    // Outer metallic TCG border
    const fg = ctx.createLinearGradient(-cw / 2, -ch / 2, cw / 2, ch / 2);
    fg.addColorStop(0, rs.borderA);
    fg.addColorStop(0.5, rs.primary);
    fg.addColorStop(1, rs.borderB);
    roundRect(ctx, -cw / 2, -ch / 2, cw, ch, r);
    ctx.fillStyle = fg;
    ctx.fill();

    const pad = cw * 0.032;
    const ix = -cw / 2 + pad, iy = -ch / 2 + pad;
    const iw = cw - pad * 2, ih = ch - pad * 2;

    ctx.save();
    roundRect(ctx, ix, iy, iw, ih, r * 0.7);
    ctx.clip();

    // Photo with Zoom up to 1000% & X/Y Pan
    const img = card.photoImg;
    if (img) {
      const nw = img.naturalWidth || img.width;
      const nh = img.naturalHeight || img.height;
      const cover = Math.max(iw / nw, ih / nh);
      const zoom = (card.photoZoom || 100) / 100;
      const dw = nw * cover * zoom;
      const dh = nh * cover * zoom;
      const ox = ((card.photoOffsetX || 0) / 100) * dw;
      const oy = ((card.photoOffsetY || 0) / 100) * dh;
      ctx.drawImage(img, -dw / 2 + ox, -dh / 2 + oy, dw, dh);
    } else {
      ctx.fillStyle = '#141824';
      ctx.fillRect(ix, iy, iw, ih);
    }

    // Bottom dark nameplate gradient
    const gBot = ctx.createLinearGradient(0, iy + ih * 0.48, 0, iy + ih);
    gBot.addColorStop(0, 'rgba(6,8,14,0)');
    gBot.addColorStop(0.55, 'rgba(6,8,14,0.62)');
    gBot.addColorStop(1, 'rgba(4,6,12,0.95)');
    ctx.fillStyle = gBot;
    ctx.fillRect(ix, iy + ih * 0.48, iw, ih * 0.52);

    // Holographic Foil sheen (strongest on Chase / Secret Holo cards!)
    const foilAlpha = ((settings.foilStrength ?? 75) / 100) * rs.foilMult * (isChase ? 0.42 : 0.28);
    if (foilAlpha > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sw = Math.sin(tSec * (isChase ? 1.6 : 1.0)) * cw * 0.7;
      const foil = ctx.createLinearGradient(sw - cw * 0.45, -ch / 2, sw + cw * 0.45, ch / 2);
      const hb = (tSec * 55) % 360;
      foil.addColorStop(0, 'rgba(255,255,255,0)');
      foil.addColorStop(0.32, hsl(hb, 95, 72, foilAlpha * 0.6));
      foil.addColorStop(0.5, `rgba(255,255,255,${foilAlpha * 0.9})`);
      foil.addColorStop(0.68, hsl(hb + 120, 95, 70, foilAlpha * 0.55));
      foil.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = foil;
      ctx.fillRect(ix, iy, iw, ih);
      ctx.restore();
    }

    // Inner thin hairline border
    const p2 = cw * 0.024;
    roundRect(ctx, ix + p2, iy + p2, iw - p2 * 2, ih - p2 * 2, r * 0.5);
    ctx.strokeStyle = rs.borderA;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1, cw * 0.004);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Top-left Badge (UR / SR / R / C)
    const badge = (card.badgeText || rs.label).trim().toUpperCase();
    if (badge) {
      const bx = ix + cw * 0.055, by = iy + cw * 0.055, bh = cw * 0.086;
      ctx.font = `800 ${Math.round(cw * 0.046)}px "Inter", sans-serif`;
      const bw = Math.max(cw * 0.15, ctx.measureText(badge).width + cw * 0.065);
      roundRect(ctx, bx, by, bw, bh, bh * 0.35);
      ctx.fillStyle = 'rgba(8,10,18,0.74)';
      ctx.fill();
      ctx.strokeStyle = rs.primary;
      ctx.lineWidth = Math.max(1.4, cw * 0.005);
      ctx.stroke();
      ctx.fillStyle = rs.secondary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge, bx + bw / 2, by + bh / 2 + 0.5);
    }

    // Top-right Element icon
    if (card.element && card.element !== 'none') {
      const ex = ix + iw - cw * 0.102, ey = iy + cw * 0.102, er = cw * 0.054;
      ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(8,10,18,0.74)';
      ctx.fill();
      ctx.strokeStyle = rs.primary;
      ctx.lineWidth = Math.max(1.4, cw * 0.0045);
      ctx.stroke();
      drawElementGlyph(ctx, ex, ey, er * 0.9, card.element, rs.secondary);
    }

    // Stars popping in (instant on regular cards, staggered pop on Chase card!)
    const starY = iy + ih - cw * 0.34;
    const starSize = cw * 0.044;
    const gap = cw * 0.076;
    const sx0 = -((rs.stars - 1) * gap) / 2;
    for (let i = 0; i < rs.stars; i++) {
      const sp = isChase ? clamp01((revealP - (0.04 + i * 0.09)) / 0.22) : 1;
      if (sp <= 0) continue;
      const sc = isChase ? easeOutBack(sp) : 1;
      ctx.save();
      ctx.translate(sx0 + i * gap, starY);
      ctx.scale(sc, sc);
      ctx.shadowColor = rs.glow;
      ctx.shadowBlur = cw * 0.03;
      ctx.fillStyle = rs.secondary;
      drawStar(ctx, 0, 0, starSize, starSize * 0.42, 5);
      ctx.fill();
      ctx.restore();
    }

    // Character Name
    const name = (card.charName || 'Character').trim();
    ctx.save();
    ctx.font = `800 ${Math.round(cw * 0.098)}px "Montserrat", "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = cw * 0.035;
    ctx.fillStyle = '#fff';
    ctx.fillText(name, 0, iy + ih - cw * 0.225, iw * 0.88);
    if (isChase) {
      ctx.shadowColor = rs.glow;
      ctx.shadowBlur = cw * 0.025;
      ctx.fillText(name, 0, iy + ih - cw * 0.225, iw * 0.88);
    }
    ctx.restore();

    // Franchise
    const fran = (card.franchise || '').trim().toUpperCase();
    if (fran) {
      ctx.font = `700 ${Math.round(cw * 0.033)}px "Inter", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = rs.secondary;
      ctx.fillText(fran, 0, iy + ih - cw * 0.145, iw * 0.84);
    }

    // Bottom TCG Footer (Cosplayer • Photo • Card #)
    const tags = [];
    if (card.cosplayer && card.cosplayer.trim()) tags.push(`COS ${card.cosplayer.trim()}`);
    if (card.photoCredit && card.photoCredit.trim()) tags.push(`FOTO ${card.photoCredit.trim()}`);
    const ftY = iy + ih - cw * 0.068;
    ctx.font = `600 ${Math.round(cw * 0.029)}px "Inter", sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.textAlign = 'left';
    ctx.fillText(tags.join(' • '), ix + cw * 0.05, ftY, iw * 0.68);
    if (card.cardNum) {
      ctx.textAlign = 'right';
      ctx.fillStyle = rs.secondary;
      ctx.fillText(card.cardNum, ix + iw - cw * 0.05, ftY);
    }

    ctx.restore();
  }

  /**
   * Main Frame Render entry point.
   */
  function renderFrameAtTime(ctx, w, h, state, tSec) {
    const s = state.settings;
    const cards = state.cards || [];
    const count = cards.length;
    const timing = computeTiming(s, count);
    const t = Math.max(0, Math.min(timing.totalDuration, tSec));
    const { cw, ch, cx, cy } = getCardRect(w, h);
    const pw = cw * 1.12;
    const ph = ch * 1.24;
    const tc = getTheme(s.theme);

    let phase = 'pack';
    if (t < timing.tearStart) phase = 'pack';
    else if (t < timing.slideStart) phase = 'tear';
    else if (t < timing.cardTimings[0].start) phase = 'slide';
    else {
      const ct = timing.cardTimings[timing.cardTimings.length - 1];
      phase = t >= ct.start ? 'chase' : 'card';
    }

    // Active card for background blur
    let bgImg = null;
    if (phase === 'card' || phase === 'chase') {
      const idx = timing.cardTimings.findIndex(ct => t >= ct.start && t <= ct.end);
      if (idx >= 0) bgImg = cards[idx]?.photoImg;
    } else if (cards[count - 1]) {
      bgImg = cards[count - 1].photoImg;
    }

    drawBackground(ctx, w, h, bgImg, s.theme, s.usePhotoBg !== false);

    if (s.showRays !== false) {
      const rayA = phase === 'chase' ? 0.55 : phase === 'tear' ? 0.48 : 0.24;
      drawRays(ctx, cx, cy, Math.max(w, h) * 0.72, t, tc.accent, rayA);
    }

    // Subtle mist clears cleanly when Chase card arrives!
    if (s.showFog !== false) {
      const fogBase = (s.fogStrength ?? 40) / 100;
      const fogA = phase === 'chase' ? 0 : phase === 'card' ? fogBase * 0.45 : fogBase;
      drawFog(ctx, w, h, t, s.theme, fogA);
    }

    if (s.showParticles !== false) {
      drawParticles(ctx, w, h, t, s.theme, phase === 'chase' ? 1.0 : 0.65);
    }

    // --- PHASE 1: PACK INTRO (glossy booster flies in & floats) ---
    if (phase === 'pack') {
      const u = t / timing.packDur;
      const flyE = easeOutCubic(clamp01(u / 0.68));
      const sc = lerp(0.55, 1.0, flyE);
      const yOff = (1 - flyE) * h * 0.16 + Math.sin(t * 2.4) * h * 0.01;
      const rot = (1 - flyE) * -0.14 + Math.sin(t * 1.4) * 0.032;

      ctx.save();
      ctx.translate(cx, cy + yOff);
      ctx.rotate(rot);
      ctx.scale(sc, sc);
      ctx.shadowColor = tc.accent;
      ctx.shadowBlur = cw * 0.12;
      drawBoosterPack(ctx, pw, ph, s, count, state.packLogoImg, t, { tearCutP: 0, topLiftP: 0 });
      ctx.restore();
      return phase;
    }

    // --- PHASE 2: TEAR / RIP (spark laser slices top strip off!) ---
    if (phase === 'tear') {
      const u = (t - timing.tearStart) / timing.tearDur;
      const cutP = clamp01(u / 0.62);
      const liftP = clamp01((u - 0.56) / 0.44);
      const shake = u < 0.65 ? Math.sin(t * 70) * cw * 0.012 : 0;

      ctx.save();
      ctx.translate(cx + shake, cy);
      ctx.rotate(Math.sin(t * 12) * 0.016);
      ctx.shadowColor = tc.accent;
      ctx.shadowBlur = cw * 0.16;
      drawBoosterPack(ctx, pw, ph, s, count, state.packLogoImg, t, { tearCutP: cutP, topLiftP: liftP });
      ctx.restore();

      if (s.showParticles !== false && liftP > 0) {
        drawBurst(ctx, cx, cy - ph * 0.36, cw, liftP, tc.accent, true);
      }
      return phase;
    }

    // --- PHASE 3: SLIDE DECK OUT OF OPEN PACK ---
    if (phase === 'slide') {
      const u = (t - timing.slideStart) / timing.slideDur;
      const e = easeInOutCubic(u);
      const deckY = lerp(cy + ph * 0.06, cy, e);
      const deckScale = lerp(0.84, 1.0, e);
      const packY = cy + e * h * 0.92;

      // Cards sliding up out of wrapper
      ctx.save();
      ctx.translate(cx, deckY);
      ctx.scale(deckScale, deckScale);
      if (cards[0]) {
        drawTcgCard(ctx, cw, ch, cards[0], s, t, 1, false);
      }
      ctx.restore();

      // Open wrapper sliding downward off-screen
      ctx.save();
      ctx.translate(cx, packY);
      ctx.rotate(e * 0.06);
      ctx.globalAlpha = 1 - e * 0.7;
      drawBoosterPack(ctx, pw, ph, s, count, state.packLogoImg, t, { tearCutP: 1, topLiftP: 1 });
      ctx.restore();
      return phase;
    }

    // --- PHASE 4: SEQUENTIAL CARDS & CHASE HIT ---
    let activeIdx = count - 1;
    let ct = timing.cardTimings[activeIdx];
    for (let i = 0; i < count; i++) {
      if (t >= timing.cardTimings[i].start && t <= timing.cardTimings[i].end) {
        activeIdx = i; ct = timing.cardTimings[i]; break;
      }
    }
    const localU = clamp01((t - ct.start) / ct.duration);
    const isChase = ct.isChase;

    // Draw next card underneath during swipe-out
    if (!isChase && activeIdx + 1 < count) {
      const nextCard = cards[activeIdx + 1];
      const peekShift = Math.max(0, (localU - 0.78) / 0.22);
      ctx.save();
      ctx.translate(cx, cy + (1 - peekShift) * ch * 0.015);
      ctx.scale(lerp(0.95, 1.0, peekShift), lerp(0.95, 1.0, peekShift));
      drawTcgCard(ctx, cw, ch, nextCard, s, t, 0, activeIdx + 1 === count - 1);
      ctx.restore();
    }

    // Active card motion
    let dx = 0, dy = Math.sin(t * 2.1) * h * 0.006, rot = Math.sin(t * 1.1) * 0.016;
    let sc = isChase ? (1.03 + 0.018 * Math.sin((t - ct.start) * 1.8)) : 1.0;

    if (!isChase && localU > 0.78) {
      // Tactile flick/swipe card away to expose the next card!
      const sw = easeInCubic((localU - 0.78) / 0.22);
      const dir = activeIdx % 2 === 0 ? -1 : 1;
      dx = dir * sw * w * 1.12;
      dy -= sw * h * 0.08;
      rot = dir * sw * 0.35;
    }

    if (isChase && localU < 0.14) {
      const popE = easeOutBack(localU / 0.14);
      sc = 0.92 + 0.11 * popE;
    }

    ctx.save();
    ctx.translate(cx + dx, cy + dy);
    ctx.rotate(rot);
    ctx.scale(sc, sc);
    const rs = getRarityStyle(cards[activeIdx].rarity, t);
    ctx.shadowColor = rs.glow;
    ctx.shadowBlur = cw * (isChase ? 0.14 : 0.07);
    drawTcgCard(ctx, cw, ch, cards[activeIdx], s, t, t - ct.start, isChase);
    ctx.restore();

    // Chase card burst explosion + brief white impact flash!
    if (isChase && localU < 0.32) {
      const bp = localU / 0.32;
      if (s.showParticles !== false) drawBurst(ctx, cx, cy, cw, bp, rs.primary, false);
      if (localU < 0.1) {
        ctx.fillStyle = `rgba(255,252,240,${(1 - localU / 0.1) * 0.72})`;
        ctx.fillRect(0, 0, w, h);
      }
    }

    // Subtle deck progress badge (e.g. "2 / 4")
    const lbl = isChase ? '★ CHASE HIT' : `${activeIdx + 1} / ${count}`;
    ctx.save();
    ctx.font = `800 ${Math.round(w * 0.031)}px "Inter", sans-serif`;
    const bw = ctx.measureText(lbl).width + w * 0.06;
    const bh = w * 0.062;
    roundRect(ctx, w / 2 - bw / 2, h * 0.048, bw, bh, bh / 2);
    ctx.fillStyle = 'rgba(8,10,18,0.72)';
    ctx.fill();
    ctx.strokeStyle = isChase ? '#fbbf24' : tc.accent;
    ctx.lineWidth = Math.max(1.2, w * 0.003);
    ctx.stroke();
    ctx.fillStyle = isChase ? '#fef08a' : '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, w / 2, h * 0.048 + bh / 2 + 0.5);
    ctx.restore();

    return phase;
  }

  /**
   * Generate 4 distinct dreamy procedural demo artworks (one per card in default pack).
   */
  function generateDemoArtworks() {
    const configs = [
      { top: '#0c1b3a', mid: '#1e3a8a', bot: '#090d1a', orb: '#93c5fd', acc: '#fbbf24', tag: 'CARD #1 • DEMO' },
      { top: '#2b0916', mid: '#881337', bot: '#12040a', orb: '#fda4af', acc: '#fde047', tag: 'CARD #2 • DEMO' },
      { top: '#062430', mid: '#0891b2', bot: '#0d0c24', orb: '#67e8f9', acc: '#f472b6', tag: 'CARD #3 • DEMO' },
      { top: '#1c1240', mid: '#6d28d9', bot: '#1a0c1e', orb: '#fde68a', acc: '#fbbf24', tag: 'CHASE CARD • DEMO' }
    ];
    return configs.map((cfg, idx) => {
      const c = document.createElement('canvas');
      c.width = 900; c.height = 1350;
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, 0, 1350);
      g.addColorStop(0, cfg.top); g.addColorStop(0.55, cfg.mid); g.addColorStop(1, cfg.bot);
      ctx.fillStyle = g; ctx.fillRect(0, 0, 900, 1350);

      // Luminous moon/halo orb
      const ox = 450 + (idx % 2 === 0 ? -40 : 40), oy = 460;
      const og = ctx.createRadialGradient(ox, oy, 20, ox, oy, 360);
      og.addColorStop(0, cfg.orb);
      og.addColorStop(0.45, 'rgba(255,255,255,0.16)');
      og.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = og; ctx.beginPath(); ctx.arc(ox, oy, 360, 0, Math.PI * 2); ctx.fill();

      // Atmospheric floating stars/bokeh
      for (let i = 0; i < 20; i++) {
        const bx = hash(i * 5 + idx * 19) * 900;
        const by = hash(i * 9 + idx * 7) * 1150;
        const br = 12 + hash(i * 3 + idx) * 32;
        const bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        bg.addColorStop(0, 'rgba(255,255,255,0.55)');
        bg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
      }

      // Stylized cloaked silhouette
      ctx.fillStyle = '#0d0f1d';
      ctx.beginPath();
      ctx.moveTo(450, 560);
      ctx.bezierCurveTo(230, 740, 140, 1080, 90, 1350);
      ctx.lineTo(810, 1350);
      ctx.bezierCurveTo(760, 1080, 670, 740, 450, 560);
      ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(450, 490, 82, 102, 0, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = cfg.acc; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(450, 330, 118, 22, -0.05, 0, Math.PI * 2); ctx.stroke();

      ctx.fillStyle = cfg.acc;
      drawStar(ctx, 450, 760, 42, 11, 4); ctx.fill();

      ctx.font = '700 24px "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.52)';
      ctx.fillText(cfg.tag, 450, 150);

      return { canvas: c, thumb: c.toDataURL('image/jpeg', 0.7) };
    });
  }

  global.BoosterRenderer = {
    computeTiming,
    renderFrameAtTime,
    generateDemoArtworks,
    clamp01
  };
})(window);
