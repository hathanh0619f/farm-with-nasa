/**
 * Farm with NASA — Bright & Friendly 2.5D Isometric Meadow Canvas
 * Full-canvas sunlit/cozy meadow diorama with barn, water silo, winding canal,
 * fenced pasture, low-poly trees, 5x5 framed farm plots, animated crops/flowers/animals,
 * friendly Fog-of-War grass parcels, live satellite heatmap overlays, and floating popups.
 */

import { isAdjacentToUnlocked } from './sim-core.js?v=20261130g';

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
    this.viewOverlay = 'natural'; // 'natural' | 'ndvi' | 'smap' | 'gpm' | 'thermal'
    this.resLevel = 3; // 1=50km, 2=375m, 3=30m
    this.popups = [];
    this.raindrops = Array.from({ length: 75 }, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 10 + Math.random() * 14,
      spd: 0.55 + Math.random() * 0.65,
    }));
    this.bees = Array.from({ length: 12 }, (_, i) => ({
      phase: i * 0.9,
      radius: 9 + (i % 4) * 4.5,
    }));
    this.fireflies = Array.from({ length: 14 }, (_, i) => ({
      px: ((i * 37 + 19) % 88 + 6) / 100,
      py: ((i * 53 + 13) % 74 + 12) / 100,
      phase: i * 1.3,
    }));
    this.time = 0;
    this._raf = null;
    this._tilePolys = [];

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

  setState({ farm, profiles, selectedTileIdx, lang, viewOverlay, resLevel }) {
    this.farm = farm;
    this.profiles = profiles;
    this.selectedIdx = selectedTileIdx;
    this.lang = lang || 'en';
    if (viewOverlay) this.viewOverlay = viewOverlay;
    if (resLevel) this.resLevel = resLevel;
    if (this.width <= 320 || this.height <= 360) this._resize();
  }

  spawnPopupOnTile(tileIdx, text, color = '#15803d') {
    const poly = this._tilePolys.find((p) => p.idx === tileIdx);
    const x = poly ? poly.cx : this.width / 2;
    const y = poly ? poly.cy - 22 : this.height / 2;
    this.popups.push({ x, y, text, color, life: 0, maxLife: 92 });
  }

  _resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(320, rect.width);
    this.height = Math.max(360, rect.height);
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

    const isDay = document.documentElement.getAttribute('data-theme') !== 'night';

    // 1. Bright full-canvas sunlit meadow backdrop (or warm illuminated twilight meadow at night)
    const meadowGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (isDay) {
      meadowGrad.addColorStop(0, '#c8e8a8');
      meadowGrad.addColorStop(0.45, '#b2dd92');
      meadowGrad.addColorStop(1, '#98ce7a');
    } else {
      meadowGrad.addColorStop(0, '#36584b');
      meadowGrad.addColorStop(0.5, '#2b4a3e');
      meadowGrad.addColorStop(1, '#213c32');
    }
    ctx.fillStyle = meadowGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle rolling sunlit meadow hills
    ctx.save();
    ctx.fillStyle = isDay ? 'rgba(220, 244, 188, 0.42)' : 'rgba(110, 168, 134, 0.12)';
    ctx.beginPath();
    ctx.ellipse(w * 0.48, h * 0.42, w * 0.34, h * 0.28, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (!this.farm || !this.profiles) return;
    const obs = this.farm.lastObs;

    // 2. Center the 5x5 isometric farm across the bright full-frame meadow (leaving compact margin for left icon rail)
    const railMargin = w >= 720 ? 86 : 16;
    const availW = Math.max(280, w - railMargin - 24);
    const tileW = Math.min(availW / 5.3, (h - 140) / 3.45, 112);
    const tileH = tileW * 0.54;
    const originX = railMargin + availW * 0.5;
    const originY = h * 0.45 - tileH * 2.05;

    // Outer perimeter corners of the 5x5 diamond board
    const boardTop = [originX, originY - tileH * 0.65];
    const boardRight = [originX + tileW * 2.68, originY + tileH * 2.02];
    const boardBottom = [originX, originY + tileH * 4.72];
    const boardLeft = [originX - tileW * 2.68, originY + tileH * 2.02];

    // 3. Draw Winding Irrigation Canal along lower-right meadow edge
    this._drawCanal(ctx, originX, originY, tileW, tileH, w, h, isDay);

    // 4. Draw Cozy Red Barn, Water Tank Silo, Pasture Corral & Trees behind the farm
    this._drawBarn(ctx, originX - tileW * 1.48, originY - tileH * 0.15, tileW * 0.72, isDay);
    this._drawWaterTower(ctx, originX - tileW * 2.38, originY + tileH * 0.65, tileW * 0.52, this.farm.waterTankPct, isDay);
    this._drawPastureCorral(ctx, originX + tileW * 0.88, originY - tileH * 0.55, tileW * 1.15, tileH * 1.05, isDay);

    // Low-poly cozy trees framing the farm
    const trees = [
      [originX + tileW * 2.18, originY - tileH * 0.3, 1.0],
      [originX + tileW * 2.65, originY + tileH * 0.25, 0.82],
      [originX - tileW * 2.75, originY + tileH * 2.45, 0.95],
      [originX - tileW * 1.95, originY + tileH * 3.85, 0.85],
      [originX + tileW * 2.1, originY + tileH * 3.45, 0.9],
    ];
    for (const [tx, ty, sc] of trees) {
      this._drawLowPolyTree(ctx, tx, ty, tileW * 0.26 * sc, isDay);
    }

    // 5. Draw Warm Wooden / Earthen Tray Frame under 5x5 Plots
    this._drawBoardFrame(ctx, [boardTop, boardRight, boardBottom, boardLeft], 12, isDay);

    // 6. Sort and Render 25 Plots in Painter's Order
    const order = [...this.farm.grid].sort((a, b) => (a.row + a.col) - (b.row + b.col));
    this._tilePolys = [];
    const baseElev = this.farm.station.elevation_m || 10;

    for (const tile of order) {
      const idx = tile.row * 5 + tile.col;
      const cx = originX + (tile.col - tile.row) * (tileW * 0.49);
      const cyBase = originY + (tile.col + tile.row) * (tileH * 0.49);
      const elevShift = tile.unlocked ? Math.max(-4, Math.min(8, (tile.elevationM - baseElev) * 1.8)) : 0;
      const hoverLift = idx === this.hoverIdx ? 4 : 0;
      const cy = cyBase - elevShift - hoverLift;
      const depth = tile.unlocked ? 8 + Math.max(0, elevShift * 0.5) : 5;

      const pw = tileW * 0.92;
      const ph = tileH * 0.92;
      const pts = [
        [cx, cy - ph * 0.5],
        [cx + pw * 0.5, cy],
        [cx, cy + ph * 0.5],
        [cx - pw * 0.5, cy],
      ];
      this._tilePolys.push({ idx, cx, cy, pts });
      this._drawIsoPlot(ctx, pts, depth, tile, idx, isDay);
    }

    // 7. Ambient Weather Effects (Gentle Rain or Cozy Night Fireflies)
    if (obs.rainMm >= 1.5 || this.viewOverlay === 'gpm') {
      const intensity = this.viewOverlay === 'gpm' ? Math.max(0.45, obs.rainMm / 30) : Math.min(1, obs.rainMm / 35);
      if (intensity > 0.08) this._drawRain(ctx, w, h, intensity);
    }
    if (!isDay) {
      this._drawFireflies(ctx, w, h);
    }

    // 8. Floating Action Popups
    this.popups = this.popups.filter((p) => p.life < p.maxLife);
    for (const p of this.popups) {
      p.life++;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      const yPos = p.y - (p.life * 0.48);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.strokeText(p.text, p.x, yPos);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, yPos);
      ctx.restore();
    }
  }

  _drawCanal(ctx, originX, originY, tileW, tileH, w, h, isDay) {
    ctx.save();
    ctx.lineCap = 'round';
    // Canal earth bank
    ctx.beginPath();
    ctx.moveTo(originX + tileW * 3.1, originY - tileH * 0.4);
    ctx.quadraticCurveTo(originX + tileW * 2.55, originY + tileH * 2.7, originX - tileW * 0.5, originY + tileH * 5.25);
    ctx.lineWidth = tileW * 0.62;
    ctx.strokeStyle = isDay ? '#8d6e4e' : '#584836';
    ctx.stroke();

    // Sparkling blue water ribbon
    ctx.beginPath();
    ctx.moveTo(originX + tileW * 3.1, originY - tileH * 0.4);
    ctx.quadraticCurveTo(originX + tileW * 2.55, originY + tileH * 2.7, originX - tileW * 0.5, originY + tileH * 5.25);
    ctx.lineWidth = tileW * 0.46;
    ctx.strokeStyle = isDay ? '#4cc3f7' : '#2589bd';
    ctx.stroke();

    // Moving water shimmer dashes
    ctx.beginPath();
    ctx.setLineDash([10, 16]);
    ctx.lineDashOffset = -this.time * 18;
    ctx.moveTo(originX + tileW * 3.1, originY - tileH * 0.4);
    ctx.quadraticCurveTo(originX + tileW * 2.55, originY + tileH * 2.7, originX - tileW * 0.5, originY + tileH * 5.25);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.stroke();
    ctx.restore();
  }

  _drawBoardFrame(ctx, pts, depth, isDay) {
    const [top, right, bottom, left] = pts;
    ctx.save();
    // Soft ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.beginPath();
    ctx.moveTo(top[0], top[1] + depth + 4);
    ctx.lineTo(right[0] + 6, right[1] + depth + 5);
    ctx.lineTo(bottom[0], bottom[1] + depth + 9);
    ctx.lineTo(left[0] - 6, left[1] + depth + 5);
    ctx.closePath();
    ctx.fill();

    // Left earth bevel
    ctx.fillStyle = isDay ? '#7c5836' : '#523b26';
    ctx.beginPath();
    ctx.moveTo(left[0], left[1]);
    ctx.lineTo(bottom[0], bottom[1]);
    ctx.lineTo(bottom[0], bottom[1] + depth);
    ctx.lineTo(left[0], left[1] + depth);
    ctx.closePath();
    ctx.fill();

    // Right earth bevel
    ctx.fillStyle = isDay ? '#634427' : '#3f2c1b';
    ctx.beginPath();
    ctx.moveTo(bottom[0], bottom[1]);
    ctx.lineTo(right[0], right[1]);
    ctx.lineTo(right[0], right[1] + depth);
    ctx.lineTo(bottom[0], bottom[1] + depth);
    ctx.closePath();
    ctx.fill();

    // Warm soil top bed
    ctx.fillStyle = isDay ? '#9e764e' : '#6c5137';
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    ctx.lineTo(right[0], right[1]);
    ctx.lineTo(bottom[0], bottom[1]);
    ctx.lineTo(left[0], left[1]);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = isDay ? 'rgba(255, 245, 230, 0.45)' : 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  _drawBarn(ctx, x, y, s, isDay) {
    ctx.save();
    // Base wall (left and right isometric sides)
    const wallH = s * 0.56;
    const hw = s * 0.55;
    const hd = s * 0.32;

    // Shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.beginPath();
    ctx.ellipse(x + 4, y + hd + 6, hw * 1.05, hd * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Left wall (warm cream wood)
    ctx.fillStyle = isDay ? '#b45309' : '#78350f';
    ctx.beginPath();
    ctx.moveTo(x - hw, y);
    ctx.lineTo(x, y + hd);
    ctx.lineTo(x, y + hd - wallH);
    ctx.lineTo(x - hw, y - wallH);
    ctx.closePath();
    ctx.fill();

    // Right wall
    ctx.fillStyle = isDay ? '#92400e' : '#5c280b';
    ctx.beginPath();
    ctx.moveTo(x, y + hd);
    ctx.lineTo(x + hw, y);
    ctx.lineTo(x + hw, y - wallH);
    ctx.lineTo(x, y + hd - wallH);
    ctx.closePath();
    ctx.fill();

    // Roof (cheerful barn red)
    ctx.fillStyle = isDay ? '#dc2626' : '#991b1b';
    ctx.beginPath();
    ctx.moveTo(x - hw - 4, y - wallH + 2);
    ctx.lineTo(x, y + hd - wallH + 2);
    ctx.lineTo(x, y - wallH - hd * 0.9);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isDay ? '#b91c1c' : '#7f1d1d';
    ctx.beginPath();
    ctx.moveTo(x + hw + 4, y - wallH + 2);
    ctx.lineTo(x, y + hd - wallH + 2);
    ctx.lineTo(x, y - wallH - hd * 0.9);
    ctx.closePath();
    ctx.fill();

    // Glowing cozy window
    ctx.fillStyle = isDay ? '#fef3c7' : '#facc15';
    ctx.fillRect(x - hw * 0.55, y - wallH * 0.48, 8, 8);
    ctx.restore();
  }

  _drawPastureCorral(ctx, cx, cy, pw, ph, isDay) {
    ctx.save();
    const pts = [
      [cx, cy - ph * 0.5],
      [cx + pw * 0.5, cy],
      [cx, cy + ph * 0.5],
      [cx - pw * 0.5, cy],
    ];
    ctx.fillStyle = isDay ? '#88ca6a' : '#3b6a4f';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.lineTo(pts[2][0], pts[2][1]);
    ctx.lineTo(pts[3][0], pts[3][1]);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = isDay ? '#926c44' : '#6f5133';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Little grazing sheep/cows inside corral
    const herd = [[-0.18, -0.05], [0.06, -0.14], [0.16, 0.08], [-0.04, 0.14]];
    herd.forEach(([ox, oy], i) => {
      const ax = cx + ox * pw + Math.sin(this.time * 0.9 + i * 2) * 3;
      const ay = cy + oy * ph;
      ctx.fillStyle = isDay ? '#ffffff' : '#e2e8f0';
      ctx.beginPath();
      ctx.ellipse(ax, ay, 5.5, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(ax + 4.5, ay - 2, 2.3, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  _drawLowPolyTree(ctx, x, y, r, isDay) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 3, r * 0.9, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    // Trunk
    ctx.fillStyle = '#785130';
    ctx.fillRect(x - r * 0.16, y - r * 0.55, r * 0.32, r * 0.65);

    // Layered foliage polygons
    ctx.fillStyle = isDay ? '#3ea355' : '#266c3c';
    ctx.beginPath();
    ctx.arc(x, y - r * 0.9, r * 0.78, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isDay ? '#5ec26e' : '#35894f';
    ctx.beginPath();
    ctx.arc(x - r * 0.16, y - r * 1.05, r * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawWaterTower(ctx, x, y, size, tankPct, isDay) {
    ctx.save();
    // Legs
    ctx.strokeStyle = isDay ? '#64748b' : '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x - size * 0.32, y + size * 0.55);
    ctx.lineTo(x - size * 0.18, y);
    ctx.moveTo(x + size * 0.32, y + size * 0.55);
    ctx.lineTo(x + size * 0.18, y);
    ctx.stroke();

    const tw = size * 0.66;
    const th = size * 0.7;
    const tx = x - tw / 2;
    const ty = y - th;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    ctx.fillRect(tx, ty, tw, th);
    ctx.strokeRect(tx, ty, tw, th);

    const fillH = Math.max(2, (tankPct / 100) * (th - 4));
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(tx + 2, ty + th - fillH - 2, tw - 4, fillH);

    // Cute cone cap
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.moveTo(tx - 3, ty);
    ctx.lineTo(x, ty - size * 0.24);
    ctx.lineTo(tx + tw + 3, ty);
    ctx.closePath();
    ctx.fill();

    ctx.font = '800 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isDay ? '#0f172a' : '#f8fafc';
    ctx.fillText(`💧 ${Math.round(tankPct)}%`, x, ty - size * 0.3);
    ctx.restore();
  }

  _getPlotColors(tile, isDay) {
    const adj = !tile.unlocked && isAdjacentToUnlocked(this.farm.grid, this.farm.grid.indexOf(tile));
    if (!tile.unlocked) {
      return {
        top: adj ? (isDay ? '#b8e292' : '#4a7a5c') : (isDay ? '#9fd37f' : '#3a624a'),
        left: isDay ? '#82b665' : '#2c4d3a',
        right: isDay ? '#6da052' : '#223d2e',
      };
    }

    // Heatmap overlay modes from Left Satellite Panel!
    if (this.viewOverlay === 'ndvi' && tile.cropId) {
      if (tile.yieldHealth >= 0.92 && tile.moisture >= 42) {
        return { top: '#2ecc54', left: '#239e40', right: '#1b7a31' }; // vibrant green NDVI ~0.8
      }
      if (tile.yieldHealth >= 0.72) {
        return { top: '#7bd444', left: '#5ea832', right: '#498525' };
      }
      return { top: '#eab308', left: '#b88b06', right: '#8f6c04' }; // yellow stressed ~0.35
    }
    if (this.viewOverlay === 'smap') {
      if (tile.moisture > 78) return { top: '#0284c7', left: '#0369a1', right: '#075985' };
      if (tile.moisture >= 45) return { top: '#22c55e', left: '#16a34a', right: '#15803d' };
      return { top: '#eab308', left: '#ca8a04', right: '#a16207' };
    }
    if (this.viewOverlay === 'thermal') {
      const thi = this.farm.lastObs.thi;
      if (thi >= 80 && !tile.hasBarnCooler) return { top: '#fb7185', left: '#e11d48', right: '#be123c' };
      if (thi >= 72) return { top: '#fbbf24', left: '#d97706', right: '#b45309' };
      return { top: '#60d394', left: '#3ba96e', right: '#298353' };
    }

    // Natural bright pastoral farm colors
    if (tile.cropId) {
      if (tile.moisture < 35) return { top: '#c29b61', left: '#9a7440', right: '#78582d' };
      if (tile.yieldHealth < 0.78) return { top: '#94cf4c', left: '#73a638', right: '#578029' };
      return { top: '#43b94f', left: '#318f3b', right: '#246b2b' };
    }
    // Cultivated rich warm brown soil waiting for seeds
    return { top: '#8f6944', left: '#6d4e31', right: '#523923' };
  }

  _drawIsoPlot(ctx, pts, depth, tile, idx, isDay) {
    const [top, right, bottom, left] = pts;
    const isSel = idx === this.selectedIdx;
    const isHov = idx === this.hoverIdx;
    const adj = !tile.unlocked && isAdjacentToUnlocked(this.farm.grid, idx);
    const cols = this._getPlotColors(tile, isDay);

    // Bevels
    ctx.beginPath();
    ctx.moveTo(left[0], left[1]);
    ctx.lineTo(bottom[0], bottom[1]);
    ctx.lineTo(bottom[0], bottom[1] + depth);
    ctx.lineTo(left[0], left[1] + depth);
    ctx.closePath();
    ctx.fillStyle = cols.left;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(bottom[0], bottom[1]);
    ctx.lineTo(right[0], right[1]);
    ctx.lineTo(right[0], right[1] + depth);
    ctx.lineTo(bottom[0], bottom[1] + depth);
    ctx.closePath();
    ctx.fillStyle = cols.right;
    ctx.fill();

    // Top diamond plot surface
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    ctx.lineTo(right[0], right[1]);
    ctx.lineTo(bottom[0], bottom[1]);
    ctx.lineTo(left[0], left[1]);
    ctx.closePath();
    ctx.fillStyle = cols.top;
    ctx.fill();

    if (tile.unlocked && tile.hasMulch) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
      ctx.fill();
    }
    if (tile.unlocked && tile.moisture > 82) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.30)';
      ctx.fill();
    }

    // Crisp selection / hover / expandable outline
    ctx.save();
    ctx.lineWidth = isSel ? 2.8 : isHov ? 2.2 : adj ? 1.5 : 1;
    if (adj && !isSel && !isHov) ctx.setLineDash([4, 3]);
    ctx.strokeStyle = isSel
      ? '#f59e0b'
      : isHov
      ? '#ffffff'
      : adj
      ? 'rgba(255, 255, 255, 0.85)'
      : 'rgba(255, 255, 255, 0.32)';
    ctx.stroke();
    ctx.restore();

    const cx = (left[0] + right[0]) / 2;
    const cy = (top[1] + bottom[1]) / 2;
    const tileW = right[0] - left[0];

    if (!tile.unlocked) {
      // Friendly grassy expansion parcel with subtle mist tuft or unlock coin chip
      const bob = Math.sin(this.time * 1.4 + idx) * 1.8;
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.arc(cx - tileW * 0.08, cy - 2 + bob, tileW * 0.08, 0, Math.PI * 2);
      ctx.arc(cx + tileW * 0.06, cy - 4 + bob, tileW * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = adj ? '800 9.5px system-ui, sans-serif' : '600 8.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = adj ? '#0f172a' : (isDay ? 'rgba(20, 83, 45, 0.72)' : 'rgba(241, 245, 249, 0.75)');
      ctx.fillText(adj ? `🔓 ${tile.unlockCost}` : `#${tile.tileNum}`, cx, cy + 9);
      ctx.restore();
      return;
    }

    // Cultivated soil furrows on fallow tile
    if (!tile.cropId) {
      ctx.save();
      ctx.strokeStyle = 'rgba(59, 39, 20, 0.38)';
      ctx.lineWidth = 1.4;
      for (let r = -1; r <= 1; r++) {
        ctx.beginPath();
        ctx.moveTo(cx - tileW * 0.24, cy + r * 5 - 3);
        ctx.lineTo(cx + tileW * 0.24, cy + r * 5 + 3);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Ecological Levee bund
    if (tile.hasLevee) {
      ctx.save();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#65a30d';
      ctx.beginPath();
      ctx.moveTo(left[0] + 3, left[1]);
      ctx.lineTo(bottom[0], bottom[1] - 2);
      ctx.lineTo(right[0] - 3, right[1]);
      ctx.stroke();
      ctx.restore();
    }

    // Precision Drip blue pipe
    if (tile.hasDrip) {
      ctx.save();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#38bdf8';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cx - tileW * 0.22, cy - 3);
      ctx.lineTo(cx + tileW * 0.22, cy + 3);
      ctx.stroke();
      ctx.restore();
    }

    // Crop Visuals: supports both Single Crop and Intercropped Alternating Rows (Trồng đan xen)
    if (tile.cropId && tile.intercropId) {
      const c1 = this.profiles.crops.find((c) => c.id === tile.cropId);
      const c2 = this.profiles.crops.find((c) => c.id === tile.intercropId);
      const p1 = c1 ? Math.min(1, tile.gdd / c1.gdd_maturity) : 0.25;
      const p2 = c2 ? Math.min(1, (tile.gdd2 || 0) / c2.gdd_maturity) : 0.25;
      this._drawIntercropRows(ctx, cx, cy, tileW, p1, tile.stage, tile.cropId, p2, tile.stage2 || 'sprouting', tile.intercropId, idx);
    } else if (tile.cropId) {
      const crop = this.profiles.crops.find((c) => c.id === tile.cropId);
      const prog = crop ? Math.min(1, tile.gdd / crop.gdd_maturity) : 0.25;
      this._drawCropStalks(ctx, cx, cy, tileW, prog, tile.stage, tile.cropId, idx);
    }

    if (tile.flowerId) {
      this._drawFlowers(ctx, cx, cy, tileW, tile.flowerId, idx);
    }

    if (tile.livestockId) {
      this._drawLivestock(ctx, cx, cy, tileW, tile.livestockId, tile.hasBarnCooler, this.farm.lastObs.thi, idx);
    }

    // Ground-Truth verified radar badge
    if (tile.groundTruthDaysLeft > 0) {
      ctx.save();
      ctx.fillStyle = '#16a34a';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx + tileW * 0.26, cy - 8, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Plot badge & Harvest beacon
    ctx.save();
    ctx.font = '800 9.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isSel ? '#fef08a' : '#ffffff';
    ctx.fillText(`#${tile.tileNum}`, cx - tileW * 0.24, cy + 10);
    if (tile.stage === 'ripe' || tile.stage2 === 'ripe') {
      const pulse = Math.sin(this.time * 5) * 2;
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#713f12';
      ctx.lineWidth = 2.5;
      const lbl = this.lang === 'vi' ? '★ CHÍN!' : '★ RIPE!';
      ctx.font = '800 10.5px system-ui, sans-serif';
      ctx.strokeText(lbl, cx, cy - 22 + pulse);
      ctx.fillText(lbl, cx, cy - 22 + pulse);
    }
    ctx.restore();
  }

  _cropStalkColor(cropId, stage) {
    if (stage === 'ripe') return '#facc15';
    if (cropId === 'soybean') return '#4ade80';
    if (cropId === 'cacao') return '#14532d';
    if (cropId === 'maize') return '#ea580c';
    if (cropId === 'grape') return '#9333ea';
    return '#166534';
  }

  _drawIntercropRows(ctx, cx, cy, tileW, p1, s1, id1, p2, s2, id2, idx) {
    const rowA = [[-tileW * 0.16, -4], [-tileW * 0.02, -5], [-tileW * 0.10, 4]];
    const rowB = [[tileW * 0.12, -3], [tileW * 0.03, 3], [tileW * 0.16, 4]];
    this._drawStalkBatch(ctx, cx, cy, rowA, p1, s1, id1, idx);
    this._drawStalkBatch(ctx, cx, cy, rowB, p2, s2, id2, idx + 3);
  }

  _drawStalkBatch(ctx, cx, cy, offsets, prog, stage, cropId, idx) {
    const sway = Math.sin(this.time * 2.2 + idx) * (0.9 + prog * 1.5);
    const height = 5 + prog * 14;
    const stalkColor = this._cropStalkColor(cropId, stage);
    ctx.save();
    ctx.lineCap = 'round';
    for (const [ox, oy] of offsets) {
      ctx.strokeStyle = stalkColor;
      ctx.lineWidth = cropId === 'cacao' ? 2.8 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + ox, cy + oy);
      ctx.quadraticCurveTo(cx + ox + sway * 0.5, cy + oy - height * 0.5, cx + ox + sway, cy + oy - height);
      ctx.stroke();
      if (stage === 'flowering') {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(cx + ox + sway, cy + oy - height, 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (stage === 'ripe') {
        ctx.fillStyle = '#eab308';
        ctx.beginPath();
        ctx.arc(cx + ox + sway, cy + oy - height, 2.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawCropStalks(ctx, cx, cy, tileW, prog, stage, cropId, idx) {
    const offsets = [
      [-tileW * 0.16, -3],
      [-tileW * 0.04, -6],
      [tileW * 0.09, -4],
      [-tileW * 0.10, 3],
      [tileW * 0.03, 2],
      [tileW * 0.15, 3],
    ];
    this._drawStalkBatch(ctx, cx, cy, offsets, prog, stage, cropId, idx);
  }

  _drawFlowers(ctx, cx, cy, tileW, flowerId, idx) {
    const color = flowerId === 'sunflower' ? '#facc15' : flowerId === 'marigold' ? '#fb923c' : '#ec4899';
    const spots = [[-tileW * 0.22, 1], [-tileW * 0.14, 7], [tileW * 0.17, 6]];
    ctx.save();
    for (const [ox, oy] of spots) {
      ctx.fillStyle = '#166534';
      ctx.fillRect(cx + ox - 1, cy + oy - 5, 2, 5);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy - 6, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const bee = this.bees[idx % this.bees.length];
    const bx = cx + Math.cos(this.time * 3 + bee.phase) * bee.radius;
    const by = cy - 13 + Math.sin(this.time * 4.5 + bee.phase) * 3.5;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(bx, by, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawLivestock(ctx, cx, cy, tileW, livestockId, hasCooler, thi, idx) {
    const ax = cx + tileW * 0.15 + Math.sin(this.time * 1.4 + idx) * 3.5;
    const ay = cy + 2;
    ctx.save();
    if (hasCooler) {
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(cx - tileW * 0.18, cy - 14, 12, 9);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(cx - tileW * 0.12, cy - 17, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = livestockId === 'duck' ? '#fef08a' : livestockId === 'zebu' ? '#d97706' : '#ffffff';
    ctx.beginPath();
    ctx.ellipse(ax, ay, 5.5, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ax + 4.5, ay - 2.5, 2.5, 0, Math.PI * 2);
    ctx.fill();
    if (thi >= 80 && !hasCooler) {
      ctx.fillStyle = '#ef4444';
      ctx.font = '800 9.5px system-ui, sans-serif';
      ctx.fillText('🔥THI', ax, ay - 9);
    }
    ctx.restore();
  }

  _drawRain(ctx, w, h, intensity) {
    ctx.save();
    ctx.strokeStyle = `rgba(56, 189, 248, ${0.35 + intensity * 0.35})`;
    ctx.lineWidth = 1.4;
    for (const d of this.raindrops) {
      d.y += 0.017 * d.spd;
      d.x -= 0.004 * d.spd;
      if (d.y > 1) { d.y = 0; d.x = Math.random(); }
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

  _drawFireflies(ctx, w, h) {
    ctx.save();
    for (const f of this.fireflies) {
      const pulse = 0.35 + 0.65 * Math.abs(Math.sin(this.time * 2 + f.phase));
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(
        f.px * w + Math.sin(this.time + f.phase) * 8,
        f.py * h + Math.cos(this.time * 0.8 + f.phase) * 6,
        2.3,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();
  }
}
