/* Карта: процедурная генерация, коллизии, A* и линия видимости */
(function (TH) {
  'use strict';

  const CFG = TH.CFG;
  const T = TH.TILE;
  const U = TH.U;
  const TILE = CFG.TILE;
  const COLS = CFG.COLS;
  const ROWS = CFG.ROWS;

  const SPAWN_SITES = [
    [3, 3], [36, 3], [3, 26], [36, 26], [2, 15], [37, 15]
  ];

  class GameMap {
    constructor(seed, opts) {
      this.seed = seed >>> 0;
      this.theme = (opts && opts.theme) || 'hive';
      this.rng = U.mulberry32(this.seed);
      this.tiles = [];
      this.spawns = [];
      this.version = 0;
      this.generate();
    }

    generate() {
      const rng = this.rng;
      this.tiles = Array.from({ length: ROWS }, (_, y) =>
        Array.from({ length: COLS }, (_, x) => ({
          type: T.EMPTY,
          hp: 0,
          amount: 0,
          ash: 0,
          ember: 0,
          variant: rng(),
          shade: rng()
        }))
      );
      this.version++;

      // Неразрушимая рамка.
      for (let x = 0; x < COLS; x++) {
        this._rawSet(x, 0, T.STEEL);
        this._rawSet(x, ROWS - 1, T.STEEL);
      }
      for (let y = 0; y < ROWS; y++) {
        this._rawSet(0, y, T.STEEL);
        this._rawSet(COLS - 1, y, T.STEEL);
      }

      // Порталы появления.
      this.spawns = SPAWN_SITES.map(([x, y], i) => {
        this._rawSet(x, y, T.SPAWN);
        return { x, y, id: i };
      });

      // Расчистка центра под матку и площадок у порталов.
      this._clearCircle(20, 15, 5.2);
      for (const s of this.spawns) this._clearCircle(s.x, s.y, 3.2);

      // Кристаллы: две гарантированные жилы рядом с базой + случайные.
      this._crystalCluster(15, 11, 7);
      this._crystalCluster(25, 19, 7);
      this._crystalCluster(20, 7, 6);
      for (let i = 0; i < 7; i++) {
        const p = this._freeSpot(4, 8);
        if (p) this._crystalCluster(p.x, p.y, 5 + Math.floor(rng() * 5));
      }

      // Кирпичные руины — материал для «Танчиков».
      for (let i = 0; i < 26; i++) {
        const p = this._freeSpot(3, 9);
        if (p) this._brickCluster(p.x, p.y, 4 + Math.floor(rng() * 8));
      }

      // Небольшие стальные блоки-укрытия.
      for (let i = 0; i < 6; i++) {
        const p = this._freeSpot(4, 11);
        if (!p) continue;
        const size = 2 + Math.floor(rng() * 3);
        for (let k = 0; k < size; k++) {
          const x = p.x + (k % 2);
          const y = p.y + Math.floor(k / 2);
          if (this._isReserved(x, y, 4)) continue;
          this._rawSet(x, y, T.STEEL);
        }
      }

      // Чистим центр ещё раз — генерация не должна завалить матку.
      this._clearCircle(20, 15, 4.6);
      for (const s of this.spawns) this._clearCircle(s.x, s.y, 2.8);

      // Чистовая запись кристаллов: количество ресурса.
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const tile = this.tiles[y][x];
          if (tile.type === T.CRYSTAL && tile.amount === 0) {
            tile.amount = CFG.ECONOMY.crystalAmountMin +
              Math.floor(rng() * (CFG.ECONOMY.crystalAmountMax - CFG.ECONOMY.crystalAmountMin + 1));
          }
        }
      }
      if (this.theme === 'lava') this._addLavaPools();
      if (this.theme === 'ash') this._addAshDrifts();
      this.version++;
    }

    /**
     * Лавовые озёра на второй карте. Каждое озеро добавляется только если
     * от всех порталов к матке остаётся проходимый маршрут; иначе клетки
     * восстанавливаются. Лава непроходима, как сталь.
     */
    _addLavaPools() {
      this.lavaPools = [];
      const pools = [
        { x: 8, y: 7, r: 2.6 },
        { x: 31, y: 8, r: 2.6 },
        { x: 9, y: 22, r: 2.6 },
        { x: 30, y: 22, r: 2.6 },
        { x: 20, y: 4, r: 2.3 },
        { x: 6, y: 15, r: 2.2 },
        { x: 33, y: 15, r: 2.2 }
      ];
      for (const p of pools) {
        const backup = [];
        let placed = 0;
        for (let y = Math.ceil(p.y - p.r); y <= Math.floor(p.y + p.r); y++) {
          for (let x = Math.ceil(p.x - p.r); x <= Math.floor(p.x + p.r); x++) {
            if (!this.inBounds(x, y)) continue;
            if (U.dist(x, y, p.x, p.y) > p.r) continue;
            if (x <= 0 || y <= 0 || x >= COLS - 1 || y >= ROWS - 1) continue;
            const tile = this.tiles[y][x];
            if (tile.type === T.SPAWN) continue;
            if (U.dist(x, y, 20, 15) < 5.4) continue;
            backup.push({ x, y, type: tile.type, hp: tile.hp, amount: tile.amount });
            tile.type = T.LAVA;
            tile.hp = 0;
            tile.amount = 0;
            placed++;
          }
        }
        this.version++;
        const reachable = this.spawns.every(s => !!this.findPath(s.x, s.y, 20, 15, 3200));
        if (!reachable) {
          for (const b of backup) {
            const tile = this.tiles[b.y][b.x];
            tile.type = b.type;
            tile.hp = b.hp;
            tile.amount = b.amount;
          }
          this.version++;
        } else if (placed > 0) {
          this.lavaPools.push({ x: p.x * TILE + TILE / 2, y: p.y * TILE + TILE / 2, r: p.r * TILE });
        }
      }
    }

    /**
     * Пепельная карта: тлеющие угли и пепельные наносы. В отличие от лавы
     * они НЕ перекрывают проезд — только обжигают и замедляют. Так карта
     * остаётся проходимой при любой расстановке обороны.
     */
    _addAshDrifts() {
      this.ashDrifts = [];
      this.emberPatches = [];
      const drifts = [
        { x: 7, y: 6, r: 2.8 },
        { x: 32, y: 9, r: 2.6 },
        { x: 10, y: 23, r: 2.8 },
        { x: 29, y: 21, r: 2.6 },
        { x: 20, y: 4, r: 2.4 },
        { x: 5, y: 15, r: 2.2 },
        { x: 34, y: 16, r: 2.2 },
        { x: 20, y: 26, r: 2.4 }
      ];
      for (const p of drifts) {
        let placed = 0;
        for (let y = Math.ceil(p.y - p.r); y <= Math.floor(p.y + p.r); y++) {
          for (let x = Math.ceil(p.x - p.r); x <= Math.floor(p.x + p.r); x++) {
            if (!this.inBounds(x, y)) continue;
            if (U.dist(x, y, p.x, p.y) > p.r) continue;
            if (x <= 0 || y <= 0 || x >= COLS - 1 || y >= ROWS - 1) continue;
            if (U.dist(x, y, 20, 15) < 5.4) continue;
            const tile = this.tiles[y][x];
            if (tile.type === T.SPAWN) continue;
            tile.ash = 1;
            placed++;
          }
        }
        if (placed > 0) {
          this.ashDrifts.push({ x: p.x * TILE + TILE / 2, y: p.y * TILE + TILE / 2, r: p.r * TILE });
        }
      }
      // Тлеющие угли — маленькие пятна, которые обжигают, но проезжаемы.
      for (let i = 0; i < 5; i++) {
        const spot = this._freeSpot(6, 4);
        if (!spot) continue;
        for (let y = spot.y - 1; y <= spot.y + 1; y++) {
          for (let x = spot.x - 1; x <= spot.x + 1; x++) {
            if (!this.inBounds(x, y)) continue;
            if (U.dist(x, y, spot.x, spot.y) > 1.6) continue;
            if (U.dist(x, y, 20, 15) < 5.4) continue;
            const tile = this.tiles[y][x];
            if (tile.type === T.SPAWN) continue;
            tile.ember = 1;
          }
        }
        this.emberPatches.push({
          x: spot.x * TILE + TILE / 2,
          y: spot.y * TILE + TILE / 2,
          r: TILE * 1.8
        });
      }
      this.version++;
    }

    _rawSet(x, y, type) {
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return;
      const tile = this.tiles[y][x];
      tile.type = type;
      tile.hp = type === T.BRICK ? 2 : 0;
      tile.amount = 0;
      this.version++;
    }

    _freeSpot(minCenterDist, edgePad) {
      for (let tries = 0; tries < 80; tries++) {
        const x = edgePad + Math.floor(this.rng() * (COLS - edgePad * 2));
        const y = edgePad + Math.floor(this.rng() * (ROWS - edgePad * 2));
        if (this._isReserved(x, y, minCenterDist)) continue;
        if (this.tiles[y][x].type !== T.EMPTY) continue;
        return { x, y };
      }
      return null;
    }

    _isReserved(x, y, minCenterDist) {
      if (x < 3 || y < 3 || x >= COLS - 3 || y >= ROWS - 3) return true;
      if (U.dist(x, y, 20, 15) < (minCenterDist || 4)) return true;
      for (const s of this.spawns) {
        if (U.dist(x, y, s.x, s.y) < 4.5) return true;
      }
      return false;
    }

    _clearCircle(cx, cy, radius) {
      const r = Math.ceil(radius);
      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
          if (x <= 0 || y <= 0 || x >= COLS - 1 || y >= ROWS - 1) continue;
          if (U.dist(x, y, cx, cy) > radius) continue;
          const tile = this.tiles[y][x];
          if (tile.type !== T.SPAWN) {
            tile.type = T.EMPTY;
            tile.hp = 0;
            tile.amount = 0;
          }
        }
      }
      this.version++;
    }

    _brickCluster(cx, cy, size) {
      let x = cx;
      let y = cy;
      for (let i = 0; i < size; i++) {
        if (!this._isReserved(x, y, 4.5)) {
          const tile = this.tiles[y][x];
          if (tile.type === T.EMPTY) {
            tile.type = T.BRICK;
            tile.hp = 2;
          }
        }
        const dir = Math.floor(this.rng() * 4);
        if (dir === 0) x++;
        else if (dir === 1) x--;
        else if (dir === 2) y++;
        else y--;
        x = U.clamp(x, 2, COLS - 3);
        y = U.clamp(y, 2, ROWS - 3);
      }
      this.version++;
    }

    _crystalCluster(cx, cy, size) {
      let x = cx;
      let y = cy;
      for (let i = 0; i < size; i++) {
        if (!this._isReserved(x, y, 4.2)) {
          const tile = this.tiles[y][x];
          if (tile.type === T.EMPTY) {
            tile.type = T.CRYSTAL;
            tile.amount = CFG.ECONOMY.crystalAmountMin +
              Math.floor(this.rng() * (CFG.ECONOMY.crystalAmountMax - CFG.ECONOMY.crystalAmountMin + 1));
          }
        }
        const dir = Math.floor(this.rng() * 4);
        if (dir === 0) x++;
        else if (dir === 1) x--;
        else if (dir === 2) y++;
        else y--;
        x = U.clamp(x, 2, COLS - 3);
        y = U.clamp(y, 2, ROWS - 3);
      }
      this.version++;
    }

    inBounds(x, y) {
      return x >= 0 && y >= 0 && x < COLS && y < ROWS;
    }

    get(x, y) {
      return this.inBounds(x, y) ? this.tiles[y][x] : null;
    }

    tileAtPixel(px, py) {
      const x = Math.floor(px / TILE);
      const y = Math.floor(py / TILE);
      return this.inBounds(x, y) ? { x, y, tile: this.tiles[y][x] } : null;
    }

    isSolidType(type) {
      return type === T.BRICK || type === T.STEEL || type === T.LAVA;
    }

    isSolidPixel(px, py) {
      const t = this.tileAtPixel(px, py);
      return !!t && this.isSolidType(t.tile.type);
    }

    /** Пересечение круга с твёрдыми клетками (кирпич/сталь). */
    solidAtCircle(px, py, radius) {
      const minX = Math.floor((px - radius) / TILE);
      const maxX = Math.floor((px + radius) / TILE);
      const minY = Math.floor((py - radius) / TILE);
      const maxY = Math.floor((py + radius) / TILE);
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const tile = this.get(x, y);
          if (!tile || !this.isSolidType(tile.type)) continue;
          const left = x * TILE;
          const top = y * TILE;
          const nx = U.clamp(px, left, left + TILE);
          const ny = U.clamp(py, top, top + TILE);
          if (U.dist2(px, py, nx, ny) <= radius * radius) return true;
        }
      }
      return false;
    }

    damageTile(tx, ty, damage) {
      const tile = this.get(tx, ty);
      if (!tile) return 'none';
      if (tile.type === T.BRICK) {
        tile.hp -= damage;
        if (tile.hp <= 0) {
          tile.type = T.EMPTY;
          tile.hp = 0;
          tile.amount = 0;
          this.version++;
          return 'destroyed';
        }
        this.version++;
        return 'damaged';
      }
      if (tile.type === T.STEEL || tile.type === T.LAVA) return 'steel';
      return 'none';
    }

    takeCrystal(tx, ty) {
      const tile = this.get(tx, ty);
      if (!tile || tile.type !== T.CRYSTAL || tile.amount <= 0) return 0;
      tile.amount--;
      if (tile.amount <= 0) {
        tile.type = T.EMPTY;
        tile.amount = 0;
        this.version++;
      }
      return 1;
    }

    /** Линия видимости по клеткам: сталь и кирпич блокируют. */
    losClear(x1, y1, x2, y2, blockBricks = true) {
      const d = U.dist(x1, y1, x2, y2);
      const steps = Math.max(1, Math.ceil(d / 10));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const px = x1 + (x2 - x1) * t;
        const py = y1 + (y2 - y1) * t;
        const hit = this.tileAtPixel(px, py);
        if (!hit) return false;
        if (hit.tile.type === T.STEEL || hit.tile.type === T.LAVA) return false;
        if (blockBricks && hit.tile.type === T.BRICK) return false;
      }
      return true;
    }

    /**
     * A* по сетке. Кирпич проходим, но дорог: враги предпочтут обойти,
     * а если пути нет — начнут прогрызать стену выстрелами.
     * opts.avoidBricks — для ремонтника и сборщика: они не стреляют,
     * поэтому кирпич для них считается стеной.
     */
    findPath(sx, sy, tx, ty, maxNodes = 1600, opts) {
      if (!this.inBounds(sx, sy) || !this.inBounds(tx, ty)) return null;
      if (sx === tx && sy === ty) return [];
      const avoidBricks = !!(opts && opts.avoidBricks);
      const nodeCount = COLS * ROWS;
      const start = sy * COLS + sx;
      const goal = ty * COLS + tx;
      const gScore = new Float32Array(nodeCount);
      gScore.fill(Infinity);
      const came = new Int32Array(nodeCount);
      came.fill(-1);
      const closed = new Uint8Array(nodeCount);
      const heap = new U.MinHeap();
      const h = (x, y) => Math.hypot(x - tx, y - ty);
      gScore[start] = 0;
      heap.push(start, h(sx, sy));
      let visited = 0;

      const dirs = [
        [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
        [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]
      ];

      while (heap.size > 0 && visited < maxNodes) {
        const current = heap.pop();
        if (closed[current]) continue;
        closed[current] = 1;
        visited++;
        if (current === goal) {
          const path = [];
          let cur = current;
          while (cur !== start && cur !== -1) {
            const x = cur % COLS;
            const y = (cur / COLS) | 0;
            path.push({ x, y });
            cur = came[cur];
          }
          path.reverse();
          return path;
        }
        const cx = current % COLS;
        const cy = (current / COLS) | 0;
        for (let i = 0; i < dirs.length; i++) {
          const dx = dirs[i][0];
          const dy = dirs[i][1];
          const mult = dirs[i][2];
          const nx = cx + dx;
          const ny = cy + dy;
          const tile = this.get(nx, ny);
          if (!tile || tile.type === T.STEEL || tile.type === T.LAVA) continue;
          if (avoidBricks && tile.type === T.BRICK && !(nx === tx && ny === ty)) continue;
          if (dx !== 0 && dy !== 0) {
            const a = this.get(cx + dx, cy);
            const b = this.get(cx, cy + dy);
            if (!a || !b || a.type === T.STEEL || a.type === T.LAVA ||
              b.type === T.STEEL || b.type === T.LAVA) continue;
            if (avoidBricks && (a.type === T.BRICK || b.type === T.BRICK)) continue;
          }
          const stepCost = tile.type === T.BRICK ? (avoidBricks ? 40 : 8) : 1;
          const ni = ny * COLS + nx;
          const tentative = gScore[current] + stepCost * mult;
          if (tentative < gScore[ni]) {
            came[ni] = current;
            gScore[ni] = tentative;
            heap.push(ni, tentative + h(nx, ny) * 1.08);
          }
        }
      }
      return null;
    }

    /** Свободно ли вокруг точки (пол, без кирпича и стали, в пределах карты). */
    canOccupyPixel(px, py, radius) {
      const r = Math.max(1, radius);
      if (px - r < 0 || py - r < 0 || px + r > COLS * TILE || py + r > ROWS * TILE) return false;
      return !this.solidAtCircle(px, py, r);
    }

    nearbyCrystals(tx, ty, radius) {
      const result = [];
      for (let y = Math.max(0, ty - radius); y <= Math.min(ROWS - 1, ty + radius); y++) {
        for (let x = Math.max(0, tx - radius); x <= Math.min(COLS - 1, tx + radius); x++) {
          const tile = this.tiles[y][x];
          if (tile.type === T.CRYSTAL && tile.amount > 0) result.push({ x, y, amount: tile.amount });
        }
      }
      return result;
    }
  }

  TH.GameMap = GameMap;
  TH.SPAWN_SITES = SPAWN_SITES;
})(window.TH);
