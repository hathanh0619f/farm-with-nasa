/**
 * Farm with NASA — 2.5D Isometric HTML5 Canvas Farm Renderer
 * Renders animated weather (sun/moon/rain/clouds), 5x5 isometric terrain tiles,
 * NASADEM elevation lift, crops by growth stage, ecological flowers + bees,
 * livestock + barn coolers, water reservoir tower, Fog of War clouds, and floating popups.
 */

import { isAdjacentToUnlocked } from './sim-core.js?v=20261130d';

export class IsometricFarmCanvas {
  constructor(canvasEl, { onSelectTile, onHoverTile }) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.onSelectTile = onSelectTile;
    this.onHoverTile = onHoverTile;
    this.hoverIdx = -1;
    this.selectedIdx = 12;
    this.farm = null;
    this.profiles = null;
    this.lang = 'en';
    this.popups = []; // { x, y, text, color, life, maxLife }
    this.raindrops = Array.from({ length: 80 }, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 10 + Math.random() * 14,
      spd: 0.6 + Math.random() * 0.7,
    }));
    this.bees = Array.from({ length: 12 }, (_, i) => ({
      phase: i * 0.9,
      radius: 10 + (i % 4) * 5,
    }));
    this.time = 0;
    this._raf = null;
    this._tilePolys = []; // [{ idx, pts: [[x,y]...] }]

    this._bindMouse();
    this._resize();
    window.addEventListener('resize', () => this._resize());
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this.canvas.parentElement);
    }
    this._loop();
  }

  resize() {
    this._resize();
  }

  setState({ farm, profiles, selectedTileIdx, lang }) {
    this.farm = farm;
    this.profiles = profiles;
    this.selectedIdx = selectedTileIdx;
    this.lang = lang || 'en';
    if (this.width <= 320 || this.height <= 380) this._resize();
  }

  spawnPopupOnTile(tileIdx, text, color = '#38bdf8') {
    const poly = this._tilePolys.find((p) => p.idx === tileIdx);
    const x = poly ? poly.cx : this.width / 2;
    const y = poly ? poly.cy - 24 : this.height / 2;
    this.popups.push({ x, y, text, color, life: 0, maxLife: 90 });
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(320, rect.width);
    this.height = Math.max(380, rect.height);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _bindMouse() {
    const getPos = (e) => {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    this.canvas.addEventListener('mousemove', (e) => {
      const { x, y } = getPos(e);
      const hit = this._hitTest(x, y);
      if (hit !== this.hoverIdx) {
        this.hoverIdx = hit;
        this.canvas.style.cursor = hit >= 0 ? 'pointer' : 'default';
      }
      if (this.onHoverTile && (hit >= 0 || this.hoverIdx === -1)) {
        this.onHoverTile(hit, x, y);
      }
    });
    this.canvas.addEventListener('mouseleave', () => {
      this.hoverIdx = -1;
      if (this.onHoverTile) this.onHoverTile(-1, 0, 0);
    });
    this.canvas.addEventListener('click', (e) => {
      const { x, y } = getPos(e);
      const hit = this._hitTest(x, y);
      if (hit >= 0 && this.onSelectTile) this.onSelectTile(hit);
    });
  }

  _pointInDiamond(px, py, pts) {
    // pts: top, right, bottom, left
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1];
      const xj = pts[j][0], yj = pts[j][1];
      const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-6) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  _hitTest(px, py) {
    for (let i = this._tilePolys.length - 1; i >= 0; i--) {
      if (this._pointInDiamond(px, py, this._tilePolys[i].pts)) {
        return this._tilePolys[i].idx;
      }
    }
    return -1;
  }

  _loop() {
    this.time += 0.016;
    this.draw();
    this._raf = requestAnimationFrame(() => this._loop());
  }

  draw() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);

    if (!this.farm || !this.profiles) return;

    const isDay = document.documentElement.getAttribute('data-theme') === 'day';
    const obs = this.farm.lastObs;

    // 1. Subtle horizon meadow / ground halo under the floating 5x5 farm island
    const horizonGrad = ctx.createRadialGradient(w * 0.5, h * 0.56, 30, w * 0.5, h * 0.56, Math.max(w, h) * 0.55);
    if (isDay) {
      horizonGrad.addColorStop(0, 'rgba(34, 197, 94, 0.22)');
      horizonGrad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
    } else {
      horizonGrad.addColorStop(0, 'rgba(14, 165, 233, 0.16)');
      horizonGrad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    }
    ctx.fillStyle = horizonGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. Compute isometric scale cleanly inside canvas with HUD breathing room
    const tileW = Math.min(w / 6.0, h / 3.7, 112);
    const tileH = tileW * 0.52;
    const originX = w * 0.54;
    const originY = h * 0.43 - tileH * 2.0;

    // Draw Water Reservoir Tower beside the farm (left side)
    this._drawWaterTower(ctx, originX - tileW * 2.68, originY + tileH * 1.95, tileW * 0.54, this.farm.waterTankPct, isDay);

    // Sort 25 tiles in painter's order (r + c ascending)
    const order = [...this.farm.grid].sort((a, b) => (a.row + a.col) - (b.row + b.col));
    this._tilePolys = [];

    const baseElev = this.farm.station.elevation_m || 10;

    for (const tile of order) {
      const idx = tile.row * 5 + tile.col;
      const cx = originX + (tile.col - tile.row) * (tileW * 0.5);
      const cyBase = originY + (tile.col + tile.row) * (tileH * 0.5);

      const elevShift = tile.unlocked ? Math.max(-6, Math.min(10, (tile.elevationM - baseElev) * 2.2)) : 0;
      const hoverLift = idx === this.hoverIdx ? 4 : 0;
      const cy = cyBase - elevShift - hoverLift;
      const depth = tile.unlocked ? 14 + Math.max(0, elevShift * 0.6) : 8;

      const pts = [
        [cx, cy - tileH * 0.5],
        [cx + tileW * 0.5, cy],
        [cx, cy + tileH * 0.5],
        [cx - tileW * 0.5, cy],
      ];
      this._tilePolys.push({ idx, cx, cy, pts });

      this._drawIsoBlock(ctx, pts, depth, tile, idx, isDay);
    }

    // 3. Weather Particles (Raindrops or Heat Shimmer)
    if (obs.rainMm >= 1.5) {
      this._drawRain(ctx, w, h, Math.min(1, obs.rainMm / 35));
    }

    // 4. Floating Popups
    this.popups = this.popups.filter((p) => p.life < p.maxLife);
    for (const p of this.popups) {
      p.life++;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      const yPos = p.y - (p.life * 0.45);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(p.text, p.x + 1, yPos + 1);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, yPos);
      ctx.restore();
    }
  }

  _drawIsoBlock(ctx, pts, depth, tile, idx, isDay) {
    const [top, right, bottom, left] = pts;
    const isSel = idx === this.selectedIdx;
    const isHov = idx === this.hoverIdx;

    // Determine soil color dynamically from moisture / Fog
    let topFill = isDay ? '#cbd5e1' : '#1e293b';
    let leftShade = isDay ? '#94a3b8' : '#0f172a';
    let rightShade = isDay ? '#64748b' : '#091124';

    if (tile.unlocked) {
      if (tile.moisture < 35) {
        topFill = '#c29b61'; // dry cracked tan
        leftShade = '#9a7440';
        rightShade = '#78582d';
      } else if (tile.moisture > 80) {
        topFill = '#2d6a4f'; // saturated lush dark wet
        leftShade = '#1b4332';
        rightShade = '#143225';
      } else if (tile.cropId) {
        topFill = '#5b4636'; // rich cultivated loam
        leftShade = '#433226';
        rightShade = '#2f2219';
      } else {
        topFill = '#6b5340';
        leftShade = '#503d2e';
        rightShade = '#3a2b20';
      }
    }

    // Left bevel face
    ctx.beginPath();
    ctx.moveTo(left[0], left[1]);
    ctx.lineTo(bottom[0], bottom[1]);
    ctx.lineTo(bottom[0], bottom[1] + depth);
    ctx.lineTo(left[0], left[1] + depth);
    ctx.closePath();
    ctx.fillStyle = leftShade;
    ctx.fill();

    // Right bevel face
    ctx.beginPath();
    ctx.moveTo(bottom[0], bottom[1]);
    ctx.lineTo(right[0], right[1]);
    ctx.lineTo(right[0], right[1] + depth);
    ctx.lineTo(bottom[0], bottom[1] + depth);
    ctx.closePath();
    ctx.fillStyle = rightShade;
    ctx.fill();

    // Top diamond face
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    ctx.lineTo(right[0], right[1]);
    ctx.lineTo(bottom[0], bottom[1]);
    ctx.lineTo(left[0], left[1]);
    ctx.closePath();
    ctx.fillStyle = topFill;
    ctx.fill();

    // Mulch golden straw overlay
    if (tile.unlocked && tile.hasMulch) {
      ctx.fillStyle = 'rgba(234, 179, 8, 0.25)';
      ctx.fill();
    }

    // Water sheen if moisture > 82%
    if (tile.unlocked && tile.moisture > 82) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.fill();
    }

    const adj = !tile.unlocked && isAdjacentToUnlocked(this.farm.grid, idx);

    // Border highlight
    ctx.save();
    ctx.lineWidth = isSel ? 2.6 : isHov ? 2.1 : adj ? 1.5 : 1;
    if (adj && !isSel && !isHov) ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isSel
      ? '#38bdf8'
      : isHov
      ? '#facc15'
      : adj
      ? 'rgba(56, 189, 248, 0.72)'
      : tile.unlocked
      ? 'rgba(255,255,255,0.22)'
      : 'rgba(148,163,184,0.25)';
    ctx.stroke();
    ctx.restore();

    const cx = (left[0] + right[0]) / 2;
    const cy = (top[1] + bottom[1]) / 2;
    const tileW = right[0] - left[0];

    if (!tile.unlocked) {
      // Animated Fog-of-War cloud puff on locked tile
      const bob = Math.sin(this.time * 1.4 + idx) * 2.5;
      ctx.save();
      ctx.fillStyle = isDay ? 'rgba(255, 255, 255, 0.68)' : 'rgba(148, 163, 184, 0.24)';
      ctx.beginPath();
      ctx.arc(cx - tileW * 0.12, cy - 2 + bob, tileW * 0.14, 0, Math.PI * 2);
      ctx.arc(cx + tileW * 0.08, cy - 5 + bob, tileW * 0.16, 0, Math.PI * 2);
      ctx.arc(cx + tileW * 0.16, cy + 1 + bob, tileW * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = adj ? '700 10px system-ui, sans-serif' : '600 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = adj ? (isDay ? '#0284c7' : '#7dd3fc') : (isDay ? '#334155' : '#cbd5e1');
      ctx.fillText(adj ? `🔓 ${tile.unlockCost}` : `#${tile.tileNum} · ${tile.areaHa}ha`, cx, cy + 12);
      ctx.restore();
      return;
    }

    // Ecological Levee / Bund around tile edges
    if (tile.hasLevee) {
      ctx.save();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#65a30d';
      ctx.beginPath();
      ctx.moveTo(left[0] + 4, left[1]);
      ctx.lineTo(bottom[0], bottom[1] - 2);
      ctx.lineTo(right[0] - 4, right[1]);
      ctx.stroke();
      ctx.restore();
    }

    // Precision Drip blue pipe across tile
    if (tile.hasDrip) {
      ctx.save();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#38bdf8';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cx - tileW * 0.24, cy - 3);
      ctx.lineTo(cx + tileW * 0.24, cy + 3);
      ctx.stroke();
      ctx.restore();
    }

    // Crop Visuals (multi-stalk swaying plants colored by growth stage)
    if (tile.cropId) {
      const crop = this.profiles.crops.find((c) => c.id === tile.cropId);
      const prog = crop ? Math.min(1, tile.gdd / crop.gdd_maturity) : 0.3;
      this._drawCropStalks(ctx, cx, cy, tileW, prog, tile.stage, tile.cropId, idx);
    }

    // Ecological Flower Border + animated bees
    if (tile.flowerId) {
      this._drawFlowers(ctx, cx, cy, tileW, tile.flowerId, idx);
    }

    // Livestock + Barn Shelter
    if (tile.livestockId) {
      this._drawLivestock(ctx, cx, cy, tileW, tile.livestockId, tile.hasBarnCooler, this.farm.lastObs.thi, idx);
    }

    // Ground-Truthing radar pin badge if recently inspected
    if (tile.groundTruthDaysLeft > 0) {
      ctx.save();
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(cx + tileW * 0.28, cy - 10, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Tile number & harvest ready badge
    ctx.save();
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isSel ? '#38bdf8' : 'rgba(255,255,255,0.82)';
    ctx.fillText(`#${tile.tileNum}`, cx - tileW * 0.26, cy + 12);
    if (tile.stage === 'ripe') {
      const pulse = Math.sin(this.time * 5) * 2;
      ctx.fillStyle = '#facc15';
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.fillText(this.lang === 'vi' ? '★ CHÍN!' : '★ RIPE', cx, cy - 26 + pulse);
    }
    ctx.restore();
  }

  _drawCropStalks(ctx, cx, cy, tileW, prog, stage, cropId, idx) {
    const sway = Math.sin(this.time * 2.2 + idx) * (1.2 + prog * 1.8);
    const height = 6 + prog * 18;
    const stalkColor =
      stage === 'ripe'
        ? '#facc15'
        : cropId === 'soybean'
        ? '#4ade80'
        : cropId === 'cacao'
        ? '#15803d'
        : '#22c55e';

    const offsets = [
      [-tileW * 0.14, -4],
      [0, -7],
      [tileW * 0.14, -4],
      [-tileW * 0.08, 3],
      [tileW * 0.09, 3],
    ];
    ctx.save();
    ctx.lineCap = 'round';
    for (const [ox, oy] of offsets) {
      ctx.strokeStyle = stalkColor;
      ctx.lineWidth = cropId === 'cacao' ? 3 : 2.2;
      ctx.beginPath();
      ctx.moveTo(cx + ox, cy + oy);
      ctx.quadraticCurveTo(cx + ox + sway * 0.5, cy + oy - height * 0.5, cx + ox + sway, cy + oy - height);
      ctx.stroke();

      if (stage === 'flowering') {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(cx + ox + sway, cy + oy - height, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (stage === 'ripe') {
        ctx.fillStyle = '#eab308';
        ctx.beginPath();
        ctx.arc(cx + ox + sway, cy + oy - height, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawFlowers(ctx, cx, cy, tileW, flowerId, idx) {
    const color = flowerId === 'sunflower' ? '#facc15' : flowerId === 'marigold' ? '#fb923c' : '#f472b6';
    const spots = [[-tileW * 0.24, 2], [-tileW * 0.16, 8], [tileW * 0.18, 7]];
    ctx.save();
    for (const [ox, oy] of spots) {
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(cx + ox - 1, cy + oy - 6, 2, 6);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy - 7, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Animated pollinator bee
    const bee = this.bees[idx % this.bees.length];
    const bx = cx + Math.cos(this.time * 3 + bee.phase) * bee.radius;
    const by = cy - 14 + Math.sin(this.time * 4.5 + bee.phase) * 4;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(bx, by, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawLivestock(ctx, cx, cy, tileW, livestockId, hasCooler, thi, idx) {
    const ax = cx + tileW * 0.16 + Math.sin(this.time * 1.4 + idx) * 4;
    const ay = cy + 2;
    ctx.save();
    // Barn / Cooling shelter
    if (hasCooler) {
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(cx - tileW * 0.18, cy - 16, 14, 10);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(cx - tileW * 0.11, cy - 20, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // Cute livestock sprite body
    ctx.fillStyle = livestockId === 'duck' ? '#fef08a' : livestockId === 'zebu' ? '#d97706' : '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(ax, ay, 6, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ax + 5, ay - 3, 3, 0, Math.PI * 2);
    ctx.fill();
    if (thi >= 80 && !hasCooler) {
      ctx.fillStyle = '#ef4444';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.fillText('🔥THI', ax, ay - 11);
    }
    ctx.restore();
  }

  _drawWaterTower(ctx, x, y, size, tankPct, isDay) {
    ctx.save();
    // Legs
    ctx.strokeStyle = isDay ? '#475569' : '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x - size * 0.35, y + size * 0.6);
    ctx.lineTo(x - size * 0.2, y);
    ctx.moveTo(x + size * 0.35, y + size * 0.6);
    ctx.lineTo(x + size * 0.2, y);
    ctx.stroke();

    // Tank cylinder outline
    const tw = size * 0.68;
    const th = size * 0.72;
    const tx = x - tw / 2;
    const ty = y - th;
    ctx.fillStyle = isDay ? 'rgba(255,255,255,0.45)' : 'rgba(15,23,42,0.6)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.fillRect(tx, ty, tw, th);
    ctx.strokeRect(tx, ty, tw, th);

    // Animated water level inside tank
    const fillH = Math.max(2, (tankPct / 100) * (th - 4));
    ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.fillRect(tx + 2, ty + th - fillH - 2, tw - 4, fillH);

    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isDay ? '#0f172a' : '#f8fafc';
    ctx.fillText(`💧 ${Math.round(tankPct)}%`, x, ty - 6);
    ctx.restore();
  }

  _drawRain(ctx, w, h, intensity) {
    ctx.save();
    ctx.strokeStyle = `rgba(125, 211, 252, ${0.35 + intensity * 0.4})`;
    ctx.lineWidth = 1.4;
    for (const d of this.raindrops) {
      d.y += 0.018 * d.spd;
      d.x -= 0.004 * d.spd;
      if (d.y > 1) {
        d.y = 0;
        d.x = Math.random();
      }
      if (d.x < 0) d.x = 1;
      const rx = d.x * w;
      const ry = d.y * h;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 4, ry + d.len);
      ctx.stroke();
    }
    ctx.restore();
  }
}
