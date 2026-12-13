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

      // Выбор расы на стартовом экране.
      const raceCards = Array.from(document.querySelectorAll('.race-card'));
      const selectRace = (id) => {
        game.setRace(id);
        for (const c of raceCards) {
          const on = c.dataset.race === id;
          c.classList.toggle('is-selected', on);
          c.setAttribute('aria-checked', on ? 'true' : 'false');
        }
        this._applyRaceTheme(id);
      };
      for (const c of raceCards) {
        c.addEventListener('click', () => {
          TH.Audio.init();
          TH.Audio.play('click');
          selectRace(c.dataset.race);
        });
      }
      selectRace(game.raceId || 'antesur');

      document.querySelectorAll('.build-card').forEach((card) => {
        card.addEventListener('click', () => {
          if (!game.isActive()) return;
          const key = card.dataset.build;
          // Ремонтник и сборщик вызываются сразу: их некуда ставить мышью.
          if (key === 'repair') game.repairAction();
          else if (key === 'collector') game.collectorAction();
          else if (game.selectedBuild === key) {
            // Повторный клик по выбранной постройке снимает выбор:
            // курсор перестаёт таскать призрак здания.
            game.selectBuild(null);
            TH.Audio.play('click');
          } else game.selectBuild(key);
          card.blur();
        });
      });
      // Ветки развития турелей.
      document.querySelectorAll('.branch-card').forEach((card) => {
        card.addEventListener('click', () => {
          if (!game.isActive()) return;
          if (game.turretBranch) return;
          const ok = game.pickBranch(card.dataset.branch);
          card.classList.remove('is-selected');
          card.blur();
          if (ok) {
            // Убираем подсветку и «залипание»: остаётся только выбранная ветка.
            document.querySelectorAll('.branch-card').forEach((c) => {
              c.classList.remove('is-selected');
              c.blur();
            });
            if (TH.UI && TH.UI.update) TH.UI.update(game, true);
          }
        });
      });
      // ЭМ-оружие командира.
      const empBtn = document.getElementById('empBtn');
      if (empBtn) {
        empBtn.addEventListener('click', () => {
          if (!game.isActive()) return;
          game.toggleEmp();
          empBtn.blur();
        });
      }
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

    /** Красит подпись расы и рамку сцены в цвет выбранной фракции. */
    _applyRaceTheme(id) {
      const race = TH.RACES && TH.RACES[id];
      const app = document.querySelector('.app');
      if (app) {
        for (const key of TH.RACE_ORDER || []) app.classList.remove('race-' + key);
        app.classList.add('race-' + id);
      }
      const tag = document.getElementById('raceTag');
      if (tag && race) tag.textContent = race.name.toUpperCase();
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
      const state = document.getElementById('slowState');
      if (state) state.textContent = on ? 'ВКЛ' : 'выкл';
      const desc = document.getElementById('slowDesc');
      if (desc) desc.textContent = on ? 'снаряды тормозят' : '−65% движению';
      const badge = document.getElementById('slowBadge');
      if (badge) {
        badge.hidden = !on;
        badge.textContent = 'ЗАМЕДЛИТЕЛЬ −65%';
      }
    },

    /** Индикатор ЭМ-оружия командира. */
    setEmp(on) {
      const btn = document.getElementById('empBtn');
      if (btn) {
        btn.classList.toggle('is-emp', !!on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      const state = document.getElementById('empState');
      if (state) state.textContent = on ? 'ВКЛ' : 'выкл';
      const desc = document.getElementById('empDesc');
      if (desc) desc.textContent = on ? 'площадь 2' : 'готово';
      const badge = document.getElementById('empBadge');
      if (badge) {
        badge.hidden = !on;
        badge.textContent = 'ЭМ · РАДИУС 2';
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
        ? 'Рой отступил. Ядро стабильно, сектор 7 удержан.'
        : 'Рой прорвался к ядру. Соберите больше кристаллов и укрепите периметр в следующий раз.';

      this.els.endWaves.textContent = game.stats.wavesCleared;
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

      // Фаза и волна. Количество волн скрыто — это сюрприз.
      const sector = game.lavaMap ? ' · СЕКТОР 2' : '';
      let waveValue = String(game.waveIndex + 1);
      let waveSub = 'подготовка';
      if (game.phase === 'menu') {
        waveValue = '0';
        waveSub = 'ожидание';
      } else if (game.phase === 'prep') {
        waveSub = 'через ' + U.formatTime(game.waveTimer / 60) + sector;
      } else if (game.phase === 'wave') {
        waveSub = 'врагов: ' + game.getEnemiesLeft() + sector;
      } else if (game.phase === 'cleared') {
        waveSub = 'волна отбита' + sector;
      } else if (game.phase === 'won') {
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
      const builds = game.builds || CFG.BUILD;
      const limits = game.limits || { drone: CFG.DRONE_LIMIT, repair: CFG.REPAIR_LIMIT, collector: CFG.COLLECTOR_LIMIT };
      document.querySelectorAll('.build-card').forEach((card) => {
        const key = card.dataset.build;
        const def = builds[key] || CFG.BUILD[key];
        let limited = false;
        if (key === 'drone') limited = game.countDrones() >= limits.drone;
        if (key === 'collector') limited = game.countCollectors() >= limits.collector;
        if (key === 'repair') limited = game.countRepairmen() >= limits.repair;
        const noMoney = game.resources < def.cost;
        card.classList.toggle('is-disabled', limited || noMoney);
        card.classList.toggle('is-selected', game.selectedBuild === key);
        card.setAttribute('aria-pressed', game.selectedBuild === key ? 'true' : 'false');
        if (limited) card.classList.add('is-limited');
        else card.classList.remove('is-limited');
        const costEl = card.querySelector('.card-cost');
        if (costEl) costEl.textContent = def.cost;
      });
      if (this.els.droneCount) {
        this._setText(this.els.droneCount, 'прикрытие · ' + game.countDrones() + '/' + limits.drone);
      }
      if (this.els.collectorCount) {
        this._setText(this.els.collectorCount, 'сам собирает · ' + game.countCollectors() + '/' + limits.collector);
      }
      if (this.els.repairCount) {
        const need = game.repairNeed ? game.repairNeed() : 0;
        this._setText(this.els.repairCount, need > 0
          ? 'чинить · ' + game.countRepairmen() + '/' + limits.repair + ' · −' + need
          : 'матка/барьеры · ' + game.countRepairmen() + '/' + limits.repair);
      }

      // Модификатор волны.
      const wmBadge = document.getElementById('waveModBadge');
      if (wmBadge) {
        const wm = game.waveMod;
        wmBadge.hidden = !wm;
        if (wm) {
          wmBadge.textContent = wm.name + ' · ' + wm.desc;
          wmBadge.style.setProperty('--wm-color', wm.color);
        }
      }
      // Событие карты.
      const evBadge = document.getElementById('eventBadge');
      if (evBadge) {
        const ev = game.event;
        evBadge.hidden = !ev;
        if (ev) {
          const sec = Math.ceil(ev.ticks / 60);
          evBadge.textContent = ev.cfg.name + ' · ' + sec + ' с';
          evBadge.style.setProperty('--ev-color', ev.cfg.color);
        }
      }

      // Ветки развития турелей.
      const branchDef = CFG.TURRET_BRANCHES;
      const canPick = game.canPickBranch ? game.canPickBranch() : false;
      document.querySelectorAll('.branch-card').forEach((card) => {
        const key = card.dataset.branch;
        const def = branchDef[key];
        const picked = game.turretBranch === key;
        const other = !!game.turretBranch && !picked;
        const locked = !canPick || other || !!game.turretBranch;
        card.classList.toggle('is-picked', picked);
        // Проигравшая ветка схлопывается: в доке остаётся только выбранная.
        card.classList.toggle('is-collapsed', other);
        card.classList.toggle('is-disabled', locked && !picked);
        card.classList.remove('is-selected');
        card.blur();
        const state = document.getElementById(key + 'State');
        if (state) {
          if (picked) state.textContent = 'выбрано';
          else if (!canPick) state.textContent = 'ур. ' + branchDef.minDamageLevel;
          else state.textContent = 'взять';
        }
        const desc = document.getElementById(key + 'Desc');
        if (desc && def) desc.textContent = def.desc;
      });

      // ЭМ-оружие командира: открывается на 6-м уровне урона.
      const empBtn = document.getElementById('empBtn');
      if (empBtn) {
        const unlocked = game.empUnlocked ? game.empUnlocked() : false;
        const on = !!game.empMode;
        empBtn.classList.toggle('is-emp', on);
        empBtn.classList.toggle('is-locked', !unlocked);
        empBtn.classList.toggle('is-disabled', !unlocked);
        empBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        const st = document.getElementById('empState');
        if (st) st.textContent = on ? 'ВКЛ' : 'выкл';
        const ds = document.getElementById('empDesc');
        if (ds) {
          ds.textContent = unlocked
            ? (on ? 'площадь 2' : 'готово')
            : 'с ' + (CFG.PLAYER.emp.unlockDamageLevel || 6) + ' ур.';
        }
      }

      // Модификатор турелей: временный бонус с обратным отсчётом.
      const mod = game.turretMod;
      if (this.els.modBadge) {
        this.els.modBadge.hidden = !mod;
        if (mod) {
          const left = game.turretModLeft ? game.turretModLeft() : 0;
          const bonus = mod.bonus ? ' +' + Math.round(mod.bonus * 100) + '%' : '';
          this.els.modBadge.textContent = 'ТУРЕЛИ ×' + mod.shots + bonus + ' · ' + left + ' с';
          this.els.modBadge.style.setProperty('--mod-color', mod.color);
          this.els.modBadge.classList.add('is-on');
          this.els.modBadge.classList.toggle('is-ending', left <= 10);
        }
      }

      // Улучшения.
      const lvlD = game.upgrades.damage;
      const lvlA = game.upgrades.armor;
      const lvlS = game.upgrades.speed;
      this._updateUpgrade('damage', lvlD, this.els.damageLevel, this.els.damageCost, game,
        'танк ' + (CFG.PLAYER.damage + lvlD * 4) +
        ' · турель ' + (game.turretDamage ? game.turretDamage().toFixed(1) : '—'));
      this._updateUpgrade('armor', lvlA, this.els.armorLevel, this.els.armorCost, game,
        'танк ' + (CFG.PLAYER.hp + lvlA * 22) + ' HP' +
        ' · турель ' + (game.turretMaxHp ? game.turretMaxHp() : '—'));
      this._updateUpgrade('speed', lvlS, this.els.speedLevel, this.els.speedCost, game,
        'ур. ' + (lvlS + 1) + ' · ' + (CFG.PLAYER.speed + lvlS * 0.18).toFixed(2) +
        ' · радиус ' + (game.buildRadiusTiles ? game.buildRadiusTiles().toFixed(1) : '7.5'));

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
        const off = game.phase === 'menu' || game.phase === 'won' || game.phase === 'lost';
        this.els.slowBtn.classList.toggle('is-slow', !!game.slowMode);
        this.els.slowBtn.setAttribute('aria-pressed', game.slowMode ? 'true' : 'false');
        this.els.slowBtn.disabled = off;
        this.els.slowBtn.classList.toggle('is-disabled', off);
        const state = document.getElementById('slowState');
        if (state) state.textContent = game.slowMode ? 'ВКЛ' : 'выкл';
        const desc = document.getElementById('slowDesc');
        if (desc) desc.textContent = game.slowMode ? 'снаряды тормозят' : '−65% движению';
      }
      const slowBadge = document.getElementById('slowBadge');
      if (slowBadge) slowBadge.hidden = !game.slowMode;
    },

    _updateUpgrade(key, level, levelEl, costEl, game, levelText) {
      const def = CFG.UPGRADES[key];
      const pending = game.pendingFor ? game.pendingFor(key) : null;
      const max = level >= def.costs.length && !pending;
      const price = max ? 0 : (game.upgradeCost ? game.upgradeCost(key, level) : def.costs[level]);
      if (pending) {
        const left = Math.ceil(pending.remaining / 60);
        this._setText(levelEl, 'в работе · ' + left + ' с');
      } else {
        this._setText(levelEl, max ? 'макс · ' + level + ' ур.' : levelText);
      }
      if (costEl) {
        if (pending) {
          costEl.innerHTML = '…';
          costEl.classList.add('is-max');
        } else if (max) {
          costEl.innerHTML = 'MAX';
          costEl.classList.add('is-max');
        } else {
          costEl.innerHTML = '<i class="crystal"></i>' + price;
          costEl.classList.remove('is-max');
        }
      }
      const card = document.querySelector('.upgrade-card[data-upgrade="' + key + '"]');
      if (card) {
        card.classList.toggle('is-max', max || !!pending);
        card.classList.toggle('is-working', !!pending);
        card.classList.toggle('is-disabled', !max && !pending && game.resources < price);
        card.classList.toggle('is-selected', false);
      }
    }
  };

  TH.UI = UI;
})(window.TH);
