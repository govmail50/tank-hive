/* Отрисовка Canvas 2D: карта, техника, эффекты, HUD */
(function (TH) {
  'use strict';

  const CFG = TH.CFG;
  const T = TH.TILE;
  const C = TH.COLORS;
  const U = TH.U;
  const TILE = CFG.TILE;
  const COLS = CFG.COLS;
  const ROWS = CFG.ROWS;
  const W = CFG.W;
  const H = CFG.H;

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.terrain = document.createElement('canvas');
      this.terrain.width = W;
      this.terrain.height = H;
      this.tctx = this.terrain.getContext('2d');
      this.cacheKey = '';
      this.vignette = this._makeVignette();
      this.scan = this._makeScanlines();
      this.time = 0;
    }

    _makeVignette() {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(W / 2, H / 2, H * 0.22, W / 2, H / 2, W * 0.7);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.72, 'rgba(0,3,10,0.12)');
      grad.addColorStop(1, 'rgba(0,3,10,0.62)');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      return c;
    }

    _makeScanlines() {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');
      g.fillStyle = 'rgba(120,220,255,0.018)';
      for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
      return c;
    }

    draw(game) {
      this.time = performance.now();
      const ctx = this.ctx;
      const map = game.map;
      const key = map.seed + ':' + map.version;
      if (key !== this.cacheKey) {
        this._drawTerrain(game);
        this.cacheKey = key;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = C.bg;
      ctx.fillRect(0, 0, W, H);

      const shakeX = game.shake > 0.1 ? (Math.random() - 0.5) * game.shake * 2 : 0;
      const shakeY = game.shake > 0.1 ? (Math.random() - 0.5) * game.shake * 2 : 0;

      ctx.save();
      ctx.translate(shakeX, shakeY);
      ctx.drawImage(this.terrain, 0, 0);
      if (map.theme === 'lava') this._drawLavaGlow(game);

      this._drawSpawnPortals(game);
      this._drawCrystals(game);
      this._drawBuildZones(game);
      this._drawBase(game);
      this._drawStructures(game);
      if (game.crate && game.crate.alive) this._drawCrate(game, game.crate);

      const units = game.entities.filter(e =>
        e.type === 'player' || e.type === 'drone' || e.type === 'enemy' ||
        e.type === 'turret' || e.type === 'wall' ||
        e.type === 'collector' || e.type === 'repairman'
      );
      units.sort((a, b) => a.y - b.y);
      for (const e of units) {
        if (e.type === 'wall') this._drawWall(game, e);
        else if (e.type === 'turret') this._drawTurret(game, e);
        else if (e.type === 'drone') this._drawDrone(game, e);
        else if (e.type === 'collector') this._drawCollector(game, e);
        else if (e.type === 'repairman') this._drawRepairman(game, e);
        else if (e.type === 'player') this._drawPlayer(game, e);
        else if (e.type === 'enemy') this._drawEnemy(game, e);
      }

      this._drawBullets(game);
      this._drawParticles(game);
      this._drawRings(game);
      this._drawTexts(game);
      this._drawPreview(game);
      ctx.restore();

      ctx.drawImage(this.vignette, 0, 0);
      ctx.drawImage(this.scan, 0, 0);

      if (game.phase !== 'menu') {
        this._drawBossBar(game);
        this._drawBanner(game);
        this._drawRespawn(game);
        if (game.baseFlash > 0) {
          ctx.fillStyle = 'rgba(255,40,70,' + (game.baseFlash / 8 * 0.06) + ')';
          ctx.fillRect(0, 0, W, H);
        }
      }

      this._drawCrosshair(game);
    }

    /* ------------------------------- карта ------------------------------- */

    /** Пульсирующее свечение лавовых озёр — рисуется каждый кадр. */
    _drawLavaGlow(game) {
      const ctx = this.ctx;
      const pools = game.map.lavaPools || [];
      const t = this.time;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < pools.length; i++) {
        const p = pools[i];
        const pulse = 0.72 + Math.sin(t * 0.0018 + i * 1.7) * 0.28;
        const rad = p.r * (1.15 + pulse * 0.18);
        const grad = ctx.createRadialGradient(p.x, p.y, p.r * 0.15, p.x, p.y, rad);
        grad.addColorStop(0, 'rgba(255,150,50,' + (0.5 * pulse) + ')');
        grad.addColorStop(0.55, 'rgba(255,80,20,' + (0.2 * pulse) + ')');
        grad.addColorStop(1, 'rgba(120,20,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawTerrain(game) {
      const g = this.tctx;
      const map = game.map;
      g.clearRect(0, 0, W, H);
      g.fillStyle = C.bg;
      g.fillRect(0, 0, W, H);

      // Пол.
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const tile = map.tiles[y][x];
          const px = x * TILE;
          const py = y * TILE;
          const v = tile.variant;
          if (tile.type === T.STEEL) {
            this._drawSteelTile(g, px, py, v);
          } else if (tile.type === T.BRICK) {
            this._drawFloor(g, px, py, v, x, y);
            this._drawBrickTile(g, px, py, tile, v);
          } else if (tile.type === T.LAVA) {
            this._drawFloor(g, px, py, v, x, y);
            this._drawLavaTile(g, px, py, v, tile);
          } else {
            this._drawFloor(g, px, py, v, x, y);
          }
        }
      }

      // Лавовая карта: тёплый пепельный оттенок поверх обычного пола.
      if (map.theme === 'lava') {
        g.fillStyle = 'rgba(140, 34, 10, 0.30)';
        g.fillRect(0, 0, W, H);
        g.fillStyle = 'rgba(255, 96, 24, 0.06)';
        g.fillRect(0, 0, W, H);
      }

      // Сетка.
      g.strokeStyle = C.grid;
      g.lineWidth = 1;
      for (let x = 0; x <= COLS; x++) {
        g.beginPath();
        g.moveTo(x * TILE + 0.5, 0);
        g.lineTo(x * TILE + 0.5, H);
        g.stroke();
      }
      for (let y = 0; y <= ROWS; y++) {
        g.beginPath();
        g.moveTo(0, y * TILE + 0.5);
        g.lineTo(W, y * TILE + 0.5);
        g.stroke();
      }

      // Крупные декоративные разметки/стыки.
      g.strokeStyle = 'rgba(84, 230, 255, 0.05)';
      g.lineWidth = 1;
      for (let x = 0; x < COLS; x += 10) {
        g.beginPath();
        g.moveTo(x * TILE + 0.5, 0);
        g.lineTo(x * TILE + 0.5, H);
        g.stroke();
      }
      for (let y = 0; y < ROWS; y += 10) {
        g.beginPath();
        g.moveTo(0, y * TILE + 0.5);
        g.lineTo(W, y * TILE + 0.5);
        g.stroke();
      }

      // Кромка арены.
      g.strokeStyle = 'rgba(84,230,255,0.22)';
      g.lineWidth = 2;
      g.strokeRect(1, 1, W - 2, H - 2);
    }

    _drawFloor(g, px, py, v, tx, ty) {
      const shade = v > 0.78 ? C.floor2 : C.floor;
      g.fillStyle = shade;
      g.fillRect(px, py, TILE, TILE);
      if (v > 0.93) {
        g.fillStyle = 'rgba(100,180,220,0.05)';
        g.fillRect(px + 4, py + 5, 2, 2);
        g.fillRect(px + 15, py + 16, 1, 1);
      }
      if ((tx * 7 + ty * 13) % 17 === 0) {
        g.fillStyle = 'rgba(0,0,0,0.16)';
        g.fillRect(px + 3, py + 9, 11, 2);
        g.fillRect(px + 16, py + 14, 4, 1);
      }
      if ((tx * 11 + ty * 5) % 23 === 0) {
        g.strokeStyle = 'rgba(94,160,190,0.09)';
        g.beginPath();
        g.moveTo(px + 3, py + 18);
        g.lineTo(px + 9, py + 13);
        g.lineTo(px + 14, py + 15);
        g.stroke();
      }
    }

    /** Лавовая клетка: раскалённая корка, светящиеся трещины и пузыри. */
    _drawLavaTile(g, px, py, v, tile) {
      const grad = g.createLinearGradient(px, py, px + TILE, py + TILE);
      grad.addColorStop(0, '#5a1206');
      grad.addColorStop(0.45, '#a8350c');
      grad.addColorStop(1, '#3a0a04');
      g.fillStyle = grad;
      g.fillRect(px, py, TILE, TILE);

      // Раскалённые прожилки.
      g.strokeStyle = 'rgba(255,170,60,' + (0.75 + v * 0.25) + ')';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(px + 1, py + 6 + v * 4);
      g.lineTo(px + 8, py + 10 + v * 2);
      g.lineTo(px + 13, py + 8);
      g.lineTo(px + 18, py + 14 + v * 3);
      g.lineTo(px + 23, py + 11);
      g.stroke();
      g.strokeStyle = 'rgba(255,120,30,0.85)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(px + 4 + v * 4, py + 20);
      g.lineTo(px + 10, py + 16);
      g.lineTo(px + 17, py + 19);
      g.stroke();

      // Яркие пузыри магмы.
      g.fillStyle = 'rgba(255,226,140,' + (0.8 + v * 0.2) + ')';
      g.beginPath();
      g.arc(px + 6 + v * 10, py + 13 + v * 5, 1.9, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,140,40,0.95)';
      g.beginPath();
      g.arc(px + 17 - v * 6, py + 7 + v * 6, 1.5, 0, Math.PI * 2);
      g.fill();

      // Тёмная кромка, чтобы лава читалась как «яма».
      g.strokeStyle = 'rgba(20,4,2,0.55)';
      g.lineWidth = 1;
      g.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
    }

    _drawSteelTile(g, px, py, v) {
      g.fillStyle = C.steelDark;
      g.fillRect(px, py, TILE, TILE);
      g.fillStyle = v > 0.5 ? C.steel : '#222d40';
      g.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.fillRect(px + 2, py + 2, TILE - 4, 2);
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.fillRect(px + 2, py + TILE - 4, TILE - 4, 2);
      g.strokeStyle = 'rgba(0,0,0,0.35)';
      g.strokeRect(px + 5.5, py + 5.5, TILE - 11, TILE - 11);
      g.fillStyle = C.steelLight;
      g.fillRect(px + 4, py + 4, 2, 2);
      g.fillRect(px + TILE - 6, py + 4, 2, 2);
      g.fillRect(px + 4, py + TILE - 6, 2, 2);
      g.fillRect(px + TILE - 6, py + TILE - 6, 2, 2);
    }

    _drawBrickTile(g, px, py, tile, v) {
      g.fillStyle = C.brickDark;
      g.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      const rowH = 11;
      for (let row = 0; row < 2; row++) {
        const offset = row % 2 === 0 ? 0 : 6;
        for (let bx = -6; bx < TILE; bx += 12) {
          const x = px + offset + bx + 2;
          const w = Math.min(10, px + TILE - 2 - x);
          if (w <= 0) continue;
          g.fillStyle = v > 0.5 ? C.brick : '#62402f';
          g.fillRect(x, py + 2 + row * rowH, w, rowH - 2);
          g.fillStyle = 'rgba(255,180,120,0.12)';
          g.fillRect(x, py + 2 + row * rowH, w, 1);
          g.fillStyle = 'rgba(0,0,0,0.18)';
          g.fillRect(x, py + 1 + row * rowH + rowH - 3, w, 1);
        }
      }
      if (tile.hp <= 1) {
        g.strokeStyle = 'rgba(15,8,6,0.85)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(px + 5, py + 3);
        g.lineTo(px + 9, py + 9);
        g.lineTo(px + 7, py + 14);
        g.lineTo(px + 13, py + 19);
        g.moveTo(px + 16, py + 6);
        g.lineTo(px + 13, py + 11);
        g.lineTo(px + 19, py + 15);
        g.stroke();
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(px + 3, py + 19, 6, 2);
      }
      g.strokeStyle = 'rgba(255,190,130,0.1)';
      g.strokeRect(px + 1.5, py + 1.5, TILE - 3, TILE - 3);
    }

    /* ----------------------------- динамика ------------------------------ */

    _drawCrystals(game) {
      const ctx = this.ctx;
      const t = this.time;
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const tile = game.map.tiles[y][x];
          if (tile.type !== T.CRYSTAL || tile.amount <= 0) continue;
          const cx = x * TILE + TILE / 2;
          const cy = y * TILE + TILE / 2;
          const phase = tile.variant * 6.28 + t * 0.002;
          const pulse = 0.5 + Math.sin(phase) * 0.5;
          const amount = tile.amount;

          ctx.save();
          ctx.globalAlpha = 0.06 + pulse * 0.035;
          ctx.fillStyle = C.crystal;
          ctx.beginPath();
          ctx.arc(cx, cy, 16 + pulse * 3, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = 0.95;
          ctx.fillStyle = C.crystalDeep;
          ctx.beginPath();
          ctx.moveTo(cx - 9, cy + 5);
          ctx.lineTo(cx - 4, cy - 6);
          ctx.lineTo(cx + 1, cy + 2);
          ctx.lineTo(cx + 6, cy - 8);
          ctx.lineTo(cx + 10, cy + 6);
          ctx.lineTo(cx + 3, cy + 10);
          ctx.lineTo(cx - 6, cy + 9);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = C.crystal;
          ctx.beginPath();
          ctx.moveTo(cx - 7, cy + 5);
          ctx.lineTo(cx - 3, cy - 3);
          ctx.lineTo(cx + 1, cy + 4);
          ctx.lineTo(cx + 5, cy - 6);
          ctx.lineTo(cx + 8, cy + 5);
          ctx.lineTo(cx + 1, cy + 7);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = C.crystalLight;
          ctx.globalAlpha = 0.55 + pulse * 0.4;
          ctx.beginPath();
          ctx.moveTo(cx - 2, cy - 2);
          ctx.lineTo(cx + 5, cy - 5);
          ctx.lineTo(cx + 2, cy + 4);
          ctx.closePath();
          ctx.fill();

          // Мелкие осколки — по количеству ресурса.
          ctx.fillStyle = C.crystalLight;
          ctx.globalAlpha = 0.5;
          for (let i = 0; i < Math.min(4, amount - 3); i++) {
            const a = phase + i * 1.9;
            const rx = cx + Math.cos(a) * 11;
            const ry = cy + Math.sin(a) * 7;
            ctx.fillRect(rx, ry, 1.7, 1.7);
          }
          if (pulse > 0.93) {
            ctx.globalAlpha = 0.9;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(cx + 6, cy - 6, 1.5, 1.5);
          }
          ctx.restore();
        }
      }
    }

    _drawSpawnPortals(game) {
      const ctx = this.ctx;
      const t = this.time;
      for (const s of game.map.spawns) {
        const x = s.x * TILE + TILE / 2;
        const y = s.y * TILE + TILE / 2;
        const pulse = game.spawnPulse[s.id] || 0;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t * 0.0007 + s.id);
        ctx.globalAlpha = 0.28 + pulse / 34 * 0.4;
        ctx.strokeStyle = C.danger;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 13 + Math.sin(t * 0.004 + s.id) * 2, 0.2, Math.PI * 1.2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 17, Math.PI * 1.1, Math.PI * 1.8);
        ctx.stroke();
        ctx.rotate(-t * 0.0014);
        ctx.globalAlpha = 0.13 + pulse / 34 * 0.3;
        ctx.fillStyle = C.danger;
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (pulse > 0) {
          ctx.save();
          ctx.globalAlpha = pulse / 34 * 0.5;
          ctx.strokeStyle = C.danger;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, y, 20 + (34 - pulse), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    _drawBuildZones(game) {
      if (!game.isActive() || !game.selectedBuild) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.setLineDash([4, 9]);
      ctx.lineWidth = 1;
      // Подсветка зоны строительства: на ПК — у курсора, на телефоне — всегда.
      if (game.mouse.inside || game.touchMode) {
        ctx.strokeStyle = 'rgba(95, 231, 255, 0.13)';
        if (game.player.alive) {
          ctx.beginPath();
          ctx.arc(game.player.x, game.player.y, CFG.BUILD_RADIUS * TILE, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(255, 178, 74, 0.1)';
        ctx.beginPath();
        ctx.arc(game.base.x, game.base.y, CFG.BUILD_RADIUS_BASE * TILE, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawBase(game) {
      const ctx = this.ctx;
      const b = game.base;
      const t = this.time;
      const pulse = 0.5 + Math.sin(t * 0.0032) * 0.5;

      ctx.save();
      ctx.translate(b.x, b.y);

      const aura = ctx.createRadialGradient(0, 0, 10, 0, 0, 82);
      aura.addColorStop(0, 'rgba(95,240,255,' + (b.alive ? 0.24 : 0.05) + ')');
      aura.addColorStop(0.45, 'rgba(42,188,220,0.09)');
      aura.addColorStop(1, 'rgba(20,80,110,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, 82, 0, Math.PI * 2);
      ctx.fill();

      // Второй щит: голубая сфера, гаснущая по мере урона.
      if (b.shieldActive && b.alive) {
        const ratio = b.shieldMax > 0 ? Math.max(0, b.shield / b.shieldMax) : 0;
        const flash = b.shieldFlash > 0 ? b.shieldFlash / 10 : 0;
        ctx.strokeStyle = 'rgba(143,216,255,' + (0.18 + ratio * 0.5 + flash * 0.3) + ')';
        ctx.lineWidth = 1.8 + flash * 2;
        ctx.setLineDash([5, 7]);
        ctx.beginPath();
        ctx.arc(0, 0, 52 + Math.sin(t * 0.004) * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(191,230,255,' + (0.16 + ratio * 0.35) + ')';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, 46, -Math.PI * 0.8, Math.PI * 0.1);
        ctx.stroke();
        if (ratio > 0 && ratio < 0.25) {
          ctx.strokeStyle = 'rgba(255,122,69,' + (0.45 + Math.sin(t * 0.008) * 0.2) + ')';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 58, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Внешнее кольцо.
      ctx.rotate(t * 0.00022);
      ctx.strokeStyle = b.alive ? 'rgba(95,240,255,0.35)' : 'rgba(100,120,130,0.25)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, 38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Шесть гнёзд.
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + t * 0.0001;
        const px = Math.cos(a) * 31;
        const py = Math.sin(a) * 31;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a);
        ctx.fillStyle = b.alive ? '#1c5063' : '#26323a';
        ctx.strokeStyle = b.alive ? 'rgba(95,240,255,0.65)' : '#46535b';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(-5, -7, 10, 14, 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = b.alive ? 'rgba(160,250,255,' + (0.35 + pulse * 0.5) + ')' : '#44535a';
        ctx.fillRect(-1.5, -2, 3, 5);
        ctx.restore();
      }

      // Корпус.
      ctx.rotate(-t * 0.00022);
      ctx.fillStyle = b.alive ? '#0e2b39' : '#202a30';
      ctx.strokeStyle = b.alive ? 'rgba(95,240,255,0.8)' : 'rgba(120,140,150,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 - Math.PI / 2;
        const px = Math.cos(a) * 23;
        const py = Math.sin(a) * 23;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Ядро.
      const core = ctx.createRadialGradient(0, 0, 2, 0, 0, 16);
      core.addColorStop(0, b.alive ? '#efffff' : '#7f8a90');
      core.addColorStop(0.3, b.alive ? '#7df6ff' : '#54646b');
      core.addColorStop(1, 'rgba(18,126,162,0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(0, 0, 17 + pulse * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = b.alive ? 'rgba(190,255,255,' + (0.6 + pulse * 0.4) + ')' : 'rgba(140,150,155,0.4)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.stroke();

      // Встроенная пушка ядра.
      if (b.alive) {
        ctx.save();
        ctx.rotate(b.angle);
        ctx.fillStyle = '#173d49';
        ctx.strokeStyle = 'rgba(95,240,255,0.75)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.rect(4, -4, 27, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#7defff';
        ctx.fillRect(26, -2.4, 7, 4.8);
        if (b.muzzleFlash > 0) {
          ctx.globalAlpha = b.muzzleFlash / 8;
          ctx.fillStyle = '#e4ffff';
          ctx.beginPath();
          ctx.arc(34, 0, 6 + b.muzzleFlash * 0.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Дуга здоровья.
      const ratio = U.clamp(b.hp / b.maxHp, 0, 1);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 44, -Math.PI / 2, Math.PI * 1.5);
      ctx.stroke();
      ctx.strokeStyle = ratio > 0.55 ? '#63f0d0' : ratio > 0.28 ? '#ffc14d' : '#ff4d69';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 44, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();

      if (b.hitFlash > 0) {
        ctx.globalAlpha = b.hitFlash / 8 * 0.5;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 27, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (b.alive) {
        ctx.save();
        ctx.font = '600 9px Bahnschrift, Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(160,240,255,0.55)';
        ctx.fillText('МАТКА', b.x, b.y + 56);
        ctx.restore();
      }
    }

    _drawStructures(game) {
      // Стены и турели рисуются вместе с юнитами для сортировки по Y.
    }

    _drawWall(game, e) {
      const ctx = this.ctx;
      const s = 24;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 9, 13, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = e.hitFlash > 0 ? '#fff2df' : '#5a4033';
      ctx.strokeStyle = '#d99a62';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-s / 2, -s / 2, s, s, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2c1f19';
      ctx.fillRect(-s / 2 + 3, -s / 2 + 3, s - 6, 5);
      ctx.fillRect(-s / 2 + 3, s / 2 - 7, s - 6, 4);
      ctx.fillStyle = 'rgba(255,205,150,0.35)';
      ctx.fillRect(-s / 2 + 4, -s / 2 + 9, 2, 2);
      ctx.fillRect(s / 2 - 6, -s / 2 + 9, 2, 2);
      ctx.fillRect(-s / 2 + 4, s / 2 - 10, 2, 2);
      ctx.fillRect(s / 2 - 6, s / 2 - 10, 2, 2);
      ctx.strokeStyle = 'rgba(255,190,120,0.22)';
      ctx.strokeRect(-s / 2 + 2.5, -s / 2 + 2.5, s - 5, s - 5);
      if (e.hp / e.maxHp < 0.6) {
        ctx.strokeStyle = 'rgba(20,13,10,0.8)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-7, -9);
        ctx.lineTo(-2, -3);
        ctx.lineTo(-5, 4);
        ctx.lineTo(2, 9);
        ctx.stroke();
      }
      if (e.builtFlash > 0) {
        ctx.strokeStyle = 'rgba(255,210,140,' + e.builtFlash / 20 + ')';
        ctx.lineWidth = 2;
        ctx.strokeRect(-s / 2 - 2, -s / 2 - 2, s + 4, s + 4);
      }
      ctx.restore();
      this._healthBar(e.x, e.y - 19, 26, e.hp / e.maxHp, '#ffc46b');
    }

    _drawTurret(game, e) {
      const ctx = this.ctx;
      const t = this.time;
      const flash = e.hitFlash > 0;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.ellipse(0, 8, 13, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = flash ? '#ffffff' : '#12313d';
      ctx.strokeStyle = '#53e1ff';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + Math.PI / 8;
        const px = Math.cos(a) * 12;
        const py = Math.sin(a) * 12;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.rotate(e.angle);
      ctx.fillStyle = flash ? '#ffffff' : '#2a5562';
      ctx.fillRect(0, -2.8, 19, 5.6);
      ctx.fillStyle = '#8ef5ff';
      ctx.fillRect(15, -1.6, 5, 3.2);
      ctx.fillStyle = '#9ef6ff';
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#102a34';
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = 'rgba(95,240,255,' + (0.25 + Math.sin(t * 0.004 + e.x) * 0.08) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.stroke();

      if (e.builtFlash > 0) {
        ctx.globalAlpha = e.builtFlash / 20;
        ctx.strokeStyle = '#bffaff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 15 + (20 - e.builtFlash), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      this._healthBar(e.x, e.y - 21, 28, e.hp / e.maxHp, '#6feaff');
      // Модификатор: жёлтые «рожки» на корпусе турели.
      if (game.turretMod) this._turretModMark(e, game.turretMod);
      // Куда стреляет турель — тонкий луч к цели.
      if (game._turretAim && game._turretAim.has(e)) {
        const s = game._turretAim.get(e);
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = game.turretMod ? game.turretMod.color : '#8ef2ff';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 5]);
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(s) * 20, e.y + Math.sin(s) * 20);
        ctx.lineTo(e.x + Math.cos(s) * 60, e.y + Math.sin(s) * 60);
        ctx.stroke();
        ctx.restore();
      }
    }
    _turretModMark(e, mod) {
      const ctx = this.ctx;
      const shots = mod.shots || 2;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.strokeStyle = mod.color;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.9;
      for (let i = 0; i < shots; i++) {
        const a = -Math.PI / 2 + (i - (shots - 1) / 2) * 0.42;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9);
        ctx.lineTo(Math.cos(a) * 15, Math.sin(a) * 15);
        ctx.stroke();
      }
      ctx.restore();
    }

    /** Ящик с модификатором турелей. */
    _drawCrate(game, c) {
      const ctx = this.ctx;
      const t = this.time;
      const pulse = 0.5 + Math.sin(t * 0.006) * 0.5;
      ctx.save();
      ctx.translate(c.x, c.y);
      if (c.spawnFade > 0) {
        const k = 1 - c.spawnFade / 40;
        ctx.globalAlpha = Math.max(0.15, k);
        ctx.scale(0.6 + k * 0.4, 0.6 + k * 0.4);
      }
      if (c.hitFlash > 0) ctx.globalAlpha = 1;
      // Аура.
      ctx.strokeStyle = c.modColor;
      ctx.globalAlpha *= 0.35 + pulse * 0.35;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 22 + pulse * 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = c.spawnFade > 0 ? Math.max(0.2, 1 - c.spawnFade / 40) : 1;

      // Тень.
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.ellipse(0, 9, 14, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      const flash = c.hitFlash > 0;
      // Корпус.
      ctx.fillStyle = flash ? '#ffffff' : '#2b2317';
      ctx.strokeStyle = c.modColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-13, -13, 26, 26, 3) : ctx.rect(-13, -13, 26, 26);
      ctx.fill();
      ctx.stroke();
      // Светящаяся полоса и «молния».
      ctx.fillStyle = c.modColor;
      ctx.globalAlpha *= 0.85;
      ctx.fillRect(-13, -3, 26, 2);
      ctx.globalAlpha /= 0.85;
      ctx.fillStyle = c.modColor;
      ctx.beginPath();
      ctx.moveTo(-3, -11);
      ctx.lineTo(4, -3);
      ctx.lineTo(-1, -3);
      ctx.lineTo(3, 3);
      ctx.lineTo(-4, -2);
      ctx.lineTo(1, -2);
      ctx.closePath();
      ctx.fill();
      // Уголки.
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-13, -8); ctx.lineTo(-13, -13); ctx.lineTo(-8, -13);
      ctx.moveTo(13, 8); ctx.lineTo(13, 13); ctx.lineTo(8, 13);
      ctx.stroke();
      ctx.restore();

      this._healthBar(c.x, c.y - 22, 30, c.hp / c.maxHp, c.modColor);
      const ctx2 = this.ctx;
      ctx2.save();
      ctx2.fillStyle = c.modColor;
      ctx2.font = 'bold 7px "Rajdhani", "Segoe UI", sans-serif';
      ctx2.textAlign = 'center';
      ctx2.globalAlpha = 0.9;
      ctx2.fillText('БОНУС', c.x, c.y + 27);
      ctx2.restore();
    }

    _drawCollector(game, e) {
      const ctx = this.ctx;
      ctx.save();
      this._tank(ctx, e.x, e.y, e.bodyAngle, e.bodyAngle, 0.74, {
        hull: e.hitFlash > 0 ? '#ffffff' : '#17463f',
        hullLight: '#63e5c0',
        tread: '#0d211d',
        accent: '#c8fff0',
        barrel: '#8dffd9'
      }, e.tread);
      ctx.restore();
      // Контейнер с кристаллом.
      const glow = 0.6 + Math.sin(this.time * 0.006 + e.x) * 0.4;
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#5ff0ff';
      ctx.beginPath();
      ctx.moveTo(e.x, e.y - 12);
      ctx.lineTo(e.x + 3.4, e.y - 8);
      ctx.lineTo(e.x, e.y - 4.4);
      ctx.lineTo(e.x - 3.4, e.y - 8);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = glow * 0.5;
      ctx.beginPath();
      ctx.arc(e.x, e.y - 8, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      this._healthBar(e.x, e.y - 18, 22, e.hp / e.maxHp, '#7ef0c8');
    }

    _drawRepairman(game, e) {
      const ctx = this.ctx;
      ctx.save();
      this._tank(ctx, e.x, e.y, e.bodyAngle, e.bodyAngle, 0.74, {
        hull: e.hitFlash > 0 ? '#ffffff' : '#4a3a14',
        hullLight: '#ffd166',
        tread: '#241d0c',
        accent: '#fff0b8',
        barrel: '#ffe28a'
      }, e.tread);
      ctx.restore();
      // Дуговая сварка и «работает / ждёт» по трубке.
      const target = e.targetState;
      if (e.tube > 0.05) {
        ctx.save();
        ctx.globalAlpha = 0.55 + Math.sin(this.time * 0.05) * 0.45;
        ctx.strokeStyle = '#fff3b0';
        ctx.lineWidth = 1.4;
        const cx = e.x + Math.cos(e.bodyAngle) * 16;
        const cy = e.y + Math.sin(e.bodyAngle) * 16;
        ctx.beginPath();
        ctx.arc(cx, cy, 4 + Math.random() * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      // Иконка «плюс» над корпусом.
      ctx.save();
      ctx.strokeStyle = target ? '#8dffb0' : '#ffd166';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(e.x - 3.5, e.y - 13);
      ctx.lineTo(e.x + 3.5, e.y - 13);
      ctx.moveTo(e.x, e.y - 16.5);
      ctx.lineTo(e.x, e.y - 9.5);
      ctx.stroke();
      ctx.restore();
      this._healthBar(e.x, e.y - 20, 22, e.hp / e.maxHp, '#ffd166');
      if (e.life > 0 && e.life < 300) {
        ctx.save();
        ctx.globalAlpha = e.life / 300;
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(e.x - 11, e.y + 14, 22 * (e.life / 300), 2);
        ctx.restore();
      }
    }

    _drawDrone(game, e) {
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = e.hitFlash > 0 ? 1 : 0.98;
      this._tank(ctx, e.x, e.y, e.bodyAngle, e.angle, 0.7, {
        hull: e.hitFlash > 0 ? '#ffffff' : '#1f5a50',
        hullLight: '#53c9a7',
        tread: '#10221f',
        accent: '#8dffd9',
        barrel: '#b8ffe9'
      }, e.tread);
      ctx.restore();
      this._healthBar(e.x, e.y - 17, 22, e.hp / e.maxHp, '#7ef0c8');
    }

    _drawPlayer(game, p) {
      const ctx = this.ctx;
      if (!p.alive) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = '#2e2114';
        ctx.beginPath();
        ctx.ellipse(0, 0, 13, 9, 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#b4702c';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-9, -7);
        ctx.lineTo(8, 6);
        ctx.moveTo(7, -7);
        ctx.lineTo(-8, 7);
        ctx.stroke();
        ctx.restore();
        return;
      }
      const flicker = p.invuln > 0 && Math.floor(this.time / 70) % 2 === 0;
      ctx.save();
      ctx.globalAlpha = flicker ? 0.55 : 1;

      // Направление огня — тонкий луч.
      ctx.strokeStyle = 'rgba(255,210,130,0.12)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 7]);
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(p.turretAngle) * 22, p.y + Math.sin(p.turretAngle) * 22);
      ctx.lineTo(p.x + Math.cos(p.turretAngle) * 74, p.y + Math.sin(p.turretAngle) * 74);
      ctx.stroke();
      ctx.setLineDash([]);

      this._tank(ctx, p.x, p.y, p.bodyAngle, p.turretAngle, 1, {
        hull: p.hitFlash > 0 ? '#ffffff' : '#8a4b17',
        hullLight: '#d99a42',
        tread: '#241a11',
        accent: '#ffc766',
        barrel: '#ffe0a0'
      }, p.tread);

      // Маркер игрока.
      ctx.strokeStyle = 'rgba(255,210,120,0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 19, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      this._healthBar(p.x, p.y - 24, 32, p.hp / p.maxHp, '#ffc45e');
    }

    /** Пехотинец-гранатомётчик: маленькая фигура с гранатой в руке. */
    _drawGrenadier(game, e) {
      const ctx = this.ctx;
      const fade = e.spawnFade > 0 ? 1 - e.spawnFade / 30 : 1;
      const flash = e.hitFlash > 0;
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, fade);
      ctx.translate(e.x, e.y);

      // Тень.
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 7, 8, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();

      const sway = Math.sin((e.tread || 0) * 0.18) * 1.2;
      ctx.strokeStyle = flash ? '#ffffff' : '#6b4a2c';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-3, 3);
      ctx.lineTo(-4 + sway, 9);
      ctx.moveTo(3, 3);
      ctx.lineTo(4 - sway, 9);
      ctx.stroke();

      // Корпус и разгрузка.
      ctx.fillStyle = flash ? '#ffffff' : e.color;
      ctx.strokeStyle = 'rgba(30,16,8,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(-5, -4, 10, 9, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = flash ? '#ffffff' : '#6d4a2a';
      ctx.fillRect(-5, -1, 10, 2.2);

      // Голова и каска.
      ctx.fillStyle = flash ? '#ffffff' : '#e8c49c';
      ctx.beginPath();
      ctx.arc(0, -8, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = flash ? '#ffffff' : e.accent;
      ctx.beginPath();
      ctx.arc(0, -9.2, 4, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-4, -9.4, 8, 1.2);

      // Граната в поднятой руке.
      ctx.fillStyle = '#2f3a26';
      ctx.strokeStyle = '#ffcf6a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(6.5, -4 + sway * 0.4, 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      if (e.spawnFade <= 0) {
        this._healthBar(e.x, e.y - 18, 22, e.hp / e.maxHp, e.color);
      }
    }

    _drawEnemy(game, e) {
      if (e.enemyType === 'grenadier') {
        this._drawGrenadier(game, e);
        return;
      }
      const ctx = this.ctx;
      const fade = e.spawnFade > 0 ? 1 - e.spawnFade / 30 : 1;
      const scale = e.boss ? 1.75 : e.enemyType === 'heavy' ? 1.3 : e.enemyType === 'scout' ? 0.78 : e.enemyType === 'mini' ? 0.6 : 0.95;
      const slowed = e.slowUntil && e.slowUntil > game.tick;
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, fade);

      if (e.boss) {
        ctx.strokeStyle = 'rgba(255,47,85,' + (0.2 + Math.sin(this.time * 0.004) * 0.1) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 42, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 3; i++) {
          const a = this.time * 0.0008 + i * 2.094;
          ctx.beginPath();
          ctx.arc(e.x, e.y, 46, a, a + 0.9);
          ctx.stroke();
        }
      }

      // Броня босса: толстая стальная дуга.
      if (e.armor > 0) {
        ctx.strokeStyle = 'rgba(190,220,255,0.5)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r + 8, -2.4, -0.7);
        ctx.stroke();
      }

      // Замедление: голубая плёнка и пузырьки.
      if (slowed) {
        ctx.strokeStyle = 'rgba(143,216,255,0.55)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r + 5 + Math.sin(this.time * 0.006) * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(143,216,255,0.75)';
        for (let i = 0; i < 3; i++) {
          const a = this.time * 0.002 + i * 2.094;
          ctx.beginPath();
          ctx.arc(e.x + Math.cos(a) * (e.r + 4), e.y + Math.sin(a) * (e.r + 4), 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (e.spawnFade > 0) {
        ctx.strokeStyle = e.color;
        ctx.globalAlpha = (1 - fade) * 0.7;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 10 + fade * 26, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = Math.max(0.15, fade);
      }

      this._tank(ctx, e.x, e.y, e.bodyAngle, e.turretAngle, scale, {
        hull: e.hitFlash > 0 ? '#ffffff' : e.color,
        hullLight: e.accent,
        tread: '#1b1219',
        accent: e.accent,
        barrel: e.accent
      }, e.tread);

      if (e.boss) {
        ctx.fillStyle = 'rgba(255,120,145,0.9)';
        for (let i = 0; i < 4; i++) {
          const a = this.time * 0.001 + i * Math.PI / 2;
          ctx.beginPath();
          ctx.arc(e.x + Math.cos(a) * 25, e.y + Math.sin(a) * 25, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      if (e.spawnFade <= 0) {
        const w = e.boss ? 68 : 28;
        this._healthBar(e.x, e.y - (e.boss ? 42 : e.enemyType === 'heavy' ? 27 : 22), w, e.hp / e.maxHp,
          e.boss ? '#ff3157' : e.color);
      }
    }

    _tank(ctx, x, y, bodyAngle, turretAngle, scale, colors, tread) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.ellipse(0, 8, 13, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(bodyAngle);

      // Гусеницы.
      ctx.fillStyle = colors.tread;
      ctx.beginPath();
      ctx.roundRect(-11, -10, 23, 6, 2.5);
      ctx.roundRect(-11, 4, 23, 6, 2.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 0.7;
      const off = ((tread || 0) * 1.3) % 4;
      for (let i = 0; i < 5; i++) {
        const px = -9 + i * 4 + off;
        ctx.beginPath();
        ctx.moveTo(px, -9.4);
        ctx.lineTo(px, -4.6);
        ctx.moveTo(px, 4.6);
        ctx.lineTo(px, 9.4);
        ctx.stroke();
      }

      // Корпус.
      ctx.fillStyle = colors.hull;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(6, -8);
      ctx.lineTo(-8, -8);
      ctx.lineTo(-12, -4);
      ctx.lineTo(-12, 4);
      ctx.lineTo(-8, 8);
      ctx.lineTo(6, 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = colors.hullLight;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = colors.hullLight;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(5, -4.5);
      ctx.lineTo(5, 4.5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(-6, -6, 8, 1.4);
      ctx.fillStyle = colors.accent;
      ctx.fillRect(-8, -2, 2, 4);
      ctx.restore();

      // Башня.
      ctx.save();
      ctx.rotate(turretAngle);
      ctx.fillStyle = colors.tread;
      ctx.fillRect(2, -2.2, 17, 4.4);
      ctx.fillStyle = colors.barrel;
      ctx.fillRect(15, -1.4, 5, 2.8);
      ctx.fillStyle = colors.hull;
      ctx.beginPath();
      ctx.arc(0, 0, 6.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = colors.hullLight;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = colors.accent;
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    }

    _healthBar(x, y, w, ratio, color) {
      if (ratio >= 0.999) return;
      const ctx = this.ctx;
      ratio = U.clamp(ratio, 0, 1);
      ctx.save();
      ctx.fillStyle = 'rgba(3,8,14,0.8)';
      ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 5);
      ctx.fillStyle = color;
      ctx.fillRect(x - w / 2, y, w * ratio, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(x - w / 2, y, w * ratio, 1);
      ctx.restore();
    }

    _drawBullets(game) {
      const ctx = this.ctx;
      for (const b of game.bullets) {
        const tx = b.x - b.vx * 1.9;
        const ty = b.y - b.vy * 1.9;
        ctx.save();
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = b.team === 'enemy' ? 2 : 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.globalAlpha = 1;
        if (b.grenade) {
          ctx.fillStyle = '#3b2a1a';
          ctx.strokeStyle = '#ffb15c';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffd166';
          ctx.beginPath();
          ctx.arc(b.x - 1.2, b.y - 1.2, 1.3, 0, Math.PI * 2);
          ctx.fill();
        } else if (b.team === 'enemy') {
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.8)';
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.radius * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.radius * 0.75, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    _drawParticles(game) {
      const ctx = this.ctx;
      for (const p of game.particles) {
        const alpha = U.clamp(p.life / p.maxLife, 0, 1);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalAlpha = 1;
    }

    _drawRings(game) {
      const ctx = this.ctx;
      for (const r of game.rings) {
        const alpha = U.clamp(r.life / r.maxLife, 0, 1);
        ctx.globalAlpha = alpha * 0.7;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = r.width * alpha;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    _drawTexts(game) {
      const ctx = this.ctx;
      ctx.save();
      ctx.textAlign = 'center';
      for (const t of game.texts) {
        const alpha = U.clamp(t.life / t.maxLife, 0, 1);
        ctx.globalAlpha = t.small ? alpha * 0.85 : alpha;
        ctx.font = (t.small ? '600 ' : '700 ') + t.size + 'px Bahnschrift, Segoe UI, sans-serif';
        ctx.lineWidth = t.small ? 2 : 3;
        ctx.strokeStyle = 'rgba(4,10,16,0.8)';
        ctx.strokeText(t.text, t.x, t.y);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y);
      }
      ctx.restore();
    }

    _drawPreview(game) {
      const preview = game.getPreview();
      if (!preview) return;
      const ctx = this.ctx;
      const def = CFG.BUILD[preview.selected];
      const ok = preview.valid;
      const color = preview.salvage ? '#ffb45e' : ok ? '#66f7c2' : '#ff4d6d';
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = color;
      ctx.fillRect(preview.tx * TILE, preview.ty * TILE, TILE, TILE);
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(preview.tx * TILE + 1.5, preview.ty * TILE + 1.5, TILE - 3, TILE - 3);

      if (!preview.salvage) {
        ctx.globalAlpha = 0.5;
        if (preview.selected === 'turret') {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(preview.x, preview.y, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(preview.x, preview.y - 2, 17, 4);
        } else if (preview.selected === 'wall') {
          ctx.fillStyle = color;
          ctx.fillRect(preview.x - 9, preview.y - 9, 18, 18);
          ctx.strokeStyle = '#08121c';
          ctx.strokeRect(preview.x - 9, preview.y - 9, 18, 18);
        } else {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(preview.x + 10, preview.y);
          ctx.lineTo(preview.x - 8, preview.y - 8);
          ctx.lineTo(preview.x - 8, preview.y + 8);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      if (preview.reason) {
        ctx.font = '600 11px Bahnschrift, Segoe UI, sans-serif';
        ctx.textAlign = 'left';
        const text = preview.reason;
        const tw = ctx.measureText(text).width;
        let tx = preview.x + 16;
        let ty = preview.y - 14;
        if (tx + tw + 10 > W) tx = preview.x - tw - 20;
        ctx.fillStyle = 'rgba(4,10,17,0.85)';
        ctx.fillRect(tx - 5, ty - 12, tw + 10, 17);
        ctx.fillStyle = color;
        ctx.fillText(text, tx, ty);
      }
      ctx.restore();
    }

    _drawCrosshair(game) {
      if (game.phase === 'menu') return;
      if (game.touchMode) {
        this._drawAutoAim(game);
        return;
      }
      if (!game.mouse.inside) return;
      const ctx = this.ctx;
      const x = game.mouse.x;
      const y = game.mouse.y;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,210,130,0.7)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.moveTo(x - 11, y);
      ctx.lineTo(x - 7, y);
      ctx.moveTo(x + 7, y);
      ctx.lineTo(x + 11, y);
      ctx.moveTo(x, y - 11);
      ctx.lineTo(x, y - 7);
      ctx.moveTo(x, y + 7);
      ctx.lineTo(x, y + 11);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,220,160,0.85)';
      ctx.fillRect(x - 1, y - 1, 2, 2);
      ctx.restore();
    }

    /** В сенсорном режиме вместо курсора — маркер автоприцела. */
    _drawAutoAim(game) {
      const p = game.player;
      if (!p.alive) return;
      const t = game.autoTarget;
      const ctx = this.ctx;
      const time = this.time;
      ctx.save();
      if (t) {
        const size = U.clamp(t.r + 7, 13, 34);
        ctx.strokeStyle = t.boss ? 'rgba(255,110,140,0.9)' : 'rgba(255,190,110,0.9)';
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI / 2 + Math.PI / 4;
          const cx = t.x + Math.cos(a) * size;
          const cy = t.y + Math.sin(a) * size;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx - Math.cos(a) * 5, cy - Math.sin(a) * 5);
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx - Math.sin(a + Math.PI / 2) * 4, cy + Math.cos(a + Math.PI / 2) * 4);
          ctx.stroke();
        }
        ctx.globalAlpha = 0.35 + Math.sin(time * 0.006) * 0.12;
        ctx.beginPath();
        ctx.arc(t.x, t.y, size + 3, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // Нет целей — тихий индикатор готовности орудия.
        const alpha = 0.12 + Math.sin(time * 0.003) * 0.05;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffd08a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 34, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawBanner(game) {
      const b = game.banner;
      if (!b) return;
      const ctx = this.ctx;
      const total = b.timer;
      const max = b.maxTimer || 190;
      const alpha = U.clamp(Math.min((max - total) / 14, total / 24, 1), 0, 1);
      const color = b.danger ? '#ff4563' : b.good ? '#5ff0c0' : '#ffc76b';
      ctx.save();
      ctx.globalAlpha = alpha;
      const y = 92;
      const grad = ctx.createLinearGradient(0, y - 40, 0, y + 28);
      grad.addColorStop(0, 'rgba(3,10,18,0)');
      grad.addColorStop(0.5, 'rgba(3,10,18,0.62)');
      grad.addColorStop(1, 'rgba(3,10,18,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y - 40, W, 68);
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha * 0.5;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 180, y + 15);
      ctx.lineTo(W / 2 - 34, y + 15);
      ctx.moveTo(W / 2 + 34, y + 15);
      ctx.lineTo(W / 2 + 180, y + 15);
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.font = '800 30px Bahnschrift, Segoe UI, sans-serif';
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.fillText(b.title, W / 2, y);
      ctx.shadowBlur = 0;
      ctx.font = '500 12px Bahnschrift, Segoe UI, sans-serif';
      ctx.fillStyle = 'rgba(218,245,255,0.8)';
      ctx.fillText(b.sub, W / 2, y + 21);
      ctx.restore();
    }

    _drawBossBar(game) {
      const boss = game.entities.find(e => e.alive && e.boss);
      if (!boss) return;
      const ctx = this.ctx;
      const w = 390;
      const x = W / 2 - w / 2;
      const y = 26;
      ctx.save();
      ctx.fillStyle = 'rgba(5,10,18,0.75)';
      ctx.fillRect(x - 2, y - 2, w + 4, 26);
      ctx.strokeStyle = 'rgba(255,70,100,0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 2, y - 2, w + 4, 26);
      ctx.font = '700 10px Bahnschrift, Segoe UI, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ff8a9c';
      ctx.fillText(boss.name || 'МАТКА РОЯ', x + 4, y + 9);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x + 4, y + 14, w - 8, 5);
      const ratio = U.clamp(boss.hp / boss.maxHp, 0, 1);
      const grad = ctx.createLinearGradient(x, 0, x + w, 0);
      grad.addColorStop(0, '#ff3157');
      grad.addColorStop(1, '#ff8b9f');
      ctx.fillStyle = grad;
      ctx.fillRect(x + 4, y + 14, (w - 8) * ratio, 5);
      ctx.restore();
    }

    _drawRespawn(game) {
      const p = game.player;
      if (p.alive || game.phase === 'lost') return;
      const seconds = Math.max(0, p.respawnTimer / 60);
      const ctx = this.ctx;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '700 12px Bahnschrift, Segoe UI, sans-serif';
      ctx.fillStyle = 'rgba(255,200,140,0.9)';
      ctx.fillText('ВОЗРОЖДЕНИЕ ' + seconds.toFixed(1) + ' с', game.base.x, game.base.y + 80);
      ctx.restore();
    }
  }

  // roundRect polyfill для старых браузеров.
  if (!CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
      const radius = Math.min(r, w / 2, h / 2);
      this.moveTo(x + radius, y);
      this.arcTo(x + w, y, x + w, y + h, radius);
      this.arcTo(x + w, y + h, x, y + h, radius);
      this.arcTo(x, y + h, x, y, radius);
      this.arcTo(x, y, x + w, y, radius);
      this.closePath();
      return this;
    };
  }

  TH.Renderer = Renderer;
})(window.TH);
