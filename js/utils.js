/* Утилиты: математика, случайные числа, двоичная куча */
(function (TH) {
  'use strict';

  const U = {};

  U.clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
  U.dist2 = (x1, y1, x2, y2) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return dx * dx + dy * dy;
  };
  U.angleTo = (x1, y1, x2, y2) => Math.atan2(y2 - y1, x2 - x1);
  U.norm = (x, y) => {
    const l = Math.hypot(x, y);
    return l > 0.0001 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
  };
  U.angleDiff = (a, b) => {
    let d = (b - a + Math.PI) % (Math.PI * 2);
    if (d < 0) d += Math.PI * 2;
    return d - Math.PI;
  };
  U.rotateTowards = (current, target, maxStep) => {
    const d = U.angleDiff(current, target);
    return current + U.clamp(d, -maxStep, maxStep);
  };
  U.randRange = (rng, a, b) => a + rng() * (b - a);
  U.pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];

  U.mulberry32 = function (seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  U.hash = function (str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  U.formatTime = function (seconds) {
    seconds = Math.max(0, Math.ceil(seconds));
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m > 0 ? m + ':' + String(s).padStart(2, '0') : '0:' + String(s).padStart(2, '0');
  };

  U.pointInCircle = function (px, py, cx, cy, r) {
    return U.dist2(px, py, cx, cy) <= r * r;
  };

  U.segmentCircle = function (x1, y1, x2, y2, cx, cy, r) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((cx - x1) * dx + (cy - y1) * dy) / len2 : 0;
    t = U.clamp(t, 0, 1);
    const px = x1 + dx * t;
    const py = y1 + dy * t;
    return (px - cx) * (px - cx) + (py - cy) * (py - cy) <= r * r;
  };

  /** Минимальная двоичная куча для A*. */
  U.MinHeap = class MinHeap {
    constructor() {
      this.items = [];
      this.priority = [];
    }
    get size() { return this.items.length; }
    push(item, priority) {
      const items = this.items;
      const prio = this.priority;
      let i = items.length;
      items.push(item);
      prio.push(priority);
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (prio[parent] <= priority) break;
        items[i] = items[parent];
        prio[i] = prio[parent];
        i = parent;
      }
      items[i] = item;
      prio[i] = priority;
    }
    pop() {
      const items = this.items;
      const prio = this.priority;
      const top = items[0];
      const lastItem = items.pop();
      const lastPrio = prio.pop();
      if (items.length > 0) {
        let i = 0;
        const n = items.length;
        while (true) {
          const left = i * 2 + 1;
          const right = left + 1;
          if (left >= n) break;
          let child = left;
          if (right < n && prio[right] < prio[left]) child = right;
          if (prio[child] >= lastPrio) break;
          items[i] = items[child];
          prio[i] = prio[child];
          i = child;
        }
        items[i] = lastItem;
        prio[i] = lastPrio;
      }
      return top;
    }
  };

  TH.U = U;
})(window.TH);
