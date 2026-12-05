/* Игровая логика: танк, экономика, постройки, ИИ, волны, бой */
(function (TH) {
  'use strict';

  const CFG = TH.CFG;
  const T = TH.TILE;
  const U = TH.U;
  const TILE = CFG.TILE;
  const W = CFG.W;
  const H = CFG.H;

  class Game {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.tick = 0;
      this.phase = 'menu';       // menu | prep | wave | cleared | won | lost
      this.paused = false;
      this.mouse = { x: W / 2, y: H / 2 + 80, inside: false, down: false };
      this.keys = {};
      this.selectedBuild = 'turret';
      this.seed = (Math.random() * 0x7fffffff) | 0;

      // Ввод: мышь/клавиатура (ПК) или экранный джойстик (телефон).
      this.touchMode = typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : false;
      this.touchMove = { x: 0, y: 0 };
      this.autoFire = false;
      this.autoAim = false;
      this.fireHeld = false;
      this.autoTarget = null;

      this.reset(this.seed);
      this._bindInput();
    }

    reset(seed) {
      this.seed = (seed === undefined ? (Math.random() * 0x7fffffff) | 0 : seed) | 0;
      this.map = new TH.GameMap(this.seed);
      this.entities = [];
      this.bullets = [];
      this.particles = [];
      this.rings = [];
      this.texts = [];
      this.tick = 0;
      this.phase = 'menu';
      this.paused = false;
      this.mouse.down = false;
      this.fireHeld = false;
      this.touchMove = { x: 0, y: 0 };
      this.autoTarget = null;
      this.keys = {};
      this.resources = CFG.ECONOMY.startResources;
      this.waveIndex = 0;
      this.waveTimer = CFG.PREP_TIME * 60;
      this.spawnQueue = [];
      this.clearTimer = 0;
      this.spawnPulse = new Array(this.map.spawns.length).fill(0);
      this.spawnOrder = [];
      this.spawnCursor = 0;
      this.banner = null;
      this.shake = 0;
      this.baseFlash = 0;
      this.lastDamageTick = -999;
      this.elapsedTicks = 0;
      this.gameOverShown = false;
      this.upgrades = { damage: 0, armor: 0, speed: 0 };
      this.stats = {
        kills: 0,
        collected: 0,
        built: 0,
        salvaged: 0,
        deaths: 0,
        wavesCleared: 0,
        score: 0
      };

      const bx = W / 2;
      const by = H / 2;
      this.base = {
        type: 'base', team: 'player', x: bx, y: by, r: CFG.BASE.radius,
        hp: CFG.BASE.hp, maxHp: CFG.BASE.maxHp, alive: true,
        hitFlash: 0, angle: -Math.PI / 2, turretAngle: -Math.PI / 2,
        fireCd: 0, muzzleFlash: 0, spin: 0
      };
      this.player = {
        type: 'player', team: 'player',
        x: bx, y: by + 82, r: CFG.PLAYER.radius,
        hp: CFG.PLAYER.hp, maxHp: CFG.PLAYER.hp, alive: true,
        bodyAngle: -Math.PI / 2, turretAngle: -Math.PI / 2,
        fireCd: 0, collectCd: 0, respawnTimer: 0, invuln: 0,
        tread: 0, hitFlash: 0, moving: false
      };
      this.entities.push(this.base, this.player);

      // Старая турель у матки — стартовая точка обороны.
      this.makeTurret((bx - 72) / TILE, (by + 58) / TILE, true);
      this.selectedBuild = 'turret';
      this.toast('Соберите кристаллы и укрепите оборону', 'info');
    }

    start() {
      if (this.phase === 'won' || this.phase === 'lost') {
        this.reset((Math.random() * 0x7fffffff) | 0);
      }
      this.phase = 'prep';
      this.paused = false;
      this.waveIndex = 0;
      this.waveTimer = CFG.PREP_TIME * 60;
      this.banner = { title: 'ПОДГОТОВКА', sub: 'Волна 1 через ' + CFG.PREP_TIME + ' сек', timer: 170, maxTimer: 170 };
      this.gameOverShown = false;
      this.toast('Волна 1 приближается. Стройте и собирайте ресурс.', 'info');
      TH.Audio.init();
      TH.Audio.play('wave');
      if (TH.UI) {
        TH.UI.hideOverlays();
        TH.UI.update(this, true);
      }
    }

    restart() {
      this.reset((Math.random() * 0x7fffffff) | 0);
      this.start();
    }

    isActive() {
      return !this.paused && (this.phase === 'prep' || this.phase === 'wave' || this.phase === 'cleared');
    }

    /* ------------------------------------------------------------------ */
    /*  Ввод                                                               */
    /* ------------------------------------------------------------------ */

    _bindInput() {
      const canvas = this.canvas;
      const toWorld = (e) => {
        const rect = canvas.getBoundingClientRect();
        const sx = canvas.width / rect.width;
        const sy = canvas.height / rect.height;
        return {
          x: (e.clientX - rect.left) * sx,
          y: (e.clientY - rect.top) * sy
        };
      };

      canvas.addEventListener('mousemove', (e) => {
        const p = toWorld(e);
        this.mouse.x = p.x;
        this.mouse.y = p.y;
        this.mouse.inside = true;
      });
      canvas.addEventListener('mouseenter', () => { this.mouse.inside = true; });
      canvas.addEventListener('mouseleave', () => {
        this.mouse.inside = false;
        this.mouse.down = false;
      });
      canvas.addEventListener('mousedown', (e) => {
        if (!this.isActive()) return;
        // На устройстве с сенсором настоящая мышь возвращает привычное управление.
        if (this.touchMode && e.pointerType === 'mouse') this.setInputMode('mouse');
        if (e.button === 0) {
          this.mouse.down = true;
          this.setFireHeld(true, true);
        } else if (e.button === 2) {
          const p = toWorld(e);
          this.tryPlaceOrSalvage(p.x, p.y);
        }
      });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) {
          this.mouse.down = false;
          this.setFireHeld(false, false);
        }
      });

      window.addEventListener('keydown', (e) => {
        const code = e.code;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
          e.preventDefault();
        }
        this.keys[code] = true;
        if (e.repeat) return;
        if (code === 'Digit1' || code === 'Numpad1') this.selectBuild('turret');
        if (code === 'Digit2' || code === 'Numpad2') this.selectBuild('wall');
        if (code === 'Digit3' || code === 'Numpad3') this.selectBuild('drone');
        if (code === 'Digit4' || code === 'Numpad4') this.buyUpgrade('damage');
        if (code === 'Digit5' || code === 'Numpad5') this.buyUpgrade('armor');
        if (code === 'Digit6' || code === 'Numpad6') this.buyUpgrade('speed');
        if (code === 'KeyP' || code === 'Escape') {
          if (this.phase !== 'menu' && this.phase !== 'won' && this.phase !== 'lost') {
            this.togglePause();
          }
        }
        if (code === 'KeyM') this.toggleSound();
        if (code === 'KeyT') this.setInputMode(this.touchMode ? 'mouse' : 'touch');
        if (code === 'KeyF') this.setAutoAim(!this.autoAim);
      });
      window.addEventListener('keyup', (e) => {
        this.keys[e.code] = false;
      });
      window.addEventListener('blur', () => {
        this.keys = {};
        this.mouse.down = false;
        this.fireHeld = false;
        this.touchMove = { x: 0, y: 0 };
        if (TH.Mobile) TH.Mobile.reset();
        if (this.isActive()) this.setPaused(true);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.isActive()) this.setPaused(true);
      });
    }

    togglePause() {
      this.setPaused(!this.paused);
    }

    setPaused(value) {
      if (this.phase === 'menu' || this.phase === 'won' || this.phase === 'lost') return;
      this.paused = value;
      if (TH.UI) {
        if (value) TH.UI.showPause();
        else TH.UI.hideOverlays();
      }
      TH.Audio.play('click');
    }

    selectBuild(name) {
      if (!CFG.BUILD[name]) return;
      this.selectedBuild = name;
      TH.Audio.play('click');
      if (TH.UI) TH.UI.setSelectedBuild(name);
    }

    _tryPlayerShot() {
      if (!this.player.alive || !this.isActive()) return;
      if (this.player.fireCd <= 0) this.playerShoot();
    }

    /**
     * Переключить способ управления.
     * 'touch' — экранный джойстик и автоприцел, 'mouse' — мышь и клавиатура.
     */
    setInputMode(mode) {
      const touch = mode === 'touch';
      if (this.touchMode === touch) return;
      this.touchMode = touch;
      this.touchMove = { x: 0, y: 0 };
      this.autoTarget = null;
      this.setAutoAim(touch);
      if (TH.Mobile && TH.Mobile.syncMode) TH.Mobile.syncMode(touch);
      if (TH.UI && TH.UI.setInputMode) TH.UI.setInputMode(touch);
      TH.Audio.play('click');
      this.toast(touch
        ? 'Сенсорное управление: джойстик, автоприцел и кнопки'
        : 'Управление мышью: WASD, ЛКМ — огонь, ПКМ — постройка', 'info');
    }

    /** Огонь на удержание: мышь/тапаемая кнопка/пробел. */
    setFireHeld(value, shotNow) {
      this.fireHeld = !!value;
      if (this.fireHeld && shotNow) this._tryPlayerShot();
    }

    /**
     * Сверхрежим автоприцела и автоогня.
     * Включён всегда на телефоне; на ПК — по кнопке «F».
     */
    setAutoAim(value) {
      this.autoAim = !!value;
      if (TH.UI && TH.UI.setAutoAim) TH.UI.setAutoAim(this.autoAim);
    }

    /** Значения джойстика из сенсорного слоя (−1…1). */
    setStick(x, y) {
      if (!this.touchMode) return;
      const dead = CFG.TOUCH.deadZone;
      let sx = x;
      let sy = y;
      const len = Math.hypot(sx, sy);
      if (len < dead) {
        sx = 0;
        sy = 0;
      } else {
        // Сжимаем «мёртвую зону», чтобы аналог оставался плавным.
        const k = (len - dead) / (1 - dead) / len;
        sx *= k;
        sy *= k;
      }
      this.touchMove.x = sx;
      this.touchMove.y = sy;
    }

    getMoveVector() {
      let mx = 0;
      let my = 0;
      if (this.keys.KeyW || this.keys.ArrowUp) my -= 1;
      if (this.keys.KeyS || this.keys.ArrowDown) my += 1;
      if (this.keys.KeyA || this.keys.ArrowLeft) mx -= 1;
      if (this.keys.KeyD || this.keys.ArrowRight) mx += 1;
      if (this.touchMode) {
        mx += this.touchMove.x;
        my += this.touchMove.y;
      }
      return { x: mx, y: my };
    }

    _pickTouchTarget() {
      const p = this.player;
      const range = CFG.TOUCH.aimRange;
      const priority = new Set([this.base]);
      for (const e of this.entities) {
        if (e.alive && (e.type === 'wall' || e.type === 'turret' || e.type === 'drone')) priority.add(e);
      }
      let best = null;
      let bestScore = Infinity;
      let fallback = null;
      let fallbackScore = Infinity;
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'enemy' || e.spawnFade > 0) continue;
        const d = U.dist(p.x, p.y, e.x, e.y);
        if (d > range) continue;
        // Лёгкость цели и близость: сначала то, что почти достреливается.
        const score = d * 0.6 + e.hp * 0.55 + (e.boss ? 60 : 0);
        if (!this._clearShot(p.x, p.y, e.x, e.y, priority)) {
          // Дальний враг за стеной: цель запасная, но лучше, чем ничего.
          if (score < fallbackScore) {
            fallbackScore = score;
            fallback = e;
          }
          continue;
        }
        if (score < bestScore) {
          bestScore = score;
          best = e;
        }
      }
      return best || fallback;
    }

    /** Не пытаемся стрелять сквозь свою же стену или турель. */
    _clearShot(x1, y1, x2, y2, priority) {
      if (!this.map.losClear(x1, y1, x2, y2, false)) return false;
      for (const e of this.entities) {
        if (!e.alive || !priority.has(e)) continue;
        // Сам танк — начало луча, он цель не перекрывает.
        if (e === this.player) continue;
        const rr = e.r + 3;
        if (U.segmentCircle(x1, y1, x2, y2, e.x, e.y, rr)) return false;
      }
      return true;
    }

    /** Следующая свободная клетка для постройки перед танком (сенсорный режим). */
    findTouchBuildSpot(key) {
      const p = this.player;
      const baseAngle = p.bodyAngle;
      const pcx = Math.floor(p.x / TILE);
      const pcy = Math.floor(p.y / TILE);
      for (const dist of CFG.TOUCH.buildDistances) {
        for (const a of CFG.TOUCH.buildAngles) {
          const ang = baseAngle + a;
          const tx = Math.round(p.x / TILE + Math.cos(ang) * dist);
          const ty = Math.round(p.y / TILE + Math.sin(ang) * dist);
          if (tx === pcx && ty === pcy) continue;
          if (this.canPlaceAt(tx, ty, key).ok) return { tx, ty };
        }
      }
      return null;
    }

    /** Кнопка постройки: в сенсорном режиме — сразу ставит перед танком. */
    buildAction(key) {
      if (!this.isActive()) return;
      const def = CFG.BUILD[key];
      if (!def) return;
      if (!this.touchMode) {
        this.selectBuild(key);
        return;
      }
      if (!this.player.alive) {
        this.toast('Танк восстановится через ' + Math.ceil(this.player.respawnTimer / 60) + ' с', 'bad');
        TH.Audio.play('error');
        return;
      }
      if (key === 'drone' && this.countDrones() >= CFG.DRONE_LIMIT) {
        this.toast('Лимит мини-танков: ' + CFG.DRONE_LIMIT, 'bad');
        TH.Audio.play('error');
        return;
      }
      if (this.resources < def.cost) {
        this.toast('Нужно ' + def.cost + ' ресурса', 'bad');
        TH.Audio.play('error');
        return;
      }
      const spot = this.findTouchBuildSpot(key);
      if (!spot) {
        this.toast('Рядом нет свободного места — сдвиньтесь', 'bad');
        TH.Audio.play('error');
        return;
      }
      this.placeBuilding(key, spot.tx, spot.ty);
    }

    /** Кнопка сноса: ближайшая своя турель/стена рядом с танком. */
    salvageAction() {
      if (!this.isActive() || !this.player.alive) return;
      const p = this.player;
      const radius = CFG.TOUCH.salvageRadius * TILE;
      let best = null;
      let bestD = radius * radius;
      for (const e of this.entities) {
        if (!e.alive || e.team !== 'player') continue;
        if (e.type !== 'turret' && e.type !== 'wall') continue;
        const d2 = U.dist2(p.x, p.y, e.x, e.y);
        if (d2 <= bestD) {
          bestD = d2;
          best = e;
        }
      }
      if (!best) {
        this.toast('Рядом нет турелей или барьеров для сноса', 'info');
        TH.Audio.play('error');
        return;
      }
      this.salvage(best);
    }

    /** Пауза/звук для экранных кнопок. */
    toggleSound() {
      TH.Audio.init();
      const muted = TH.Audio.toggle();
      if (TH.UI) TH.UI.setMuted(muted);
      return muted;
    }

    /* ------------------------------------------------------------------ */
    /*  Главный шаг                                                        */
    /* ------------------------------------------------------------------ */

    update() {
      if (this.phase === 'menu') return;
      if (this.paused) return;
      if (this.phase === 'won' || this.phase === 'lost') {
        this.updateEffects();
        return;
      }

      this.tick++;
      this.elapsedTicks++;
      this.shake *= 0.88;
      this.baseFlash = Math.max(0, this.baseFlash - 1);
      for (let i = 0; i < this.spawnPulse.length; i++) {
        if (this.spawnPulse[i] > 0) this.spawnPulse[i]--;
      }
      if (this.banner) {
        this.banner.timer--;
        if (this.banner.timer <= 0) this.banner = null;
      }

      this.updateTimers();
      this.updatePlayer();
      this.updateBaseDefense();
      this.updateTurrets();
      this.updateDrones();
      this.updateEnemies();
      this.updateBullets();
      this.updateEffects();
      this.cleanup();

      // Точка невозврата.
      if (this.base.hp <= 0 && this.base.alive) {
        this.base.alive = false;
        this.finish(false);
      }
    }

    updateTimers() {
      if (this.phase === 'prep') {
        this.waveTimer--;
        if (this.waveTimer <= 0) this.startWave();
      } else if (this.phase === 'wave') {
        while (this.spawnQueue.length && this.spawnQueue[0].at <= this.tick) {
          const item = this.spawnQueue.shift();
          this.spawnEnemy(item.type);
        }
        const enemiesLeft = this.entities.filter(e => e.type === 'enemy' && e.alive).length;
        if (this.spawnQueue.length === 0 && enemiesLeft === 0 && this.tick > 30) {
          this.phase = 'cleared';
          this.clearTimer = 150;
          this.stats.score += 100;
          this.resources += CFG.ECONOMY.waveBonus;
          this.stats.wavesCleared = this.waveIndex + 1;
          this.banner = {
            title: 'ВОЛНА ОТБИТА',
            sub: '+' + CFG.ECONOMY.waveBonus + ' ресурса · передышка',
            timer: 150,
            maxTimer: 150
          };
          TH.Audio.play('upgrade');
          this.addText(this.base.x, this.base.y - 60, '+' + CFG.ECONOMY.waveBonus, '#72f5b1', 16);
        }
      } else if (this.phase === 'cleared') {
        this.clearTimer--;
        if (this.clearTimer <= 0) {
          if (this.waveIndex >= CFG.WAVES.length - 1) {
            this.finish(true);
          } else {
            this.waveIndex++;
            this.phase = 'prep';
            this.waveTimer = CFG.BETWEEN_WAVES * 60;
            this.banner = {
              title: 'ВОЛНА ' + (this.waveIndex + 1),
              sub: 'через ' + CFG.BETWEEN_WAVES + ' сек',
              timer: 150,
              maxTimer: 150
            };
          }
        }
      }
    }

    /* ------------------------------------------------------------------ */
    /*  Игрок                                                              */
    /* ------------------------------------------------------------------ */

    updatePlayer() {
      const p = this.player;
      if (!p.alive) {
        p.respawnTimer--;
        if (p.respawnTimer <= 0 && this.base.alive) this.respawnPlayer();
        return;
      }
      if (p.fireCd > 0) p.fireCd--;
      if (p.collectCd > 0) p.collectCd--;
      if (p.invuln > 0) p.invuln--;
      if (p.hitFlash > 0) p.hitFlash--;

      const move = this.getMoveVector();
      const rawLen = Math.hypot(move.x, move.y);
      const moving = rawLen > 0.001;
      p.moving = moving;
      if (moving) {
        // Аналоговый джойстик масштабирует скорость, клавиатура даёт полную.
        const intensity = Math.min(1, rawLen);
        const n = U.norm(move.x, move.y);
        const speed = (CFG.PLAYER.speed + this.upgrades.speed * 0.18) * intensity;
        this.moveEntity(p, n.x * speed, n.y * speed);
        p.bodyAngle = U.rotateTowards(p.bodyAngle, Math.atan2(n.y, n.x), 0.32);
        p.tread += speed;
      }

      this.autoTarget = null;
      if (this.touchMode) {
        // На телефоне башня сама ищет цель в радиусе автоприцела.
        this.autoTarget = this._pickTouchTarget();
        if (this.autoTarget) {
          const targetAngle = U.angleTo(p.x, p.y, this.autoTarget.x, this.autoTarget.y);
          p.turretAngle = U.rotateTowards(p.turretAngle, targetAngle, CFG.TOUCH.aimTurn);
        } else if (moving) {
          p.turretAngle = U.rotateTowards(p.turretAngle, p.bodyAngle, 0.22);
        }
      } else if (this.mouse.inside) {
        const targetAngle = U.angleTo(p.x, p.y, this.mouse.x, this.mouse.y);
        p.turretAngle = U.rotateTowards(p.turretAngle, targetAngle, 0.46);
      } else if (moving) {
        p.turretAngle = U.rotateTowards(p.turretAngle, p.bodyAngle, 0.18);
      }

      const aligned = this.autoTarget && Math.abs(U.angleDiff(p.turretAngle,
        U.angleTo(p.x, p.y, this.autoTarget.x, this.autoTarget.y))) < 0.24;
      const wantsFire = this.mouse.down || this.keys.Space || this.fireHeld ||
        (this.autoAim && aligned);
      if (wantsFire && p.fireCd <= 0) this.playerShoot();

      if (p.collectCd <= 0) {
        const t = this.map.tileAtPixel(p.x, p.y);
        if (t && t.tile.type === T.CRYSTAL) {
          const got = this.map.takeCrystal(t.x, t.y);
          if (got) {
            this.resources += got;
            this.stats.collected += got;
            this.stats.score += 1;
            p.collectCd = CFG.ECONOMY.crystalTick;
            const cx = t.x * TILE + TILE / 2;
            const cy = t.y * TILE + TILE / 2;
            this.addText(cx, cy - 12, '+1', '#89f7ff', 12);
            this.burst(cx, cy, '#5fe9ff', 3, 1.4, 2, 18);
            TH.Audio.play('pickup');
          }
        }
      }

      // Ремонт рядом с маткой после затишья.
      if (this.tick - this.lastDamageTick > 200 && p.hp < p.maxHp && U.dist(p.x, p.y, this.base.x, this.base.y) < 150) {
        p.hp = Math.min(p.maxHp, p.hp + 0.055);
      }
    }

    playerShoot() {
      const p = this.player;
      if (!p.alive) return;
      const dmg = CFG.PLAYER.damage + this.upgrades.damage * 4;
      const muzzle = this.muzzlePoint(p, 21);
      this.spawnBullet({
        x: muzzle.x,
        y: muzzle.y,
        angle: p.turretAngle + (Math.random() - 0.5) * 0.02,
        speed: CFG.PLAYER.bulletSpeed,
        damage: dmg,
        team: 'player',
        ownerId: p.id || 'player',
        color: '#ffe1a1',
        radius: 2.7,
        kind: 'player'
      });
      p.fireCd = Math.max(6, CFG.PLAYER.fireCd - this.upgrades.damage * 0.7);
      p.tread += 0.2;
      this.burst(muzzle.x, muzzle.y, '#ffd27a', 4, 2.4, 2, 10);
      this.shake = Math.max(this.shake, 1.1);
      TH.Audio.play('shoot');
    }

    respawnPlayer() {
      const p = this.player;
      p.alive = true;
      let sx = this.base.x + 54;
      let sy = this.base.y + 54;
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2;
        const x = this.base.x + Math.cos(a) * 82;
        const y = this.base.y + Math.sin(a) * 82;
        if (this.canOccupy(p, x, y)) {
          sx = x;
          sy = y;
          break;
        }
      }
      p.x = sx;
      p.y = sy;
      p.hp = p.maxHp;
      p.invuln = 150;
      p.fireCd = 0;
      p.bodyAngle = -Math.PI / 2;
      if (this.touchMode) {
        p.turretAngle = -Math.PI / 2;
      } else {
        p.turretAngle = this.mouse.inside ? U.angleTo(p.x, p.y, this.mouse.x, this.mouse.y) : -Math.PI / 2;
      }
      this.ring(p.x, p.y, '#ffe0a3', 46, 26, 2);
      this.toast('Танк восстановлен у матки', 'info');
    }

    damagePlayer(amount, sourceX, sourceY) {
      const p = this.player;
      if (!p.alive || p.invuln > 0) return;
      const reduction = Math.min(0.42, this.upgrades.armor * 0.07);
      const dmg = Math.max(1, amount * (1 - reduction));
      p.hp -= dmg;
      p.hitFlash = 7;
      p.invuln = 8;
      this.lastDamageTick = this.tick;
      this.shake = Math.max(this.shake, 4);
      this.burst(p.x, p.y, '#ffb45e', 5, 2.2, 2, 16);
      TH.Audio.play('hit');
      if (p.hp <= 0) {
        p.hp = 0;
        p.alive = false;
        p.respawnTimer = 240;
        p.deaths = (p.deaths || 0) + 1;
        this.stats.deaths++;
        this.explosion(p.x, p.y, 24, '#ff9a3c');
        this.shake = Math.max(this.shake, 12);
        TH.Audio.play('explosion');
        this.toast('Танк уничтожен! Возрождение через 4 секунды', 'bad');
        if (TH.UI) TH.UI.flashDamage();
      }
    }

    /* ------------------------------------------------------------------ */
    /*  Постройки                                                          */
    /* ------------------------------------------------------------------ */

    makeTurret(tx, ty, initial) {
      const x = Math.floor(tx) * TILE + TILE / 2;
      const y = Math.floor(ty) * TILE + TILE / 2;
      const def = CFG.BUILD.turret;
      const t = {
        type: 'turret', team: 'player', x, y, r: def.radius,
        hp: def.hp, maxHp: def.hp, alive: true,
        angle: -Math.PI / 2, fireCd: 20, hitFlash: 0, builtTick: this.tick
      };
      this.entities.push(t);
      return t;
    }

    canPlaceAt(tx, ty, buildKey) {
      const def = CFG.BUILD[buildKey];
      if (!def) return { ok: false, reason: 'Неизвестная постройка' };
      if (buildKey === 'drone' && this.countDrones() >= CFG.DRONE_LIMIT) {
        return { ok: false, reason: 'Лимит мини-танков: ' + CFG.DRONE_LIMIT };
      }
      const tile = this.map.get(tx, ty);
      if (!tile) return { ok: false, reason: 'За пределами карты' };
      if (tile.type !== T.EMPTY) {
        if (tile.type === T.CRYSTAL) return { ok: false, reason: 'Здесь кристаллы' };
        if (tile.type === T.SPAWN) return { ok: false, reason: 'Нельзя строить у портала' };
        return { ok: false, reason: 'Клетка занята' };
      }
      const x = tx * TILE + TILE / 2;
      const y = ty * TILE + TILE / 2;
      const baseDist = U.dist(x, y, this.base.x, this.base.y);
      if (baseDist < this.base.r + def.radius + 12) {
        return { ok: false, reason: 'Слишком близко к матке' };
      }
      const inPlayerRange = this.player.alive &&
        U.dist(x, y, this.player.x, this.player.y) <= CFG.BUILD_RADIUS * TILE;
      const inBaseRange = baseDist <= CFG.BUILD_RADIUS_BASE * TILE;
      if (!inPlayerRange && !inBaseRange) {
        return { ok: false, reason: 'Вне зоны строительства' };
      }
      if (this.player.alive && U.dist(x, y, this.player.x, this.player.y) < this.player.r + def.radius + 3) {
        return { ok: false, reason: 'Под танком не построить' };
      }
      for (const e of this.entities) {
        if (!e.alive || (e.type !== 'wall' && e.type !== 'turret' && e.type !== 'base' && e.type !== 'drone')) continue;
        if (U.dist(x, y, e.x, e.y) < e.r + def.radius + 2) {
          return { ok: false, reason: 'Слишком тесно' };
        }
      }
      for (const e of this.entities) {
        if (e.type === 'enemy' && e.alive && U.dist(x, y, e.x, e.y) < 26) {
          return { ok: false, reason: 'Рядом враг' };
        }
      }
      return { ok: true, reason: '' };
    }

    tryPlaceOrSalvage(wx, wy) {
      if (!this.isActive()) return;
      const tileInfo = this.map.tileAtPixel(wx, wy);
      if (!tileInfo) return;

      // Правый клик по своей турели/стене — снос с возвратом 50%.
      const salvage = this.entities.find(e =>
        e.alive && e.team === 'player' && (e.type === 'turret' || e.type === 'wall') &&
        U.dist(wx, wy, e.x, e.y) <= e.r + 10
      );
      if (salvage) {
        this.salvage(salvage);
        return;
      }

      const key = this.selectedBuild;
      if (!key) return;
      const def = CFG.BUILD[key];
      const check = this.canPlaceAt(tileInfo.x, tileInfo.y, key);
      if (!check.ok) {
        this.toast(check.reason, 'bad');
        TH.Audio.play('error');
        return;
      }
      if (this.resources < def.cost) {
        this.toast('Нужно ' + def.cost + ' ресурса', 'bad');
        TH.Audio.play('error');
        return;
      }
      this.placeBuilding(key, tileInfo.x, tileInfo.y);
    }

    placeBuilding(key, tx, ty) {
      const def = CFG.BUILD[key];
      const x = tx * TILE + TILE / 2;
      const y = ty * TILE + TILE / 2;
      this.resources -= def.cost;
      this.stats.built++;
      this.stats.score += 10;

      if (key === 'turret') {
        const t = this.makeTurret(tx, ty, false);
        t.builtFlash = 20;
        this.ring(x, y, '#62eaff', 36, 22, 2);
      } else if (key === 'wall') {
        this.entities.push({
          type: 'wall', team: 'player', x, y, r: def.radius,
          hp: def.hp, maxHp: def.hp, alive: true, hitFlash: 0, builtFlash: 20
        });
        this.ring(x, y, '#ffc46b', 30, 20, 2);
      } else if (key === 'drone') {
        const used = new Set(this.entities.filter(e => e.type === 'drone' && e.alive).map(e => e.slot));
        let slot = 0;
        while (used.has(slot)) slot++;
        this.entities.push({
          type: 'drone', team: 'player', x: x, y: y, r: def.r,
          hp: def.hp, maxHp: def.hp, alive: true,
          angle: -Math.PI / 2, bodyAngle: -Math.PI / 2,
          fireCd: 10, hitFlash: 0, slot, tread: 0
        });
        this.ring(x, y, '#7ef0c8', 32, 22, 2);
      }
      this.burst(x, y, '#c9f9ff', 10, 3.2, 2.4, 24);
      this.shake = Math.max(this.shake, 2.4);
      this.addText(x, y - 18, def.name.toUpperCase(), '#b9f5ff', 11);
      TH.Audio.play('build');
      this.toast(def.name + ' построена (−' + def.cost + ')', 'good');
    }

    salvage(entity) {
      const def = CFG.BUILD[entity.type];
      const refund = Math.max(1, Math.floor((def ? def.cost : 8) * CFG.ECONOMY.refundRate));
      this.resources += refund;
      entity.alive = false;
      this.stats.salvaged++;
      this.burst(entity.x, entity.y, '#7ee8ff', 10, 2.4, 2, 22);
      this.ring(entity.x, entity.y, '#7ee8ff', 30, 20, 1.5);
      this.addText(entity.x, entity.y - 12, '+' + refund, '#8df5c8', 12);
      TH.Audio.play('salvage');
      this.toast('Разобрано: +' + refund + ' ресурса', 'info');
    }

    countDrones() {
      return this.entities.filter(e => e.type === 'drone' && e.alive).length;
    }

    buyUpgrade(kind) {
      if (!this.isActive()) return;
      const def = CFG.UPGRADES[kind];
      const level = this.upgrades[kind];
      if (!def) return;
      if (level >= def.costs.length) {
        this.toast(def.name + ': максимум', 'info');
        return;
      }
      const cost = def.costs[level];
      if (this.resources < cost) {
        this.toast('Нужно ' + cost + ' ресурса', 'bad');
        TH.Audio.play('error');
        return;
      }
      this.resources -= cost;
      this.upgrades[kind]++;
      this.stats.score += 25;
      if (kind === 'armor') {
        this.player.maxHp += 22;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 22);
      }
      this.addText(this.player.x, this.player.y - 30, def.name.toUpperCase() + ' +', '#ffe08a', 13);
      this.ring(this.player.x, this.player.y, '#ffe08a', 42, 26, 2);
      TH.Audio.play('upgrade');
      this.toast(def.name + ' улучшен за ' + cost, 'good');
    }

    /* ------------------------------------------------------------------ */
    /*  Турели и дроны                                                     */
    /* ------------------------------------------------------------------ */

    updateBaseDefense() {
      const b = this.base;
      if (!b.alive) return;
      if (b.fireCd > 0) b.fireCd--;
      if (b.muzzleFlash > 0) b.muzzleFlash--;
      if (b.hitFlash > 0) b.hitFlash--;
      const target = this.nearestEnemy(b.x, b.y, 300);
      if (!target) {
        b.angle = U.rotateTowards(b.angle, -Math.PI / 2, 0.015);
        return;
      }
      const desired = U.angleTo(b.x, b.y, target.x, target.y);
      b.turretAngle = desired;
      b.angle = U.rotateTowards(b.angle, desired, 0.08);
      if (Math.abs(U.angleDiff(b.angle, desired)) < 0.14 && b.fireCd <= 0) {
        const muzzle = this.muzzlePoint(b, 29);
        this.spawnBullet({
          x: muzzle.x, y: muzzle.y, angle: b.angle,
          speed: 10, damage: 11,
          team: 'player', ownerId: b,
          color: '#a8fbff', radius: 3.1, kind: 'base'
        });
        b.fireCd = 52;
        b.muzzleFlash = 8;
        this.burst(muzzle.x, muzzle.y, '#c7feff', 4, 2.2, 2, 12);
        TH.Audio.play('shoot');
      }
    }

    updateTurrets() {
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'turret') continue;
        if (e.fireCd > 0) e.fireCd--;
        if (e.hitFlash > 0) e.hitFlash--;
        if (e.builtFlash > 0) e.builtFlash--;
        const target = this.nearestEnemy(e.x, e.y, CFG.BUILD.turret.range);
        if (!target) continue;
        const desired = U.angleTo(e.x, e.y, target.x, target.y);
        e.angle = U.rotateTowards(e.angle, desired, 0.2);
        if (Math.abs(U.angleDiff(e.angle, desired)) < 0.16 && e.fireCd <= 0) {
          const muzzle = this.muzzlePoint(e, 18);
          this.spawnBullet({
            x: muzzle.x, y: muzzle.y, angle: e.angle,
            speed: 9, damage: CFG.BUILD.turret.damage,
            team: 'player', ownerId: e.id || ('turret' + e.x + e.y),
            color: '#8ef2ff', radius: 2.4, kind: 'turret'
          });
          e.fireCd = CFG.BUILD.turret.fireCd;
          this.burst(muzzle.x, muzzle.y, '#9ef5ff', 3, 1.8, 1.8, 9);
          TH.Audio.play('shoot');
        }
      }
    }

    updateDrones() {
      const player = this.player;
      const drones = this.entities.filter(e => e.alive && e.type === 'drone');
      for (const d of drones) {
        if (d.fireCd > 0) d.fireCd--;
        if (d.hitFlash > 0) d.hitFlash--;
        if (d.builtFlash > 0) d.builtFlash--;

        let anchorX;
        let anchorY;
        if (player.alive) {
          const back = player.bodyAngle + Math.PI + (d.slot - (drones.length - 1) / 2) * 0.7;
          anchorX = player.x + Math.cos(back) * 42;
          anchorY = player.y + Math.sin(back) * 42;
        } else {
          const a = this.tick * 0.012 + d.slot * 1.57;
          anchorX = this.base.x + Math.cos(a) * 85;
          anchorY = this.base.y + Math.sin(a) * 85;
        }
        const dist = U.dist(d.x, d.y, anchorX, anchorY);
        if (dist > 26) {
          const n = U.norm(anchorX - d.x, anchorY - d.y);
          const speed = dist > 90 ? 2.15 : 1.55;
          const moved = this.moveEntity(d, n.x * speed, n.y * speed);
          if (moved) {
            d.tread += speed;
            d.bodyAngle = U.rotateTowards(d.bodyAngle, Math.atan2(n.y, n.x), 0.22);
          }
        }

        const target = this.nearestEnemy(d.x, d.y, CFG.BUILD.drone.range);
        if (target) {
          const desired = U.angleTo(d.x, d.y, target.x, target.y);
          d.angle = U.rotateTowards(d.angle, desired, 0.26);
          if (Math.abs(U.angleDiff(d.angle, desired)) < 0.16 && d.fireCd <= 0) {
            const muzzle = this.muzzlePoint(d, 16);
            this.spawnBullet({
              x: muzzle.x, y: muzzle.y, angle: d.angle,
              speed: 9.5, damage: CFG.BUILD.drone.damage,
              team: 'player', ownerId: d.id || ('drone' + d.x + d.y),
              color: '#86f6d2', radius: 2.2, kind: 'drone'
            });
            d.fireCd = CFG.BUILD.drone.fireCd;
            this.burst(muzzle.x, muzzle.y, '#a9ffe9', 3, 1.6, 1.8, 8);
            TH.Audio.play('shoot');
          }
        } else {
          d.angle = U.rotateTowards(d.angle, d.bodyAngle, 0.1);
        }
      }
    }

    /* ------------------------------------------------------------------ */
    /*  Враги                                                              */
    /* ------------------------------------------------------------------ */

    spawnEnemy(type) {
      const def = CFG.ENEMY_TYPES[type];
      if (!def) return;
      if (!this.spawnOrder.length || this.spawnCursor >= this.spawnOrder.length) {
        this.spawnOrder = this.map.spawns.map((_, i) => i);
        for (let i = this.spawnOrder.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = this.spawnOrder[i];
          this.spawnOrder[i] = this.spawnOrder[j];
          this.spawnOrder[j] = tmp;
        }
        this.spawnCursor = 0;
      }
      const spawn = this.map.spawns[this.spawnOrder[this.spawnCursor++]];
      const px = spawn.x * TILE + TILE / 2 + (Math.random() - 0.5) * 8;
      const py = spawn.y * TILE + TILE / 2 + (Math.random() - 0.5) * 8;
      const scale = 1 + this.waveIndex * 0.05;
      const e = {
        type: 'enemy', team: 'enemy', enemyType: type,
        x: px, y: py, r: def.radius,
        hp: Math.round(def.hp * scale), maxHp: Math.round(def.hp * scale),
        speed: def.speed, damage: def.damage, range: def.range,
        fireCd: 30 + Math.floor(Math.random() * def.fireCd),
        bulletSpeed: def.bulletSpeed, bounty: def.bounty, score: def.score,
        color: def.color, accent: def.accent, boss: !!def.boss,
        alive: true,
        bodyAngle: U.angleTo(px, py, this.base.x, this.base.y),
        turretAngle: U.angleTo(px, py, this.base.x, this.base.y),
        path: null, pathIndex: 0, pathTimer: Math.floor(Math.random() * 20),
        hitFlash: 0, spawnFade: 30, stuck: 0, tread: 0,
        shots: 0, wobble: Math.random() * Math.PI * 2
      };
      this.entities.push(e);
      this.spawnPulse[spawn.id] = 34;
      this.ring(px, py, def.color, 40, 26, 2.5);
      this.burst(px, py, def.color, 8, 2.6, 2, 22);
    }

    startWave() {
      const cfg = CFG.WAVES[this.waveIndex];
      this.phase = 'wave';
      this.waveTimer = 0;
      this.spawnQueue = [];
      this.spawnOrder = [];
      this.spawnCursor = 0;
      let at = this.tick + 24;
      for (const group of cfg.groups) {
        for (let i = 0; i < group.count; i++) {
          this.spawnQueue.push({ type: group.type, at });
          at += group.gap;
        }
        at += 26;
      }
      this.spawnQueue.sort((a, b) => a.at - b.at);
      this.banner = {
        title: 'ВОЛНА ' + (this.waveIndex + 1) + ' / ' + CFG.WAVES.length,
        sub: cfg.title,
        timer: 190,
        maxTimer: 190,
        danger: true
      };
      this.toast('Волна ' + (this.waveIndex + 1) + ': ' + cfg.title, 'bad');
      TH.Audio.play('wave');
      this.shake = Math.max(this.shake, 5);
    }

    updateEnemies() {
      const enemies = this.entities.filter(e => e.type === 'enemy' && e.alive);
      for (const e of enemies) {
        if (e.spawnFade > 0) {
          e.spawnFade--;
          continue;
        }
        if (e.fireCd > 0) e.fireCd--;
        if (e.hitFlash > 0) e.hitFlash--;
        e.pathTimer--;
        e.wobble += 0.04;

        const baseTileX = Math.floor(this.base.x / TILE);
        const baseTileY = Math.floor(this.base.y / TILE);
        if (e.pathTimer <= 0 || !e.path || e.path.length === 0) {
          const stx = Math.floor(e.x / TILE);
          const sty = Math.floor(e.y / TILE);
          e.path = this.map.findPath(stx, sty, baseTileX, baseTileY);
          e.pathIndex = 0;
          e.pathTimer = 55 + Math.floor(Math.random() * 30);
        }

        let dirX = 0;
        let dirY = 0;
        if (e.path && e.path.length) {
          while (e.pathIndex < e.path.length) {
            const wp = e.path[e.pathIndex];
            const wx = wp.x * TILE + TILE / 2;
            const wy = wp.y * TILE + TILE / 2;
            if (U.dist(e.x, e.y, wx, wy) < 8) e.pathIndex++;
            else break;
          }
          if (e.pathIndex >= e.path.length) {
            dirX = this.base.x - e.x;
            dirY = this.base.y - e.y;
          } else {
            const wp = e.path[e.pathIndex];
            dirX = wp.x * TILE + TILE / 2 - e.x;
            dirY = wp.y * TILE + TILE / 2 - e.y;
          }
        } else {
          dirX = this.base.x - e.x;
          dirY = this.base.y - e.y;
        }
        const n = U.norm(dirX, dirY);

        // Мягкое расталкивание, чтобы рой не слипался в одну точку.
        let sepX = 0;
        let sepY = 0;
        for (const other of enemies) {
          if (other === e || !other.alive) continue;
          const d = U.dist(e.x, e.y, other.x, other.y);
          if (d > 0.01 && d < e.r + other.r + 8) {
            const push = (1 - d / (e.r + other.r + 8)) * 0.55;
            sepX += (e.x - other.x) / d * push;
            sepY += (e.y - other.y) / d * push;
          }
        }

        const obstacle = this.obstacleAhead(e, 70);
        if (obstacle && obstacle.kind === 'steel') {
          e.pathTimer = 0;
        }
        const hardBlock = obstacle && obstacle.dist <= e.r + 21 && (
          obstacle.kind === 'tile' ||
          (obstacle.kind === 'entity' && obstacle.entity.type !== 'base')
        );
        if (!hardBlock) {
          const stepX = n.x * e.speed + sepX;
          const stepY = n.y * e.speed + sepY;
          const moved = this.moveEntity(e, stepX, stepY);
          if (moved) {
            e.stuck = Math.max(0, e.stuck - 1);
            e.tread += e.speed;
            e.bodyAngle = U.rotateTowards(e.bodyAngle, Math.atan2(n.y, n.x), 0.16);
          } else {
            e.stuck++;
            if (e.stuck > 30) {
              // Соломенный обход: пытаемся скользить вбок.
              const perp = Math.atan2(n.y, n.x) + (e.wobble % 2 > 1 ? 1.57 : -1.57);
              this.moveEntity(e, Math.cos(perp) * e.speed * 0.7, Math.sin(perp) * e.speed * 0.7);
              if (e.stuck > 90) e.pathTimer = 0;
            }
          }
        }

        // Стрельба: ближайшая цель в радиусе, иначе — препятствие на пути.
        const target = this.pickEnemyTarget(e);
        let aimX = 0;
        let aimY = 0;
        let hasAim = false;
        if (hardBlock) {
          // Ближайшая стена важнее дальней цели: иначе рой застревает.
          aimX = obstacle.x;
          aimY = obstacle.y;
          hasAim = true;
        } else if (target) {
          aimX = target.x;
          aimY = target.y;
          hasAim = true;
        } else if (obstacle && obstacle.kind !== 'steel') {
          aimX = obstacle.x;
          aimY = obstacle.y;
          hasAim = true;
        }
        if (hasAim) {
          const desired = U.angleTo(e.x, e.y, aimX, aimY);
          e.turretAngle = U.rotateTowards(e.turretAngle, desired, 0.14);
          if (Math.abs(U.angleDiff(e.turretAngle, desired)) < 0.17 && e.fireCd <= 0) {
            this.enemyShoot(e, e.turretAngle);
          }
        }
      }
    }

    pickEnemyTarget(e) {
      let best = null;
      let bestScore = Infinity;
      const candidates = [];
      if (this.player.alive) candidates.push(this.player);
      candidates.push(this.base);
      for (const other of this.entities) {
        if (!other.alive) continue;
        if (other.type === 'drone' || other.type === 'turret') candidates.push(other);
        else if (other.type === 'wall' && U.dist(e.x, e.y, other.x, other.y) < 95) candidates.push(other);
      }
      for (const c of candidates) {
        const d = U.dist(e.x, e.y, c.x, c.y);
        if (d > e.range + c.r) continue;
        if (!this.map.losClear(e.x, e.y, c.x, c.y, true)) continue;
        let score = d;
        if (c.type === 'player') score *= 0.72;
        if (c.type === 'base') score *= 0.9;
        if (c.type === 'wall') score += 35;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      return best;
    }

    enemyShoot(e, angle) {
      const def = CFG.ENEMY_TYPES[e.enemyType];
      const muzzle = this.muzzlePoint(e, e.r + 9);
      const shots = e.boss ? 3 : 1;
      for (let i = 0; i < shots; i++) {
        const a = angle + (i - (shots - 1) / 2) * 0.16;
        this.spawnBullet({
          x: muzzle.x, y: muzzle.y, angle: a,
          speed: e.bulletSpeed, damage: e.damage,
          team: 'enemy', ownerId: e,
          color: def.color, radius: e.boss ? 4.2 : 2.8,
          kind: e.enemyType
        });
      }
      e.fireCd = Math.round(def.fireCd * (0.86 + Math.random() * 0.28));
      e.shots++;
      this.burst(muzzle.x, muzzle.y, def.color, e.boss ? 7 : 3, 2, 2, 10);
      TH.Audio.play('enemyShoot');
    }

    obstacleAhead(e, maxDist) {
      const cos = Math.cos(e.bodyAngle);
      const sin = Math.sin(e.bodyAngle);
      for (let d = e.r + 5; d <= maxDist; d += 7) {
        const px = e.x + cos * d;
        const py = e.y + sin * d;
        const ti = this.map.tileAtPixel(px, py);
        if (!ti) return { kind: 'steel', x: px, y: py };
        if (ti.tile.type === T.BRICK) {
          return {
            kind: 'tile', tx: ti.x, ty: ti.y,
            x: ti.x * TILE + TILE / 2, y: ti.y * TILE + TILE / 2,
            dist: d
          };
        }
        if (ti.tile.type === T.STEEL) {
          return { kind: 'steel', x: px, y: py, dist: d };
        }
        for (const other of this.entities) {
          if (!other.alive || other === e) continue;
          if (other.type !== 'wall' && other.type !== 'turret' && other.type !== 'base') continue;
          if (U.dist(px, py, other.x, other.y) < other.r + 4) {
            return { kind: 'entity', entity: other, x: other.x, y: other.y, dist: d };
          }
        }
      }
      return null;
    }

    /* ------------------------------------------------------------------ */
    /*  Снаряды                                                            */
    /* ------------------------------------------------------------------ */

    spawnBullet(opts) {
      if (this.bullets.length > 280) this.bullets.shift();
      const cos = Math.cos(opts.angle);
      const sin = Math.sin(opts.angle);
      this.bullets.push({
        x: opts.x, y: opts.y, px: opts.x, py: opts.y,
        vx: cos * opts.speed, vy: sin * opts.speed,
        speed: opts.speed, damage: opts.damage,
        team: opts.team, ownerId: opts.ownerId,
        color: opts.color, radius: opts.radius || 2.5,
        kind: opts.kind || 'bullet', life: 130
      });
    }

    updateBullets() {
      const bullets = this.bullets;
      for (const b of bullets) {
        if (b.dead) continue;
        b.px = b.x;
        b.py = b.y;
        const steps = Math.max(1, Math.ceil(b.speed / 4));
        const stepX = b.vx / steps;
        const stepY = b.vy / steps;
        for (let s = 0; s < steps; s++) {
          b.x += stepX;
          b.y += stepY;
          if (b.x < 0 || b.y < 0 || b.x >= W || b.y >= H) {
            b.dead = true;
            break;
          }
          const ti = this.map.tileAtPixel(b.x, b.y);
          if (ti && (ti.tile.type === T.BRICK || ti.tile.type === T.STEEL)) {
            if (ti.tile.type === T.BRICK) {
              const result = this.map.damageTile(ti.x, ti.y, 1);
              this.burst(b.x, b.y, result === 'destroyed' ? '#d08a61' : '#a96b4b',
                result === 'destroyed' ? 9 : 4, 2.4, 2, 18);
              if (result === 'destroyed') {
                this.ring(ti.x * TILE + TILE / 2, ti.y * TILE + TILE / 2, '#c47b55', 22, 16, 1.5);
                TH.Audio.play('explosion');
              } else {
                TH.Audio.play('hit');
              }
            } else {
              this.burst(b.x, b.y, '#9fb6cb', 3, 1.7, 1.6, 10);
            }
            b.dead = true;
            break;
          }
          const hit = this.bulletHitEntity(b);
          if (hit) {
            b.dead = true;
            break;
          }
        }
        b.life--;
        if (b.life <= 0) b.dead = true;
      }
      this.bullets = bullets.filter(b => !b.dead);
    }

    bulletHitEntity(b) {
      if (b.team === 'player') {
        for (const e of this.entities) {
          if (!e.alive || e.type !== 'enemy') continue;
          if (e.spawnFade > 0) continue;
          if (U.dist2(b.x, b.y, e.x, e.y) <= (e.r + b.radius) * (e.r + b.radius)) {
            this.hitEnemy(e, b);
            return true;
          }
        }
        return false;
      }
      // Вражеский снаряд.
      if (this.player.alive && U.dist2(b.x, b.y, this.player.x, this.player.y) <=
        (this.player.r + b.radius) * (this.player.r + b.radius)) {
        this.damagePlayer(b.damage, b.x, b.y);
        this.burst(b.x, b.y, '#ff8c69', 4, 2, 1.8, 12);
        this.bulletDead(b);
        return true;
      }
      if (this.base.alive && U.dist2(b.x, b.y, this.base.x, this.base.y) <=
        (this.base.r + b.radius) * (this.base.r + b.radius)) {
        this.base.hp -= b.damage;
        this.base.hitFlash = 8;
        this.baseFlash = 8;
        this.shake = Math.max(this.shake, 8);
        this.burst(b.x, b.y, '#7ff0ff', 7, 2.6, 2.2, 20);
        TH.Audio.play('baseHit');
        if (TH.UI) TH.UI.flashDamage(true);
        this.bulletDead(b);
        return true;
      }
      for (const e of this.entities) {
        if (!e.alive || e.team !== 'player') continue;
        if (e.type !== 'turret' && e.type !== 'wall' && e.type !== 'drone') continue;
        if (U.dist2(b.x, b.y, e.x, e.y) <= (e.r + b.radius) * (e.r + b.radius)) {
          e.hp -= b.damage;
          e.hitFlash = 6;
          this.burst(b.x, b.y, e.type === 'wall' ? '#c98d62' : '#7fe9ff', 4, 2, 1.8, 12);
          TH.Audio.play('hit');
          if (e.hp <= 0) this.destroyStructure(e);
          this.bulletDead(b);
          return true;
        }
      }
      return false;
    }

    bulletDead(b) {
      b.dead = true;
    }

    hitEnemy(e, b) {
      e.hp -= b.damage;
      e.hitFlash = 6;
      this.burst(b.x, b.y, e.accent, 4, 2.4, 2, 14);
      TH.Audio.play('hit');
      if (e.hp <= 0) this.killEnemy(e);
    }

    killEnemy(e) {
      if (!e.alive) return;
      e.alive = false;
      this.stats.kills++;
      this.resources += e.bounty;
      this.stats.score += e.score;
      this.explosion(e.x, e.y, e.boss ? 46 : e.r + 8, e.color);
      this.addText(e.x, e.y - 18, '+' + e.bounty, '#ffd685', e.boss ? 18 : 12);
      this.ring(e.x, e.y, e.color, e.boss ? 130 : 34, e.boss ? 45 : 18, e.boss ? 4 : 1.8);
      this.shake = Math.max(this.shake, e.boss ? 22 : 6);
      TH.Audio.play('explosion');
      if (e.boss) {
        this.toast('Матка роя уничтожена!', 'good');
        this.banner = { title: 'МАТКА РОЯ ПАЛА', sub: 'Рой отступает...', timer: 180, maxTimer: 180, good: true };
      }
    }

    destroyStructure(e) {
      if (!e.alive) return;
      e.alive = false;
      this.explosion(e.x, e.y, e.type === 'wall' ? 16 : 22, e.type === 'wall' ? '#b9774f' : '#6ce7ff');
      this.shake = Math.max(this.shake, 5);
      TH.Audio.play('explosion');
      if (e.type === 'wall') {
        this.burst(e.x, e.y, '#a46543', 12, 2.8, 2.6, 26);
      } else {
        this.toast(e.type === 'drone' ? 'Мини-танк потерян' : 'Турель уничтожена', 'bad');
      }
    }

    /* ------------------------------------------------------------------ */
    /*  Эффекты и утилиты                                                  */
    /* ------------------------------------------------------------------ */

    nearestEnemy(x, y, range) {
      let best = null;
      let bestD = range * range;
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'enemy' || e.spawnFade > 0) continue;
        const d2 = U.dist2(x, y, e.x, e.y);
        if (d2 <= bestD && this.map.losClear(x, y, e.x, e.y, true)) {
          bestD = d2;
          best = e;
        }
      }
      return best;
    }

    moveEntity(e, dx, dy) {
      let moved = false;
      if (dx !== 0) {
        const nx = e.x + dx;
        if (this.canOccupy(e, nx, e.y)) {
          e.x = nx;
          moved = true;
        }
      }
      if (dy !== 0) {
        const ny = e.y + dy;
        if (this.canOccupy(e, e.x, ny)) {
          e.y = ny;
          moved = true;
        }
      }
      return moved;
    }

    canOccupy(e, x, y) {
      const r = e.r;
      if (x - r < TILE || y - r < TILE || x + r > W - TILE || y + r > H - TILE) return false;
      if (this.map.solidAtCircle(x, y, r)) return false;
      for (const other of this.entities) {
        if (other === e || !other.alive) continue;
        const blocking = other.type === 'base' || other.type === 'wall' || other.type === 'turret' ||
          (e.type === 'enemy' && other.type === 'player');
        if (!blocking) continue;
        const rr = r + other.r - 1;
        if (U.dist2(x, y, other.x, other.y) < rr * rr) return false;
      }
      return true;
    }

    muzzlePoint(e, dist) {
      return {
        x: e.x + Math.cos(e.turretAngle !== undefined ? e.turretAngle : e.angle) * dist,
        y: e.y + Math.sin(e.turretAngle !== undefined ? e.turretAngle : e.angle) * dist
      };
    }

    burst(x, y, color, count, speed, size, life) {
      if (this.particles.length > CFG.MAX_PARTICLES) return;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = Math.random() * speed;
        this.particles.push({
          x, y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          life: life + Math.random() * 8,
          maxLife: life + 8,
          size: size * (0.5 + Math.random()),
          color
        });
      }
    }

    explosion(x, y, radius, color) {
      this.burst(x, y, color, 18, radius * 0.16, 3.2, 34);
      this.burst(x, y, '#fff2c8', 7, radius * 0.1, 2.2, 22);
      this.ring(x, y, color, radius * 2.6, 26, 3);
    }

    ring(x, y, color, maxR, life, width) {
      this.rings.push({
        x, y, r: 5, maxR, life, maxLife: life,
        color, width: width || 2
      });
    }

    addText(x, y, text, color, size) {
      this.texts.push({
        x, y, text, color, size: size || 12,
        life: 52, maxLife: 52, vy: -0.65
      });
    }

    updateEffects() {
      for (const p of this.particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.life--;
      }
      this.particles = this.particles.filter(p => p.life > 0);

      for (const r of this.rings) {
        r.r += (r.maxR - r.r) * 0.16;
        r.life--;
      }
      this.rings = this.rings.filter(r => r.life > 0);

      for (const t of this.texts) {
        t.y += t.vy;
        t.vy *= 0.98;
        t.life--;
      }
      this.texts = this.texts.filter(t => t.life > 0);
    }

    cleanup() {
      this.entities = this.entities.filter(e => {
        if (e.type === 'player' || e.type === 'base') return true;
        return e.alive;
      });
    }

    finish(won) {
      if (this.phase === 'won' || this.phase === 'lost') return;
      this.phase = won ? 'won' : 'lost';
      this.paused = false;
      this.mouse.down = false;
      if (won) {
        this.stats.score += Math.round(this.base.hp);
        this.explosion(this.base.x, this.base.y, 42, '#74f4ff');
        this.banner = { title: 'УЛЕЙ ВЫСТОЯЛ', sub: 'Все ' + CFG.WAVES.length + ' волн отбиты', timer: 300, maxTimer: 300, good: true };
        TH.Audio.play('victory');
      } else {
        this.explosion(this.base.x, this.base.y, 90, '#ff5f7a');
        this.shake = 26;
        this.baseFlash = 30;
        this.banner = { title: 'МАТКА УНИЧТОЖЕНА', sub: 'Рой прорвался', timer: 300, maxTimer: 300, danger: true };
        TH.Audio.play('defeat');
      }
      if (TH.UI) TH.UI.showEnd(won, this);
    }

    toast(text, kind) {
      if (this.phase === 'menu') return;
      if (TH.UI) TH.UI.toast(text, kind);
    }

    getTimeSeconds() {
      return this.elapsedTicks / 60;
    }

    getEnemiesLeft() {
      return this.entities.filter(e => e.type === 'enemy' && e.alive).length + this.spawnQueue.length;
    }

    getPreview() {
      if (!this.isActive() || !this.selectedBuild) return null;
      if (this.touchMode) return this._getTouchPreview();
      const info = this.map.tileAtPixel(this.mouse.x, this.mouse.y);
      if (!info) return null;
      const salvage = this.entities.find(e =>
        e.alive && e.team === 'player' && (e.type === 'turret' || e.type === 'wall') &&
        U.dist(this.mouse.x, this.mouse.y, e.x, e.y) <= e.r + 10
      );
      if (salvage) {
        return {
          tx: info.x, ty: info.y,
          x: salvage.x, y: salvage.y,
          salvage: true, valid: true,
          selected: this.selectedBuild,
          reason: 'Снос (+' + Math.floor(CFG.BUILD[salvage.type].cost * CFG.ECONOMY.refundRate) + ')'
        };
      }
      const check = this.canPlaceAt(info.x, info.y, this.selectedBuild);
      return {
        tx: info.x, ty: info.y,
        x: info.x * TILE + TILE / 2,
        y: info.y * TILE + TILE / 2,
        valid: check.ok,
        reason: check.reason,
        selected: this.selectedBuild
      };
    }

    _getTouchPreview() {
      const p = this.player;
      if (!p.alive) return null;
      const key = this.selectedBuild;
      const def = CFG.BUILD[key];
      if (!def) return null;
      // В сенсорном режиме кнопка сразу ставит постройку перед танком,
      // поэтому превью показывает именно ту клетку, куда она встанет.
      const spot = this.findTouchBuildSpot(key);
      const afford = this.resources >= def.cost;
      let limited = false;
      if (key === 'drone') limited = this.countDrones() >= CFG.DRONE_LIMIT;
      if (!spot) {
        const tx = Math.round(p.x / TILE + Math.cos(p.bodyAngle) * 2);
        const ty = Math.round(p.y / TILE + Math.sin(p.bodyAngle) * 2);
        return {
          tx, ty,
          x: tx * TILE + TILE / 2,
          y: ty * TILE + TILE / 2,
          valid: false,
          reason: 'Нет места',
          selected: key,
          touch: true
        };
      }
      return {
        tx: spot.tx,
        ty: spot.ty,
        x: spot.tx * TILE + TILE / 2,
        y: spot.ty * TILE + TILE / 2,
        valid: afford && !limited,
        reason: limited ? 'Лимит дронов' : (afford ? '' : 'Нужно ' + def.cost),
        selected: key,
        touch: true
      };
    }
  }

  TH.Game = Game;
})(window.TH);

