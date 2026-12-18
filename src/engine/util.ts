// Small math, color and random helpers shared by the game.

export const W = 480;
export const H = 270;
export const TAU = Math.PI * 2;

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
export const approach = (v: number, target: number, step: number) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
export const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);
export const angleTo = (ax: number, ay: number, bx: number, by: number) => Math.atan2(by - ay, bx - ax);
export const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};
export const easeOutCubic = (u: number) => 1 - Math.pow(1 - u, 3);
export const easeOutQuart = (u: number) => 1 - Math.pow(1 - u, 4);
export const easeInQuad = (u: number) => u * u;
export const smoothstep = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a));
  return u * u * (3 - 2 * u);
};

/** "#rrggbb" to a little-endian ABGR number, the format pixelfx frames hold. */
export function hexc(s: string, a = 255): number {
  let h = s.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
export const rgbOf = (s: string): [number, number, number] => {
  const c = hexc(s);
  return [c & 255, (c >>> 8) & 255, (c >>> 16) & 255];
};
export function mixc(a: number, b: number, u: number): number {
  const ch = (s: number) => Math.round(((a >>> s) & 255) * (1 - u) + ((b >>> s) & 255) * u);
  return ((((a >>> 24) & 255) << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)) >>> 0;
}

/** Seeded PRNG (mulberry32): the run, rooms and loot are reproducible from a seed. */
export class Rand {
  s: number;
  constructor(seed = 1) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number) {
    return Math.floor(this.range(a, b + 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p: number) {
    return this.next() < p;
  }
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  /** Weighted pick from [item, weight] pairs. */
  weighted<T>(items: readonly (readonly [T, number])[]): T {
    let total = 0;
    for (const [, w] of items) total += w;
    let r = this.next() * total;
    for (const [it, w] of items) if ((r -= w) <= 0) return it;
    return items[items.length - 1][0];
  }
}

/** A throwaway generator for cosmetics (particle seeds, shake) that must not disturb the run's seed. */
export const fxRand = new Rand((Date.now() & 0xffffff) + 7);

export const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
