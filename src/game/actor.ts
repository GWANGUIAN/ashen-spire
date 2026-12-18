// Anything with hit points that moves through a room: the hero, monsters, the boss. Feet-anchored circles on the
// floor, knockback, a white flash on hit, and status effects whose pixelfx visuals wrap the actor's own silhouette.

import type { World } from "./world";
import type { Hit, StatusKind } from "./types";
import { FxInst } from "../engine/fxlib";
import { clamp } from "../engine/util";

let nextId = 1;

export interface Silhouette {
  mask: { w: number; h: number; data: Uint8Array };
  pixels: Uint32Array;
  x: number;
  y: number;
  w: number;
  h: number;
  k: number;
  head: [number, number];
  chest: [number, number];
}

export abstract class Actor {
  id = nextId++;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  /** Knockback velocity, decays on its own. */
  kx = 0;
  ky = 0;
  r = 7;
  hp = 10;
  maxHp = 10;
  team: 0 | 1 = 1;
  dead = false;
  removed = false;
  flash = 0;
  invuln = 0;
  facing = 1;
  /** How far up the body is drawn (flying things), for shadows, numbers and status visuals. */
  lift = 0;
  /** Body height in px, for where numbers and status effects sit. */
  height = 30;
  /** 0 takes full knockback, 1 none. */
  heavy = 0;
  status: Status;
  /** Silhouette for status visuals, rebuilt from what was last drawn. */
  sil: Silhouette | null = null;
  wantSil = false;
  flying = false;
  /** Pass over other actors without pushing. */
  ghost = false;
  constructor() {
    this.status = new Status(this);
  }
  abstract update(w: World, dt: number): void;
  abstract draw(w: World, frame: any): void;
  /** Called by World.damage after the hit lands. */
  onHurt(_w: World, _h: Hit, _dmg: number) {}
  onDeath(_w: World, _h: Hit) {}
  get sortY() {
    return this.y;
  }
  /** Movement multiplier from statuses. */
  get speedMul() {
    return this.status.speedMul;
  }
  get alive() {
    return !this.dead;
  }
  /** Apply velocity, knockback and collisions. */
  integrate(w: World, dt: number) {
    this.x += (this.vx + this.kx) * dt;
    this.y += (this.vy + this.ky) * dt;
    const f = Math.exp(-10 * dt);
    this.kx *= f;
    this.ky *= f;
    if (this.flash > 0) this.flash -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    w.room.collide(this);
  }
}

const VISUAL: Record<StatusKind, { id: string; opts?: any; speed?: number } | null> = {
  burn: { id: "status/burning" },
  chill: { id: "status/slowed", opts: { palette: ["#0c1430", "#1f4f94", "#58b4ec", "#9bdcff", "#d8f4ff"] } },
  shock: { id: "lightning/electrified" },
  poison: { id: "status/poisoned" },
  root: null,
  vuln: { id: "status/cursed" },
};

