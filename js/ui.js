/* DOM-интерфейс: HUD, карточки, оверлеи, тосты */
(function (TH) {
  'use strict';

  const U = TH.U;
  const CFG = TH.CFG;

  const UI = {
    game: null,
    els: {},
    _lastUpdate: 0,
    _cache: {},
    _toastTimers: [],

    init(game) {
      this.game = game;
      const $ = (id) => document.getElementById(id);
      this.els = {
        hpFill: $('hpFill'),
        hpValue: $('hpValue'),
        hpReadout: document.querySelector('.readout-hp'),
        baseReadout: document.querySelector('.readout-base'),
        baseFill: $('baseFill'),
        baseValue: $('baseValue'),
        shieldReadout: $('shieldReadout'),
        shieldFill: $('shieldFill'),
        shieldValue: $('shieldValue'),
        shieldSub: $('shieldSub'),
        resValue: $('resValue'),
        resSub: $('resSub'),
        waveValue: $('waveValue'),
        waveSub: $('waveSub'),
        soundBtn: $('soundBtn'),
        slowBtn: $('slowBtn'),
        pauseBtn: $('pauseBtn'),
        startOverlay: $('startOverlay'),
        pauseOverlay: $('pauseOverlay'),
        endOverlay: $('endOverlay'),
        startBtn: $('startBtn'),
        resumeBtn: $('resumeBtn'),
        restartPauseBtn: $('restartPauseBtn'),
        restartBtn: $('restartBtn'),
        endEyebrow: $('endEyebrow'),
        endTitle: $('endTitle'),
        endText: $('endText'),
        endWaves: $('endWaves'),
        endKills: $('endKills'),
        endCollected: $('endCollected'),
        endScore: $('endScore'),
        endTime: $('endTime'),
        endDeaths: $('endDeaths'),
        toasts: $('toasts'),
        damageFlash: $('damageFlash'),
        modBadge: $('modBadge'),
        droneCount: $('droneCount'),
        collectorCount: $('collectorCount'),
        repairCount: $('repairCount'),
        damageLevel: $('damageLevel'),
        armorLevel: $('armorLevel'),
        speedLevel: $('speedLevel'),
        damageCost: $('damageCost'),
        armorCost: $('armorCost'),
        speedCost: $('speedCost')
      };

      // Метка сборки: видно, что загрузилась свежая версия, а не кеш.
      const tag = $('buildTag');
      if (tag) tag.textContent = 'СБОРКА ' + (TH.BUILD || 0);
      this.staleBuild = !(CFG.LATE && CFG.BASE && CFG.BASE.shieldHp && CFG.ENEMY_TYPES.grenadier);

      // Кнопки и карточки.
      this.els.startBtn.addEventListener('click', () => {
        TH.Audio.init();
        TH.Audio.play('click');
        // На телефоне сразу разворачиваем игру на весь экран (нужен жест пользователя).
        if (game.touchMode && TH.Mobile && TH.Mobile.requestFullscreen) TH.Mobile.requestFullscreen();
        this.hideOverlays();
        game.start();
        if (this.staleBuild) {
          setTimeout(() => this.toast(
            'Загружена старая версия из кеша. Нажмите Ctrl+F5 (на телефоне — обновите страницу).',
            'bad'), 400);
        }
      });
      this.els.resumeBtn.addEventListener('click', () => {
        game.setPaused(false);
        TH.Audio.play('click');
      });
      this.els.restartPauseBtn.addEventListener('click', () => {
        this.hideOverlays();
        game.restart();
      });
      this.els.restartBtn.addEventListener('click', () => {
        this.hideOverlays();
        game.restart();
      });
      this.els.pauseBtn.addEventListener('click', () => {
        if (game.phase === 'menu' || game.phase === 'won' || game.phase === 'lost') return;
        game.togglePause();
      });
      this.els.soundBtn.addEventListener('click', () => {
        TH.Audio.init();
        const muted = TH.Audio.toggle();
        this.setMuted(muted);
      });
      if (this.els.slowBtn) {
        this.els.slowBtn.addEventListener('click', () => game.toggleSlow());
      }

      document.querySelectorAll('.build-card').forEach((card) => {
        card.addEventListener('click', () => {
          if (!game.isActive()) return;
          const key = card.dataset.build;
          // Ремонтник и сборщик вызываются сразу: их некуда ставить мышью.
          if (key === 'repair') game.repairAction();
          else if (key === 'collector') game.collectorAction();
          else game.selectBuild(key);
          card.blur();
        });
      });
      document.querySelectorAll('.upgrade-card').forEach((card) => {
        card.addEventListener('click', () => {
          if (!game.isActive()) return;
          game.buyUpgrade(card.dataset.upgrade);
          card.blur();
        });
      });

      document.addEventListener('contextmenu', (e) => {
        if (e.target && (e.target.closest('.card') || e.target.id === 'game')) e.preventDefault();
      });

      let storedMuted = false;
      try {
        storedMuted = localStorage.getItem('tankhive.muted') === '1';
      } catch (e) {
        storedMuted = false;
      }
      this.setMuted(storedMuted);
      this.setSelectedBuild(game.selectedBuild);
      this.hideOverlays();
      this.els.startOverlay.hidden = false;
      this.update(game, true);
    },

    setMuted(muted) {
      if (!this.els.soundBtn) return;
      this.els.soundBtn.classList.toggle('is-muted', !!muted);
      this.els.soundBtn.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
    },

    setSelectedBuild(name) {
      document.querySelectorAll('.build-card').forEach((card) => {
        const active = card.dataset.build === name;
        card.classList.toggle('is-selected', active);
        card.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    },

    /** Переключить подсказки интерфейса между мышью и сенсором. */
    setInputMode(touch) {
      const root = document.documentElement;
      root.classList.toggle('mode-touch', !!touch);
      root.classList.toggle('mode-mouse', !touch);
      const canvas = document.getElementById('game');
      if (canvas) canvas.style.cursor = touch ? 'default' : '';
      const hint = document.getElementById('autoHint');
      if (hint) hint.hidden = !touch;
      this.setAutoAim(this.game ? this.game.autoAim : false);
    },

    /** Индикатор автоогня в HUD. */
    setAutoAim(on) {
      const badge = document.getElementById('autoBadge');
      if (!badge) return;
      badge.classList.toggle('is-on', !!on);
      badge.textContent = on ? 'АВТООГОНЬ' : 'РУЧНОЙ ОГОНЬ';
    },

    /** Индикатор слоу-снарядов. */
    setSlow(on) {
      const btn = this.els.slowBtn;
      if (btn) {
        btn.classList.toggle('is-slow', !!on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      const badge = document.getElementById('slowBadge');
      if (badge) {
        badge.hidden = !on;
        badge.textContent = 'ЗАМЕДЛИТЕЛЬ −65%';
      }
    },

    /** Подсветить бейдж модификатора при получении ящика. */
    pulseModifier() {
      const badge = this.els.modBadge;
      if (!badge) return;
      badge.classList.remove('is-pulse');
      void badge.offsetWidth;
      badge.classList.add('is-pulse');
    },

    hideOverlays() {
      if (this.els.startOverlay) this.els.startOverlay.hidden = true;
      if (this.els.pauseOverlay) this.els.pauseOverlay.hidden = true;
      if (this.els.endOverlay) this.els.endOverlay.hidden = true;
    },

    showPause() {
      if (!this.els.pauseOverlay) return;
      this.els.endOverlay.hidden = true;
      this.els.pauseOverlay.hidden = false;
    },

    showEnd(won, game) {
      this.els.startOverlay.hidden = true;
      this.els.pauseOverlay.hidden = true;
      this.els.endOverlay.hidden = false;

      const eyebrow = this.els.endEyebrow;
      eyebrow.classList.remove('bad', 'good');
      eyebrow.classList.add(won ? 'good' : 'bad');
      eyebrow.innerHTML = '<i></i> ' + (won ? 'ОПЕРАЦИЯ ЗАВЕРШЕНА' : 'СВЯЗЬ С МАТКОЙ ПОТЕРЯНА');

      this.els.endTitle.textContent = won ? 'Улей выстоял' : 'Матка пала';
      this.els.endTitle.style.color = won ? '#e9fff9' : '#ffd7de';
      this.els.endText.textContent = won
        ? 'Все ' + CFG.WAVES.length + ' волн роя отбиты. Ядро стабильно, сектор 7 удержан.'
        : 'Рой прорвался к ядру. Соберите больше кристаллов и укрепите периметр в следующий раз.';

      this.els.endWaves.textContent = game.stats.wavesCleared + ' / ' + CFG.WAVES.length;
      this.els.endKills.textContent = game.stats.kills;
      this.els.endCollected.textContent = game.stats.collected;
      this.els.endScore.textContent = game.stats.score;
      this.els.endTime.textContent = U.formatTime(game.getTimeSeconds());
      this.els.endDeaths.textContent = 'Потерь танка: ' + game.stats.deaths;

      this.update(game, true);
    },

    toast(text, kind) {
      if (!this.els.toasts) return;
      const el = document.createElement('div');
      el.className = 'toast' + (kind === 'bad' ? ' is-bad' : kind === 'good' ? ' is-good' : '');
      el.textContent = text;
      this.els.toasts.appendChild(el);

      while (this.els.toasts.children.length > 4) {
        this.els.toasts.firstElementChild.remove();
      }
      const timer = setTimeout(() => {
        el.classList.add('is-out');
        setTimeout(() => el.remove(), 300);
      }, 2300);
      this._toastTimers.push(timer);
      if (this._toastTimers.length > 20) this._toastTimers.shift();
    },

    flashDamage(isBase) {
      const el = this.els.damageFlash;
      if (!el) return;
      el.classList.remove('is-active');
      el.classList.toggle('is-base', !!isBase);
      // Перезапуск анимации.
      void el.offsetWidth;
      el.classList.add('is-active');
    },

    _setText(el, value) {
      if (!el) return;
      if (el.textContent !== String(value)) el.textContent = value;
    },

    _setWidth(el, ratio) {
      if (!el) return;
      const value = Math.max(0, Math.min(100, ratio * 100)).toFixed(1) + '%';
      if (el.style.width !== value) el.style.width = value;
    },

    update(game, force) {
      if (!this.els.hpFill) return;
      const now = performance.now();
      if (!force && now - this._lastUpdate < 70) return;
      this._lastUpdate = now;

      const p = game.player;
      const b = game.base;
      this._setText(this.els.hpValue, Math.max(0, Math.ceil(p.hp)) + ' / ' + Math.round(p.maxHp));
      this._setWidth(this.els.hpFill, p.hp / p.maxHp);
      this._setText(this.els.baseValue, Math.max(0, Math.ceil(b.hp)) + ' / ' + Math.round(b.maxHp));
      this._setWidth(this.els.baseFill, b.hp / b.maxHp);
      if (this.els.shieldReadout) {
        const showShield = !!b.shieldActive && b.shieldMax > 0;
        this.els.shieldReadout.hidden = !showShield;
        if (showShield) {
          this._setText(this.els.shieldValue,
            Math.max(0, Math.ceil(b.shield)) + ' / ' + Math.round(b.shieldMax));
          this._setWidth(this.els.shieldFill, b.shield / b.shieldMax);
          this.els.shieldReadout.classList.toggle('is-critical', b.shield / b.shieldMax < 0.25);
          if (this.els.shieldSub) {
            this._setText(this.els.shieldSub, game.upgrades.armor >= 6
              ? 'броня 6 · ремонт'
              : 'нужна броня 6');
          }
        }
      }
      this._setText(this.els.resValue, Number.isInteger(game.resources)
        ? game.resources : game.resources.toFixed(1));
      if (this.els.hpReadout) this.els.hpReadout.classList.toggle('is-critical', p.hp / p.maxHp < 0.3);
      if (this.els.baseReadout) this.els.baseReadout.classList.toggle('is-critical', b.hp / b.maxHp < 0.3);

      // Фаза и волна. Сектор показывается, чтобы переход на лаву был заметен.
      const sector = game.lavaMap ? ' · СЕКТОР 2' : '';
      let waveValue = (game.waveIndex + 1) + ' / ' + CFG.WAVES.length;
      let waveSub = 'подготовка';
      if (game.phase === 'menu') {
        waveValue = '0 / ' + CFG.WAVES.length;
        waveSub = 'ожидание';
      } else if (game.phase === 'prep') {
        waveSub = 'через ' + U.formatTime(game.waveTimer / 60) + sector;
      } else if (game.phase === 'wave') {
        waveSub = 'врагов: ' + game.getEnemiesLeft() + sector;
      } else if (game.phase === 'cleared') {
        waveSub = 'волна отбита' + sector;
      } else if (game.phase === 'won') {
        waveValue = CFG.WAVES.length + ' / ' + CFG.WAVES.length;
        waveSub = 'сектор удержан';
      } else if (game.phase === 'lost') {
        waveSub = 'матка потеряна';
      }
      this._setText(this.els.waveValue, waveValue);
      this._setText(this.els.waveSub, waveSub);
      this._setText(this.els.resSub, game.collectLeft > 0
        ? 'сбор ' + Math.floor(game.collectCap - game.collectLeft) + '/' + game.collectCap
        : 'лимит раунда');

      // Карточки построек.
      document.querySelectorAll('.build-card').forEach((card) => {
        const key = card.dataset.build;
        const def = CFG.BUILD[key];
        let limited = false;
        if (key === 'drone') limited = game.countDrones() >= CFG.DRONE_LIMIT;
        if (key === 'collector') limited = game.countCollectors() >= CFG.COLLECTOR_LIMIT;
        if (key === 'repair') limited = game.countRepairmen() >= CFG.REPAIR_LIMIT;
        const noMoney = game.resources < def.cost;
        card.classList.toggle('is-disabled', limited || noMoney);
        card.classList.toggle('is-selected', game.selectedBuild === key);
        card.setAttribute('aria-pressed', game.selectedBuild === key ? 'true' : 'false');
        if (limited) card.classList.add('is-limited');
        else card.classList.remove('is-limited');
      });
      if (this.els.droneCount) {
        this._setText(this.els.droneCount, 'прикрытие · ' + game.countDrones() + '/' + CFG.DRONE_LIMIT);
      }
      if (this.els.collectorCount) {
        this._setText(this.els.collectorCount, 'сам собирает · ' + game.countCollectors() + '/' + CFG.COLLECTOR_LIMIT);
      }
      if (this.els.repairCount) {
        const need = game.repairNeed ? game.repairNeed() : 0;
        this._setText(this.els.repairCount, need > 0
          ? 'чинить · ' + game.countRepairmen() + '/' + CFG.REPAIR_LIMIT + ' · −' + need
          : 'матка/барьеры · ' + game.countRepairmen() + '/' + CFG.REPAIR_LIMIT);
      }

      // Модификатор турелей.
      const mod = game.turretMod;
      if (this.els.modBadge) {
        this.els.modBadge.hidden = !mod;
        if (mod) {
          const bonus = game.turretDamageBonus ? ' +' + Math.round(game.turretDamageBonus * 100) + '%' : '';
          this.els.modBadge.textContent = 'ТУРЕЛИ ×' + mod.shots + bonus;
          this.els.modBadge.style.setProperty('--mod-color', mod.color);
          this.els.modBadge.classList.add('is-on');
        }
      }

      // Улучшения.
      const lvlD = game.upgrades.damage;
      const lvlA = game.upgrades.armor;
      const lvlS = game.upgrades.speed;
      this._updateUpgrade('damage', lvlD, this.els.damageLevel, this.els.damageCost, game, 'ур. ' + (lvlD + 1) + ' · ' + (CFG.PLAYER.damage + lvlD * 4) + ' урон');
      this._updateUpgrade('armor', lvlA, this.els.armorLevel, this.els.armorCost, game, 'ур. ' + (lvlA + 1) + ' · ' + (CFG.PLAYER.hp + lvlA * 22) + ' HP');
      this._updateUpgrade('speed', lvlS, this.els.speedLevel, this.els.speedCost, game, 'ур. ' + (lvlS + 1) + ' · ' + (CFG.PLAYER.speed + lvlS * 0.18).toFixed(2));

      // Кнопки.
      if (this.els.pauseBtn) {
        const disabled = game.phase === 'menu' || game.phase === 'won' || game.phase === 'lost';
        this.els.pauseBtn.disabled = disabled;
        this.els.pauseBtn.style.opacity = disabled ? '0.35' : '';
        this.els.pauseBtn.setAttribute('aria-label', game.paused ? 'Продолжить' : 'Пауза');
      }
      if (this.els.soundBtn) {
        this.els.soundBtn.classList.toggle('is-muted', TH.Audio.muted);
      }
      if (this.els.slowBtn) {
        this.els.slowBtn.classList.toggle('is-slow', !!game.slowMode);
        this.els.slowBtn.setAttribute('aria-pressed', game.slowMode ? 'true' : 'false');
        this.els.slowBtn.disabled = game.phase === 'menu' || game.phase === 'won' || game.phase === 'lost';
      }
      const slowBadge = document.getElementById('slowBadge');
      if (slowBadge) slowBadge.hidden = !game.slowMode;
    },

    _updateUpgrade(key, level, levelEl, costEl, game, levelText) {
      const def = CFG.UPGRADES[key];
      const max = level >= def.costs.length;
      this._setText(levelEl, max ? 'макс · ' + level + ' ур.' : levelText);
      if (costEl) {
        if (max) {
          costEl.innerHTML = 'MAX';
          costEl.classList.add('is-max');
        } else {
          costEl.innerHTML = '<i class="crystal"></i>' + def.costs[level];
          costEl.classList.remove('is-max');
        }
      }
      const card = document.querySelector('.upgrade-card[data-upgrade="' + key + '"]');
      if (card) {
        card.classList.toggle('is-max', max);
        card.classList.toggle('is-disabled', !max && game.resources < def.costs[level]);
        card.classList.toggle('is-selected', false);
      }
    }
  };

  TH.UI = UI;
})(window.TH);
