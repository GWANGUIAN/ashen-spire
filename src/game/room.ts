// A room of the spire: a stone floor and a tall back wall drawn once into a buffer, pillars and braziers that
// stand in the way, doors in the back wall, and the collision that keeps everyone inside.

import { Rand, hexc, mixc, clamp, BAYER4 } from "../engine/util";
import type { Actor } from "./actor";

export interface Theme {
  key: string;
  name: string;
  floor: string[]; // dark .. light
  wall: string[];
  accent: string;
  ambient: [number, number, number];
  torch?: string[];
  ember: [number, number, number];
  fog?: boolean;
  weather?: string;
}

export const THEMES: Record<string, Theme> = {
  ash: {
    key: "ash",
    name: "잿빛 회랑",
    floor: ["#17141c", "#221e28", "#2d2833", "#3a343f", "#4a4350", "#5c5462"],
    wall: ["#0e0c12", "#1a1720", "#26222d", "#332e3b", "#433d4c", "#564f60"],
    accent: "#a83a3a",
    ambient: [0.34, 0.3, 0.38],
    ember: [255, 140, 60],
  },
  frost: {
    key: "frost",
    name: "서리 납골당",
    floor: ["#0f1520", "#17202e", "#1f2b3c", "#29384c", "#36485e", "#4a6078"],
    wall: ["#0a0e16", "#121a26", "#1a2434", "#243245", "#304258", "#40566e"],
    accent: "#3b7fc4",
    ambient: [0.26, 0.32, 0.46],
    torch: ["#0c1430", "#162c5c", "#1f4f94", "#2f7fcc", "#58b4ec", "#9bdcff", "#d8f4ff", "#ffffff"],
    ember: [140, 200, 255],
    weather: "weather/snow",
  },
  forge: {
    key: "forge",
    name: "잿불 대장간",
    floor: ["#1a0f0e", "#261614", "#331e1a", "#432722", "#55322a", "#6b4134"],
    wall: ["#120a0a", "#1e1110", "#2b1816", "#3a201d", "#4b2a25", "#5e352e"],
    accent: "#ff7a2a",
    ambient: [0.42, 0.26, 0.22],
    ember: [255, 120, 40],
  },
  crown: {
    key: "crown",
    name: "첨탑의 정수리",
    floor: ["#120c1c", "#1b1229", "#251937", "#322246", "#412d58", "#53396e"],
    wall: ["#0b0712", "#140d20", "#1d132e", "#281a3e", "#352350", "#452e66"],
    accent: "#b05cff",
    ambient: [0.3, 0.22, 0.42],
    torch: ["#140a26", "#2b1252", "#481c88", "#6b2cc0", "#9a48ec", "#c684ff", "#ecc8ff", "#ffffff"],
    ember: [190, 120, 255],
  },
};

export type RoomKind = "combat" | "elite" | "treasure" | "fountain" | "shop" | "boss" | "start";
export type Reward = "skill" | "power" | "gold" | "heal" | "none";

export interface Door {
  x: number; // center, world
  y: number; // threshold (bottom of the wall face)
  kind: RoomKind;
  reward: Reward;
  open: boolean;
  glow: number;
}

export interface Obstacle {
  x: number;
  y: number;
  r: number;
  type: "pillar" | "brazier" | "statue";
  sprite?: { w: number; h: number; px: Uint32Array; ox: number; oy: number };
}

export const TILE = 16;
export const WALL_FACE = 52; // back wall height in px
export const SIDE = 14; // side wall thickness

