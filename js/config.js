/* =========================================================================
   ТАНКОВЫЙ УЛЕЙ — конфигурация игры
   Классические скрипты: работает и с file://, и с локального сервера.
   ========================================================================= */
window.TH = window.TH || {};

/* Кампания из 30 уровней. Каждый пятый уровень — босс, к нему идут
   мини-волны слабых танков. hpScale у босса растёт к финалу. */
function buildWaves() {
  const waves = [];
  const add = (title, groups) => waves.push({ title, groups });

  add('Передовой дозор', [{ type: 'scout', count: 4, gap: 48 }]);
  add('Гусеничный клин', [{ type: 'grunt', count: 4, gap: 44 }, { type: 'scout', count: 3, gap: 34 }]);
  add('Плазменный залп', [{ type: 'grunt', count: 5, gap: 40 }, { type: 'spitter', count: 2, gap: 70 }]);
  add('Тяжёлый конвой', [{ type: 'heavy', count: 2, gap: 110 }, { type: 'scout', count: 6, gap: 26 }]);

  add('БОСС: Матка-разведчица', [
    { type: 'boss', count: 1, gap: 10, hpScale: 1.0, bossName: 'МАТКА-РАЗВЕДЧИЦА' },
    { type: 'mini', count: 8, gap: 16 },
    { type: 'scout', count: 4, gap: 30 }
  ]);

  add('Смешанный прорыв', [{ type: 'grunt', count: 6, gap: 34 }, { type: 'spitter', count: 3, gap: 52 }, { type: 'heavy', count: 2, gap: 95 }]);
  add('Скорость роя', [{ type: 'scout', count: 10, gap: 18 }, { type: 'heavy', count: 3, gap: 80 }]);
  add('Последний рубеж', [{ type: 'grunt', count: 8, gap: 28 }, { type: 'spitter', count: 4, gap: 44 }, { type: 'heavy', count: 3, gap: 72 }]);
  add('Мини-ливень', [{ type: 'mini', count: 14, gap: 15 }, { type: 'grunt', count: 4, gap: 40 }]);

  add('БОСС: Осадная матка', [
    { type: 'boss', count: 1, gap: 10, hpScale: 1.25, bossName: 'ОСАДНАЯ МАТКА' },
    { type: 'mini', count: 10, gap: 16 },
    { type: 'heavy', count: 2, gap: 80 }
  ]);

  add('Плазменный вал', [{ type: 'spitter', count: 5, gap: 44 }, { type: 'grunt', count: 7, gap: 30 }]);
  add('Тяжёлый караван', [{ type: 'heavy', count: 4, gap: 76 }, { type: 'scout', count: 8, gap: 22 }]);
  add('Двойной клин', [{ type: 'grunt', count: 8, gap: 30 }, { type: 'spitter', count: 4, gap: 46 }]);
  add('Скорость 2', [{ type: 'scout', count: 14, gap: 15 }, { type: 'heavy', count: 4, gap: 70 }]);

  add('БОСС: Броненосная матка', [
    { type: 'boss', count: 1, gap: 10, hpScale: 1.55, bossName: 'БРОНЕНОСНАЯ МАТКА' },
    { type: 'mini', count: 12, gap: 14 },
    { type: 'spitter', count: 4, gap: 42 }
  ]);

  add('Мини-шторм', [{ type: 'mini', count: 18, gap: 13 }, { type: 'grunt', count: 6, gap: 34 }]);
  add('Осадный полк', [{ type: 'heavy', count: 5, gap: 64 }, { type: 'spitter', count: 5, gap: 42 }]);
  add('Смешанный хаос', [{ type: 'grunt', count: 9, gap: 26 }, { type: 'spitter', count: 5, gap: 40 }, { type: 'heavy', count: 4, gap: 62 }]);
  add('Рубеж изобилия', [{ type: 'scout', count: 12, gap: 16 }, { type: 'mini', count: 12, gap: 14 }]);

  add('БОСС: Матка-разрушитель', [
    { type: 'boss', count: 1, gap: 10, hpScale: 1.9, bossName: 'МАТКА-РАЗРУШИТЕЛЬ' },
    { type: 'mini', count: 14, gap: 13 },
    { type: 'heavy', count: 4, gap: 70 }
  ]);

  add('Плазменная буря', [{ type: 'spitter', count: 7, gap: 36 }, { type: 'grunt', count: 8, gap: 26 }]);
  add('Стальная волна', [{ type: 'heavy', count: 6, gap: 58 }, { type: 'grunt', count: 8, gap: 28 }]);
  add('Рой-2', [{ type: 'scout', count: 16, gap: 13 }, { type: 'mini', count: 16, gap: 12 }]);
  add('Тяжёлый прорыв', [{ type: 'heavy', count: 6, gap: 56 }, { type: 'spitter', count: 6, gap: 38 }]);

  add('БОСС: Матка-титан', [
    { type: 'boss', count: 1, gap: 10, hpScale: 2.25, bossName: 'МАТКА-ТИТАН' },
    { type: 'mini', count: 16, gap: 12 },
    { type: 'heavy', count: 6, gap: 58 }
  ]);

  add('Мини-армада', [{ type: 'mini', count: 24, gap: 11 }, { type: 'grunt', count: 8, gap: 28 }]);
  add('Плазменный шторм', [{ type: 'spitter', count: 8, gap: 34 }, { type: 'heavy', count: 5, gap: 58 }]);
  add('Последний рубеж 2', [{ type: 'grunt', count: 12, gap: 22 }, { type: 'spitter', count: 6, gap: 36 }, { type: 'heavy', count: 6, gap: 54 }]);
  add('Преддверие', [{ type: 'mini', count: 20, gap: 12 }, { type: 'heavy', count: 6, gap: 52 }, { type: 'spitter', count: 6, gap: 38 }]);

  add('БОСС: Королева Улья', [
    { type: 'boss', count: 1, gap: 10, hpScale: 2.8, bossName: 'КОРОЛЕВА УЛЬЯ' },
    { type: 'mini', count: 20, gap: 11 },
    { type: 'heavy', count: 6, gap: 52 },
    { type: 'spitter', count: 6, gap: 38 }
  ]);

  return waves;
}

