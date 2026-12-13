/* =========================================================================
   ТАНКОВЫЙ УЛЕЙ — сенсорное управление (Android / планшеты)
   Джойстик с мультитачем, кнопки «Огонь / Постройка / Улучшения / Снос»,
   полноэкранный режим и блокировка поворота в альбомную ориентацию.
   ========================================================================= */
(function (TH) {
  'use strict';

  const CFG = TH.CFG;

  const Mobile = {
    game: null,
    els: {},
    active: false,
    stickPointerId: null,
    stickCenter: { x: 0, y: 0 },
    stickRadius: 56,
    fwPointerId: null,
    _lastFireShot: 0,
    _raf: 0,

    init(game) {
      this.game = game;
      const $ = (id) => document.getElementById(id);
      this.els = {
        root: $('touchControls'),
        stage: $('stage'),
        stick: $('touchStick'),
        knob: $('touchKnob'),
        fire: $('tcFire'),
        building: Array.from(document.querySelectorAll('[data-tc-build]')),
        upgrades: Array.from(document.querySelectorAll('[data-tc-upgrade]')),
        salvage: $('tcSalvage'),
        collector: $('tcCollector'),
        repair: $('tcRepair'),
        slow: $('tcSlow'),
        sound: $('tcSound'),
        autoBtn: $('tcAuto'),
        pause: $('tcPause'),
        modeBtn: $('modeBtn')
      };

      this.el = document.documentElement;
      this._detectEnv();
      this._bindStick();
      this._bindButtons();
      this._bindStageGestures();
      this._bindModeButton();
      this._bindAutoButton();
      this._bindFullscreen();
      this.syncMode(game.touchMode);
      this._loop();
    },

    /* ------------------------------------------------------------------ */
    /*  Окружение                                                          */
    /* ------------------------------------------------------------------ */

    _detectEnv() {
      const coarse = typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches;
      const maxTouch = navigator.maxTouchPoints || 0;
      this.isTouchDevice = coarse || maxTouch > 0;
      this.el.classList.toggle('is-touch', this.isTouchDevice);
      this.el.classList.toggle('is-android', /Android/i.test(navigator.userAgent));
    },

    /** Показать/скрыть экранные кнопки и заглушить обычные подсказки. */
    syncMode(touch) {
      this.active = !!touch;
      if (this.els.root) this.els.root.hidden = !this.active;
      this.el.classList.toggle('tc-on', this.active);
      if (this.els.modeBtn) {
        this.els.modeBtn.classList.toggle('is-active', this.active);
        this.els.modeBtn.setAttribute('aria-pressed', this.active ? 'true' : 'false');
      }
      // Класс cubic UI: на сенсоре курсор не нужен.
      this.el.classList.toggle('is-touch', this.isTouchDevice || this.active);
      if (!this.active) this.reset();
      // Автоогонь включён по умолчанию в сенсорном режиме.
      if (this.game && this.game.setAutoAim) this.game.setAutoAim(this.active);
      this._refreshButtons();
      // После переключения режима stage может ещё не перестроиться.
      requestAnimationFrame(() => this._resize());
    },

    reset() {
      this.stickPointerId = null;
      this.fwPointerId = null;
      if (this.els.stick) this.els.stick.classList.remove('is-active');
      if (this.els.knob) this.els.knob.style.transform = 'translate(0px, 0px)';
      if (this.game) {
        this.game.setStick(0, 0);
        this.game.setFireHeld(false, false);
      }
      this._pressed = {};
      if (this.els.fire) this.els.fire.classList.remove('is-pressed');
      document.querySelectorAll('.tc-btn.is-pressed').forEach((b) => b.classList.remove('is-pressed'));
    },

    haptic(ms) {
      if (CFG.TOUCH.haptics && navigator.vibrate) {
        try { navigator.vibrate(ms || 8); } catch (e) { /* не критично */ }
      }
    },

    /* ------------------------------------------------------------------ */
    /*  Джойстик                                                           */
    /* ------------------------------------------------------------------ */

    _stickLocal(e) {
      const rect = this.els.stick.getBoundingClientRect();
      return {
        x: e.clientX - rect.left - rect.width / 2,
        y: e.clientY - rect.top - rect.height / 2,
        radius: rect.width * 0.43
      };
    },

    _applyStick(e) {
      const p = this._stickLocal(e);
      const len = Math.hypot(p.x, p.y) || 1;
      const k = Math.min(1, len / p.radius);
      const nx = (p.x / len) * k;
      const ny = (p.y / len) * k;
      const px = nx * p.radius;
      const py = ny * p.radius;
      if (this.els.knob) {
        this.els.knob.style.transform = 'translate(' + px.toFixed(1) + 'px, ' + py.toFixed(1) + 'px)';
      }
      this.game.setStick(nx, ny);
    },

    _bindStick() {
      const stick = this.els.stick;
      if (!stick) return;

      const start = (e) => {
        if (this.stickPointerId !== null) return;
        this.stickPointerId = e.pointerId;
        stick.setPointerCapture && stick.setPointerCapture(e.pointerId);
        stick.classList.add('is-active');
        this._applyStick(e);
        this.haptic(6);
        e.preventDefault();
      };
      const move = (e) => {
        if (this.stickPointerId !== e.pointerId) return;
        this._applyStick(e);
        e.preventDefault();
      };
      const end = (e) => {
        if (this.stickPointerId !== e.pointerId) return;
        this.stickPointerId = null;
        stick.classList.remove('is-active');
        if (this.els.knob) this.els.knob.style.transform = 'translate(0px, 0px)';
        this.game.setStick(0, 0);
        e.preventDefault();
      };

      stick.addEventListener('pointerdown', start);
      stick.addEventListener('pointermove', move);
      stick.addEventListener('pointerup', end);
      stick.addEventListener('pointercancel', end);
      stick.addEventListener('lostpointercapture', end);
    },

    /* ------------------------------------------------------------------ */
    /*  Кнопки                                                             */
    /* ------------------------------------------------------------------ */

    /** Нажимаем кнопку по pointerdown — без задержки 300 мс и без потери фокуса. */
    _bindTap(el, handler) {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        if (el.disabled) return;
        el.classList.add('is-pressed');
        this.haptic(6);
        e.preventDefault();
        e.stopPropagation();
        if (this.game && !this.game.isActive() && el.id !== 'tcPause' && el.id !== 'tcSound') return;
        try {
          handler(e);
        } finally {
          setTimeout(() => el.classList.remove('is-pressed'), 120);
        }
      });
      // Не даём фокусу уйти с canvas и не открывать контекстное меню.
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    },

    _bindButtons() {
      const g = this.game;

      // Огонь: держим — стреляем; при первом касании ставим одиночный выстрел.
      const fire = this.els.fire;
      if (fire) {
        const down = (e) => {
          if (this.fwPointerId !== null) return;
          this.fwPointerId = e.pointerId;
          fire.setPointerCapture && fire.setPointerCapture(e.pointerId);
          fire.classList.add('is-pressed');
          this.haptic(8);
          g.setFireHeld(true, true);
          e.preventDefault();
        };
        const up = (e) => {
          if (this.fwPointerId !== e.pointerId) return;
          this.fwPointerId = null;
          fire.classList.remove('is-pressed');
          g.setFireHeld(false, false);
          e.preventDefault();
        };
        fire.addEventListener('pointerdown', down);
        fire.addEventListener('pointerup', up);
        fire.addEventListener('pointercancel', up);
        fire.addEventListener('lostpointercapture', up);
        fire.addEventListener('contextmenu', (e) => e.preventDefault());
      }

      this.els.building.forEach((btn) => {
        this._bindTap(btn, () => g.buildAction(btn.dataset.tcBuild));
      });

      this.els.upgrades.forEach((btn) => {
        this._bindTap(btn, () => g.buyUpgrade(btn.dataset.tcUpgrade));
      });

      this._bindTap(this.els.salvage, () => g.salvageAction());
      if (this.els.collector) this._bindTap(this.els.collector, () => g.collectorAction());
      if (this.els.repair) this._bindTap(this.els.repair, () => g.repairAction());
      if (this.els.slow) this._bindTap(this.els.slow, () => {
        g.toggleSlow();
        this._refreshButtons();
      });
      this._bindTap(this.els.sound, () => {
        const muted = g.toggleSound();
        TH.UI.setMuted(muted);
        this.toast(muted ? 'Звук выключен' : 'Звук включён');
      });
      this._bindTap(this.els.pause, () => g.togglePause());

      // Свайп по сцене — подсказка, что кнопки здесь кликабельные.
      const stage = this.els.stage;
      if (stage) {
        stage.addEventListener('contextmenu', (e) => {
          if (this.active) e.preventDefault();
        });
      }
    },

    toast(text) {
      if (TH.UI && TH.UI.toast) TH.UI.toast(text, 'info');
    },

    /* ------------------------------------------------------------------ */
    /*  Сенсорные жесты на сцене (альтернатива джойстику)                   */
    /* ------------------------------------------------------------------ */

    /**
     * Тап по полю — дополнительный выстрел, когда палец не на кнопке.
     * Свайпы не перехватываем: движение остаётся за джойстиком.
     */
    _bindStageGestures() {
      const stage = this.els.stage;
      if (!stage) return;
      let gestureId = null;
      let startX = 0;
      let startY = 0;
      let moved = false;
      let lastShot = 0;

      const isControl = (e) => {
        const t = e.target;
        return !!(t && t.closest && t.closest('.tc-btn, .tc-stick, .overlay, .topbar, .dock'));
      };

      const down = (e) => {
        if (!this.active || !this.game.isActive()) return;
        if (gestureId !== null || e.pointerType === 'mouse') return;
        if (isControl(e)) return;
        gestureId = e.pointerId;
        startX = e.clientX;
        startY = e.clientY;
        moved = false;
      };

      const move = (e) => {
        if (gestureId !== e.pointerId) return;
        if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) > 22) moved = true;
      };

      const end = (e) => {
        if (gestureId !== e.pointerId) return;
        gestureId = null;
        if (moved) return;
        const now = performance.now();
        if (now - lastShot < 120) return;
        lastShot = now;
        this.game._tryPlayerShot();
      };

      stage.addEventListener('pointerdown', down, { passive: true });
      stage.addEventListener('pointermove', move, { passive: true });
      stage.addEventListener('pointerup', end, { passive: true });
      stage.addEventListener('pointercancel', (e) => {
        if (gestureId === e.pointerId) gestureId = null;
      });
    },

    /* ------------------------------------------------------------------ */
    /*  Переключатель режима и полный экран                                */
    /* ------------------------------------------------------------------ */

    _bindModeButton() {
      const btn = this.els.modeBtn;
      if (!btn) return;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const g = this.game;
        g.setInputMode(g.touchMode ? 'mouse' : 'touch');
        if (g.touchMode) this.requestFullscreen();
        btn.blur();
      });
    },

    /** Экранная кнопка «Авто»: автоприцел и автоогонь. */
    _bindAutoButton() {
      const btn = this.els.autoBtn;
      if (!btn) return;
      this._bindTap(btn, () => {
        const g = this.game;
        g.setAutoAim(!g.autoAim);
        this.toast(g.autoAim ? 'Автоогонь включён' : 'Автоогонь выключен — жмите «Огонь»');
        this._refreshButtons();
      });
      btn.classList.toggle('is-on', !!this.game.autoAim);
      btn.setAttribute('aria-pressed', this.game.autoAim ? 'true' : 'false');
    },

    /**
     * Полный экран и блокировка ориентации.
     * Вызывается по нажатию «Запустить» — браузер требует жест пользователя.
     */
    requestFullscreen() {
      const stage = this.els.stage;
      if (!stage || !this.isTouchDevice) return;
      // Полный экран на всё приложение: HUD и кнопки остаются на месте.
      const target = document.querySelector('.app') || stage;
      const req = target.requestFullscreen || target.webkitRequestFullscreen;
      if (!req) return;
      try {
        const result = req.call(target, { navigationUI: 'hide' });
        if (result && result.then) {
          result.then(() => {
            this.lockLandscape();
            this._resize();
          }).catch(() => { /* запрещено — не беда */ });
        } else {
          this.lockLandscape();
        }
      } catch (e) {
        /* некоторые WebView запрещают fullscreen — игра работает и так */
      }
    },

    lockLandscape() {
      const so = screen.orientation;
      if (so && typeof so.lock === 'function') {
        so.lock('landscape').catch(() => { /* iOS и десктоп не разрешают */ });
      }
    },

    _bindFullscreen() {
      const handler = () => {
        if (!this.active) return;
        const fs = document.fullscreenElement || document.webkitFullscreenElement;
        this.el.classList.toggle('is-fullscreen', !!fs);
        this._resize();
      };
      document.addEventListener('fullscreenchange', handler);
      document.addEventListener('webkitfullscreenchange', handler);
      window.addEventListener('orientationchange', () => setTimeout(() => this._resize(), 150));
      window.addEventListener('resize', () => this._resize());
    },

    _resize() {
      const stick = this.els.stick;
      if (!stick) return;
      const rect = stick.getBoundingClientRect();
      this.stickRadius = rect.width * 0.43;

      // В альбомной ориентации по бокам сцены остаются чёрные поля.
      // Если места достаточно, уводим джойстик и кнопки туда, чтобы
      // они не закрывали игровое поле.
      const stage = this.els.stage;
      if (!stage) return;
      const s = stage.getBoundingClientRect();
      const left = s.left;
      const right = Math.max(0, window.innerWidth - s.right);
      const base = parseFloat(getComputedStyle(stage).getPropertyValue('--tc-base')) || 22;
      const actionW = base * 2.15 * 3 + 12;
      const stickW = base * 2.3 + 18;
      // Уводим управление в боковые поля только если оно там ПОЛНОСТЬЮ
      // помещается. Иначе кнопки остаются в сцене: иначе высокий стек
      // рядов вылезал за её верх и наезжал на верхнюю панель.
      const actionH = base * 2.15 * 4 + base * 2.8 + 40;
      const topbar = document.querySelector('.topbar');
      const topbarBottom = topbar ? topbar.getBoundingClientRect().bottom : 0;
      const roomH = s.bottom - topbarBottom - 8;
      const docked = this.active && this.game && this.game.isActive() &&
        window.innerHeight <= 620 &&
        left >= stickW + 20 &&
        right >= actionW + 16 &&
        actionH <= roomH;
      stage.classList.toggle('tc-side', docked);
      if (docked) {
        stage.style.setProperty('--tc-side-left', left.toFixed(1) + 'px');
        stage.style.setProperty('--tc-side-right', right.toFixed(1) + 'px');
      }
      this.controlsDocked = docked;
    },

    /* ------------------------------------------------------------------ */
    /*  Живая синхронизация кнопок                                         */
    /* ------------------------------------------------------------------ */

    _loop() {
      const tick = () => {
        if (!this.active) {
          this._raf = requestAnimationFrame(tick);
          return;
        }
        this._refreshButtons();
        this._layoutTick = (this._layoutTick || 0) + 1;
        // Периодически пересчитываем боковые поля: старт, пауза,
        // поворот экрана и fullscreen меняют геометрию сцены.
        if (this._layoutTick % 30 === 0) this._resize();
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    },

    _refreshButtons() {
      const g = this.game;
      // На маленькой сцене элементы управления могут быть ещё скрыты:
      // обновлять ARIA/классы у невидимых кнопок незачем.
      const stage = this.els.stage;
      if (stage && stage.offsetParent === null) return;
      if (!g || !this.els.building || !this.els.building.length) return;
      const paused = !g.isActive();
      const builds = g.builds || CFG.BUILD;
      const limits = g.limits || { drone: CFG.DRONE_LIMIT, repair: CFG.REPAIR_LIMIT, collector: CFG.COLLECTOR_LIMIT };
      for (const btn of this.els.building) {
        const key = btn.dataset.tcBuild;
        const def = builds[key] || CFG.BUILD[key];
        if (!def) continue;
        let disabled = paused || g.resources < def.cost;
        if (key === 'drone' && g.countDrones() >= limits.drone) disabled = true;
        btn.classList.toggle('is-disabled', disabled);
        btn.classList.toggle('is-selected', g.selectedBuild === key);
      }
      for (const btn of this.els.upgrades) {
        const key = btn.dataset.tcUpgrade;
        const def = CFG.UPGRADES[key];
        if (!def) continue;
        const level = g.upgrades[key];
        const pending = g.pendingFor ? g.pendingFor(key) : null;
        const max = level >= def.costs.length;
        const price = max ? 0 : (g.upgradeCost ? g.upgradeCost(key, level) : def.costs[level]);
        const disabled = paused || max || !!pending || g.resources < price;
        btn.classList.toggle('is-disabled', disabled);
        btn.classList.toggle('is-working', !!pending);
      }
      if (this.els.pause) {
        const disabled = g.phase === 'menu' || g.phase === 'won' || g.phase === 'lost';
        this.els.pause.disabled = disabled;
        this.els.pause.classList.toggle('is-disabled', disabled);
      }
      if (this.els.sound) {
        this.els.sound.classList.toggle('is-disabled', TH.Audio.muted);
      }
      if (this.els.autoBtn) {
        this.els.autoBtn.classList.toggle('is-on', !!g.autoAim);
        this.els.autoBtn.setAttribute('aria-pressed', g.autoAim ? 'true' : 'false');
      }
      if (this.els.collector) {
        this.els.collector.classList.toggle('is-disabled',
          paused || g.resources < builds.collector.cost || g.countCollectors() >= limits.collector);
      }
      if (this.els.repair) {
        this.els.repair.classList.toggle('is-disabled',
          paused || g.resources < builds.repair.cost || g.countRepairmen() >= limits.repair);
        this.els.repair.classList.toggle('is-selected', g.repairNeed && g.repairNeed() > 0);
      }
      if (this.els.slow) {
        this.els.slow.classList.toggle('is-on', !!g.slowMode);
        this.els.slow.setAttribute('aria-pressed', g.slowMode ? 'true' : 'false');
        this.els.slow.classList.toggle('is-disabled', paused || g.phase === 'menu');
      }
    }
  };

  TH.Mobile = Mobile;
})(window.TH);