export class Room {
  w: number;
  h: number;
  bg: Uint32Array;
  theme: Theme;
  kind: RoomKind;
  obstacles: Obstacle[] = [];
  doors: Door[] = [];
  torches: { x: number; y: number }[] = [];
  /** Playable floor bounds (feet positions). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  rng: Rand;

  constructor(seed: number, theme: Theme, kind: RoomKind, size: "s" | "m" | "l" = "m") {
    this.rng = new Rand(seed);
    this.theme = theme;
    this.kind = kind;
    const R = this.rng;
    const tw = size === "s" ? R.int(26, 28) : size === "m" ? R.int(32, 36) : R.int(38, 42);
    const th = size === "s" ? R.int(17, 18) : size === "m" ? R.int(20, 23) : R.int(24, 26);
    this.w = tw * TILE;
    this.h = th * TILE;
    this.x0 = SIDE + 6;
    this.x1 = this.w - SIDE - 6;
    this.y0 = WALL_FACE + 8;
    this.y1 = this.h - SIDE - 4;
    this.bg = new Uint32Array(this.w * this.h);
    if (kind === "combat" || kind === "elite") this.placeObstacles();
    if (kind === "boss") this.placeBossArena();
    this.paint();
  }

  get cx() {
    return this.w / 2;
  }
  get cy() {
    return (this.y0 + this.y1) / 2;
  }

  // ---- layout

  private placeObstacles() {
    const R = this.rng, cx = this.w / 2, cy = (this.y0 + this.y1) / 2;
    const dx = (this.x1 - this.x0) * R.range(0.22, 0.32), dy = (this.y1 - this.y0) * R.range(0.2, 0.3);
    const layout = R.int(0, 4);
    const add = (x: number, y: number, type: Obstacle["type"] = "pillar") => this.obstacles.push({ x: Math.round(x), y: Math.round(y), r: type === "pillar" ? 9 : 8, type });
    if (layout === 0) {
      add(cx - dx, cy - dy);
      add(cx + dx, cy - dy);
      add(cx - dx, cy + dy);
      add(cx + dx, cy + dy);
    } else if (layout === 1) {
      add(cx - dx * 1.3, cy);
      add(cx + dx * 1.3, cy);
      add(cx, cy - dy * 1.2, "brazier");
    } else if (layout === 2) {
      for (let i = -1; i <= 1; i += 2) {
        add(cx + i * dx * 0.7, cy - dy);
        add(cx + i * dx * 1.5, cy + dy * 0.4);
      }
    } else if (layout === 3) {
      add(cx - dx, cy, "brazier");
      add(cx + dx, cy, "brazier");
    } else {
      add(cx - dx * 1.4, cy - dy);
      add(cx + dx * 1.4, cy + dy);
      add(cx - dx * 0.4, cy + dy * 1.1, "brazier");
    }
    for (const o of this.obstacles) if (o.type === "pillar") o.sprite = this.pillarSprite();
  }

  private placeBossArena() {
    const cx = this.w / 2, cy = (this.y0 + this.y1) / 2;
    const dx = (this.x1 - this.x0) * 0.4, dy = (this.y1 - this.y0) * 0.36;
    for (const [x, y] of [[cx - dx, cy - dy], [cx + dx, cy - dy], [cx - dx, cy + dy], [cx + dx, cy + dy]]) this.obstacles.push({ x, y, r: 8, type: "brazier" });
  }

  /** Doors in the back wall for the next rooms. */
  setDoors(choices: { kind: RoomKind; reward: Reward }[]) {
    this.doors = [];
    const n = choices.length;
    choices.forEach((c, i) => {
      const x = Math.round(this.w * ((i + 1) / (n + 1)));
      this.doors.push({ x, y: WALL_FACE, kind: c.kind, reward: c.reward, open: false, glow: 0 });
    });
    this.paint();
  }

  // ---- collision

