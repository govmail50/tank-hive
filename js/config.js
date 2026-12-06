/* =========================================================================
   ТАНКОВЫЙ УЛЕЙ — конфигурация игры
   Классические скрипты: работает и с file://, и с локального сервера.
   ========================================================================= */
window.TH = window.TH || {};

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
    fireRange: 900
  },

  BASE: {
    radius: 27,
    hp: 650,
    maxHp: 650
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
    life: 60 * 25             // живёт 25 секунд
  },

  /* Сборщик: мини-танк, который сам ездит по карте за кристаллами. */
  COLLECTOR: {
    speed: 1.45,
    seekRadius: 900,          // радиус поиска кристаллов, px
    pickRadius: 9
  },

  /* Ящик модификатора турелей — появляется с волной. */
  CRATE: {
    hp: 120,
    radius: 14,
    bulletRadius: 17,         // по ящику можно попасть точнее, чем по клетке
    bounty: 12,
    repair: 0.25              // доля прочности, которую ремонтник восстанавливает
  },

  /* Модификаторы стрельбы турелей, которые выдаёт ящик. */
  TURRET_MODS: [
    {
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
      cost: 6,
      hp: 120,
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
      costs: [25, 40, 60, 85],
      max: 5,
      icon: 'damage'
    },
    armor: {
      name: 'Броня',
      hotkey: '5',
      costs: [25, 40, 60, 85],
      max: 5,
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
      speed: 0.38,
      radius: 23,
      damage: 24,
      range: 360,
      fireCd: 58,
      bulletSpeed: 4.8,
      bounty: 35,
      color: '#ff2f55',
      accent: '#ffb0bf',
      score: 300,
      boss: true
    }
  },

  WAVES: [
    {
      title: 'Передовой дозор',
      groups: [
        { type: 'scout', count: 4, gap: 48 }
      ]
    },
    {
      title: 'Гусеничный клин',
      groups: [
        { type: 'grunt', count: 4, gap: 44 },
        { type: 'scout', count: 3, gap: 34 }
      ]
    },
    {
      title: 'Плазменный залп',
      groups: [
        { type: 'grunt', count: 5, gap: 40 },
        { type: 'spitter', count: 2, gap: 70 }
      ]
    },
    {
      title: 'Тяжёлый конвой',
      groups: [
        { type: 'heavy', count: 2, gap: 110 },
        { type: 'scout', count: 6, gap: 26 }
      ]
    },
    {
      title: 'Смешанный прорыв',
      groups: [
        { type: 'grunt', count: 6, gap: 34 },
        { type: 'spitter', count: 3, gap: 52 },
        { type: 'heavy', count: 2, gap: 95 }
      ]
    },
    {
      title: 'Скорость роя',
      groups: [
        { type: 'scout', count: 10, gap: 18 },
        { type: 'heavy', count: 3, gap: 80 }
      ]
    },
    {
      title: 'Последний рубеж',
      groups: [
        { type: 'grunt', count: 8, gap: 28 },
        { type: 'spitter', count: 4, gap: 44 },
        { type: 'heavy', count: 3, gap: 72 }
      ]
    },
    {
      title: 'Матка роя',
      groups: [
        { type: 'boss', count: 1, gap: 10 },
        { type: 'heavy', count: 4, gap: 62 },
        { type: 'spitter', count: 4, gap: 50 },
        { type: 'scout', count: 6, gap: 22 }
      ]
    }
  ],

  PREP_TIME: 22,
  BETWEEN_WAVES: 18,
  MAX_PARTICLES: 420
};

TH.TILE = {
  EMPTY: 0,
  BRICK: 1,
  STEEL: 2,
  CRYSTAL: 3,
  SPAWN: 4
};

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