TH.CFG = {
  TILE: 24,
  COLS: 40,
  ROWS: 30,
  W: 960,
  H: 720,
  STEP: 1000 / 60,

  PLAYER: {
    radius: 11,
    hp: 100,
    speed: 2.25,
    damage: 12,
    fireCd: 12,
    bulletSpeed: 11,
    fireRange: 900,
    // Электромагнитное оружие командира: бьёт по площади даже при промахе.
    emp: {
      radius: 48,            // 2 клетки: урон по всем в этом радиусе
      damageMult: 0.55,      // доля урона выстрела при непрямом попадании
      unlockDamageLevel: 6,  // доступно после 6-го уровня урона
      color: '#7fd4ff',
      fireCd: 1.45           // перезарядка в 1.45 раза дольше обычной
    }
  },

  BASE: {
    radius: 27,
    hp: 650,
    maxHp: 650,
    // Второй щит появляется после 21-й волны, на лавовой карте.
    shieldHp: 600
  },

  /* Поздняя кампания: усиление атак и переход на вторую карту. */
  LATE: {
    damageWave: 18,        // с 18-й волны выстрелы врагов сильнее
    damageMult: 1.25,      // +25%
    lavaWave: 22,          // после 21-й волны — карта с лавой
    ashWave: 27,           // после 26-й волны — карта с пеплом
    // С 22-й волны к каждому танку приставляется пехотинец с гранатой.
    escortFromWave: 22,
    // После перехода на лаву давление выше: щит нужен, чтобы выжить.
    lavaDamageMult: 1.5,
    // Отсчёт телепорта перед сменой карты — одинаковый для всех переходов.
    teleportSeconds: 8
  },

  /* События на карте: включаются после шестой волны. */
  EVENTS: {
    fromWave: 6,          // первое событие не раньше этой волны
    minGap: 2,            // минимум волн между событиями
    chance: 0.55,         // шанс события на подходящей волне
    meteor: {
      name: 'Метеорит',
      color: '#ff9a4d',
      damage: 34,         // урон по постройкам и врагам в эпицентре
      radius: 74,         // радиус взрыва
      craters: 4,         // сколько клеток ломается в кратер
      warnTicks: 150      // 2.5 секунды на то, чтобы уехать
    },
    acid: {
      name: 'Кислотный дождь',
      color: '#8dff6a',
      ticks: 480,         // 8 секунд
      dps: 0.16,          // урон за тик по всем на открытом месте
      radius: 46          // пятно дождя
    },
    fog: {
      name: 'Пепельный туман',
      color: '#b9c6d2',
      ticks: 600,         // 10 секунд
      radius: 210         // насколько далеко видно
    }
  },

  /* Модификаторы волн: каждая подходящая волна получает одно правило. */
  WAVE_MODS: {
    fromWave: 6,
    chance: 0.7,
    list: [
      {
        key: 'swift', name: 'Быстрый рой', color: '#8fd8ff',
        desc: 'Все враги на 20% быстрее',
        speed: 1.2
      },
      {
        key: 'armored', name: 'Бронированный рой', color: '#c8d6de',
        desc: 'У врагов +35% здоровья',
        hp: 1.35
      },
      {
        key: 'frenzy', name: 'Ярость', color: '#ff7a7a',
        desc: 'Враги стреляют на 25% чаще',
        fireCd: 0.75
      },
      {
        key: 'swarm', name: 'Роевая волна', color: '#ffd166',
        desc: 'Врагов больше, но они слабее',
        count: 1.4, hp: 0.75
      },
      {
        key: 'tough', name: 'Тяжёлый конвой', color: '#ffb45e',
        desc: 'Меньше врагов, но каждый крепче',
        count: 0.7, hp: 1.6
      },
      {
        key: 'greedy', name: 'Жадный рой', color: '#7ef0c8',
        desc: 'За волну дают вдвое больше ресурса',
        bounty: 2
      }
    ]
  },

  /* Ветки развития турелей: выбор один раз за партию. */
  TURRET_BRANCHES: {
    minDamageLevel: 3,   // ветку можно взять с 3-го уровня урона
    sniper: {
      key: 'sniper',
      name: 'Снайпер',
      color: '#b48cff',
      desc: 'Дальше и больнее, но реже',
      range: 1.35,
      damage: 1.4,
      fireCd: 1.5
    },
    gunner: {
      key: 'gunner',
      name: 'Пулемёт',
      color: '#ffc46b',
      desc: 'Чаще стреляет, но слабее',
      range: 0.9,
      damage: 0.78,
      fireCd: 0.55
    }
  },

  /* Урон по боссу: мини-танки — главный источник, турели на 15% слабее. */
  BOSS_DAMAGE: {
    drone: 2.4,            // 6 × 2.4 = 14.4
    turret: 1.36,          // 9 × 1.36 = 12.24 = 85% от мини-танка
    player: 1,
    base: 1
  },

  ECONOMY: {
    startResources: 18,
    crystalTick: 5,
    crystalAmountMin: 4,
    crystalAmountMax: 7,
    waveBonus: 10,
    refundRate: 0.5
  },

  BUILD_RADIUS: 7.5,          // в клетках — вокруг танка
  BUILD_RADIUS_BASE: 8.5,     // в клетках — вокруг матки
  DRONE_LIMIT: 4,
  REPAIR_LIMIT: 2,            // максимум одновременно живых ремонтников
  COLLECTOR_LIMIT: 2,         // максимум одновременно сборщиков

  /* Ремонтник: вызванный техник-танк, чинит матку и барьеры. */
  REPAIR: {
    speed: 1.7,
    range: 30,                // дистанция, с которой он чинит
    hpPerTick: 0.55,          // HP цели за тик
    shieldHealMult: 2.2,      // щит с 6-й бронёй лечится в 2.2 раза быстрее
    costPerHp: 0.1,           // 0.5 кристалла за 5 HP
    life: 60 * 25             // живёт 25 секунд
  },

  /* Сборщик: мини-танк, который сам ездит по карте за кристаллами. */
  COLLECTOR: {
    speed: 1.45,
    seekRadius: 900,          // радиус поиска кристаллов, px
    pickRadius: 9
  },

  /* Ящик бонуса: не чаще одного раза в два раунда. */
  CRATE: {
    hp: 120,
    radius: 14,
    bulletRadius: 17,
    bounty: 12,
    minWave: 1,        // первый раунд для ящика (раунды нумеруются с 1)
    chance: 0.6,       // шанс появления с разрешённого раунда
    gap: 2,            // минимум раундов между ящиками
    repair: 0.25,
    buffSeconds: 60    // бонус к урону турелей действует ровно минуту
  },

  /* Импульс-замедлитель: слоу-снаряды танка. */
  SLOW: {
    key: 'slow',
    cost: 0,             // переключение бесплатное
    duration: 150,       // сколько тиков действует на цель
    factor: 0.35,        // 65% замедления — цель в этом режиме
    radius: 46,          // радиус импульса вокруг точки попадания
    mult: 0.5,           // урон слоу-снаряда от обычного
    hotkey: 'Q'
  },

  /* Модификаторы стрельбы турелей, которые выдаёт ящик. */
  TURRET_MODS: [    {
      key: 'double',
      name: 'Двойной выстрел',
      desc: 'Турели бьют двумя снарядами: по 70% урона',
      color: '#ffd166',
      shots: 2,
      mult: 0.7
    },
    {
      key: 'triple',
      name: 'Тройной выстрел',
      desc: 'Турели бьют тремя снарядами: по 62% урона',
      color: '#ff9f5a',
      shots: 3,
      mult: 0.62
    },
    {
      key: 'calibration',
      name: 'Калибровка турелей',
      desc: 'Двойной/тройной залп становится на 12% мощнее',
      color: '#7ef0c8',
      shots: 3,
      mult: 0.62,
      bonus: 0.12
    }
  ],

  /* Сенсорное управление (Android / планшеты). */
  TOUCH: {
    aimRange: 470,            // радиус автоприцела, px
    aimTurn: 0.52,            // скорость доводки башни, рад/тик
    buildDistance: 2.1,       // в клетках — куда ставится постройка
    buildAngles: [0, -0.55, 0.55, -1.1, 1.1],
    buildDistances: [2.1, 2.9, 1.7],
    salvageRadius: 3.4,       // в клетках — радиус поиска своей постройки для сноса
    deadZone: 0.14,
    haptics: true
  },

  BUILD: {
    turret: {
      name: 'Турель',
      short: 'Автопушка',
      cost: 15,
      hp: 130,
      radius: 13,
      range: 230,
      damage: 9,
      fireCd: 20,
      hotkey: '1',
      desc: 'Сама наводится и стреляет по врагам.'
    },
    wall: {
      name: 'Барьер',
      short: 'Блок',
      cost: 2,
      // Каждый уровень брони удорожает барьер: он становится прочнее.
      costPerArmor: 2,
      hp: 120,
      hpPerArmor: 18,
      radius: 14,
      hotkey: '2',
      desc: 'Перекрывает путь. Враги вынуждены её ломать.'
    },
    drone: {
      name: 'Мини-танк',
      short: 'Дрон',
      cost: 20,
      hp: 70,
      radius: 9,
      range: 240,
      damage: 6,
      fireCd: 24,
      hotkey: '3',
      desc: 'Следует за вами и прикрывает огнём. Максимум 4.'
    },
    collector: {
      name: 'Сборщик',
      short: 'Сбор',
      cost: 20,
      hp: 70,
      radius: 9,
      hotkey: '8',
      desc: 'Катается по карте и собирает кристаллы, пока живой.'
    },
    repair: {
      name: 'Ремонтник',
      short: 'Ремонт',
      cost: 25,
      hp: 90,
      radius: 9,
      hotkey: '7',
      desc: 'Вызванный техник: чинит матку и барьеры 25 секунд.'
    }
  },

  UPGRADES: {
    damage: {
      name: 'Урон',
      hotkey: '4',
      costs: [25, 40, 60, 85, 120, 160, 210, 270],
      max: 8,
      icon: 'damage'
    },
    armor: {
      name: 'Броня',
      hotkey: '5',
      costs: [25, 40, 60, 85, 120, 160, 210, 270],
      max: 8,
      icon: 'armor'
    },
    speed: {
      name: 'Ход',
      hotkey: '6',
      costs: [20, 35, 50],
      max: 4,
      icon: 'speed'
    }
  },

  ENEMY_TYPES: {
    scout: {
      name: 'Разведчик',
      hp: 30,
      speed: 1.25,
      radius: 9,
      damage: 5,
      range: 225,
      fireCd: 48,
      bulletSpeed: 6.5,
      bounty: 2,
      color: '#ff6b81',
      accent: '#ffd0d7',
      score: 10
    },
    grunt: {
      name: 'Гусеничный',
      hp: 54,
      speed: 0.88,
      radius: 11,
      damage: 9,
      range: 245,
      fireCd: 66,
      bulletSpeed: 5.8,
      bounty: 3,
      color: '#ff4d5f',
      accent: '#ffb3bb',
      score: 20
    },
    spitter: {
      name: 'Плазмер',
      hp: 78,
      speed: 0.7,
      radius: 11,
      damage: 7,
      range: 330,
      fireCd: 54,
      bulletSpeed: 5.2,
      bounty: 4,
      color: '#c56bff',
      accent: '#efc9ff',
      score: 30
    },
    heavy: {
      name: 'Осадный',
      hp: 165,
      speed: 0.5,
      radius: 15,
      damage: 16,
      range: 270,
      fireCd: 92,
      bulletSpeed: 5,
      bounty: 6,
      color: '#ff7a45',
      accent: '#ffd0a8',
      score: 50
    },
    boss: {
      name: 'МАТКА РОЯ',
      hp: 1050,
      speed: 0.3,
      radius: 23,
      damage: 24,
      range: 360,
      fireCd: 58,
      bulletSpeed: 4.8,
      bounty: 35,
      color: '#ff2f55',
      accent: '#ffb0bf',
      score: 300,
      boss: true,
      armor: 0.62,        // 62% урона от снарядов танка/турелей/дронов
      spawnMinions: 420   // раз в ~7 секунд зовёт мини-волну
    },
    mini: {
      name: 'Мини-танк',
      hp: 18,
      speed: 1.55,
      radius: 7,
      damage: 3,
      range: 170,
      fireCd: 62,
      bulletSpeed: 6.2,
      bounty: 1,
      color: '#ff6fae',
      accent: '#ffc6e2',
      score: 5
    },
    grenadier: {
      name: 'Пехотинец',
      hp: 26,
      speed: 1.35,
      radius: 6,
      damage: 9,
      range: 235,
      fireCd: 138,
      bulletSpeed: 4.4,
      bounty: 2,
      color: '#ffb15c',
      accent: '#ffe0b0',
      score: 12,
      infantry: true,
      grenade: true,
      grenadeRadius: 46,
      grenadeDamage: 10
    }
  },

  WAVES: buildWaves(),

  PREP_TIME: 17.6,
  BETWEEN_WAVES: 14.4,
  UPGRADE_TIME: 10,            // секунд на установку улучшения урона/брони
  MAX_PARTICLES: 420
};