  collide(a: Actor) {
    const r = a.r;
    if (a.x < this.x0 + r - 6) (a.x = this.x0 + r - 6), (a.kx = Math.abs(a.kx) * 0.3);
    if (a.x > this.x1 - r + 6) (a.x = this.x1 - r + 6), (a.kx = -Math.abs(a.kx) * 0.3);
    // an open door lets the hero step into its arch
    const inDoor = a.team === 0 && this.doors.some((d) => d.open && Math.abs(a.x - d.x) < 12);
    const top = inDoor ? WALL_FACE + 2 : this.y0;
    if (a.y < top) (a.y = top), (a.ky = Math.abs(a.ky) * 0.3);
    if (inDoor && a.y < this.y0) for (const d of this.doors) if (Math.abs(a.x - d.x) < 12) a.x += (d.x - a.x) * 0.15;
    if (a.y > this.y1) (a.y = this.y1), (a.ky = -Math.abs(a.ky) * 0.3);
    if (a.flying) return;
    for (const o of this.obstacles) {
      const dx = a.x - o.x, dy = (a.y - o.y) * 1.4, d = Math.hypot(dx, dy), m = o.r + r * 0.8;
      if (d < m && d > 0.001) {
        const push = (m - d) / d;
        a.x += dx * push;
        a.y += (dy * push) / 1.4;
      }
    }
  }
  /** Is a point inside a wall or an obstacle (for projectiles)? */
  solidAt(x: number, y: number, pad = 0) {
    if (x < SIDE - pad || x > this.w - SIDE + pad || y < WALL_FACE - 6 - pad || y > this.h - SIDE + 4 + pad) return true;
    for (const o of this.obstacles) if (o.type === "pillar" && Math.hypot(x - o.x, (y - o.y) * 1.4) < o.r) return true;
    return false;
  }
  clampPoint(x: number, y: number, m = 8): [number, number] {
    return [clamp(x, this.x0 + m, this.x1 - m), clamp(y, this.y0 + m, this.y1 - m)];
  }
  /** A free spot for a spawn, away from (ax, ay). */
  freeSpot(R: Rand, ax: number, ay: number, minD = 80): [number, number] {
    for (let i = 0; i < 40; i++) {
      const x = R.range(this.x0 + 16, this.x1 - 16), y = R.range(this.y0 + 12, this.y1 - 12);
      if (Math.hypot(x - ax, y - ay) < minD) continue;
      if (this.obstacles.some((o) => Math.hypot(x - o.x, y - o.y) < o.r + 14)) continue;
      return [x, y];
    }
    return [this.cx, this.cy];
  }

  // ---- painting the static room

