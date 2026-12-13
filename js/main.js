/* Точка входа: фиксированный шаг логики + плавный рендер */
(function (TH) {
  'use strict';

  // Диагностическая плашка вместо «тихого» чёрного экрана.
  function fatal(message) {
    let box = document.getElementById('fatalError');
    if (!box) {
      box = document.createElement('pre');
      box.id = 'fatalError';
      box.style.cssText = [
        'position:fixed', 'left:12px', 'right:12px', 'bottom:12px', 'z-index:9999',
        'margin:0', 'padding:12px 16px', 'max-height:35vh', 'overflow:auto',
        'background:rgba(40,5,12,.96)', 'border:1px solid #ff4d6d', 'color:#ffd7de',
        'font:12px/1.5 Consolas,monospace', 'white-space:pre-wrap'
      ].join(';');
      document.body.appendChild(box);
    }
    box.textContent = 'Ошибка запуска «Танкового улья»\n\n' + message +
      '\n\nОткройте консоль браузера (F12) для подробностей.';
  }

  window.addEventListener('error', (event) => {
    if (!event || !event.message) return;
    fatal(event.message + (event.filename ? '\n' + event.filename + ':' + event.lineno : ''));
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason && event.reason.stack ? event.reason.stack : String(event.reason);
    fatal(reason);
  });

  try {
    const canvas = document.getElementById('game');
    if (!canvas) throw new Error('Не найден canvas #game');

    const game = new TH.Game(canvas);
    const renderer = new TH.Renderer(canvas);
    TH.game = game;
    TH.renderer = renderer;

    TH.UI.init(game);

    // Заглушка, если модуль не загрузился: остальные системы не падают.
    if (!TH.Mobile) {
      TH.Mobile = {
        active: false,
        isTouchDevice: false,
        syncMode() {},
        reset() {},
        requestFullscreen() {},
        init() {}
      };
    }
    // Сенсорный слой: джойстик, экранные кнопки, полный экран.
    try {
      TH.Mobile.init(game);
    } catch (e) {
      // Без сенсорного слоя игра остаётся рабочей мышью/клавиатурой.
      if (window.console) console.error('Touch layer failed:', e);
      TH.Mobile.active = false;
    }
    TH.Mobile.syncMode(game.touchMode);
    TH.UI.setInputMode(game.touchMode);

    let last = performance.now();
    let acc = 0;
    const STEP = TH.CFG.STEP;
    // Ограничение частоты отрисовки: на 144-герцовом мониторе игра
    // иначе рисует в 2.4 раза больше кадров, чем нужно.
    const FRAME_MS = 1000 / 60 - 1.5;
    let lastDraw = 0;
    let lastUi = 0;
    let idleKey = '';

    // Интерфейс обновляется реже кадров: DOM-запись каждый кадр — лишняя работа.
    function tickUi(now, idle) {
      const gap = idle ? 500 : 100;
      if (now - lastUi < gap) return;
      lastUi = now;
      TH.UI.update(game);
    }

    function loop(now) {
      requestAnimationFrame(loop);
      let dt = now - last;
      last = now;
      if (dt > 200) dt = 200;
      if (game.paused) {
        acc = 0;
      } else {
        acc += dt;
        let guard = 0;
        while (acc >= STEP && guard < 6) {
          game.update();
          acc -= STEP;
          guard++;
        }
        if (guard >= 6) acc = 0;
      }

      const active = game.isActive();
      // В меню, на паузе и после финала картинка не меняется:
      // рисуем один раз и ждём смены состояния.
      const key = game.phase + '|' + (game.paused ? 1 : 0) + '|' + game.raceId;
      if (!active) {
        if (key === idleKey) {
          tickUi(now, true);
          return;
        }
        idleKey = key;
      } else {
        idleKey = '';
        if (now - lastDraw < FRAME_MS) return;
      }
      lastDraw = now;
      renderer.draw(game);
      tickUi(now, !active);
    }

    requestAnimationFrame(loop);

    // Отладочные URL-флаги (удобно для скриншотов и автотестов).
    const params = new URLSearchParams(location.search);
    if (params.has('autostart')) {
      TH.UI.hideOverlays();
      game.start();
    }
    if (params.has('demo')) {
      TH.UI.hideOverlays();
      game.start();
      game.resources = 120;
      game.waveTimer = 70;
      game.player.x = game.base.x - 60;
      game.player.y = game.base.y + 120;
      game.placeBuilding('turret', 17, 18);
      game.placeBuilding('wall', 18, 20);
      game.placeBuilding('drone', 16, 17);
      for (let i = 0; i < 3; i++) game.spawnEnemy(i === 2 ? 'heavy' : 'grunt');
      game.banner = {
        title: 'ВОЛНА 1 / 8',
        sub: 'Передовой дозор',
        timer: 170,
        maxTimer: 170,
        danger: true
      };
    }
  } catch (err) {
    fatal(err && err.stack ? err.stack : String(err));
  }
})(window.TH);