TH.TILE = {
  EMPTY: 0,
  BRICK: 1,
  STEEL: 2,
  CRYSTAL: 3,
  SPAWN: 4,
  LAVA: 5
};

/* Версия сборки: показывается в подписи под полем и помогает понять,
   что браузер не подсунул старый файл из кеша. */
TH.BUILD = 14;
TH.BUILD_NAME = 'ЭМ-оружие командира · схлопывание веток · новый метеорит';

/* =========================================================================
   РАСЫ ИГРОКА
   Выбор в начале партии. Раса меняет вид матки и турелей, палитру,
   а также стоимость и характеристики обороны.
   ========================================================================= */
TH.RACES = {
  amaruk: {
    id: 'amaruk',
    name: 'Amaruk',
    title: 'Рой',
    tagline: 'Ящероподобные, быстроразмножающиеся',
    lore: 'Разумные рептилии. Побеждают не силой, а скоростью размножения: ' +
      'один выводок за неделю превращается в армию.',
    palette: {
      primary: '#8dff6a',
      light: '#d6ffb0',
      dark: '#1d3a12',
      core: '#c6ff8a',
      glow: 'rgba(141,255,106,',
      bullet: '#a8ff72'
    },
    stats: {
      baseHp: 560,
      baseArmor: 0,
      // Amaruk не стреляет снарядами, а плюётся кислотой.
      turret: { cost: 12, hp: 100, damage: 7, fireCd: 16, range: 210, acid: true },
      wall: { cost: 2, hp: 120 },
      drone: { cost: 14, hp: 70, damage: 6, fireCd: 24, range: 240, limit: 6 },
      collector: { cost: 16 },
      repair: { cost: 22, healMult: 1, costMult: 0.75 },
      armorCostMult: 1,
      crystalMult: 1,
      // С 4-го уровня урона турель бьёт кислотой по двум целям.
      multiTarget: { fromDamageLevel: 4, targets: 2, damageMult: 0.6 }
    }
  },
  lumenkai: {
    id: 'lumenkai',
    name: 'Lumenkai',
    title: 'Энергия',
    tagline: 'Чистая энергия в симбионтах',
    lore: 'Их жизнь — энергия, удерживаемая симбионтами с биологическим ' +
      'прошлым. Тело — оболочка из света, внутри всё ещё бьётся живое.',
    palette: {
      primary: '#b48cff',
      light: '#efe0ff',
      dark: '#241245',
      core: '#e6ccff',
      glow: 'rgba(180,140,255,',
      bullet: '#c9a4ff'
    },
    stats: {
      baseHp: 620,
      baseArmor: 0.08,
      // Lumenkai стреляет на 20% быстрее остальных рас.
      turret: { cost: 20, hp: 90, damage: 13, fireCd: 30, range: 270, shield: 40, fireRate: 1.2 },
      wall: { cost: 2, hp: 120 },
      drone: { cost: 24, hp: 70, damage: 6, fireCd: 24, range: 240, limit: 3 },
      collector: { cost: 20 },
      repair: { cost: 25, healMult: 1, costMult: 1 },
      armorCostMult: 1,
      crystalMult: 1.1
    }
  },
  antesur: {
    id: 'antesur',
    name: "Ante'Sur",
    title: 'Крепость',
    tagline: 'Объединённый род людской',
    lore: 'Люди, переставшие воевать друг с другом, потому что воевать ' +
      'приходится со всем остальным. Побеждают инженерией и упорством.',
    palette: {
      primary: '#ffc46b',
      light: '#ffe6bd',
      dark: '#2b2114',
      core: '#ffd79a',
      glow: 'rgba(255,196,107,',
      bullet: '#ffd18a'
    },
    stats: {
      baseHp: 780,
      baseArmor: 0,
      // Ante'Sur держит на 20% более сильную броню: и матка, и турели.
      baseArmor: 0.1,
      armorBonus: 1.2,
      turret: { cost: 15, hp: 150, damage: 9, fireCd: 20, range: 240 },
      wall: { cost: 2, hp: 180 },
      drone: { cost: 20, hp: 70, damage: 6, fireCd: 24, range: 240, limit: 4 },
      collector: { cost: 20 },
      repair: { cost: 25, healMult: 1.3, costMult: 1 },
      armorCostMult: 0.8,
      crystalMult: 1
    }
  }
};

TH.RACE_ORDER = ['amaruk', 'lumenkai', 'antesur'];

TH.COLORS = {
  bg: '#070d18',
  floor: '#0b1422',
  floor2: '#0d1728',
  grid: 'rgba(84, 230, 255, 0.035)',
  steel: '#263246',
  steelDark: '#182130',
  steelLight: '#40516b',
  brick: '#6b4431',
  brickDark: '#3a241c',
  brickLight: '#8b5b40',
  crystal: '#4fe7ff',
  crystalLight: '#c8fbff',
  crystalDeep: '#147fbd',
  lava: '#ff5a1f',
  lavaDeep: '#7a1408',
  lavaGlow: '#ffb347',
  lavaFloor: '#1a0d12',
  player: '#ffb24a',
  playerLight: '#ffe0a3',
  playerDark: '#8c4f16',
  turret: '#53e1ff',
  turretDark: '#15586b',
  drone: '#7ef0c8',
  base: '#5ff0ff',
  baseCore: '#a8fbff',
  enemy: '#ff4d5f',
  danger: '#ff3157',
  text: '#dff7ff',
  muted: '#7793a8'
};