  private pillarSprite() {
    const R = this.rng, w = 22, h = 58, px = new Uint32Array(w * h);
    const T = this.theme.wall.map((c) => hexc(c)), ink = hexc("#07060a");
    const set = (x: number, y: number, c: number) => x >= 0 && y >= 0 && x < w && y < h && (px[y * w + x] = c);
    const shaft = (x: number) => {
      const u = x / (w - 1);
      return u < 0.2 ? T[5] : u < 0.45 ? T[4] : u < 0.75 ? T[3] : T[2];
    };
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const cap = y < 7, base = y > h - 9;
        const inset = cap || base ? 0 : 2;
        if (x < inset || x >= w - inset) continue;
        let c = shaft(x);
        if (cap) c = y < 2 ? T[5] : y < 5 ? T[4] : T[2];
        if (base) c = y > h - 3 ? T[1] : y > h - 6 ? T[3] : T[4];
        // fluting
        if (!cap && !base && (x - inset) % 5 === 4) c = mixc(c, T[1], 0.6);
        // cracks and wear
        if (!cap && !base && R.chance(0.025)) c = T[1];
        set(x, y, c);
      }
    // outline
    const out = new Uint32Array(px);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (px[y * w + x]) continue;
        const n = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < w && yy < h && px[yy * w + xx];
        if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) out[y * w + x] = ink;
      }
    return { w, h, px: out, ox: 11, oy: h - 4 };
  }

  paint() {
    const R = new Rand(this.rng.s ^ 0x9e37), W = this.w, H = this.h, bg = this.bg;
    const F = this.theme.floor.map((c) => hexc(c)), Wl = this.theme.wall.map((c) => hexc(c));
    const accent = hexc(this.theme.accent), ink = hexc("#07060a");
    const set = (x: number, y: number, c: number) => {
      if (x >= 0 && y >= 0 && x < W && y < H) bg[y * W + x] = c;
    };
    const get = (x: number, y: number) => bg[y * W + x];
    // floor: big slabs in staggered rows, mortar, chips, cracks, ash
    const SH = 16, SWd = 24;
    for (let y = 0; y < H; y++) {
      const row = Math.floor(y / SH), off = (row % 2) * (SWd / 2), ly = y % SH;
      for (let x = 0; x < W; x++) {
        const col = Math.floor((x + off) / SWd), lx = (x + off) % SWd;
        const tileSeed = (row * 73856093) ^ (col * 19349663);
        const tv = ((tileSeed >>> 3) & 7) / 7;
        let k = 2 + (tv > 0.75 ? 1 : 0) - (tv < 0.15 ? 1 : 0);
        if (ly === 0 || lx === 0) k = 0;
        else if (ly === 1 || lx === 1) k = Math.max(0, k + 1);
        else if (ly === SH - 1 || lx === SWd - 1) k = Math.max(0, k - 1);
        // a little grain
        const n = ((x * 7 + y * 13 + ((x * y) >> 3)) * 2654435761) >>> 28;
        if (k > 0 && n === 0) k -= 1;
        if (k > 0 && n === 15 && k < 4) k += 1;
        bg[y * W + x] = F[k];
      }
    }
    // cracks
    for (let i = 0; i < (W * H) / 5000; i++) {
      let x = R.range(0, W), y = R.range(0, H), a = R.range(0, Math.PI * 2);
      const len = R.int(6, 22);
      for (let j = 0; j < len; j++) {
        set(Math.round(x), Math.round(y), F[0]);
        set(Math.round(x) + 1, Math.round(y), F[1]);
        a += R.range(-0.7, 0.7);
        x += Math.cos(a);
        y += Math.sin(a) * 0.7;
      }
    }
    // ash and pebbles
    for (let i = 0; i < (W * H) / 260; i++) {
      const x = R.int(0, W - 1), y = R.int(0, H - 1);
      set(x, y, R.chance(0.5) ? F[4] : F[1]);
    }
    // a worn rune circle in the middle of bigger rooms
    if (this.kind === "boss" || this.kind === "fountain" || this.kind === "treasure" || R.chance(0.35)) {
      const cx = W / 2, cy = (this.y0 + this.y1) / 2, rr = this.kind === "boss" ? 70 : 38;
      for (let a = 0; a < Math.PI * 2; a += 0.004) {
        for (const r of [rr, rr - 5]) {
          const x = Math.round(cx + Math.cos(a) * r), y = Math.round(cy + Math.sin(a) * r * 0.62);
          if (((a * 40) | 0) % 7 !== 0) set(x, y, mixc(get(x, y), accent, 0.35));
        }
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2, x = Math.round(cx + Math.cos(a) * (rr - 2.5)), y = Math.round(cy + Math.sin(a) * (rr - 2.5) * 0.62);
        for (let d = -1; d <= 1; d++) set(x + d, y, mixc(get(x + d, y), accent, 0.5)), set(x, y + d, mixc(get(x, y + d), accent, 0.5));
      }
    }
    // ambient occlusion under the back wall and along the sides
    for (let y = WALL_FACE; y < WALL_FACE + 22; y++) {
      const k = 1 - (y - WALL_FACE) / 22;
      for (let x = 0; x < W; x++) if (k > BAYER4[((y & 3) << 2) | (x & 3)] * 1.2) set(x, y, mixc(get(x, y), F[0], 0.55));
    }
    for (let x = 0; x < 20; x++) {
      const k = 1 - x / 20;
      for (let y = WALL_FACE; y < H; y++) {
        if (k > BAYER4[((y & 3) << 2) | (x & 3)] * 1.3) {
          set(SIDE + x, y, mixc(get(SIDE + x, y), F[0], 0.5));
          set(W - SIDE - 1 - x, y, mixc(get(W - SIDE - 1 - x, y), F[0], 0.5));
        }
      }
    }
    // the back wall: bricks, lit from above, a cap on top
    for (let y = 0; y < WALL_FACE; y++) {
      const row = Math.floor(y / 8), ly = y % 8, off = (row % 2) * 8;
      for (let x = 0; x < W; x++) {
        const lx = (x + off) % 16;
        const depth = y / WALL_FACE;
        let k = depth < 0.15 ? 4 : depth < 0.55 ? 3 : 2;
        const seed = ((row * 911) ^ (Math.floor((x + off) / 16) * 3571)) >>> 0;
        if ((seed % 9) === 0) k -= 1;
        if (ly === 0) k = Math.min(5, k + 1);
        if (ly === 7 || lx === 0) k = 1;
        if (y < 6) k = y < 2 ? 5 : y < 4 ? 4 : 1;
        bg[y * W + x] = Wl[Math.max(0, k)];
      }
    }
    // the wall's foot: a dark skirting line
    for (let x = 0; x < W; x++) {
      set(x, WALL_FACE - 1, ink);
      set(x, WALL_FACE, Wl[1]);
    }
    // banners along the wall; torches flank every banner and every door
    const nb = Math.max(2, Math.floor(W / 140));
    this.torches = [];
    const spots: number[] = [];
    for (let i = 0; i < nb; i++) {
      const bx = Math.round(W * ((i + 0.5) / nb));
      if (this.doors.some((d) => Math.abs(d.x - bx) < 40)) continue;
      this.banner(bx, 10, R);
      spots.push(bx - 20, bx + 20);
    }
    spots.unshift(...this.doors.flatMap((d) => [d.x - 26, d.x + 26]));
    if (!spots.length) spots.push(W / 2 - 40, W / 2 + 40);
    for (const tx of spots) {
      if (this.torches.length >= 6) break;
      if (tx < 30 || tx > W - 30) continue;
      if (this.torches.some((t) => Math.abs(t.x - tx) < 14)) continue;
      if (this.doors.some((d) => Math.abs(d.x - tx) < 20)) continue;
      this.torches.push({ x: tx, y: 34 });
      // sconce
      for (let y = 34; y < 40; y++) for (let x = tx - 2; x <= tx + 2; x++) set(x, y, y === 34 ? Wl[5] : Wl[1]);
    }
    // doors: arches cut into the wall
    for (const d of this.doors) this.arch(d.x);
    // side and bottom walls, seen from above: a thick stone top with a lit edge
    const top = (x: number, y: number, edge: boolean) => set(x, y, edge ? Wl[5] : ((x + y) & 7) === 0 ? Wl[3] : Wl[2]);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < SIDE; x++) {
        top(x, y, x === SIDE - 1);
        top(W - 1 - x, y, x === SIDE - 1);
      }
    for (let y = H - SIDE; y < H; y++) for (let x = 0; x < W; x++) top(x, y, y === H - SIDE);
    for (let y = 0; y < H; y++) {
      set(SIDE, y, ink);
      set(W - SIDE - 1, y, ink);
    }
    for (let x = SIDE; x < W - SIDE; x++) set(x, H - SIDE - 1, ink);
  }

  private banner(x: number, y: number, R: Rand) {
    const W = this.w, bg = this.bg, acc = hexc(this.theme.accent);
    const dark = mixc(acc, hexc("#000000"), 0.45), lit = mixc(acc, hexc("#ffffff"), 0.25), ink = hexc("#07060a"), gold = hexc("#c9a24a");
    const bw = 14, bh = 30;
    for (let yy = 0; yy < bh; yy++)
      for (let xx = -bw / 2; xx < bw / 2; xx++) {
        const notch = yy > bh - 6 && Math.abs(xx) < (yy - (bh - 6)) * 1.2;
        if (notch) continue;
        let c = xx < -bw / 2 + 2 ? lit : xx > bw / 2 - 3 ? dark : acc;
        if (yy === 0 || yy === 1) c = gold;
        if (xx === -bw / 2 || xx === bw / 2 - 1) c = ink;
        // emblem: a tower
        if (yy > 8 && yy < 20 && Math.abs(xx + 0.5) < (yy < 11 ? 1 : 2.5) && !(yy > 16 && Math.abs(xx + 0.5) < 1)) c = gold;
        bg[(y + yy) * W + x + xx] = c;
      }
    void R;
  }

  private arch(x: number) {
    const W = this.w, bg = this.bg, Wl = this.theme.wall.map((c) => hexc(c));
    const hw = 13, top = 8, bottom = WALL_FACE;
    for (let y = top - 4; y < bottom; y++)
      for (let xx = -hw - 4; xx <= hw + 4; xx++) {
        const px = x + xx;
        const ry = y - (top + hw);
        const inArch = (r: number) => (ry >= 0 ? Math.abs(xx) <= r : xx * xx + ry * ry <= r * r);
        if (inArch(hw)) bg[y * W + px] = hexc("#050408");
        else if (inArch(hw + 3)) bg[y * W + px] = ry < 0 ? Wl[5] : xx < 0 ? Wl[4] : Wl[2];
        else if (inArch(hw + 4)) bg[y * W + px] = hexc("#07060a");
      }
    // threshold step
    for (let xx = -hw - 2; xx <= hw + 2; xx++) {
      bg[(bottom - 1) * W + x + xx] = Wl[4];
      bg[bottom * W + x + xx] = Wl[2];
    }
  }
}