export class Status {
  a: Actor;
  burn = 0; // seconds left
  burnDps = 0;
  chill = 0; // stacks 0..5, 5 = frozen
  chillT = 0;
  frozen = 0;
  shock = 0;
  poison = 0; // stacks
  poisonT = 0;
  root = 0;
  vuln = 0;
  private tick = 0;
  private fx: Partial<Record<string, FxInst>> = {};
  constructor(a: Actor) {
    this.a = a;
  }
  get speedMul() {
    if (this.frozen > 0 || this.root > 0) return 0;
    return 1 - Math.min(0.6, this.chill * 0.12);
  }
  get any() {
    return this.burn > 0 || this.chill > 0 || this.frozen > 0 || this.shock > 0 || this.poison > 0 || this.vuln > 0;
  }
  /** Damage taken multiplier. */
  get takenMul() {
    return 1 + (this.vuln > 0 ? 0.3 : 0) + (this.frozen > 0 ? 0.25 : 0);
  }
  apply(w: World, kind: StatusKind, power: number, dur: number) {
    switch (kind) {
      case "burn":
        this.burn = Math.max(this.burn, dur);
        this.burnDps = Math.max(this.burnDps, power);
        break;
      case "chill":
        if (this.frozen > 0) break;
        this.chill = Math.min(5, this.chill + power);
        this.chillT = dur;
        if (this.chill >= 5 && !(this.a as any).boss) {
          this.chill = 0;
          this.frozen = 2.2;
          w.onFrozen(this.a);
        }
        break;
      case "shock":
        this.shock = Math.max(this.shock, dur);
        break;
      case "poison":
        this.poison = Math.min(8, this.poison + power);
        this.poisonT = dur;
        break;
      case "root":
        this.root = Math.max(this.root, (this.a as any).boss ? dur * 0.3 : dur);
        break;
      case "vuln":
        this.vuln = Math.max(this.vuln, dur);
        break;
    }
    w.onStatus(this.a, kind);
  }
  clear() {
    this.burn = this.chill = this.frozen = this.shock = this.poison = this.root = this.vuln = 0;
  }
  update(w: World, dt: number) {
    const a = this.a;
    this.burn = Math.max(0, this.burn - dt);
    this.frozen = Math.max(0, this.frozen - dt);
    this.shock = Math.max(0, this.shock - dt);
    this.root = Math.max(0, this.root - dt);
    this.vuln = Math.max(0, this.vuln - dt);
    if (this.chill > 0 && (this.chillT -= dt) <= 0) {
      this.chill = Math.max(0, this.chill - 1);
      this.chillT = 1;
    }
    if (this.poison > 0 && (this.poisonT -= dt) <= 0) {
      this.poison = 0;
    }
    this.tick += dt;
    if (this.tick >= 0.5) {
      this.tick -= 0.5;
      let d = 0;
      if (this.burn > 0) d += this.burnDps * 0.5;
      if (this.poison > 0) d += this.poison * 2.5 * 0.5 * (a.team === 0 ? 0.5 : 1);
      if (d > 0 && !a.dead) w.damage(a, { dmg: d, el: this.burn > 0 ? "fire" : "poison", dot: true, pierceInvuln: true });
    }
    // visuals: one pixelfx loop per active status, wrapped around the actor's silhouette
    const want: Record<string, boolean> = {
      burn: this.burn > 0,
      chill: this.chill > 0 && this.frozen <= 0,
      shock: this.shock > 0,
      poison: this.poison > 0,
      vuln: this.vuln > 0,
    };
    a.wantSil = false;
    for (const k of Object.keys(want)) {
      const on = want[k] && !a.dead;
      const cur = this.fx[k];
      if (on) a.wantSil = true;
      if (on && (!cur || cur.dead)) {
        const v = VISUAL[k as StatusKind];
        if (v) {
          const fx = w.spawnFx(v.id, { x: a.x, y: a.y - a.lift, ...(v.opts ?? {}), ...(a.sil ? { actor: a.sil } : {}) }, { speed: v.speed ?? 1 });
          fx.follow = a;
          fx.dy = -a.lift;
          this.fx[k] = fx;
        }
      } else if (!on && cur) {
        cur.stop();
        this.fx[k] = undefined;
      }
      if (on && this.fx[k] && a.sil) this.fx[k]!.o.actor = a.sil;
    }
  }
  /** Stop every status visual (on death). */
  end() {
    for (const k of Object.keys(this.fx)) this.fx[k]?.stop();
    this.fx = {};
  }
}

/** A silhouette (pixelfx "actor") from a scratch frame's opaque pixels, relative to an anchor in world space. */
export function silhouetteFrom(S: any, ax: number, ay: number): Silhouette | null {
  const C = S.color, w = S.w, h = S.h;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (C[y * w + x] >>> 24 > 200) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const mw = x1 - x0 + 1, mh = y1 - y0 + 1;
  const data = new Uint8Array(mw * mh), pixels = new Uint32Array(mw * mh);
  for (let y = 0; y < mh; y++)
    for (let x = 0; x < mw; x++) {
      const c = C[(y + y0) * w + x + x0];
      if (c >>> 24 > 200) {
        data[y * mw + x] = 1;
        pixels[y * mw + x] = c;
      }
    }
  const lx = S.ox + x0 - Math.round(ax), ly = S.oy + y0 - Math.round(ay);
  return { mask: { w: mw, h: mh, data }, pixels, x: lx, y: ly, w: mw, h: mh, k: 2, head: [lx + (mw >> 1), ly], chest: [lx + (mw >> 1), ly + Math.round(mh * 0.35)] };
}

/** A silhouette from a posed rig's pixels. */
export function silhouetteFromPose(r: any, flip: boolean): Silhouette {
  const x0 = flip ? -r.x1 - 1 : r.x0, x1 = flip ? -r.x0 - 1 : r.x1;
  const y0 = r.y0, y1 = r.y1;
  const mw = x1 - x0 + 1, mh = y1 - y0 + 1;
  const data = new Uint8Array(mw * mh), pixels = new Uint32Array(mw * mh);
  for (let i = 0; i < r.n; i++) {
    const px = (flip ? -r.xs[i] - 1 : r.xs[i]) - x0, py = r.ys[i] - y0;
    if (px < 0 || py < 0 || px >= mw || py >= mh) continue;
    data[py * mw + px] = 1;
    pixels[py * mw + px] = r.color[i];
  }
  return { mask: { w: mw, h: mh, data }, pixels, x: x0, y: y0, w: mw, h: mh, k: 2, head: [x0 + (mw >> 1), y0], chest: [x0 + (mw >> 1), y0 + Math.round(mh * 0.35)] };
}

export const hpFrac = (a: Actor) => clamp(a.hp / a.maxHp);
