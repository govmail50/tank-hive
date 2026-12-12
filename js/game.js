/* Игровая логика: танк, экономика, постройки, ИИ, волны, бой */
(function (TH) {
  'use strict';

  const CFG = TH.CFG;
  const T = TH.TILE;
  const U = TH.U;
  const TILE = CFG.TILE;
  const W = CFG.W;
  const H = CFG.H;

  /* Настройки поздней кампании с запасными значениями: если браузер
     подхватил старый config.js из кеша, игра не должна падать. */
  const LATE = Object.assign({
    damageWave: 18,
    damageMult: 1.25,
    lavaWave: 22,
    escortFromWave: 22,
    lavaDamageMult: 1.5
  }, CFG.LATE || {});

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
      this.showDamage = true;        // всплывающие числа урона
      this.showTurretBonus = true;   // бейдж модификатора турелей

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
      this.turretMod = null;          // { key, name, shots } — выдаётся ящиком
      this.turretDamageBonus = 0;     // накопленная калибровка после тройного
      this.slowMode = false;          // танк стреляет замедлителем
      this.collectCap = this.collectCapFor(1);
      this.collectLeft = this.collectCap;   // сколько кристаллов ещё можно добыть
      this.lastCrateWave = -99;       // раунд последнего ящика
      this.cratesFound = 0;
      this.crate = null;              // ящик модификатора текущей волны
      this.crateNext = 'double';
      this.lavaMap = false;           // после 21-й волны включается лавовая карта
      this.baseShieldRepair = false;  // лечение щита доступно только с 6-й бронёй
      this.lastHitBy = new Map();
      this.lastHitTick = new Map();
      this._turretAim = new Map();
      this.stats = {
        kills: 0,
        collected: 0,
        built: 0,
        salvaged: 0,
        deaths: 0,
        wavesCleared: 0,
        crates: 0,
        slowed: 0,
        repairs: 0,
        collectors: 0,
        turretKills: 0,
        playerKills: 0,
        score: 0
      };

      const bx = W / 2;
      const by = H / 2;
      this.base = {
        type: 'base', team: 'player', x: bx, y: by, r: CFG.BASE.radius,
        hp: CFG.BASE.hp, maxHp: CFG.BASE.maxHp, alive: true,
        shieldActive: false, shield: 0, shieldMax: 0,
        hitFlash: 0, shieldFlash: 0,
        angle: -Math.PI / 2, turretAngle: -Math.PI / 2,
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

      // Регистрация «наследия», чтобы нижний ряд войск роя нёс себя с собой.
      this.makeTurret((bx - 72) / TILE, (by + 58) / TILE, true);
      this.selectedBuild = 'turret';
      this.toast('Соберите кристаллы и укрепите оборону', 'info');
    }

    /** Сколько кристаллов можно добыть за один раунд. */
    collectCapFor(wave) {
      if (wave >= 19) return 100;
      if (wave >= 8) return 50;
      if (wave >= 5) return 35;
      return 25;
    }

    /** Множитель урона выстрелов врагов: 18-я волна и лавовый сектор. */
    waveDamageMult(wave) {
      let m = wave >= LATE.damageWave ? LATE.damageMult : 1;
      if (wave >= LATE.lavaWave) m *= LATE.lavaDamageMult;
      return m;
    }

    /** Второй щит матки: появляется на лавовой карте после 21-й волны. */
    activateBaseShield() {
      const b = this.base;
      b.shieldActive = true;
      b.shieldMax = CFG.BASE.shieldHp;
      b.shield = b.shieldMax;
      b.shieldFlash = 18;
      this.baseShieldRepair = this.upgrades.armor >= 6;
    }

    canRepairShield() {
      return !!this.baseShieldRepair && this.base.shieldActive &&
        this.base.shield < this.base.shieldMax;
    }

    /**
     * Переход на вторую карту. Постройки остаются в старом секторе,
     * матка и танк переносятся в центр, экономика и прокачка сохраняются.
     */
    switchMap(theme) {
      const b = this.base;
      const p = this.player;
      const oldCrate = this.crate;
      this.seed = (this.seed + 0x9e3779b9 + this.waveIndex * 7919) >>> 0;
      this.map = new TH.GameMap(this.seed, { theme });
      this.spawnPulse = new Array(this.map.spawns.length).fill(0);
      this.spawnOrder = [];
      this.spawnCursor = 0;
      this.spawnQueue = [];
      if (oldCrate) oldCrate.alive = false;
      this.crate = null;
      this.entities = this.entities.filter(e => e === b || e === p);
      this.bullets = [];
      this.particles = [];
      this.rings = [];
      this.texts = [];
      this._turretAim = new Map();

      b.x = W / 2;
      b.y = H / 2;
      b.hitFlash = 0;
      b.shieldFlash = 0;
      p.x = W / 2;
      p.y = H / 2 + 82;
      p.bodyAngle = -Math.PI / 2;
      p.turretAngle = -Math.PI / 2;
      p.fireCd = 0;
      p.collectCd = 0;
      if (!p.alive) {
        p.alive = true;
        p.hp = p.maxHp;
        p.respawnTimer = 0;
        p.invuln = 60;
      }
      this.lavaMap = theme === 'lava';
      if (this.lavaMap) {
        this.activateBaseShield();
        this.toast('СЕКТОР 2: лавовая карта, второй щит и гранатомётчики', 'bad');
        this.ring(b.x, b.y, '#ff8a3c', 160, 60, 5);
        this.ring(b.x, b.y, '#8fd8ff', 110, 46, 4);
      }
      this.banner = {
        title: this.lavaMap ? 'СЕКТОР 2 · ЛАВА' : 'НОВЫЙ СЕКТОР',
        sub: this.lavaMap
          ? 'Карта изменена · щит 600 · враги с гранатами'
          : 'Карта изменена',
        timer: 300,
        maxTimer: 300,
        danger: true
      };
      this.shake = Math.max(this.shake, 16);
      TH.Audio.play('wave');
      if (TH.UI) TH.UI.update(this, true);
    }

    /** Урон по матке: сначала второй щит, затем корпус. */
    damageBase(amount) {
      const b = this.base;
      if (!b.alive) return 0;
      let dmg = Math.max(0, amount);
      if (b.shieldActive && b.shield > 0) {
        const absorbed = Math.min(b.shield, dmg);
        b.shield -= absorbed;
        dmg -= absorbed;
        b.shieldFlash = 10;
        this.burst(b.x, b.y, '#8fd8ff', 6, 2.4, 2, 18);
        this.shake = Math.max(this.shake, 3);
        if (b.shield <= 0) {
          b.shield = 0;
          this.toast('Щит матки пробит!', 'bad');
          this.ring(b.x, b.y, '#8fd8ff', 74, 34, 3);
          TH.Audio.play('baseHit');
        }
      }
      if (dmg > 0) {
        b.hp -= dmg;
        b.hitFlash = 8;
        this.baseFlash = 8;
      }
      this.shake = Math.max(this.shake, 8);
      return dmg;
    }

    start() {
      if (this.phase === 'won' || this.phase === 'lost') {
        this.reset((Math.random() * 0x7fffffff) | 0);
      }
      this.phase = 'prep';
      this.paused = false;
      this.waveIndex = 0;
      this.waveTimer = CFG.PREP_TIME * 60;
      this.collectCap = this.collectCapFor(1);
      this.collectLeft = this.collectCap;
      this.banner = { title: 'ПОДГОТОВКА', sub: 'Волна 1 через ' + Math.round(CFG.PREP_TIME) + ' сек', timer: 170, maxTimer: 170 };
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
        if (code === 'Digit7' || code === 'Numpad7') this.repairAction();
        if (code === 'Digit8' || code === 'Numpad8') this.collectorAction();
        if (code === 'KeyQ' || code === 'Digit9' || code === 'Numpad9') this.toggleSlow();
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
      if (this.base.hitFlash > 0) this.base.hitFlash--;
      if (this.base.shieldFlash > 0) this.base.shieldFlash--;
      for (let i = 0; i < this.spawnPulse.length; i++) {
        if (this.spawnPulse[i] > 0) this.spawnPulse[i]--;
      }
      if (this.banner) {
        this.banner.timer--;
        if (this.banner.timer <= 0) this.banner = null;
      }

      this.updateTimers();
      this.updateCrate();
      this.updatePlayer();
      this.updateBaseDefense();
      this.updateTurrets();
      this.updateDrones();
      this.updateRepairmen();
      this.updateCollectors();
      this.updateEnemies();
      this.updateBullets();
      this.updateEffects();
      this.cleanup();

      // Потерянные танки роя: расталкиваем и снимаем зависание.
      this._unstickTimer = (this._unstickTimer || 0) + 1;
      if (this._unstickTimer % 45 === 0) this.relieveStuckEnemies();

      // Волна отбита, даже если всё поле чужих пуль не успело догореть.
      this.checkWaveCleared();

      // Предохранитель от «последнего застрявшего врага»: если на поле
      // никого не осталось и пуля роя летит больше 12 секунд — гасим.
      const enemiesAlive = this.entities.some(e => e.type === 'enemy' && e.alive);
      if (!enemiesAlive && this.bullets.some(b => b.team === 'enemy')) {
        this._orphanBulletTicks = (this._orphanBulletTicks || 0) + 1;
        if (this._orphanBulletTicks > 720) {
          this.bullets = this.bullets.filter(b => b.team !== 'enemy');
          this._orphanBulletTicks = 0;
        }
      } else {
        this._orphanBulletTicks = 0;
      }

      // Точка невозврата.
      if (this.base.hp <= 0 && this.base.alive) {
        this.base.alive = false;
        this.finish(false);
      }
    }

    checkWaveCleared() {
      if (this.phase !== 'wave') return false;
      if (this.spawnQueue.length) return false;
      const enemiesLeft = this.entities.filter(e => e.type === 'enemy' && e.alive).length;
      if (enemiesLeft > 0) return false;
      // Ящик бонуса не держит волну: он временный, но живёт до следующей волны.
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
      return true;
    }

    updateCrate() {
      const c = this.crate;
      if (!c || !c.alive) return;
      if (c.spawnFade > 0) c.spawnFade--;
      if (c.hitFlash > 0) c.hitFlash--;
    }

    updateTimers() {
      if (this.phase === 'prep') {
        this.waveTimer--;
        if (this.waveTimer <= 0) this.startWave();
      } else if (this.phase === 'wave') {
        while (this.spawnQueue.length && this.spawnQueue[0].at <= this.tick) {
          const item = this.spawnQueue.shift();
          this.spawnEnemy(item.type, { hpScale: item.hpScale, bossName: item.bossName });
        }
        if (this.tick > 30) this.checkWaveCleared();
      } else if (this.phase === 'cleared') {
        this.clearTimer--;
        if (this.clearTimer <= 0) {
          if (this.waveIndex >= CFG.WAVES.length - 1) {
            this.finish(true);
          } else {
            this.waveIndex++;
            this.collectCap = this.collectCapFor(this.waveIndex + 1);
            this.collectLeft = this.collectCap;
            const jumped = this.waveIndex === LATE.lavaWave - 1 && !this.lavaMap;
            if (jumped) this.switchMap('lava');
            this.phase = 'prep';
            this.waveTimer = CFG.BETWEEN_WAVES * 60;
            // Баннер перехода важнее обычного: игрок должен увидеть смену карты.
            this.banner = jumped
              ? {
                title: 'СЕКТОР 2 · ЛАВА',
                sub: 'Волна ' + (this.waveIndex + 1) + ' · щит 600 · гранатомётчики',
                timer: 300,
                maxTimer: 300,
                danger: true
              }
              : {
                title: 'ВОЛНА ' + (this.waveIndex + 1),
                sub: 'через ' + Math.round(CFG.BETWEEN_WAVES) + ' сек',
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

      if (p.collectCd <= 0 && this.collectLeft > 0) {
        const t = this.map.tileAtPixel(p.x, p.y);
        if (t && t.tile.type === T.CRYSTAL) {
          const got = this.map.takeCrystal(t.x, t.y);
          if (got) {
            const gain = Math.min(got * CFG.ECONOMY.crystalTick, this.collectLeft);
            this.resources += gain;
            this.stats.collected += gain;
            this.collectLeft -= gain;
            this.stats.score += 1;
            p.collectCd = CFG.ECONOMY.crystalTick;
            const cx = t.x * TILE + TILE / 2;
            const cy = t.y * TILE + TILE / 2;
            this.addText(cx, cy - 12, '+' + gain, '#89f7ff', 12);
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
      // Режим замедлителя: снаряд с импульсом-тормозом.
      if (this.slowMode) {
        this.shootSlow();
        return;
      }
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
        kind: 'player',
        source: 'player'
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
      // Броня: −7% урона за уровень, потолок 50% на 8-м уровне.
      const reduction = Math.min(0.5, this.upgrades.armor * 0.07);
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
        if (!e.alive) continue;
        if (e.type === 'wall' || e.type === 'turret' || e.type === 'base' ||
          e.type === 'drone' || e.type === 'crate') {
          if (U.dist(x, y, e.x, e.y) < e.r + def.radius + 2) {
            return { ok: false, reason: 'Слишком тесно' };
          }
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
      if (!def) return;
      if (key === 'repair') {
        this.spawnRepairman(def);
        return;
      }
      if (key === 'collector') {
        this.spawnCollector(def);
        return;
      }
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
        this.baseShieldRepair = this.upgrades.armor >= 6;
        if (this.baseShieldRepair && this.base.shieldActive) {
          this.toast('Защита 6: ремонтник может лечить щит матки', 'good');
        }
      }
      this.addText(this.player.x, this.player.y - 30, def.name.toUpperCase() + ' +', '#ffe08a', 13);
      this.ring(this.player.x, this.player.y, '#ffe08a', 42, 26, 2);
      TH.Audio.play('upgrade');
      const nowDamage = CFG.PLAYER.damage + this.upgrades.damage * 4;
      this.toast(kind === 'damage'
        ? 'Урон выстрела: ' + nowDamage + ' (−' + cost + ')'
        : def.name + ' улучшен за ' + cost, 'good');
    }

    /**
     * Кнопка «Замедлитель»: включает/выключает слоу-снаряды танка.
     * Попадание накладывает на врага −65% к скорости движения и стрельбы.
     */
    toggleSlow() {
      if (!this.isActive()) return false;
      this.slowMode = !this.slowMode;
      if (TH.UI && TH.UI.setSlow) TH.UI.setSlow(this.slowMode);
      if (this.slowMode) {
        this.toast('Замедлитель: попадания тормозят рой на 65%', 'good');
        this.ring(this.player.x, this.player.y, '#8fd8ff', 46, 26, 2);
      } else {
        this.toast('Обычные снаряды', 'info');
      }
      TH.Audio.play('click');
      return this.slowMode;
    }

    /** Чем стреляет танк: обычный снаряд или замедлитель. */
    shootSlow() {
      const p = this.player;
      const dmg = (CFG.PLAYER.damage + this.upgrades.damage * 4) * CFG.SLOW.mult;
      const muzzle = this.muzzlePoint(p, 21);
      this.spawnBullet({
        x: muzzle.x,
        y: muzzle.y,
        angle: p.turretAngle + (Math.random() - 0.5) * 0.02,
        speed: CFG.PLAYER.bulletSpeed * 0.8,
        damage: dmg,
        team: 'player',
        ownerId: p.id || 'player',
        color: '#8fd8ff',
        radius: 3.4,
        kind: 'player',
        source: 'player',
        slow: true
      });
      p.fireCd = Math.max(6, CFG.PLAYER.fireCd - this.upgrades.damage * 0.7);
      p.tread += 0.2;
      this.burst(muzzle.x, muzzle.y, '#b9ecff', 5, 2.4, 2.2, 12);
      this.shake = Math.max(this.shake, 0.9);
      TH.Audio.play('slow');
    }

    /** Выстрел слоу-снаряда подорвался: замедляем врагов рядом. */
    _slowBurst(b) {
      const r = CFG.SLOW.radius || 46;
      this.ring(b.x, b.y, '#8fd8ff', r * 1.6, 18, 2);
      this.burst(b.x, b.y, '#bfeaff', 9, 2.2, 2, 18);
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'enemy') continue;
        if (U.dist(b.x, b.y, e.x, e.y) <= r + e.r) this.applySlow(e, CFG.SLOW.duration);
      }
    }

    applySlow(e, ticks) {
      const until = this.tick + ticks;
      if (!e.slowUntil || until > e.slowUntil) e.slowUntil = until;
      e.slowPulse = 12;
      if (!e.slowedOnce) {
        e.slowedOnce = true;
        this.stats.slowed++;
      }
    }

    /** Коэффициент скорости врага: 1 или 0.35 под замедлителем. */
    enemySpeedFactor(e) {
      if (e.slowUntil && e.slowUntil > this.tick) {
        if (!e.slowUntilTick || e.slowUntilTick !== e.slowUntil) {
          e.slowUntilTick = e.slowUntil;
        }
        return CFG.SLOW.factor;
      }
      return 1;
    }

    /**
     * Мини-волна слабых танков по зову: 6 штук вокруг якоря.
     * Зовут и боссы, и каждая волна босса.
     */
    spawnMiniWave(anchor, count) {
      const alive = this.entities.filter(e => e.alive && e.type === 'enemy').length;
      if (alive > 42) return 0;
      const n = count || 6;
      let made = 0;
      for (let i = 0; i < n * 3 && made < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = 48 + Math.random() * 44;
        const x = anchor.x + Math.cos(a) * d;
        const y = anchor.y + Math.sin(a) * d;
        if (!this.map.canOccupyPixel(x, y, 9) || !this.canOccupy({ r: 7 }, x, y)) continue;
        this._spawnEnemyAt('mini', x, y);
        made++;
      }
      if (made > 0) {
        this.ring(anchor.x, anchor.y, '#ff6fae', 90, 28, 2);
        TH.Audio.play('wave');
      }
      return made;
    }

    _spawnEnemyAt(type, x, y) {
      const e = this._makeEnemy(type, x, y, {});
      this.entities.push(e);
      this.burst(x, y, '#ff9ad0', 6, 2.2, 1.8, 18);
      return e;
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
          speed: this.slowMode ? 10 * 0.8 : 10,
          damage: 11 * (this.slowMode ? CFG.SLOW.mult : 1),
          team: 'player', ownerId: b,
          color: this.slowMode ? '#a8d8ff' : '#a8fbff', radius: this.slowMode ? 3.6 : 3.1,
          kind: 'base', source: 'base',
          slow: this.slowMode
        });
        b.fireCd = 52;
        b.muzzleFlash = 8;
        this.burst(muzzle.x, muzzle.y, '#c7feff', 4, 2.2, 2, 12);
        TH.Audio.play('shoot');
      }
    }

    updateTurrets() {
      const mod = this.turretMod;
      const shots = mod ? mod.shots : 1;
      const perShot = mod ? mod.mult : 1;
      this._turretAim = new Map();
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'turret') continue;
        if (e.fireCd > 0) e.fireCd--;
        if (e.hitFlash > 0) e.hitFlash--;
        if (e.builtFlash > 0) e.builtFlash--;
        const target = this.nearestEnemy(e.x, e.y, CFG.BUILD.turret.range);
        if (!target) continue;
        const desired = U.angleTo(e.x, e.y, target.x, target.y);
        e.angle = U.rotateTowards(e.angle, desired, 0.2);
        this._turretAim.set(e, e.angle);
        if (Math.abs(U.angleDiff(e.angle, desired)) < 0.16 && e.fireCd <= 0) {
          const muzzle = this.muzzlePoint(e, 18);
          for (let i = 0; i < shots; i++) {
            const a = e.angle + (i - (shots - 1) / 2) * 0.13;
            this.spawnBullet({
              x: muzzle.x, y: muzzle.y, angle: a,
              speed: 9, damage: CFG.BUILD.turret.damage * perShot * (1 + this.turretDamageBonus) * (this.slowMode ? CFG.SLOW.mult : 1),
              team: 'player', ownerId: e.id || ('turret' + e.x + e.y),
              color: this.slowMode ? '#9fd4ff' : '#8ef2ff',
              radius: this.slowMode ? 2.8 : 2.4,
              kind: 'turret', source: 'turret', slow: this.slowMode
            });
          }
          e.fireCd = CFG.BUILD.turret.fireCd;
          this.burst(muzzle.x, muzzle.y, mod ? '#ffd88a' : '#9ef5ff', 3 + shots, 1.8, 1.8, 9);
          TH.Audio.play('shoot');
        }
      }
    }

    /* ------------------------------------------------------------------ */
    /*  Ремонтник и сборщик                                                */
    /* ------------------------------------------------------------------ */

    /** Ближайшая нуждающаяся в ремонте цель: матка, барьеры, турели. */
    findRepairTarget(from) {
      let best = null;
      let bestD = Infinity;
      const consider = (e, weight, allowFullHp) => {
        if (!e || !e.alive) return;
        if (!allowFullHp && e.hp >= e.maxHp) return;
        const d = U.dist(from.x, from.y, e.x, e.y) + (weight || 0);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      };
      consider(this.base, -40);
      if (this.base.alive && this.base.shieldActive &&
        this.upgrades.armor >= 6 && this.base.shield < this.base.shieldMax &&
        this.base.hp >= this.base.maxHp) {
        // Корпус цел, но щит повреждён — ремонтнику есть работа.
        consider(this.base, -40, true);
      }
      for (const e of this.entities) {
        if (!e.alive || e.team !== 'player') continue;
        if (e.type === 'wall') consider(e, 0);
        else if (e.type === 'turret') consider(e, 30);
      }
      // Бонусный ящик ремонтник не чинит: его добывают выстрелами.
      return best;
    }

    updateRepairmen() {
      const cfg = CFG.REPAIR;
      for (const r of this.entities) {
        if (!r.alive || r.type !== 'repairman') continue;
        if (r.hitFlash > 0) r.hitFlash--;
        if (r.builtFlash > 0) r.builtFlash--;
        if (r.life > 0) {
          r.life--;
          if (r.life <= 0) {
            this.explosion(r.x, r.y, 14, '#ffd166');
            r.alive = false;
            this.toast('Ремонтник отработал смену', 'info');
            continue;
          }
        }

        if (r.pathTimer > 0) r.pathTimer--;

        const target = this.findRepairTarget(r);
        if (!target) {
          // Чинить нечего — кружит у матки и ждёт заявки.
          const a = this.tick * 0.01 + (r.slot || 0);
          const ax = this.base.x + Math.cos(a) * 78;
          const ay = this.base.y + Math.sin(a) * 78;
          this._followPathTo(r, ax, ay, cfg.speed, false);
          r.targetState = null;
          continue;
        }

        const d = U.dist(r.x, r.y, target.x, target.y);
        const reach = target.r + r.r + cfg.range;
        if (d > reach) {
          // Идём по A*-маршруту: прямой ход застревает на кирпичах и углах.
          this._followPathTo(r, target.x, target.y, cfg.speed, true);
          r.tube = 0;
          r.targetState = null;
        } else {
          r.tube = Math.min(1, (r.tube || 0) + 0.08);
          r.bodyAngle = U.rotateTowards(r.bodyAngle, U.angleTo(r.x, r.y, target.x, target.y), 0.2);
          r.targetState = target;
          const heal = cfg.hpPerTick * (1 + (target === this.base ? 0.5 : 0));
          const shieldTarget = target === this.base && this.canRepairShield();
          const shieldHeal = shieldTarget ? heal * cfg.shieldHealMult : 0;
          // Ремонт платный: 0.5 кристалла за каждые 5 HP/щита.
          const cost = (shieldTarget ? shieldHeal : heal) * cfg.costPerHp;
          if (this.resources >= cost) {
            this.resources -= cost;
            if (shieldTarget) {
              this.base.shield = Math.min(this.base.shieldMax, this.base.shield + shieldHeal);
              this.base.shieldFlash = 8;
            } else {
              target.hp = Math.min(target.maxHp, target.hp + heal);
            }
          } else if (!this._repairWarn || this.tick - this._repairWarn > 180) {
            this._repairWarn = this.tick;
            this.toast('Ремонтнику не хватает ресурса', 'bad');
          }
          if (Math.random() < 0.18) {
            this.burst(
              target.x + (Math.random() - 0.5) * target.r * 1.4,
              target.y - target.r * 0.4,
              '#8dffb0', 2, 1.2, 1.6, 18
            );
          }
        }
      }
    }

    updateCollectors() {
      const cfg = CFG.COLLECTOR;
      for (const c of this.entities) {
        if (!c.alive || c.type !== 'collector') continue;
        if (c.hitFlash > 0) c.hitFlash--;
        if (c.builtFlash > 0) c.builtFlash--;
        if (c.collectCd > 0) c.collectCd--;
        if (c.pathTimer > 0) c.pathTimer--;

        // Лимит раунда выбран — сборщик возвращается к матке.
        if (this.collectLeft <= 0) {
          const a = this.tick * 0.008 + (c.slot || 0) * 2.1;
          this._stepUnit(c, this.base.x + Math.cos(a) * 110, this.base.y + Math.sin(a) * 110, cfg.speed);
          continue;
        }

        // Кристалл под гусеницами или в соседней клетке — берём сразу.
        if (c.collectCd <= 0 && this._collectAt(c)) continue;
        if (c.collectCd <= 0 && this._scoopNeighbor(c)) {
          c.path = null;
          continue;
        }

        if (!c.target || !c.targetTiles || !c.targetTiles.length) this._assignCollectorTarget(c);
        if (!c.targetTiles || !c.targetTiles.length) {
          // Кристаллы кончились: патрулируем вокруг матки.
          const a = this.tick * 0.008 + (c.slot || 0) * 2.1;
          this._stepUnit(c, this.base.x + Math.cos(a) * 150, this.base.y + Math.sin(a) * 150, cfg.speed);
          continue;
        }

        const goal = c.targetTiles[0];
        const gx = goal.x * TILE + TILE / 2;
        const gy = goal.y * TILE + TILE / 2;
        if (U.dist(c.x, c.y, gx, gy) < TILE * 0.9) {
          // Стоим на цели, но подобрать не вышло — берём другую жилу.
          c.targetTiles = [];
          c.target = null;
          continue;
        }
        // Идём по A*-маршруту: прямой ход застревает на кирпичах.
        if (!c.path || !c.path.length || c.pathTimer <= 0 || (c.bump || 0) > 12) {
          c.path = this.map.findPath(
            Math.floor(c.x / TILE), Math.floor(c.y / TILE), goal.x, goal.y, 1200,
            { avoidBricks: true }
          );
          c.pathIndex = 0;
          c.pathTimer = 110;
          c.bump = 0;
        }
        let stepX = gx;
        let stepY = gy;
        if (c.path && c.path.length) {
          while (c.pathIndex < c.path.length - 1) {
            const wp = c.path[c.pathIndex];
            if (U.dist(c.x, c.y, wp.x * TILE + TILE / 2, wp.y * TILE + TILE / 2) < 10) c.pathIndex++;
            else break;
          }
          const wp = c.path[Math.min(c.pathIndex, c.path.length - 1)];
          stepX = wp.x * TILE + TILE / 2;
          stepY = wp.y * TILE + TILE / 2;
        }
        this._stepUnit(c, stepX, stepY, cfg.speed, true);
      }
    }

    /** Подбор кристалла под гусеницами (сборщик, танк — по одной грануле). */
    _collectAt(unit) {
      const ti = this.map.tileAtPixel(unit.x, unit.y);
      if (!ti || ti.tile.type !== T.CRYSTAL) return false;
      return this._scoop(unit, ti);
    }

    /**
     * Сборщик берёт кристалл из соседней клетки: к центру кристалла
     * не заехать — он стоит вплотную к стене.
     */
    _scoopNeighbor(unit) {
      const c = unit.r + TILE * 0.42 + 4;
      const cx = Math.floor(unit.x / TILE);
      const cy = Math.floor(unit.y / TILE);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tile = this.map.get(cx + dx, cy + dy);
          if (!tile || tile.type !== T.CRYSTAL) continue;
          const tx = (cx + dx) * TILE + TILE / 2;
          const ty = (cy + dy) * TILE + TILE / 2;
          const nx = U.clamp(unit.x, tx - TILE / 2, tx + TILE / 2);
          const ny = U.clamp(unit.y, ty - TILE / 2, ty + TILE / 2);
          if (U.dist2(unit.x, unit.y, nx, ny) <= c * c) {
            this._scoop(unit, { x: cx + dx, y: cy + dy, tile });
            return true;
          }
        }
      }
      return false;
    }

    _scoop(unit, ti) {
      if (this.collectLeft <= 0) return false;
      const taken = this.map.takeCrystal(ti.x, ti.y);
      if (!taken) return false;
      // Сборщик забирает сразу горсть, танк — гранулу.
      let extra = 0;
      if (unit.type === 'collector' && this.collectLeft > taken * CFG.ECONOMY.crystalTick) {
        const ti2 = this.map.tileAtPixel(ti.x * TILE + TILE / 2, ti.y * TILE + TILE / 2);
        if (ti2 && ti2.tile.type === T.CRYSTAL) extra = 1;
        if (extra && this.map.takeCrystal(ti.x, ti.y)) extra = 1;
        else extra = 0;
      }
      const value = Math.max(1, taken + extra) * CFG.ECONOMY.crystalTick;
      const gain = Math.min(value, this.collectLeft);
      this.resources += gain;
      this.collectLeft -= gain;
      this.stats.collected += gain;
      const cx = ti.x * TILE + TILE / 2;
      const cy = ti.y * TILE + TILE / 2;
      this.addText(cx, cy - 10, '+' + gain, '#89f7ff', 10);
      this.burst(cx, cy, '#5ff0ff', 5, 2, 2, 18);
      TH.Audio.play('collect');
      unit.work = this.tick;
      if (unit.type === 'collector') unit.collectCd = 14;
      return true;
    }

    /** Выбрать ближайшую жилу кристаллов для сборщика. */
    _assignCollectorTarget(c) {
      c.pathTimer = 20;
      const from = c.x / TILE;
      const fromY = c.y / TILE;
      const tiles = this.map.nearbyCrystals(Math.floor(from), Math.floor(fromY), 22);
      if (!tiles.length) {
        c.targetTiles = [];
        return null;
      }
      tiles.sort((a, b) => U.dist2(a.x * TILE, a.y * TILE, c.x, c.y) - U.dist2(b.x * TILE, b.y * TILE, c.x, c.y));
      const path = [];
      for (const t of tiles.slice(0, 8)) {
        const p = this.map.findPath(Math.floor(from), Math.floor(fromY), t.x, t.y, 1200,
          { avoidBricks: true });
        if (p && p.length) {
          path.push(t);
          break;
        }
      }
      c.targetTiles = path.length ? path : [tiles[0]];
      c.target = c.targetTiles[0];
      c.path = null;
      c.pathIndex = 0;
      c.pathTimer = 0;
      return c.target;
    }

    /** Шаг юнита к точке: по прямой, при упоре — вокруг. */
    _stepUnit(unit, tx, ty, speed, separate) {
      let dx = tx - unit.x;
      let dy = ty - unit.y;
      const d = Math.hypot(dx, dy);
      if (d < 2) return false;

      // Сторож застревания: если юнит «едет», но три секунды стоит на
      // месте — уходим в объезд, а не скребёмся в препятствие.
      this._watchUnit(unit);
      if (unit.detourUntil && unit.detourUntil > this.tick) {
        const a = unit.detourAngle;
        if (this.moveEntity(unit, Math.cos(a) * speed, Math.sin(a) * speed)) {
          unit.tread = (unit.tread || 0) + speed;
          unit.bodyAngle = U.rotateTowards(unit.bodyAngle, a, 0.22);
          return true;
        }
        unit.detourUntil = 0;
      }

      dx /= d;
      dy /= d;
      if (separate) {
        for (const o of this.entities) {
          if (o === unit || !o.alive || o.team !== 'player') continue;
          if (o.type !== 'turret' && o.type !== 'wall' && o.type !== 'drone' &&
            o.type !== 'collector' && o.type !== 'repairman') continue;
          const od = U.dist(unit.x, unit.y, o.x, o.y);
          const minD = unit.r + o.r + 6;
          if (od > 0.01 && od < minD) {
            dx += (unit.x - o.x) / od * 0.6;
            dy += (unit.y - o.y) / od * 0.6;
          }
        }
        const nl = Math.hypot(dx, dy) || 1;
        dx /= nl;
        dy /= nl;
      }
      const moved = this.moveEntity(unit, dx * speed, dy * speed);
      if (moved) {
        unit.tread = (unit.tread || 0) + speed;
        unit.bodyAngle = U.rotateTowards(unit.bodyAngle, Math.atan2(dy, dx), 0.22);
        unit.bump = Math.max(0, (unit.bump || 0) - 1);
      } else {
        unit.bump = (unit.bump || 0) + 1;
        // Скользим по стене к цели, чтобы не застрять на углу.
        const slide = [Math.PI / 2, -Math.PI / 2, Math.PI / 3, -Math.PI / 3];
        const base = Math.atan2(dy, dx);
        for (const s of slide) {
          const a = base + s;
          if (this.moveEntity(unit, Math.cos(a) * speed, Math.sin(a) * speed)) {
            unit.tread = (unit.tread || 0) + speed;
            break;
          }
        }
      }
      return moved;
    }

    /**
     * Сторож застревания для ремонтника, сборщика и дронов.
     * Если юнит движется, но за 3 секунды (180 тиков) не сдвинулся
     * даже на 10 px — сбрасываем маршрут и уходим в объезд.
     */
    _watchUnit(unit) {
      if (unit._stillX === undefined) {
        unit._stillX = unit.x;
        unit._stillY = unit.y;
        unit._stillTicks = 0;
      }
      if (U.dist(unit.x, unit.y, unit._stillX, unit._stillY) > 10) {
        unit._stillX = unit.x;
        unit._stillY = unit.y;
        unit._stillTicks = 0;
        return false;
      }
      unit._stillTicks = (unit._stillTicks || 0) + 1;
      if (unit._stillTicks < 180) return false;

      // Три секунды на месте: новый маршрут и объезд в свободную сторону.
      unit._stillTicks = 0;
      unit._stillX = unit.x;
      unit._stillY = unit.y;
      unit.path = null;
      unit.pathIndex = 0;
      unit.pathTimer = 0;
      unit.bump = 0;

      const baseA = (unit.bodyAngle === undefined ? 0 : unit.bodyAngle);
      const sides = [Math.PI / 2, -Math.PI / 2, Math.PI / 3, -Math.PI / 3, Math.PI];
      let chosen = baseA + Math.PI / 2;
      let bestGap = -1;
      for (const s of sides) {
        const a = baseA + s;
        // Ищем направление, где есть свободное место подальше.
        let gap = 0;
        for (let step = 10; step <= 40; step += 10) {
          if (!this.canOccupy(unit, unit.x + Math.cos(a) * step, unit.y + Math.sin(a) * step)) break;
          gap = step;
        }
        if (gap > bestGap) {
          bestGap = gap;
          chosen = a;
        }
      }
      unit.detourAngle = chosen;
      unit.detourUntil = this.tick + 90;
      if (unit.type === 'collector') unit.targetTiles = [];
      return true;
    }

    /**
     * Движение к точке по A*-маршруту: обходим кирпичи и сталь.
     * Если маршрута нет — идём напрямую (например, к барьеру вплотную).
     */
    _followPathTo(unit, tx, ty, speed, separate) {
      if (!unit.path || !unit.path.length || unit.pathTimer <= 0 || (unit.bump || 0) > 12) {
        unit.path = this.map.findPath(
          Math.floor(unit.x / TILE), Math.floor(unit.y / TILE),
          U.clamp(Math.floor(tx / TILE), 0, CFG.COLS - 1),
          U.clamp(Math.floor(ty / TILE), 0, CFG.ROWS - 1),
          1400,
          // Ремонтник и сборщик не стреляют — кирпич для них стена.
          { avoidBricks: true }
        );
        unit.pathIndex = 0;
        unit.pathTimer = 110;
        unit.bump = 0;
      }
      let sx = tx;
      let sy = ty;
      if (unit.path && unit.path.length) {
        while (unit.pathIndex < unit.path.length - 1) {
          const wp = unit.path[unit.pathIndex];
          if (U.dist(unit.x, unit.y, wp.x * TILE + TILE / 2, wp.y * TILE + TILE / 2) < 10) unit.pathIndex++;
          else break;
        }
        const wp = unit.path[Math.min(unit.pathIndex, unit.path.length - 1)];
        sx = wp.x * TILE + TILE / 2;
        sy = wp.y * TILE + TILE / 2;
      }
      return this._stepUnit(unit, sx, sy, speed, separate);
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
              speed: 9.5, damage: (CFG.BUILD.drone.damage + this.upgrades.damage * 2) * (this.slowMode ? CFG.SLOW.mult : 1),
              team: 'player', ownerId: d.id || ('drone' + d.x + d.y),
              color: this.slowMode ? '#9fd4ff' : '#86f6d2', radius: this.slowMode ? 2.8 : 2.2,
              kind: 'drone', source: 'drone', slow: this.slowMode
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

    spawnEnemy(type, opts) {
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
      const e = this._makeEnemy(type, px, py, opts || {});
      this.entities.push(e);
      this.spawnPulse[spawn.id] = 34;
      this.ring(px, py, def.color, 40, 26, 2.5);
      this.burst(px, py, def.color, 8, 2.6, 2, 22);

      // После 21-й волны каждый танк идёт с одним пехотинцем-гранатомётчиком.
      if (type !== 'mini' && type !== 'grenadier' &&
        this.waveIndex + 1 >= LATE.escortFromWave) {
        const side = Math.random() < 0.5 ? 1 : -1;
        const spots = [
          [side * (def.radius + 12), 0],
          [-side * (def.radius + 12), 0],
          [0, def.radius + 12],
          [0, -(def.radius + 12)],
          [side * (def.radius + 6), 12],
          [-side * (def.radius + 6), -12]
        ];
        let gx = px;
        let gy = py;
        for (const [ox, oy] of spots) {
          const nx = U.clamp(px + ox, 24, W - 24);
          const ny = U.clamp(py + oy, 24, H - 24);
          if (this.canOccupy({ r: 6 }, nx, ny)) {
            gx = nx;
            gy = ny;
            break;
          }
        }
        const escort = this._makeEnemy('grenadier', gx, gy, {});
        escort.spawnFade = 30;
        this.entities.push(escort);
      }
    }

    _makeEnemy(type, x, y, opts) {
      const def = CFG.ENEMY_TYPES[type];
      opts = opts || {};
      const scale = (1 + this.waveIndex * 0.045) * (opts.hpScale || 1);
      return {
        type: 'enemy', team: 'enemy', enemyType: type,
        name: opts.bossName || def.name,
        x, y, r: def.radius,
        hp: Math.round(def.hp * scale), maxHp: Math.round(def.hp * scale),
        speed: def.speed, damage: def.damage, range: def.range,
        fireCd: 30 + Math.floor(Math.random() * def.fireCd),
        bulletSpeed: def.bulletSpeed, bounty: def.bounty, score: def.score,
        color: def.color, accent: def.accent, boss: !!def.boss,
        armor: def.armor || 0,
        summonCd: def.spawnMinions ? 240 + Math.floor(Math.random() * 120) : 0,
        alive: true,
        bodyAngle: U.angleTo(x, y, this.base.x, this.base.y),
        turretAngle: U.angleTo(x, y, this.base.x, this.base.y),
        path: null, pathIndex: 0, pathTimer: Math.floor(Math.random() * 20),
        hitFlash: 0, spawnFade: 30, stuck: 0, tread: 0,
        lastX0: x, lastY0: y,
        slowUntil: 0, slowPulse: 0,
        shots: 0, wobble: Math.random() * Math.PI * 2
      };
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
          this.spawnQueue.push({
            type: group.type,
            at,
            hpScale: group.hpScale,
            bossName: group.bossName
          });
          at += group.gap;
        }
        at += 26;
      }
      this.spawnQueue.sort((a, b) => a.at - b.at);
      // С волной может появиться ящик: не чаще раза в два раунда.
      this.crate = null;
      const prev = this.entities.filter(e => e.type === 'crate' && e.alive);
      for (const c of prev) c.alive = false;
      const waveNo = this.waveIndex + 1;
      if (waveNo >= CFG.CRATE.minWave && this.waveIndex - this.lastCrateWave >= CFG.CRATE.gap) {
        if (Math.random() < CFG.CRATE.chance) {
          this.spawnBonusCrate();
          this.lastCrateWave = this.waveIndex;
        }
      }
      this.banner = {
        title: 'ВОЛНА ' + (this.waveIndex + 1) + ' / ' + CFG.WAVES.length,
        sub: cfg.title + (waveNo === LATE.damageWave ? ' · атака +25%' : ''),
        timer: 190,
        maxTimer: 190,
        danger: true
      };
      this.toast('Волна ' + (this.waveIndex + 1) + ': ' + cfg.title +
        (waveNo === LATE.damageWave ? ' — выстрелы врагов +25%' : ''), 'bad');
      TH.Audio.play('wave');
      this.shake = Math.max(this.shake, 5);
    }

    /* ------------------------------------------------------------------ */
    /*  Ящик с модификатором турелей                                       */
    /* ------------------------------------------------------------------ */

    /**
     * Ящик ставится в кольцо вокруг матки — его видно из обороны и
     * можно достать огнём, не уезжая на край карты.
     */
    spawnBonusCrate() {
      if (this.crate && this.crate.alive) this.crate.alive = false;
      const mod = this._nextMod();
      const ring = [7.2, 8.4, 6.2, 9.4, 5.6];
      let sx = this.base.x;
      let sy = this.base.y + 7.2 * TILE;
      let found = false;
      for (const dist of ring) {
        for (let i = 0; i < 20; i++) {
          // Золотое сечение: ящик не появляется в одной и той же точке.
          const a = this.waveIndex * 2.399963 + i * 0.314;
          const cx = this.base.x + Math.cos(a) * dist * TILE;
          const cy = this.base.y + Math.sin(a) * dist * TILE;
          if (cx < 40 || cy < 40 || cx > W - 40 || cy > H - 40) continue;
          if (!this.map.canOccupyPixel(cx, cy, CFG.CRATE.radius + 6)) continue;
          let busy = false;
          for (const e of this.entities) {
            if (!e.alive || e === this.player || e === this.base) continue;
            if (e.type === 'enemy' || e.type === 'wall' || e.type === 'turret') {
              if (U.dist(cx, cy, e.x, e.y) < e.r + CFG.CRATE.radius + 10) { busy = true; break; }
            }
          }
          if (busy) continue;
          sx = cx;
          sy = cy;
          found = true;
          break;
        }
        if (found) break;
      }
      const crate = {
        type: 'crate', team: 'enemy', x: sx, y: sy, r: CFG.CRATE.radius,
        hp: CFG.CRATE.hp, maxHp: CFG.CRATE.hp, alive: true,
        mod: mod.key, modName: mod.name, modColor: mod.color,
        hitFlash: 0, spawnFade: 40, pulses: 0
      };
      this.crate = crate;
      this.entities.push(crate);
      this.crateNext = mod.key;
      this.ring(sx, sy, mod.color, 60, 40, 3);
      this.burst(sx, sy, mod.color, 14, 3.2, 2.4, 26);
      this.toast('Ящик «' + mod.name + '»: собейте — турели получат бонус', 'info');
    }

    _nextMod() {
      const mods = CFG.TURRET_MODS;
      const byKey = (k) => mods.find(m => m.key === k);
      if (!this.turretMod) return byKey('double');
      if (this.turretMod.key === 'double') return byKey('triple');
      // После тройного — только усиление, не откат к двойному.
      return byKey('calibration');
    }

    /** Ящик разрушен: модификатор уходит на все турели. */
    breakCrate(crate) {
      if (!crate.alive) return;
      crate.alive = false;
      const mod = CFG.TURRET_MODS.find(m => m.key === crate.mod) || CFG.TURRET_MODS[0];
      if (mod.key === 'calibration') {
        this.turretDamageBonus = (this.turretDamageBonus || 0) + (mod.bonus || 0.12);
      } else {
        this.turretMod = { key: mod.key, name: mod.name, color: mod.color, shots: mod.shots, mult: mod.mult };
      }
      this.resources += CFG.CRATE.bounty;
      this.stats.crates++;
      this.stats.score += 80;
      this.explosion(crate.x, crate.y, 30, crate.modColor);
      this.ring(crate.x, crate.y, crate.modColor, 120, 46, 4);
      this.addText(crate.x, crate.y - 22, mod.name.toUpperCase(), mod.color, 15);
      const bonusText = mod.key === 'calibration'
        ? ' +' + Math.round(this.turretDamageBonus * 100) + '% к урону'
        : ' · +' + CFG.CRATE.bounty + ' ресурса';
      this.banner = {
        title: mod.name.toUpperCase(),
        sub: mod.desc + bonusText,
        timer: 150,
        maxTimer: 150,
        good: true
      };
      TH.Audio.play('upgrade');
      if (TH.UI) TH.UI.pulseModifier();
    }

    /** Чем может помочь ремонтник (для HUD). */
    repairNeed() {
      let need = 0;
      if (this.base.alive && this.base.hp < this.base.maxHp) need += this.base.maxHp - this.base.hp;
      if (this.canRepairShield()) need += this.base.shieldMax - this.base.shield;
      for (const e of this.entities) {
        if (!e.alive || e.team !== 'player') continue;
        if ((e.type === 'wall' || e.type === 'turret') && e.hp < e.maxHp) need += e.maxHp - e.hp;
      }
      return Math.round(need);
    }

    countRepairmen() {
      return this.entities.filter(e => e.type === 'repairman' && e.alive).length;
    }

    countCollectors() {
      return this.entities.filter(e => e.type === 'collector' && e.alive).length;
    }

    /** Кнопка «Ремонтник»: вызвать техника к повреждённым матке/барьерам. */
    repairAction() {
      if (!this.isActive()) return;
      this.spawnRepairman(CFG.BUILD.repair);
    }

    /** Кнопка «Сборщик»: вызвать мини-танк-сборщик. */
    collectorAction() {
      if (!this.isActive()) return;
      this.spawnCollector(CFG.BUILD.collector);
    }

    spawnRepairman(def) {
      if (this.countRepairmen() >= CFG.REPAIR_LIMIT) {
        this.toast('Лимит ремонтников: ' + CFG.REPAIR_LIMIT, 'bad');
        TH.Audio.play('error');
        return;
      }
      if (this.resources < def.cost) {
        this.toast('Нужно ' + def.cost + ' ресурса', 'bad');
        TH.Audio.play('error');
        return;
      }
      const spot = this._spawnHelper('repairman', def, '#ffd166', CFG.REPAIR.life);
      if (!spot) return;
      this.resources -= def.cost;
      this.stats.repairs++;
      this.toast('Ремонтник вызван (−' + def.cost + ')', 'good');
      TH.Audio.play('build');
    }

    spawnCollector(def) {
      if (this.countCollectors() >= CFG.COLLECTOR_LIMIT) {
        this.toast('Лимит сборщиков: ' + CFG.COLLECTOR_LIMIT, 'bad');
        TH.Audio.play('error');
        return;
      }
      if (this.resources < def.cost) {
        this.toast('Нужно ' + def.cost + ' ресурса', 'bad');
        TH.Audio.play('error');
        return;
      }
      const spot = this._spawnHelper('collector', def, '#7ef0c8', 0);
      if (!spot) return;
      this.resources -= def.cost;
      this.stats.collectors++;
      this.toast('Сборщик выехал за кристаллами (−' + def.cost + ')', 'good');
      TH.Audio.play('build');
    }

    _spawnHelper(type, def, color, life) {
      const p = this.player;
      let x = this.base.x + 40;
      let y = this.base.y + 40;
      if (p.alive) {
        for (const a of [0.6, -0.6, 2.4, -2.4, 1.6, -1.6]) {
          const nx = p.x + Math.cos(p.bodyAngle + a) * 34;
          const ny = p.y + Math.sin(p.bodyAngle + a) * 34;
          if (this.canOccupy({ r: def.radius }, nx, ny)) {
            x = nx;
            y = ny;
            break;
          }
        }
      }
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const nx = this.base.x + Math.cos(a) * 74;
        const ny = this.base.y + Math.sin(a) * 74;
        if (this.canOccupy({ r: def.radius }, nx, ny)) {
          x = nx;
          y = ny;
          break;
        }
      }
      const unit = {
        type, team: 'player', x, y, r: def.radius || 9,
        hp: def.hp || 80, maxHp: def.hp || 80, alive: true,
        bodyAngle: -Math.PI / 2, angle: -Math.PI / 2,
        fireCd: 0, hitFlash: 0, builtFlash: 20, tread: 0,
        life: life || 0, work: -1, path: null, pathIndex: 0, pathTimer: 0,
        target: null, tube: 0, collectCd: 0
      };
      this.entities.push(unit);
      this.ring(x, y, color, 40, 24, 2);
      this.burst(x, y, color, 10, 2.8, 2.2, 22);
      this.stats.built++;
      return unit;
    }

    updateEnemies() {
      const enemies = this.entities.filter(e => e.type === 'enemy' && e.alive);
      for (const e of enemies) {
        if (e.spawnFade > 0) {
          e.spawnFade--;
          continue;
        }
        const speedFactor = this.enemySpeedFactor(e);
        if (e.fireCd > 0) e.fireCd -= speedFactor;
        if (e.hitFlash > 0) e.hitFlash--;
        if (e.slowPulse > 0) e.slowPulse--;
        e.pathTimer--;
        e.wobble += 0.04;
        // Босс периодически зовёт мини-волну слабых танков.
        if (e.summonCd > 0) {
          e.summonCd--;
          if (e.summonCd <= 0) {
            const n = this.spawnMiniWave(e, 6);
            if (n > 0) {
              this.toast((e.name || 'Матка') + ' зовёт мини-роя: ' + n, 'bad');
              e.summonCd = CFG.ENEMY_TYPES.boss.spawnMinions;
            } else {
              e.summonCd = 60;
            }
          }
        }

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
        // Стенку кусаем, только если она прямо по пути. Иначе враг,
        // зацепивший угол бара, «залипает» и грызёт её вместо цели.
        const aligned = n.x * Math.cos(e.bodyAngle) + n.y * Math.sin(e.bodyAngle) > 0.55;
        const inWay = (pt) => {
          const dx = pt.x - e.x;
          const dy = pt.y - e.y;
          const len = Math.hypot(dx, dy) || 1;
          return (dx * n.x + dy * n.y) / len > 0.55;
        };
        const faceBlock = obstacle && (obstacle.kind === 'tile' || (obstacle.kind === 'entity' && inWay(obstacle))) &&
          (aligned || obstacle.dist <= e.r + 10);
        const hardBlock = !!faceBlock && obstacle.dist <= e.r + 21 && (
          obstacle.kind === 'tile' ||
          (obstacle.kind === 'entity' && obstacle.entity.type !== 'base')
        );

        let nose = null;
        if (!hardBlock) {
          const stepX = n.x * e.speed * speedFactor + sepX;
          const stepY = n.y * e.speed * speedFactor + sepY;
          const moved = this.moveEntity(e, stepX, stepY);
          if (moved) {
            e.stuck = Math.max(0, e.stuck - 2);
            e.tread += e.speed * speedFactor;
            e.bodyAngle = U.rotateTowards(e.bodyAngle, Math.atan2(n.y, n.x), 0.2);
          } else {
            e.stuck++;
            // Шаг по отдельной оси: рой не должен «прилипать» к углам.
            if (Math.abs(stepX) > Math.abs(stepY)) {
              if (this.canOccupy(e, e.x + stepX, e.y)) this.moveEntity(e, stepX, 0);
              else if (this.canOccupy(e, e.x, e.y + n.y * e.speed * speedFactor * 1.2)) this.moveEntity(e, 0, n.y * e.speed * speedFactor * 1.2);
            } else {
              if (this.canOccupy(e, e.x, e.y + stepY)) this.moveEntity(e, 0, stepY);
              else if (this.canOccupy(e, e.x + n.x * e.speed * speedFactor * 1.2, e.y)) this.moveEntity(e, n.x * e.speed * speedFactor * 1.2, 0);
            }
            if (e.stuck > 20) {
              // Соломенный обход: пробуем «пробку» вперёд, затем манёвр вбок.
              e.pathTimer = Math.min(e.pathTimer, 24);
              const ahead = this.freeAhead(e, 30);
              if (!ahead) {
                const perp = Math.atan2(n.y, n.x) + ((e.wobble | 0) % 2 ? 1.57 : -1.57);
                this.moveEntity(e, Math.cos(perp) * e.speed * speedFactor, Math.sin(perp) * e.speed * speedFactor);
              }
            }
            if (e.stuck > 75) {
              // Совсем завис: пересобираем маршрут с соседней клетки.
              e.stuck = 0;
              e.pathTimer = 0;
              e.path = null;
            }
          }
        }
        if (!hardBlock) nose = this.blockingAhead(e, 40);

        // Долго не может сдвинуться — вытаскиваем к свободному кольцу
        // у матки, иначе одна застрявшая машина держит всю волну.
        if (e.stuck > 60) {
          this._relocateEnemy(e);
          e.stuck = 0;
        }

        // Крупные союзные танки роя пропускаем, мелким не мешаем друг друга.
        const push = this.queuePush(e, n);
        if (push) this.moveEntity(e, push.x, push.y);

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
        } else if (nose) {
          // Перегораживающая турель: расчищаем её, а не стенку позади.
          aimX = nose.x;
          aimY = nose.y;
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

    /** Своя постройка прямо по курсу, которая перегораживает путь. */
    blockingAhead(e, maxDist) {
      const cos = Math.cos(e.bodyAngle);
      const sin = Math.sin(e.bodyAngle);
      let best = null;
      let bestD = maxDist;
      for (const other of this.entities) {
        if (!other.alive || other.team !== 'player') continue;
        if (other.type !== 'turret' && other.type !== 'wall' && other.type !== 'drone') continue;
        const dx = other.x - e.x;
        const dy = other.y - e.y;
        const d = Math.hypot(dx, dy);
        if (d > bestD) continue;
        if (d < 1) {
          best = other;
          bestD = d;
          continue;
        }
        if ((dx * cos + dy * sin) / d > 0.62) {
          best = other;
          bestD = d;
        }
      }
      return best;
    }

    /** Свободно ли впереди: если нет — застрявший танк должен манёврить. */
    freeAhead(e, dist) {
      const cos = Math.cos(e.bodyAngle);
      const sin = Math.sin(e.bodyAngle);
      return this.canOccupy(e, e.x + cos * dist, e.y + sin * dist);
    }

    /** Пробка из союзных танков роя: крупный идёт первым. */
    queuePush(e, n) {
      let behind = null;
      let bestD = 0;
      for (const other of this.entities) {
        if (other === e || !other.alive || other.type !== 'enemy' || other.spawnFade > 0) continue;
        const dx = e.x - other.x;
        const dy = e.y - other.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.01 || d > e.r + other.r + 6) continue;
        // other стоит впереди, если он по направлению движения.
        if (-(dx * n.x + dy * n.y) / d > 0.6 && d > bestD) {
          bestD = d;
          behind = other;
        }
      }
      if (!behind) return null;
      const bigger = behind.r > e.r + 1;
      const ahead = bigger
        ? U.norm(-n.y, n.x)              // крупному — вбок
        : U.norm(-n.x, -n.y);            // мелкому — назад от лидера
      if (ahead.x === 0 && ahead.y === 0) return null;
      const s = bigger ? e.speed * 0.9 : e.speed * 0.6;
      const f = this.enemySpeedFactor(e);
      return { x: ahead.x * s * f, y: ahead.y * s * f };
    }

    /**
     * Периодическая «разгрузка» зависших врагов: разнимаем слипшиеся
     * союзные танки и, если танк всё равно не просветлел, убираем
     * жадное расталкивание у соседей.
     */
    relieveStuckEnemies() {
      const enemies = this.entities.filter(e => e.alive && e.type === 'enemy' && e.spawnFade <= 0);
      for (const e of enemies) {
        const d = Math.hypot(e.x - e.lastX0, e.y - e.lastY0);
        if (d < 6) {
          e.idleChecks = (e.idleChecks || 0) + 1;
          if (e.idleChecks >= 2) {
            // Стоит на месте две проверки подряд — ищем обход.
            e.pathTimer = 0;
            e.path = null;
            if (!this._nudgeEnemy(e)) {
              // Пробуем сместиться в любую свободную сторону.
              let moved = false;
              for (let i = 0; i < 12; i++) {
                const a = (i / 12) * Math.PI * 2 + (e.wobble || 0);
                const nx = e.x + Math.cos(a) * 8;
                const ny = e.y + Math.sin(a) * 8;
                if (this.canOccupy(e, nx, ny)) {
                  e.x = nx;
                  e.y = ny;
                  moved = true;
                  break;
                }
              }
              // Застрял в лаве/стене и не может даже сдвинуться —
              // переносим к свободной точке у матки, иначе волна зависнет.
              if (!moved) this._relocateEnemy(e);
            }
            e.idleChecks = 0;
          }
        } else {
          e.idleChecks = 0;
        }
        e.lastX0 = e.x;
        e.lastY0 = e.y;
      }
    }

    /** Подтолкнуть застрявший танк к матке на 8 px, не ломая стену. */
    _nudgeEnemy(e) {
      const baseA = Math.atan2(this.base.y - e.y, this.base.x - e.x);
      for (const off of [0, 0.7, -0.7, 1.3, -1.3, 1.9, -1.9, Math.PI]) {
        const a = baseA + off;
        const nx = e.x + Math.cos(a) * 8;
        const ny = e.y + Math.sin(a) * 8;
        if (!this.canOccupy(e, nx, ny)) continue;
        e.x = nx;
        e.y = ny;
        e.bodyAngle = U.rotateTowards(e.bodyAngle, a, 0.2);
        return true;
      }
      return false;
    }

    /** Аварийный перенос застрявшего врага на свободное кольцо у матки. */
    _relocateEnemy(e) {
      for (let ring = 3; ring <= 12; ring++) {
        const radius = ring * TILE;
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + (e.wobble || 0);
          const nx = this.base.x + Math.cos(a) * radius;
          const ny = this.base.y + Math.sin(a) * radius;
          if (!this.canOccupy(e, nx, ny)) continue;
          e.x = nx;
          e.y = ny;
          e.path = null;
          e.pathTimer = 0;
          e.stuck = 0;
          e.idleChecks = 0;
          return true;
        }
      }
      return false;
    }

    pickEnemyTarget(e) {
      let best = null;
      let bestScore = Infinity;
      const candidates = [];
      if (this.player.alive) candidates.push(this.player);
      candidates.push(this.base);
      for (const other of this.entities) {
        if (!other.alive) continue;
        if (other.type === 'drone' || other.type === 'turret' ||
          other.type === 'collector' || other.type === 'repairman') candidates.push(other);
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
      const waveMult = this.waveDamageMult(this.waveIndex + 1);
      if (def.grenade) {
        // Пехотинец бросает гранату: взрыв бьёт по площади.
        this.spawnBullet({
          x: muzzle.x, y: muzzle.y, angle,
          speed: e.bulletSpeed, damage: 0,
          team: 'enemy', ownerId: e,
          color: '#ffb15c', radius: 4.2,
          kind: 'grenade', life: 120,
          grenade: true,
          explodeRadius: def.grenadeRadius,
          explodeDamage: def.grenadeDamage * waveMult
        });
        e.fireCd = Math.round(def.fireCd * (0.86 + Math.random() * 0.28));
        e.shots++;
        this.burst(muzzle.x, muzzle.y, def.color, 3, 1.8, 2, 10);
        TH.Audio.play('enemyShoot');
        return;
      }
      for (let i = 0; i < shots; i++) {
        const a = angle + (i - (shots - 1) / 2) * 0.16;
        this.spawnBullet({
          x: muzzle.x, y: muzzle.y, angle: a,
          speed: e.bulletSpeed, damage: e.damage * waveMult,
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
        if (ti.tile.type === T.STEEL || ti.tile.type === T.LAVA) {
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
        kind: opts.kind || 'bullet', life: opts.life || 130,
        // Чем стреляли: 'player' | 'turret' | 'drone' | 'base'
        source: opts.source || opts.kind || 'bullet',
        slow: !!opts.slow,
        grenade: !!opts.grenade,
        explodeRadius: opts.explodeRadius || 0,
        explodeDamage: opts.explodeDamage || 0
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
          if (ti && !b.grenade && this.map.isSolidType(ti.tile.type)) {
            if (b.grenade) {
              this.explodeGrenade(b);
            } else if (ti.tile.type === T.BRICK) {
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
        if (b.life <= 0) {
          if (b.grenade) this.explodeGrenade(b);
          b.dead = true;
        }
      }
      this.bullets = bullets.filter(b => !b.dead);
    }

    /** Взрыв гранаты пехотинца: урон по площади с падением к краю. */
    explodeGrenade(b) {
      if (b.exploded) return;
      b.exploded = true;
      const radius = b.explodeRadius || 46;
      const damage = b.explodeDamage || 10;
      this.explosion(b.x, b.y, 24, '#ffb15c');
      this.ring(b.x, b.y, '#ffc36a', radius * 2.2, 24, 3);
      this.shake = Math.max(this.shake, 7);
      TH.Audio.play('explosion');

      const hitOne = (target, isBase) => {
        if (!target || !target.alive) return;
        const d = U.dist(b.x, b.y, target.x, target.y);
        const reach = radius + (target.r || 0);
        if (d > reach) return;
        const falloff = 1 - 0.55 * (d / reach);
        const dmg = damage * falloff;
        if (target === this.player) this.damagePlayer(dmg, b.x, b.y);
        else if (isBase) this.damageBase(dmg);
        else {
          target.hp -= dmg;
          target.hitFlash = 6;
          if (target.hp <= 0) this.destroyStructure(target);
        }
      };
      hitOne(this.player, false);
      hitOne(this.base, true);
      for (const e of this.entities) {
        if (!e.alive || e.team !== 'player') continue;
        if (e.type !== 'turret' && e.type !== 'wall' && e.type !== 'drone' &&
          e.type !== 'collector' && e.type !== 'repairman') continue;
        hitOne(e, false);
      }
    }

    bulletHitEntity(b) {
      if (b.team === 'player') {
        // Ящик: у него своя зона попадания, и он выше по приоритету.
        const crate = this.crate;
        if (crate && crate.alive && crate.spawnFade <= 0 &&
          U.dist2(b.x, b.y, crate.x, crate.y) <= (CFG.CRATE.bulletRadius + b.radius) * (CFG.CRATE.bulletRadius + b.radius)) {
          crate.hp -= b.damage;
          crate.hitFlash = 6;
          this.burst(b.x, b.y, '#ffd166', 4, 2.2, 2, 14);
          this._hitText(b.x, b.y, crate, b.damage);
          TH.Audio.play('hit');
          if (crate.hp <= 0) this.breakCrate(crate);
          return true;
        }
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
        if (b.grenade) {
          this.explodeGrenade(b);
          return true;
        }
        this.damagePlayer(b.damage, b.x, b.y);
        this.burst(b.x, b.y, '#ff8c69', 4, 2, 1.8, 12);
        this.bulletDead(b);
        return true;
      }
      if (this.base.alive && U.dist2(b.x, b.y, this.base.x, this.base.y) <=
        (this.base.r + b.radius) * (this.base.r + b.radius)) {
        if (b.grenade) {
          this.explodeGrenade(b);
          return true;
        }
        const shielded = this.base.shieldActive && this.base.shield > 0;
        this.damageBase(b.damage);
        this.base.hitFlash = shielded ? 0 : 8;
        this.shake = Math.max(this.shake, 8);
        this.burst(b.x, b.y, shielded ? '#8fd8ff' : '#7ff0ff', 7, 2.6, 2.2, 20);
        TH.Audio.play('baseHit');
        if (TH.UI) TH.UI.flashDamage(true);
        this.bulletDead(b);
        return true;
      }
      for (const e of this.entities) {
        if (!e.alive || e.team !== 'player') continue;
        if (e.type !== 'turret' && e.type !== 'wall' && e.type !== 'drone') continue;
        if (U.dist2(b.x, b.y, e.x, e.y) <= (e.r + b.radius) * (e.r + b.radius)) {
          if (b.grenade) {
            this.explodeGrenade(b);
            return true;
          }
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
      // По боссу мини-танки бьют сильнее всех, турели — на 15% слабее.
      let baseDamage = b.damage;
      if (e.boss) {
        const mult = CFG.BOSS_DAMAGE[b.source] || 1;
        baseDamage *= mult;
      }
      // Броня босса: 62% урона гасится.
      const dmg = baseDamage * (1 - (e.armor || 0));
      e.hp -= dmg;
      e.hitFlash = 6;
      if (!this.lastHitBy) this.lastHitBy = new Map();
      this.lastHitBy.set(e, b.source || b.kind);
      if (!this.lastHitTick) this.lastHitTick = new Map();
      this.lastHitTick.set(e, this.tick);
      this.burst(b.x, b.y, e.accent, 4, 2.4, 2, 14);
      TH.Audio.play('hit');
      // Урон виден маленькими цифрами — и по врагам, и по ящику.
      this._hitText(b.x, b.y, e, dmg);
      if (b.slow) this._slowBurst(b);
      if (e.hp <= 0) this.killEnemy(e);
    }

    _hitText(x, y, target, dmg) {
      if (!this.showDamage) return;
      const value = Math.max(1, Math.round(dmg || 0));
      const crit = value >= 16;
      const color = crit ? '#ffe066' : (target === this.crate ? target.modColor : '#dff3ff');
      this.texts.push({
        x: x + (Math.random() - 0.5) * 10,
        y: y - 6,
        text: '-' + value,
        color,
        size: crit ? 9.5 : 8,
        life: 34,
        maxLife: 34,
        vy: -1.05,
        small: true
      });
    }

    killEnemy(e) {
      if (!e.alive) return;
      e.alive = false;
      this.stats.kills++;
      this.resources += e.bounty;
      this.stats.score += e.score;
      // Чей снаряд добил: турель, дрон, игрок или матка.
      const last = this.lastHitBy && this.lastHitBy.get(e);
      if (last === 'turret') this.stats.turretKills++;
      else if (last === 'player') this.stats.playerKills++;
      this.explosion(e.x, e.y, e.boss ? 46 : e.r + 8, e.color);
      this.addText(e.x, e.y - 18, '+' + e.bounty, '#ffd685', e.boss ? 18 : 12);
      this.ring(e.x, e.y, e.color, e.boss ? 130 : 34, e.boss ? 45 : 18, e.boss ? 4 : 1.8);
      this.shake = Math.max(this.shake, e.boss ? 22 : 6);
      TH.Audio.play('explosion');
      if (e.boss) {
        this.toast((e.name || 'Матка роя') + ' уничтожена!', 'good');
        this.banner = { title: (e.name || 'МАТКА РОЯ') + ' ПАЛА', sub: 'Рой отступает...', timer: 180, maxTimer: 180, good: true };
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
      } else if (e.type === 'repairman') {
        this.toast('Ремонтник уничтожен', 'bad');
      } else if (e.type === 'collector') {
        this.toast('Сборщик уничтожен', 'bad');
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
      const gone = new Set();
      this.entities = this.entities.filter(e => {
        if (e.type === 'player' || e.type === 'base') return true;
        if (!e.alive) gone.add(e);
        return e.alive;
      });
      // Убираем записи о погибших, чтобы карты не росли.
      if (this.lastHitBy && gone.size) {
        for (const e of gone) this.lastHitBy.delete(e);
        for (const e of gone) if (this.lastHitTick) this.lastHitTick.delete(e);
      }
      if (this.crate && !this.crate.alive) this.crate = null;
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

