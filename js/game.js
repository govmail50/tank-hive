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
    ashWave: 27,
    escortFromWave: 22,
    lavaDamageMult: 1.5,
    teleportSeconds: 8
  }, CFG.LATE || {});

  /* Текст телепорта — один на все переходы между картами. */
  const TELEPORT_TEXT = 'Внимание: активировано телепортирующее оружие. Кажется, вас перемещают!';

  class Game {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.tick = 0;
      this.phase = 'menu';       // menu | prep | wave | cleared | won | lost
      this.paused = false;
      this.mouse = { x: W / 2, y: H / 2 + 80, inside: false, down: false };
      this.keys = {};
      this.selectedBuild = null;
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
      // Раса запоминается между партиями.
      let savedRace = null;
      try { savedRace = window.localStorage.getItem('th.race'); } catch (e) { savedRace = null; }
      this.raceId = (savedRace && TH.RACES && TH.RACES[savedRace]) ? savedRace : 'antesur';

      this.reset(this.seed);
      this._bindInput();
    }

    reset(seed) {
      this.seed = (seed === undefined ? (Math.random() * 0x7fffffff) | 0 : seed) | 0;
      this.applyRace(this.raceId || 'antesur');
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
      this.empMode = false;           // ЭМ-оружие командира (с 6-го уровня урона)
      this.collectCap = this.collectCapFor(1);
      this.collectLeft = this.collectCap;   // сколько кристаллов ещё можно добыть
      this.lastCrateWave = -99;       // раунд последнего ящика
      this.cratesFound = 0;
      this.crate = null;              // ящик модификатора текущей волны
      this.crateNext = 'double';
      this.mapSwitch = null;          // предупреждение о телепорте сектора
      this.waveMod = null;            // модификатор текущей волны
      this.turretBranch = null;       // выбранная ветка развития турелей
      this.event = null;              // активное событие карты
      this.lastEventWave = -99;
      this.ashMap = false;
      this.pending = [];              // улучшения в работе (10 секунд)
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
        hp: this.race.stats.baseHp, maxHp: this.race.stats.baseHp, alive: true,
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
      // Ничего не выбрано: призрак постройки не должен висеть на курсоре.
      this.selectedBuild = null;
      this.toast('Соберите кристаллы и укрепите оборону', 'info');
    }

    /**
     * Радиус стройки вокруг танка в клетках. Прокачка «Ход» расширяет его:
     * быстрый танк успевает и доехать, и поставить оборону дальше от матки.
     */
    buildRadiusTiles() {
      return CFG.BUILD_RADIUS + (this.upgrades.speed || 0) * 0.6;
    }

    /* ------------------------------------------------------------------ */
    /*  Прокачка и её влияние на турели                                    */
    /* ------------------------------------------------------------------ */

    /** Множитель урона турелей от прокачки оружия: +12% за уровень. */
    turretDamageMult() {
      return 1 + (this.upgrades.damage || 0) * 0.12;
    }

    /** Множитель прочности турелей от прокачки брони: +12% за уровень. */
    turretHpMult() {
      return 1 + (this.upgrades.armor || 0) * 0.12;
    }

    /** Броня турелей: −5% входящего урона за уровень, потолок 40%.
     *  У Ante'Sur броня на 20% крепче (armorBonus). */
    turretArmor() {
      const bonus = this.armorBonus || 1;
      return Math.min(0.48, (this.upgrades.armor || 0) * 0.05 * bonus);
    }

    /** Прочность турели с учётом прокачки брони. */
    turretMaxHp() {
      return Math.round(this.builds.turret.hp * this.turretHpMult());
    }

    /**
     * Применяет прокачку к уже построенным турелям: поднимает прочность
     * и щит, не «леча» их бесплатно больше, чем положено.
     */
    _refreshTurrets() {
      const maxHp = this.turretMaxHp();
      const shieldMax = Math.round((this.builds.turret.shield || 0) * this.turretHpMult());
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'turret') continue;
        const ratio = e.maxHp > 0 ? e.hp / e.maxHp : 1;
        e.maxHp = maxHp;
        e.hp = Math.max(1, Math.min(maxHp, ratio * maxHp));
        if (shieldMax > 0) {
          const sRatio = e.shieldMax > 0 ? e.shield / e.shieldMax : 1;
          e.shieldMax = shieldMax;
          e.shield = Math.min(shieldMax, sRatio * shieldMax);
        }
      }
    }

    /** Сколько кристаллов можно добыть за один раунд. */
    collectCapFor(wave) {
      if (wave >= 19) return 100;
      if (wave >= 8) return 50;
      if (wave >= 5) return 35;
      return 25;
    }

    /* ------------------------------------------------------------------ */
    /*  Раса игрока                                                        */
    /* ------------------------------------------------------------------ */

    /**
     * Применяет расу: собирает разрешённые характеристики построек
     * (база из CFG.BUILD плюс модификаторы расы) и множители экономики.
     */
    applyRace(id) {
      const race = (TH.RACES && TH.RACES[id]) || (TH.RACES && TH.RACES.antesur);
      if (!race) return;
      this.raceId = race.id;
      this.race = race;
      const s = race.stats || {};
      const build = {};
      for (const key of Object.keys(CFG.BUILD)) build[key] = Object.assign({}, CFG.BUILD[key]);
      for (const key of ['turret', 'wall', 'drone', 'collector', 'repair']) {
        if (s[key]) Object.assign(build[key], s[key]);
      }
      this.builds = build;
      this.limits = {
        drone: (s.drone && s.drone.limit) || CFG.DRONE_LIMIT,
        repair: CFG.REPAIR_LIMIT,
        collector: CFG.COLLECTOR_LIMIT
      };
      this.armorBonus = s.armorBonus || 1;
      this.baseArmor = (s.baseArmor || 0) * this.armorBonus;
      this.crystalMult = s.crystalMult || 1;
      this.repairHealMult = (s.repair && s.repair.healMult) || 1;
      this.repairCostMult = (s.repair && s.repair.costMult) || 1;
      this.armorCostMult = s.armorCostMult || 1;
    }

    /** Выбор расы на стартовом экране. */
    setRace(id) {
      this.applyRace(id);
      try { window.localStorage.setItem('th.race', this.raceId); } catch (e) { /* приватный режим */ }
      if (this.base) {
        this.base.maxHp = this.race.stats.baseHp;
        this.base.hp = this.base.maxHp;
      }
      // Стартовая турель пересобирается под новую расу.
      for (const e of this.entities) {
        if (e.type !== 'turret') continue;
        e.maxHp = this.builds.turret.hp;
        e.hp = e.maxHp;
        e.shieldMax = this.builds.turret.shield || 0;
        e.shield = e.shieldMax;
      }
      if (TH.UI) TH.UI.update(this, true);
      return this.race;
    }

    /**
     * Стоимость постройки с учётом расы и прокачки.
     * Барьер дорожает с каждым уровнем брони: он же становится прочнее.
     */
    buildCost(key) {
      const def = (this.builds && this.builds[key]) || CFG.BUILD[key];
      if (!def) return 0;
      if (key === 'wall' && def.costPerArmor) {
        return Math.round(def.cost + (this.upgrades.armor || 0) * def.costPerArmor);
      }
      return def.cost;
    }

    /** Прочность барьера с учётом прокачки брони. */
    wallMaxHp() {
      const def = (this.builds && this.builds.wall) || CFG.BUILD.wall;
      return Math.round(def.hp + (this.upgrades.armor || 0) * (def.hpPerArmor || 0));
    }

    /** Стоимость улучшения с учётом расы. */
    upgradeCost(kind, level) {
      const def = CFG.UPGRADES[kind];
      if (!def) return 0;
      const base = def.costs[level];
      if (base === undefined) return 0;
      const mult = kind === 'armor' ? (this.armorCostMult || 1) : 1;
      return Math.round(base * mult);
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
     * Какая карта ждёт на этой волне: lava после 21-й, ash после 26-й.
     * Возвращает null, если телепорта не будет.
     */
    _teleportThemeFor(waveNo) {
      if (waveNo === LATE.lavaWave && !this.lavaMap) return 'lava';
      if (waveNo === LATE.ashWave && !this.ashMap) return 'ash';
      return null;
    }

    /** Объявляет телепорт: 8 секунд обратного отсчёта до смены карты. */
    _beginTeleport(theme) {
      const seconds = LATE.teleportSeconds || 8;
      const ticks = seconds * 60;
      this.mapSwitch = { timer: ticks, theme };
      this.banner = {
        title: 'ВНИМАНИЕ · ТЕЛЕПОРТ',
        sub: TELEPORT_TEXT + ' ' + seconds + ' с',
        timer: ticks,
        maxTimer: ticks,
        danger: true
      };
      this.toast('Активировано телепортирующее оружие!', 'bad');
      this.shake = Math.max(this.shake, 14);
      this.ring(this.base.x, this.base.y, '#b48cff', 200, 70, 5);
      TH.Audio.play('wave');
    }

    /** Переход на вторую карту. Оборона остаётся: турели, барьеры и юниты
     * переносятся в новый сектор и расставляются вокруг матки. Матка и
     * танк оказываются в центре, экономика и прокачка сохраняются.
     */
    switchMap(theme) {
      const b = this.base;
      const p = this.player;
      const oldCrate = this.crate;

      // Запоминаем оборону и её положение относительно матки.
      const kept = [];
      for (const e of this.entities) {
        if (!e.alive || e === b || e === p) continue;
        if (e.type === 'crate') continue;
        if (e.team !== 'player') continue;
        kept.push({ e, ox: e.x - b.x, oy: e.y - b.y });
      }

      this.seed = (this.seed + 0x9e3779b9 + this.waveIndex * 7919) >>> 0;
      this.map = new TH.GameMap(this.seed, { theme });
      this.spawnPulse = new Array(this.map.spawns.length).fill(0);
      this.spawnOrder = [];
      this.spawnCursor = 0;
      this.spawnQueue = [];
      if (oldCrate) oldCrate.alive = false;
      this.crate = null;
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
      // Если под танком лава или сталь — ищем свободное место рядом.
      if (this.map.solidAtCircle(p.x, p.y, p.r + 4)) {
        let found = false;
        for (let ring = 60; ring <= 200 && !found; ring += 14) {
          for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            const nx = W / 2 + Math.cos(a) * ring;
            const ny = H / 2 + Math.sin(a) * ring;
            if (this.map.solidAtCircle(nx, ny, p.r + 4)) continue;
            p.x = nx;
            p.y = ny;
            found = true;
            break;
          }
        }
      }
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

      // Возвращаем оборону в игру и расставляем заново.
      this.entities = [b, p];
      let moved = 0;
      let lost = 0;
      for (const item of kept) {
        const e = item.e;
        this.entities.push(e);
        if (this._placeKept(e, item.ox, item.oy)) moved++;
        else {
          e.alive = false;
          lost++;
        }
      }
      if (kept.length) {
        this.toast('Оборона перенесена: ' + moved + ' построек' +
          (lost ? ', потеряно ' + lost : ''), lost ? 'bad' : 'good');
      }

      this.mapTheme = theme || 'hive';
      this.lavaMap = this.mapTheme === 'lava';
      this.ashMap = this.mapTheme === 'ash';
      if (this.lavaMap || this.ashMap) {
        this.activateBaseShield();
        if (this.lavaMap) {
          this.ring(b.x, b.y, '#ff8a3c', 160, 60, 5);
          this.ring(b.x, b.y, '#8fd8ff', 110, 46, 4);
        } else {
          this.ring(b.x, b.y, '#b9c6d2', 170, 60, 5);
          this.ring(b.x, b.y, '#ffb46b', 110, 46, 4);
        }
      }
      this.banner = {
        title: this.lavaMap ? 'СЕКТОР 2 · ЛАВА'
          : this.ashMap ? 'СЕКТОР 3 · ПЕПЕЛ'
            : 'НОВЫЙ СЕКТОР',
        sub: this.lavaMap
          ? 'Оборона перенесена · щит 600 · враги с гранатами'
          : this.ashMap
            ? 'Оборона перенесена · щит 600 · пепел и угли'
            : 'Оборона перенесена',
        timer: 300,
        maxTimer: 300,
        danger: true
      };
      this.shake = Math.max(this.shake, 16);
      TH.Audio.play('wave');
      if (TH.UI) TH.UI.update(this, true);
    }

    /** Свободно ли место под перенесённую постройку или юнита. */
    _freeStructureSpot(e, x, y) {
      const r = e.r || 9;
      if (x - r < TILE || y - r < TILE || x + r > W - TILE || y + r > H - TILE) return false;
      if (this.map.solidAtCircle(x, y, r + 2)) return false;
      // Матка и танк — тоже препятствия: иначе турель встанет на танк.
      if (U.dist(x, y, this.base.x, this.base.y) < this.base.r + r + 10) return false;
      const p = this.player;
      if (p && p.alive && U.dist(x, y, p.x, p.y) < p.r + r + 12) return false;
      for (const o of this.entities) {
        if (o === e || !o.alive) continue;
        if (o.type === 'base') continue;
        if (U.dist(x, y, o.x, o.y) < r + (o.r || 9) + 5) return false;
      }
      return true;
    }

    /**
     * Проверяет, что танк может добраться до матки, а порталы — до матки,
     * если считать постройки стенами. Нужно, чтобы плотное кольцо обороны
     * не запирало танк снаружи и не перекрывало коридоры.
     */
    _structurePathOk(extra) {      const cols = CFG.COLS;
      const rows = CFG.ROWS;
      const blocked = (cx, cy) => {
        if (this.map.solidAtCircle(cx * TILE + TILE / 2, cy * TILE + TILE / 2, TILE * 0.42)) return true;
        for (const o of this.entities) {
          if (!o.alive || o === extra) continue;
          if (o.type !== 'turret' && o.type !== 'wall') continue;
          const dx = cx * TILE + TILE / 2 - o.x;
          const dy = cy * TILE + TILE / 2 - o.y;
          const rr = o.r + TILE * 0.42;
          if (dx * dx + dy * dy < rr * rr) return true;
        }
        return false;
      };
      const baseCx = Math.floor(this.base.x / TILE);
      const baseCy = Math.floor(this.base.y / TILE);
      const playerCx = Math.floor(this.player.x / TILE);
      const playerCy = Math.floor(this.player.y / TILE);
      const reach = (sx, sy) => {
        if (sx < 0 || sy < 0 || sx >= cols || sy >= rows) return false;
        const seen = new Uint8Array(cols * rows);
        const queue = [sy * cols + sx];
        seen[sy * cols + sx] = 1;
        let head = 0;
        while (head < queue.length) {
          const idx = queue[head++];
          const cx = idx % cols;
          const cy = (idx - cx) / cols;
          if (cx === baseCx && cy === baseCy) return true;
          const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          for (let k = 0; k < 4; k++) {
            const nx = cx + dirs[k][0];
            const ny = cy + dirs[k][1];
            if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
            const ni = ny * cols + nx;
            if (seen[ni]) continue;
            seen[ni] = 1;
            // Матку считаем проходимой, остальные препятствия — нет.
            if (nx === baseCx && ny === baseCy) { queue.push(ni); continue; }
            if (blocked(nx, ny)) continue;
            queue.push(ni);
          }
        }
        return false;
      };
      if (!reach(playerCx, playerCy)) return false;
      for (const s of this.map.spawns) {
        if (!reach(s.x, s.y)) return false;
      }
      return true;
    }

    /**
     * Ставит перенесённую постройку. Постройки раскладываются спиралью
     * золотого сечения — так они не собираются в сплошное кольцо у матки
     * и не запирают проходы. Юниты — вокруг танка.
     */
    _placeKept(e, ox, oy) {
      const b = this.base;
      const p = this.player;
      const isUnit = e.type === 'drone' || e.type === 'collector' || e.type === 'repairman';
      const isStructure = e.type === 'turret' || e.type === 'wall';
      const candidates = [];

      if (isStructure) {
        // Спираль с золотым углом: точки не выстраиваются в кольца.
        const idx = this._keptIndex = (this._keptIndex || 0) + 1;
        const jitter = ((idx * 2654435761) % 1000) / 1000;
        for (let k = 0; k < 90; k++) {
          const r = 84 + k * 9.5 + jitter * 6;
          const a = (idx * 2.399963 + k * 2.399963) % (Math.PI * 2);
          candidates.push([b.x + Math.cos(a) * r, b.y + Math.sin(a) * r]);
        }
        // Запасной вариант — широкие кольца с крупным шагом.
        for (let ring = 150; ring <= 360; ring += 30) {
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 + ring * 0.017;
            candidates.push([b.x + Math.cos(a) * ring, b.y + Math.sin(a) * ring]);
          }
        }
      } else {
        candidates.push([b.x + ox, b.y + oy]);
        const gap = (e.r || 9) * 2 + 10;
        for (let ring = 34; ring <= 210; ring += 12) {
          const count = Math.max(6, Math.floor((Math.PI * 2 * ring) / gap));
          for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2 + (e.slot || 0) * 0.7;
            candidates.push([p.x + Math.cos(a) * ring, p.y + Math.sin(a) * ring]);
          }
        }
        for (let ring = 92; ring <= 330; ring += 30) {
          for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            candidates.push([b.x + Math.cos(a) * ring, b.y + Math.sin(a) * ring]);
          }
        }
      }

      for (const [x, y] of candidates) {
        if (!this._freeStructureSpot(e, x, y)) continue;
        const px = e.x;
        const py = e.y;
        e.x = x;
        e.y = y;
        // Постройка не должна отрезать танк от матки или порталы от матки.
        if (isStructure && !this._structurePathOk()) {
          e.x = px;
          e.y = py;
          continue;
        }
        e.path = null;
        e.pathIndex = 0;
        e.pathTimer = 0;
        e.builtFlash = 18;
        e.bump = 0;
        e.idleSpot = null;
        return true;
      }
      return false;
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
        // Броня матки у Lumenkai гасит 8% урона по корпусу.
        dmg *= (1 - (this.baseArmor || 0));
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
        if (code === 'KeyE' || code === 'Digit0' || code === 'Numpad0') this.toggleEmp();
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
      // null — снять выбор: курсор больше не таскает призрак постройки.
      if (name === null || name === undefined) {
        this.selectedBuild = null;
        if (TH.UI) TH.UI.setSelectedBuild(null);
        return;
      }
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
      const def = this.builds[key] || CFG.BUILD[key];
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
      if (key === 'drone' && this.countDrones() >= this.limits.drone) {
        this.toast('Лимит мини-танков: ' + this.limits.drone, 'bad');
        TH.Audio.play('error');
        return;
      }
      if (this.resources < this.buildCost(key)) {
        this.toast('Нужно ' + this.buildCost(key) + ' ресурса', 'bad');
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
      this.updateEvent();
      this.updateTurretMod();
      this.updatePending();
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
        // Предупреждение о телепорте: карта меняется не мгновенно,
        // у игрока есть время перестроиться.
        if (this.mapSwitch) {
          this.mapSwitch.timer--;
          if (this.mapSwitch.timer <= 0) {
            const theme = this.mapSwitch.theme;
            this.mapSwitch = null;
            this.waveIndex++;
            this.collectCap = this.collectCapFor(this.waveIndex + 1);
            this.collectLeft = this.collectCap;
            this.switchMap(theme);
            this.phase = 'prep';
            this.waveTimer = CFG.BETWEEN_WAVES * 60;
          } else if (this.banner) {
            const sec = Math.ceil(this.mapSwitch.timer / 60);
            this.banner.sub = TELEPORT_TEXT + ' ' + sec + ' с';
          }
          return;
        }
        this.clearTimer--;
        if (this.clearTimer <= 0) {
          if (this.waveIndex >= CFG.WAVES.length - 1) {
            this.finish(true);
          } else {
            const nextWave = this.waveIndex + 2;
            const teleportTheme = this._teleportThemeFor(nextWave);
            if (teleportTheme) {
              // Сначала объявляем телепорт, потом меняем карту.
              this._beginTeleport(teleportTheme);
              return;
            }
            this.waveIndex++;
            this.collectCap = this.collectCapFor(this.waveIndex + 1);
            this.collectLeft = this.collectCap;
            this.phase = 'prep';
            this.waveTimer = CFG.BETWEEN_WAVES * 60;
            this.banner = {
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
            const gain = Math.min(got * CFG.ECONOMY.crystalTick * this.crystalMult, this.collectLeft);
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
      // Электромагнитный режим: снаряд бьёт по площади вокруг траектории.
      if (this.empMode) {
        this.shootEmp();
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
      // У Ante'Sur та же броня держит на 20% больше.
      const reduction = Math.min(0.6, this.upgrades.armor * 0.07 * (this.armorBonus || 1));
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
      const def = this.builds.turret;
      const hp = this.turretMaxHp ? this.turretMaxHp() : def.hp;
      const shield = Math.round((def.shield || 0) * (this.turretHpMult ? this.turretHpMult() : 1));
      const t = {
        type: 'turret', team: 'player', x, y, r: def.radius,
        hp, maxHp: hp, alive: true,
        shield, shieldMax: shield,
        angle: -Math.PI / 2, fireCd: 20, hitFlash: 0, builtTick: this.tick
      };
      this.entities.push(t);
      return t;
    }

    canPlaceAt(tx, ty, buildKey) {
      const def = this.builds[buildKey] || CFG.BUILD[buildKey];
      if (!def) return { ok: false, reason: 'Неизвестная постройка' };
      if (buildKey === 'drone' && this.countDrones() >= this.limits.drone) {
        return { ok: false, reason: 'Лимит мини-танков: ' + this.limits.drone };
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
        U.dist(x, y, this.player.x, this.player.y) <= this.buildRadiusTiles() * TILE;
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
      const def = this.builds[key] || CFG.BUILD[key];
      const check = this.canPlaceAt(tileInfo.x, tileInfo.y, key);
      if (!check.ok) {
        this.toast(check.reason, 'bad');
        TH.Audio.play('error');
        return;
      }
      if (this.resources < this.buildCost(key)) {
        this.toast('Нужно ' + this.buildCost(key) + ' ресурса', 'bad');
        TH.Audio.play('error');
        return;
      }
      this.placeBuilding(key, tileInfo.x, tileInfo.y);
    }

    placeBuilding(key, tx, ty) {
      const def = this.builds[key] || CFG.BUILD[key];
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
      const cost = this.buildCost(key);
      this.resources -= cost;
      this.stats.built++;
      this.stats.score += 10;

      if (key === 'turret') {
        const t = this.makeTurret(tx, ty, false);
        t.builtFlash = 20;
        this.ring(x, y, '#62eaff', 36, 22, 2);
      } else if (key === 'wall') {
        const hp = this.wallMaxHp();
        this.entities.push({
          type: 'wall', team: 'player', x, y, r: def.radius,
          hp, maxHp: hp, alive: true, hitFlash: 0, builtFlash: 20
        });
        this.ring(x, y, '#ffc46b', 30, 20, 2);
      } else if (key === 'drone') {
        const used = new Set(this.entities.filter(e => e.type === 'drone' && e.alive).map(e => e.slot));
        let slot = 0;
        while (used.has(slot)) slot++;
        this.entities.push({
          type: 'drone', team: 'player', x: x, y: y, r: def.radius,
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
      this.toast(def.name + ' построена (−' + cost + ')', 'good');
    }

    salvage(entity) {
      const def = this.builds[entity.type] || CFG.BUILD[entity.type];
      const key = entity.type === 'turret' ? 'turret' : entity.type === 'wall' ? 'wall' : null;
      const price = key ? this.buildCost(key) : (def ? def.cost : 8);
      const refund = Math.max(1, Math.floor(price * CFG.ECONOMY.refundRate));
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
      if (!def) return;
      const level = this.upgrades[kind] + this.pendingCount(kind);
      if (level >= def.costs.length) {
        this.toast(def.name + ': максимум', 'info');
        return;
      }
      if (this.pendingCount(kind) > 0) {
        const left = Math.ceil(this.pendingFor(kind).remaining / 60);
        this.toast(def.name + ' уже в работе: ' + left + ' с', 'info');
        TH.Audio.play('error');
        return;
      }
      const cost = this.upgradeCost(kind, level);
      if (this.resources < cost) {
        this.toast('Нужно ' + cost + ' ресурса', 'bad');
        TH.Audio.play('error');
        return;
      }
      this.resources -= cost;
      // Улучшение не мгновенное: техника ставится 10 секунд.
      this.pending.push({
        kind,
        level,
        at: this.tick + CFG.UPGRADE_TIME * 60,
        total: CFG.UPGRADE_TIME * 60
      });
      this.addText(this.player.x, this.player.y - 30, def.name.toUpperCase() + ' · В РАБОТЕ', '#ffe08a', 12);
      this.ring(this.player.x, this.player.y, '#ffe08a', 42, 26, 2);
      TH.Audio.play('click');
      this.toast(def.name + ' устанавливается: ' + CFG.UPGRADE_TIME + ' сек (−' + cost + ')', 'info');
    }

    /** Сколько улучшений этого типа сейчас в работе. */
    pendingCount(kind) {
      if (!this.pending) return 0;
      let n = 0;
      for (const q of this.pending) if (q.kind === kind) n++;
      return n;
    }

    /** Ближайшее улучшение типа: { remaining, total } или null. */
    pendingFor(kind) {
      if (!this.pending) return null;
      let best = null;
      for (const q of this.pending) {
        if (q.kind !== kind) continue;
        const remaining = Math.max(0, q.at - this.tick);
        if (!best || remaining < best.remaining) best = { remaining, total: q.total };
      }
      return best;
    }

    /** Досчитывает улучшения и применяет готовые. */
    updatePending() {
      if (!this.pending || !this.pending.length) return;
      const ready = [];
      for (const q of this.pending) {
        if (this.tick >= q.at) ready.push(q);
      }
      if (!ready.length) return;
      this.pending = this.pending.filter(q => this.tick < q.at);
      for (const q of ready) this._applyUpgrade(q.kind);
    }

    _applyUpgrade(kind) {
      const def = CFG.UPGRADES[kind];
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
      // Прокачка усиливает и оборону: турели получают урон и прочность.
      if (kind === 'damage' || kind === 'armor') this._refreshTurrets();
      if (kind === 'damage') {
        this.toast('Урон танка ' + nowDamage + ' · турель ' + this.turretDamage().toFixed(1), 'good');
      } else if (kind === 'armor') {
        this.toast('Броня турелей ' + this.turretMaxHp() + ' HP · −' +
          Math.round(this.turretArmor() * 100) + '% урона', 'good');
      } else {
        this.toast(def.name + ' готова', 'good');
      }
    }

    /**
     * Кнопка «Замедлитель»: включает/выключает слоу-снаряды танка.
     * Попадание накладывает на врага −65% к скорости движения и стрельбы.
     */
    toggleSlow() {
      if (!this.isActive()) return false;
      this.slowMode = !this.slowMode;
      // Замедлитель и ЭМ-оружие взаимоисключающие: один ствол.
      if (this.slowMode && this.empMode) {
        this.empMode = false;
        if (TH.UI && TH.UI.setEmp) TH.UI.setEmp(false);
      }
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

    /* ------------------------------------------------------------------ */
    /*  Электромагнитное оружие командира                                  */
    /* ------------------------------------------------------------------ */

    /** Доступно ли ЭМ-оружие: только у танка командира и с 6-го уровня урона. */
    empUnlocked() {
      return (this.upgrades.damage || 0) >= (CFG.PLAYER.emp.unlockDamageLevel || 6);
    }

    /** Переключение ЭМ-режима. Он несовместим с замедлителем. */
    toggleEmp() {
      if (!this.isActive()) return false;
      if (!this.empUnlocked()) {
        const lvl = CFG.PLAYER.emp.unlockDamageLevel || 6;
        this.toast('ЭМ-оружие откроется на ' + lvl + ' уровне урона', 'bad');
        TH.Audio.play('error');
        return false;
      }
      this.empMode = !this.empMode;
      if (this.empMode) this.slowMode = false;
      if (TH.UI) {
        if (TH.UI.setSlow) TH.UI.setSlow(this.slowMode);
        if (TH.UI.setEmp) TH.UI.setEmp(this.empMode);
      }
      if (this.empMode) {
        this.toast('ЭМ-оружие: бьёт по площади 2 клетки даже мимо цели', 'good');
        this.ring(this.player.x, this.player.y, '#7fd4ff', 60, 26, 2);
        TH.Audio.play('slow');
      } else {
        this.toast('ЭМ-оружие выключено', 'info');
        TH.Audio.play('click');
      }
      return true;
    }

    /** Выстрел ЭМ-снарядом: он накрывает площадь вокруг траектории. */
    shootEmp() {
      const p = this.player;
      const cfg = CFG.PLAYER.emp;
      const dmg = CFG.PLAYER.damage + this.upgrades.damage * 4;
      const muzzle = this.muzzlePoint(p, 21);
      this.spawnBullet({
        x: muzzle.x,
        y: muzzle.y,
        angle: p.turretAngle + (Math.random() - 0.5) * 0.015,
        speed: CFG.PLAYER.bulletSpeed * 0.92,
        damage: dmg,
        team: 'player',
        ownerId: p.id || 'player',
        color: cfg.color,
        radius: 3,
        kind: 'player',
        source: 'player',
        emp: true,
        empRadius: cfg.radius,
        empDamage: dmg * cfg.damageMult
      });
      p.fireCd = Math.max(8, Math.round((CFG.PLAYER.fireCd - this.upgrades.damage * 0.7) * cfg.fireCd));
      p.tread += 0.2;
      this.burst(muzzle.x, muzzle.y, '#bfe8ff', 6, 2.6, 2, 12);
      this.shake = Math.max(this.shake, 1.3);
      TH.Audio.play('slow');
    }

    /**
     * ЭМ-снаряд проходит мимо врага: в радиусе двух клеток он всё равно
     * наносит урон. Каждый враг получает урон один раз на снаряд.
     */
    _empSweep(b) {
      if (!b.emp) return;
      const r = b.empRadius || CFG.PLAYER.emp.radius;
      if (!b.empHit) b.empHit = new Set();
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'enemy') continue;
        if (b.empHit.has(e)) continue;
        if (U.dist(b.x, b.y, e.x, e.y) > r + e.r) continue;
        b.empHit.add(e);
        const dealt = b.empDamage != null ? b.empDamage : b.damage * 0.55;
        e.hp -= dealt * (1 - (e.armor || 0));
        e.hitFlash = 6;
        this.lastHitBy.set(e, 'player');
        this.lastHitTick.set(e, this.tick);
        this.addText(e.x, e.y - 14, Math.round(dealt), '#9fe4ff', 11, true);
        this.burst(e.x, e.y, '#bfe8ff', 3, 2, 1.6, 12);
        if (e.hp <= 0) this.killEnemy(e);
      }
    }

    /** Вспышка ЭМ-снаряда в конце пути. */
    _empBurst(b) {
      const r = b.empRadius || CFG.PLAYER.emp.radius;
      this.ring(b.x, b.y, '#7fd4ff', r * 2.2, 20, 2.6);
      this.ring(b.x, b.y, '#d6f2ff', r * 1.4, 14, 1.6);
      this.burst(b.x, b.y, '#bfe8ff', 10, 2.6, 2, 16);
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'enemy') continue;
        if (U.dist(b.x, b.y, e.x, e.y) > r + e.r) continue;
        if (b.empHit && b.empHit.has(e)) continue;
        if (b.empHit) b.empHit.add(e);
        const dealt = b.empDamage != null ? b.empDamage : b.damage * 0.55;
        e.hp -= dealt * (1 - (e.armor || 0));
        e.hitFlash = 6;
        this.lastHitBy.set(e, 'player');
        this.lastHitTick.set(e, this.tick);
        if (e.hp <= 0) this.killEnemy(e);
      }
    }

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

    /**
     * Дальность турели с учётом ветки развития.
     * Ветки: снайпер (дальше и больнее, но реже) и пулемёт (чаще, слабее).
     */
    turretRange() {
      const def = this.builds.turret;
      const br = this.turretBranchDef();
      return def.range * (br ? (br.range || 1) : 1);
    }

    /** Перезарядка турели: ветка + расовая скорострельность. */
    turretFireCd() {
      const def = this.builds.turret;
      const br = this.turretBranchDef();
      const rate = def.fireRate || 1;
      return Math.max(4, Math.round(def.fireCd * (br ? (br.fireCd || 1) : 1) / rate));
    }

    /** Урон турели с учётом ветки. */
    turretDamage() {
      const def = this.builds.turret;
      const br = this.turretBranchDef();
      return def.damage * this.turretDamageMult() * (br ? (br.damage || 1) : 1);
    }

    /** Выбранная ветка турелей или null. */
    turretBranchDef() {
      const key = this.turretBranch;
      if (!key) return null;
      return (CFG.TURRET_BRANCHES && CFG.TURRET_BRANCHES[key]) || null;
    }

    /** Можно ли уже взять ветку. */
    canPickBranch() {
      return (this.upgrades.damage || 0) >= CFG.TURRET_BRANCHES.minDamageLevel;
    }

    /** Выбор ветки развития турелей — один раз за партию. */
    pickBranch(key) {
      if (!this.isActive()) return false;
      const def = CFG.TURRET_BRANCHES[key];
      if (!def) return false;
      if (this.turretBranch) {
        this.toast('Ветка уже выбрана: ' + this.turretBranchDef().name, 'info');
        return false;
      }
      if (!this.canPickBranch()) {
        this.toast('Ветка доступна с ' + CFG.TURRET_BRANCHES.minDamageLevel + ' уровня урона', 'bad');
        TH.Audio.play('error');
        return false;
      }
      this.turretBranch = key;
      this.toast('Ветка турелей: ' + def.name + ' — ' + def.desc, 'good');
      this.addText(this.base.x, this.base.y - 70, def.name.toUpperCase(), def.color, 15);
      this.ring(this.base.x, this.base.y, def.color, 140, 40, 3);
      TH.Audio.play('upgrade');
      if (TH.UI) TH.UI.update(this, true);
      return true;
    }

    /**
     * Сколько целей берёт турель за выстрел.
     * Amaruk с 4-го уровня урона бьёт кислотой по двум целям сразу.
     */
    turretTargets() {
      const mt = this.race && this.race.stats && this.race.stats.multiTarget;
      if (!mt) return 1;
      if ((this.upgrades.damage || 0) < mt.fromDamageLevel) return 1;
      return mt.targets || 1;
    }

    /** Множитель урона, когда турель бьёт по нескольким целям. */
    turretMultiMult() {
      const mt = this.race && this.race.stats && this.race.stats.multiTarget;
      if (!mt || this.turretTargets() <= 1) return 1;
      return mt.damageMult || 0.6;
    }

    /** Ближайшие враги в радиусе, до count штук. */
    nearestEnemies(x, y, range, count) {
      const out = [];
      const r2 = range * range;
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'enemy') continue;
        const d2 = U.dist2(x, y, e.x, e.y);
        if (d2 > r2) continue;
        out.push({ e, d2 });
      }
      out.sort((a, b) => a.d2 - b.d2);
      return out.slice(0, count).map(o => o.e);
    }

    updateTurrets() {
      const mod = this.turretMod;
      const shots = mod ? mod.shots : 1;
      const perShot = mod ? mod.mult : 1;
      const def = this.builds.turret;
      const acid = !!(def && def.acid);
      const range = this.turretRange();
      const fireCd = this.turretFireCd();
      const targets = this.turretTargets();
      const multiMult = this.turretMultiMult();
      const bulletColor = this.slowMode
        ? '#9fd4ff'
        : (acid ? '#a8ff72' : (this.race.palette.bullet || '#8ef2ff'));
      this._turretAim = new Map();
      for (const e of this.entities) {
        if (!e.alive || e.type !== 'turret') continue;
        if (e.fireCd > 0) e.fireCd--;
        if (e.hitFlash > 0) e.hitFlash--;
        if (e.builtFlash > 0) e.builtFlash--;
        // Щит турели (Lumenkai) медленно восстанавливается.
        if (e.shieldMax > 0 && e.shield < e.shieldMax && this.tick % 30 === 0) {
          e.shield = Math.min(e.shieldMax, e.shield + 1);
        }
        const list = this.nearestEnemies(e.x, e.y, range, targets);
        if (!list.length) continue;
        const target = list[0];
        const desired = U.angleTo(e.x, e.y, target.x, target.y);
        e.angle = U.rotateTowards(e.angle, desired, 0.2);
        this._turretAim.set(e, e.angle);
        if (Math.abs(U.angleDiff(e.angle, desired)) < 0.16 && e.fireCd <= 0) {
          const muzzle = this.muzzlePoint(e, 18);
          const baseDmg = this.turretDamage() * perShot * multiMult *
            (1 + (mod && mod.bonus ? mod.bonus : 0)) * (this.slowMode ? CFG.SLOW.mult : 1);
          // Каждая цель получает свой залп: у Amaruk их две.
          for (const tgt of list) {
            const aim = U.angleTo(e.x, e.y, tgt.x, tgt.y);
            for (let i = 0; i < shots; i++) {
              const a = aim + (i - (shots - 1) / 2) * 0.13;
              this.spawnBullet({
                x: muzzle.x, y: muzzle.y, angle: a,
                speed: acid ? 7.4 : 9, damage: baseDmg,
                team: 'player', ownerId: e.id || ('turret' + e.x + e.y),
                color: bulletColor,
                radius: acid ? 3.4 : (this.slowMode ? 2.8 : 2.4),
                kind: 'turret', source: 'turret', slow: this.slowMode,
                acid
              });
            }
          }
          e.fireCd = fireCd;
          this.burst(muzzle.x, muzzle.y,
            mod ? '#ffd88a' : (acid ? '#a8ff72' : this.race.palette.light),
            3 + shots * list.length, 1.8, 1.8, 9);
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

    /**
     * Постоянная точка ожидания ремонтника у матки. Раньше он кружил по
     * движущейся окружности и каждую секунду пересчитывал путь — из-за
     * этого застревал в турелях у матки. Теперь точка фиксированная.
     */
    _idleRepairSpot(r) {
      const b = this.base;
      const slot = r.slot || 0;
      const startA = (slot * 2.399) % (Math.PI * 2);
      for (let i = 0; i < 14; i++) {
        const a = startA + i * (Math.PI * 2 / 14);
        for (const rad of [86, 104, 68, 122, 140]) {
          const x = b.x + Math.cos(a) * rad;
          const y = b.y + Math.sin(a) * rad;
          if (!this._spotFreeFor(r, x, y)) continue;
          return { x, y };
        }
      }
      return null;
    }

    /** Свободна ли точка для юнита: не стена, не постройка, не другой юнит. */
    _spotFreeFor(unit, x, y) {
      const r = unit.r || 7;
      if (x - r < TILE || y - r < TILE || x + r > W - TILE || y + r > H - TILE) return false;
      if (this.map.solidAtCircle(x, y, r + 2)) return false;
      for (const o of this.entities) {
        if (o === unit || !o.alive) continue;
        if (o.type !== 'base' && o.type !== 'turret' && o.type !== 'wall' &&
          o.type !== 'drone' && o.type !== 'collector' && o.type !== 'repairman' &&
          o.type !== 'player') continue;
        if (U.dist(x, y, o.x, o.y) < r + (o.r || 9) + 6) return false;
      }
      return true;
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
          // Чинить нечего — стоит на своей точке у матки и ждёт заявки.
          r.targetState = null;
          r.tube = 0;
          if (!r.idleSpot || r.idleSpotUntil === undefined ||
            (this.tick - r.idleSpotUntil > 900) || !this._spotFreeFor(r, r.idleSpot.x, r.idleSpot.y)) {
            r.idleSpot = this._idleRepairSpot(r);
            r.idleSpotUntil = this.tick;
          }
          const spot = r.idleSpot;
          if (!spot) continue;
          const ds = U.dist(r.x, r.y, spot.x, spot.y);
          if (ds < 14) {
            // Уже на месте: путь не считаем и не дёргаемся.
            r.path = null;
            r.pathTimer = 0;
            r.bodyAngle = U.rotateTowards(r.bodyAngle, U.angleTo(r.x, r.y, this.base.x, this.base.y), 0.08);
            continue;
          }
          this._followPathTo(r, spot.x, spot.y, cfg.speed, false);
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
          const heal = cfg.hpPerTick * (1 + (target === this.base ? 0.5 : 0)) * this.repairHealMult;
          const shieldTarget = target === this.base && this.canRepairShield();
          const shieldHeal = shieldTarget ? heal * cfg.shieldHealMult : 0;
          // Ремонт платный: 0.5 кристалла за каждые 5 HP/щита.
          const cost = (shieldTarget ? shieldHeal : heal) * cfg.costPerHp * this.repairCostMult;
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
      const value = Math.max(1, taken + extra) * CFG.ECONOMY.crystalTick * this.crystalMult;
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
      // Застрял на месте ожидания — выберем другое место у матки.
      if (unit.idleSpot) {
        unit.idleSpot = null;
        unit.idleSpotUntil = 0;
      }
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

        const target = this.nearestEnemy(d.x, d.y, this.builds.drone.range);
        if (target) {
          const desired = U.angleTo(d.x, d.y, target.x, target.y);
          d.angle = U.rotateTowards(d.angle, desired, 0.26);
          if (Math.abs(U.angleDiff(d.angle, desired)) < 0.16 && d.fireCd <= 0) {
            const muzzle = this.muzzlePoint(d, 16);
            this.spawnBullet({
              x: muzzle.x, y: muzzle.y, angle: d.angle,
              speed: 9.5, damage: (this.builds.drone.damage + this.upgrades.damage * 2) * (this.slowMode ? CFG.SLOW.mult : 1),
              team: 'player', ownerId: d.id || ('drone' + d.x + d.y),
              color: this.slowMode ? '#9fd4ff' : '#86f6d2', radius: this.slowMode ? 2.8 : 2.2,
              kind: 'drone', source: 'drone', slow: this.slowMode
            });
            d.fireCd = this.builds.drone.fireCd;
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
      const mod = this.waveMod || {};
      const scale = (1 + this.waveIndex * 0.045) * (opts.hpScale || 1) * (mod.hp || 1);
      return {
        type: 'enemy', team: 'enemy', enemyType: type,
        name: opts.bossName || def.name,
        x, y, r: def.radius,
        hp: Math.round(def.hp * scale), maxHp: Math.round(def.hp * scale),
        // Модификатор волны «Быстрый рой» ускоряет всех врагов.
        speed: def.speed * (mod.speed || 1),
        damage: def.damage, range: def.range,
        // «Ярость» сокращает перезарядку врагов.
        fireCd: 30 + Math.floor(Math.random() * def.fireCd * (mod.fireCd || 1)),
        fireCdBase: def.fireCd * (mod.fireCd || 1),
        fireCdMod: mod.fireCd || 1,
        bulletSpeed: def.bulletSpeed,
        bounty: Math.round(def.bounty * (mod.bounty || 1)), score: def.score,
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
      // Модификатор волны: с 6-й волны каждая волна может получить правило.
      this.waveMod = this._pickWaveMod(this.waveIndex + 1);
      const mod = this.waveMod;
      const countMult = mod && mod.count ? mod.count : 1;
      let at = this.tick + 24;
      for (const group of cfg.groups) {
        const total = Math.max(1, Math.round(group.count * countMult));
        for (let i = 0; i < total; i++) {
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
      const modName = this.waveMod ? this.waveMod.name : '';
      this.banner = {
        title: 'ВОЛНА ' + (this.waveIndex + 1),
        sub: cfg.title +
          (waveNo === LATE.damageWave ? ' · атака +25%' : '') +
          (modName ? ' · ' + modName : ''),
        timer: 190,
        maxTimer: 190,
        danger: true
      };
      this.toast('Волна ' + (this.waveIndex + 1) + ': ' + cfg.title +
        (waveNo === LATE.damageWave ? ' — выстрелы врагов +25%' : '') +
        (this.waveMod ? ' · ' + this.waveMod.name + ': ' + this.waveMod.desc : ''), 'bad');
      if (this.waveMod) {
        this.ring(this.base.x, this.base.y, this.waveMod.color, 150, 40, 3);
        TH.Audio.play('slow');
      }
      // Событие на карте: не раньше 6-й волны и не чаще, чем раз в две.
      this._maybeStartEvent(waveNo);
      TH.Audio.play('wave');
      this.shake = Math.max(this.shake, 5);
    }

    /* ------------------------------------------------------------------ */
    /*  Модификаторы волн                                                  */
    /* ------------------------------------------------------------------ */

    /** Выбирает модификатор для волны или null. */
    _pickWaveMod(waveNo) {
      const cfg = CFG.WAVE_MODS;
      if (!cfg || !cfg.list || !cfg.list.length) return null;
      if (waveNo < (cfg.fromWave || 6)) return null;
      if (Math.random() > (cfg.chance || 0.7)) return null;
      const list = cfg.list;
      return list[Math.floor(Math.random() * list.length)];
    }

    /* ------------------------------------------------------------------ */
    /*  События на карте                                                   */
    /* ------------------------------------------------------------------ */

    /** Запускает событие волны, если повезло. */
    _maybeStartEvent(waveNo) {
      const cfg = CFG.EVENTS;
      if (!cfg) return;
      if (waveNo < (cfg.fromWave || 6)) return;
      if (this.event) return;
      if (this.waveIndex - (this.lastEventWave || -99) < (cfg.minGap || 2)) return;
      if (Math.random() > (cfg.chance || 0.55)) return;
      const keys = ['meteor', 'acid', 'fog'];
      const key = keys[Math.floor(Math.random() * keys.length)];
      this.startEvent(key);
    }

    startEvent(key) {
      const cfg = CFG.EVENTS && CFG.EVENTS[key];
      if (!cfg) return;
      this.lastEventWave = this.waveIndex;
      if (key === 'meteor') {
        // Метеорит падает в случайную точку поля с предупреждением.
        let tx = 0;
        let ty = 0;
        let found = false;
        for (let i = 0; i < 40; i++) {
          tx = 3 + Math.floor(Math.random() * (CFG.COLS - 6));
          ty = 3 + Math.floor(Math.random() * (CFG.ROWS - 6));
          const px = tx * TILE + TILE / 2;
          const py = ty * TILE + TILE / 2;
          if (U.dist(px, py, this.base.x, this.base.y) < this.base.r + 90) continue;
          found = true;
          break;
        }
        if (!found) return;
        this.event = {
          key, cfg, ticks: cfg.warnTicks, warn: true,
          x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2
        };
        this.toast('Метеорит! Уходите из отмеченной зоны', 'bad');
      } else if (key === 'acid') {
        this.event = { key, cfg, ticks: cfg.ticks, x: this.base.x, y: this.base.y };
        this.toast('Кислотный дождь: держитесь подальше от открытых мест', 'bad');
      } else {
        this.event = { key, cfg, ticks: cfg.ticks };
        this.toast('Пепельный туман: видимость упала', 'info');
      }
      this.shake = Math.max(this.shake, 6);
    }

    /** Обновляет активное событие. */
    updateEvent() {
      const ev = this.event;
      if (!ev) return;
      ev.ticks--;
      if (ev.key === 'meteor') {
        if (ev.warn) {
          if (ev.ticks <= 0) this._meteorImpact(ev);
          return;
        }
      } else if (ev.key === 'acid') {
        this._acidTick(ev);
      }
      if (ev.ticks <= 0) {
        if (ev.key === 'meteor') this.event = null;
        else {
          this.event = null;
          this.toast('Событие закончилось', 'info');
        }
      }
    }

    /** Взрыв метеорита: урон по постройкам и врагам, кратер в клетках. */
    _meteorImpact(ev) {
      const cfg = ev.cfg;
      this.event = null;
      // Огненный шар, ударная волна и разлетающиеся камни.
      this.explosion(ev.x, ev.y, 58, '#ffd08a');
      this.explosion(ev.x, ev.y, 34, '#ff8a3c');
      this.ring(ev.x, ev.y, '#fff1c8', cfg.radius * 1.4, 26, 7);
      this.ring(ev.x, ev.y, '#ffb46b', cfg.radius * 2.2, 40, 5);
      this.ring(ev.x, ev.y, '#ff6a2a', cfg.radius * 2.9, 56, 3);
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 2 + Math.random() * 5;
        this.particles.push({
          x: ev.x, y: ev.y,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          color: i % 3 === 0 ? '#ffe1a1' : (i % 3 === 1 ? '#ff9a4d' : '#7a4a33'),
          size: 2 + Math.random() * 3,
          life: 30 + Math.random() * 26, maxLife: 56
        });
      }
      this.shake = Math.max(this.shake, 22);
      this.baseFlash = Math.max(this.baseFlash || 0, 6);
      TH.Audio.play('explosion');
      for (const e of this.entities) {
        if (!e.alive) continue;
        if (e.type !== 'turret' && e.type !== 'wall' && e.type !== 'enemy' &&
          e.type !== 'drone' && e.type !== 'collector' && e.type !== 'repairman') continue;
        const d = U.dist(e.x, e.y, ev.x, ev.y);
        if (d > cfg.radius + (e.r || 0)) continue;
        const falloff = 1 - 0.5 * (d / (cfg.radius + (e.r || 0)));
        const dmg = cfg.damage * falloff;
        if (e.type === 'turret') e.hp -= dmg * (1 - this.turretArmor());
        else e.hp -= dmg;
        e.hitFlash = 8;
        if (e.hp <= 0) {
          if (e.type === 'enemy') this.killEnemy(e);
          else if (e.type === 'turret' || e.type === 'wall') this.destroyStructure(e);
          else e.alive = false;
        }
      }
      // Кратер: ломаем кирпичи в радиусе.
      const cx = Math.floor(ev.x / TILE);
      const cy = Math.floor(ev.y / TILE);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tile = this.map.get(cx + dx, cy + dy);
          if (!tile || tile.type !== T.BRICK) continue;
          tile.type = T.EMPTY;
          tile.hp = 0;
          this.map.version++;
        }
      }
      this.toast('Метеорит ударил: оборона повреждена', 'bad');
    }

    /** Кислотный дождь: понемногу бьёт всех на открытом месте. */
    _acidTick(ev) {
      const cfg = ev.cfg;
      if (this.tick % 30 !== 0) return;
      const hurt = [];
      if (this.player.alive) hurt.push(this.player);
      for (const e of this.entities) {
        if (!e.alive || e.team !== 'player') continue;
        if (e.type === 'turret' || e.type === 'wall' || e.type === 'drone' ||
          e.type === 'collector' || e.type === 'repairman') hurt.push(e);
      }
      for (const e of hurt) {
        if (e === this.player) this.damagePlayer(cfg.dps * 30, ev.x, ev.y);
        else e.hp -= cfg.dps * 30;
        if (e !== this.player && e.hp <= 0) {
          if (e.type === 'turret' || e.type === 'wall') this.destroyStructure(e);
          else e.alive = false;
        }
      }
      if (Math.random() < 0.4) {
        this.burst(
          this.base.x + (Math.random() - 0.5) * 300,
          this.base.y + (Math.random() - 0.5) * 220,
          cfg.color, 3, 2, 1.6, 16
        );
      }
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

    /** Ящик разрушен: усиленный залп уходит на все турели на минуту. */
    breakCrate(crate) {
      if (!crate.alive) return;
      crate.alive = false;
      const mod = CFG.TURRET_MODS.find(m => m.key === crate.mod) || CFG.TURRET_MODS[0];
      const seconds = CFG.CRATE.buffSeconds || 60;
      const wasActive = !!this.turretMod;
      // Бонус временный: минута с момента подбора. Повторный ящик продлевает.
      this.turretMod = {
        key: mod.key,
        name: mod.name,
        color: mod.color,
        shots: mod.shots,
        mult: mod.mult,
        bonus: (wasActive ? (this.turretMod.bonus || 0) : 0) + (mod.bonus || 0),
        until: this.tick + seconds * 60,
        total: seconds * 60
      };
      this.resources += CFG.CRATE.bounty;
      this.stats.crates++;
      this.stats.score += 80;
      this.explosion(crate.x, crate.y, 30, crate.modColor);
      this.ring(crate.x, crate.y, crate.modColor, 120, 46, 4);
      this.addText(crate.x, crate.y - 22, mod.name.toUpperCase(), mod.color, 15);
      const bonusText = ' · +' + CFG.CRATE.bounty + ' ресурса · ' + seconds + ' сек';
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

    /** Сколько секунд осталось от бонуса турелей. */
    turretModLeft() {
      if (!this.turretMod) return 0;
      return Math.max(0, Math.ceil((this.turretMod.until - this.tick) / 60));
    }

    /** Доля оставшегося времени бонуса: 1 → 0. */
    turretModRatio() {
      const m = this.turretMod;
      if (!m || !m.total) return 0;
      return U.clamp((m.until - this.tick) / m.total, 0, 1);
    }

    /** Проверяет, не истёк ли бонус турелей. */
    updateTurretMod() {
      const m = this.turretMod;
      if (!m) return;
      if (this.tick < m.until) return;
      this.turretMod = null;
      this.turretDamageBonus = 0;
      this.toast('Бонус турелей закончился', 'info');
      TH.Audio.play('error');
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
      this.spawnRepairman(this.builds.repair);
    }

    /** Кнопка «Сборщик»: вызвать мини-танк-сборщик. */
    collectorAction() {
      if (!this.isActive()) return;
      this.spawnCollector(this.builds.collector);
    }

    spawnRepairman(def) {
      if (this.countRepairmen() >= this.limits.repair) {
        this.toast('Лимит ремонтников: ' + this.limits.repair, 'bad');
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
      if (this.countCollectors() >= this.limits.collector) {
        this.toast('Лимит сборщиков: ' + this.limits.collector, 'bad');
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
        e.fireCd = Math.round(def.fireCd * (0.86 + Math.random() * 0.28) * (e.fireCdMod || 1));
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
      e.fireCd = Math.round(def.fireCd * (0.86 + Math.random() * 0.28) * (e.fireCdMod || 1));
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
        acid: !!opts.acid,
        emp: !!opts.emp,
        empRadius: opts.empRadius || 0,
        empDamage: opts.empDamage || 0,
        empHit: opts.emp ? new Set() : null,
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
          // ЭМ-снаряд накрывает площадь вокруг себя ещё до попадания.
          if (b.emp) this._empSweep(b);
        }
        b.life--;
        if (b.life <= 0) {
          if (b.grenade) this.explodeGrenade(b);
          if (b.emp) this._empBurst(b);
          b.dead = true;
        } else if (b.dead && b.emp) {
          this._empBurst(b);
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
        let dmg = damage * falloff;
        if (target === this.player) this.damagePlayer(dmg, b.x, b.y);
        else if (isBase) this.damageBase(dmg);
        else {
          // Броня турелей гасит часть урона и от гранат.
          if (target.type === 'turret') dmg *= (1 - this.turretArmor());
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
          // Щит турели (Lumenkai) принимает урон первым.
          let dmg = b.damage;
          if (e.type === 'turret') dmg *= (1 - this.turretArmor());
          if (e.shieldMax > 0 && e.shield > 0) {
            const absorbed = Math.min(e.shield, dmg);
            e.shield -= absorbed;
            dmg -= absorbed;
            this.burst(b.x, b.y, '#c9a4ff', 5, 2.2, 2, 14);
          }
          e.hp -= dmg;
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

    addText(x, y, text, color, size, small) {
      this.texts.push({
        x, y, text, color, size: size || 12, small: !!small,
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
        this.banner = { title: 'УЛЕЙ ВЫСТОЯЛ', sub: 'Рой отступил. Ядро матки в безопасности', timer: 300, maxTimer: 300, good: true };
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
      const def = this.builds[key] || CFG.BUILD[key];
      if (!def) return null;
      // В сенсорном режиме кнопка сразу ставит постройку перед танком,
      // поэтому превью показывает именно ту клетку, куда она встанет.
      const spot = this.findTouchBuildSpot(key);
      const price = this.buildCost(key);
      const afford = this.resources >= price;
      let limited = false;
      if (key === 'drone') limited = this.countDrones() >= this.limits.drone;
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
        reason: limited ? 'Лимит дронов' : (afford ? '' : 'Нужно ' + price),
        selected: key,
        touch: true
      };
    }
  }

  TH.Game = Game;
})(window.TH);

