// Projectiles, pickups and simple particles: the small moving things between the actors.

import type { World } from "./world";
import type { Actor } from "./actor";
import type { Element, Hit } from "./types";
import { ELEMENT_LIGHT } from "./types";
import { FxInst } from "../engine/fxlib";
import { hexc, fxRand, clamp, mixc } from "../engine/util";
import { audio } from "../engine/audio";

export interface ProjSpec {
  fx?: string;
  fxOpts?: any;
  fxSpeed?: number;
  speed: number;
  r: number;
  dmg: number;
  el: Element;
  life: number;
  pierce?: number;
  /** Turn rate toward the nearest foe, rad/s. */
  homing?: number;
  status?: Hit["status"];
  kb?: number;
  /** Height above the floor the projectile flies at (visual). */
  lift?: number;
  light?: number;
  /** Rotate the effect to the flight direction. */
  aim?: boolean;
  onHit?: (w: World, p: Projectile, target: Actor | null) => void;
  onExpire?: (w: World, p: Projectile) => void;
  /** Draw a plain orb instead of an effect: [core, rim] colors. */
  orb?: [string, string, number];
  tag?: string;
  stop?: number;
}

export class Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  team: 0 | 1;
  spec: ProjSpec;
  age = 0;
  dead = false;
  fx: FxInst | null = null;
  hits = new Set<number>();
  pierceLeft: number;
  constructor(w: World, x: number, y: number, angle: number, team: 0 | 1, spec: ProjSpec) {
    this.x = x;
    this.y = y;
    this.vx = Math.cos(angle) * spec.speed;
    this.vy = Math.sin(angle) * spec.speed;
    this.team = team;
    this.spec = spec;
    this.pierceLeft = spec.pierce ?? 0;
    if (spec.fx) {
      const left = Math.cos(angle) < 0;
      this.fx = w.spawnFx(spec.fx, { x, y: y - (spec.lift ?? 14), ...(spec.fxOpts ?? {}), ...(spec.aim !== false ? { angle } : { flip: left }) }, { speed: spec.fxSpeed ?? 1 });
    }
  }
  get angle() {
    return Math.atan2(this.vy, this.vx);
  }
  update(w: World, dt: number) {
    const s = this.spec;
    this.age += dt;
    if (s.homing) {
      const t = w.nearestFoe(this.x, this.y, this.team, 220);
      if (t) {
        const want = Math.atan2(t.y - this.y, t.x - this.x), cur = this.angle;
        let d = want - cur;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        const na = cur + clamp(d, -s.homing * dt, s.homing * dt), sp = Math.hypot(this.vx, this.vy);
        this.vx = Math.cos(na) * sp;
        this.vy = Math.sin(na) * sp;
      }
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (this.fx) {
      this.fx.o.x = this.x;
      this.fx.o.y = this.y - (s.lift ?? 14);
      if (s.aim !== false) this.fx.o.angle = this.angle;
    }
    if (this.age > s.life) return this.kill(w, null, true);
    if (w.room.solidAt(this.x, this.y)) return this.kill(w, null, false);
    const foes = this.team === 0 ? w.enemies : [w.player];
    for (const a of foes) {
      if (a.dead || this.hits.has(a.id)) continue;
      if (Math.hypot(a.x - this.x, (a.y - this.y) * 1.2) < a.r + s.r) {
        this.hits.add(a.id);
        const ang = this.angle;
        w.damage(a, { dmg: s.dmg, el: s.el, kx: Math.cos(ang), ky: Math.sin(ang), kb: s.kb ?? 90, status: s.status, tag: s.tag ?? "skill", stop: s.stop ?? 0.03, from: this });
        s.onHit?.(w, this, a);
        if (this.pierceLeft-- <= 0) return this.kill(w, a, false);
      }
    }
  }
  kill(w: World, target: Actor | null, timeout: boolean) {
    if (this.dead) return;
    this.dead = true;
    this.fx?.stop();
    if (this.fx) this.fx.dead = true;
    if (!target && !timeout) this.spec.onHit?.(w, this, null);
    this.spec.onExpire?.(w, this);
  }
  draw(w: World, frame: any) {
    const s = this.spec;
    const c = ELEMENT_LIGHT[s.el];
    w.r.light(this.x, this.y - (s.lift ?? 14), 46, c, s.light ?? 0.5);
    if (s.orb) {
      const [core, rim, rad] = s.orb;
      const p = w.painter(frame);
      const y = this.y - (s.lift ?? 14);
      p.circle(this.x, y, rad + 1, hexc(rim));
      p.circle(this.x, y, rad - 1, hexc(core));
      p.glow(this.x, y, rad * 3, hexc(rim), 0.5);
      // a short tail
      const a = this.angle;
      for (let i = 1; i < 4; i++) p.dot(this.x - Math.cos(a) * i * 3, y - Math.sin(a) * i * 3, hexc(rim), 1 - i * 0.25);
    }
  }
}

export type PickupKind = "coin" | "heart" | "shard";

export class Pickup {
  x: number;
  y: number;
  z = 0;
  vx: number;
  vy: number;
  vz: number;
  kind: PickupKind;
  value: number;
  age = 0;
  dead = false;
  fx: FxInst | null = null;
  constructor(w: World, x: number, y: number, kind: PickupKind, value: number) {
    this.x = x;
    this.y = y;
    this.kind = kind;
    this.value = value;
    const a = fxRand.range(0, Math.PI * 2), sp = fxRand.range(20, 70);
    this.vx = Math.cos(a) * sp;
    this.vy = Math.sin(a) * sp * 0.6;
    this.vz = fxRand.range(60, 110);
    const id = kind === "coin" ? "pickups/coin-spin" : kind === "heart" ? "pickups/heart-pickup" : "pickups/crystal-shard";
    this.fx = w.spawnFx(id, { x, y, seed: fxRand.int(1, 99) }, { speed: kind === "coin" ? 1.4 : 1 });
    this.fx.top = false;
  }
  update(w: World, dt: number) {
    this.age += dt;
    this.vz -= 300 * dt;
    this.z = Math.max(0, this.z + this.vz * dt);
    if (this.z === 0) {
      if (this.vz < -40) this.vz = -this.vz * 0.4;
      else this.vz = 0;
      this.vx *= Math.exp(-6 * dt);
      this.vy *= Math.exp(-6 * dt);
    }
    const p = w.player;
    const d = Math.hypot(p.x - this.x, p.y - this.y);
    const magnet = this.kind === "heart" ? 26 : 70 * (p.stats.magnet ?? 1);
    if (this.age > 0.5 && d < magnet && !(this.kind === "heart" && p.hp >= p.maxHp)) {
      const k = (1 - d / magnet) * 900 + 120;
      this.vx += ((p.x - this.x) / d) * k * dt;
      this.vy += ((p.y - this.y) / d) * k * dt;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (this.fx) {
      this.fx.o.x = this.x;
      this.fx.o.y = this.y - this.z;
    }
    if (this.age > 0.4 && d < 10 && !(this.kind === "heart" && p.hp >= p.maxHp)) this.collect(w);
  }
  collect(w: World) {
    this.dead = true;
    this.fx?.stop();
    if (this.fx) this.fx.dead = true;
    const p = w.player;
    if (this.kind === "coin") {
      w.run.gold += this.value;
      audio.play("coin", { pitch: 1 + fxRand.range(0, 0.25) });
      w.spawnFx("pickups/collect-burst", { x: this.x, y: this.y - 4, seed: fxRand.int(1, 50), palette: ["#3a2408", "#86520c", "#f0b424", "#ffe066", "#fff6c4"] }, { speed: 2 });
    } else if (this.kind === "heart") {
      w.heal(p, this.value);
    } else {
      w.run.shards += this.value;
      audio.play("heal", { pitch: 1.5 });
      w.spawnFx("pickups/collect-burst", { x: this.x, y: this.y - 4, seed: fxRand.int(1, 50), palette: ["#140a26", "#481c88", "#9a48ec", "#ecc8ff", "#ffffff"] }, { speed: 2 });
    }
  }
}

/** Cheap particles: sparks, embers, dust; light only or a single pixel. */
export interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  g: number;
  life: number;
  age: number;
  c: number;
  c2: number;
  glow: number;
  drag: number;
  size: number;
}

export function spawnParticles(w: World, n: number, x: number, y: number, o: { z?: number; speed?: [number, number]; up?: [number, number]; g?: number; life?: [number, number]; color: string; color2?: string; glow?: number; drag?: number; angle?: number; spread?: number; size?: number }) {
  for (let i = 0; i < n; i++) {
    const a = o.angle !== undefined ? o.angle + fxRand.range(-(o.spread ?? 0.5), o.spread ?? 0.5) : fxRand.range(0, Math.PI * 2);
    const sp = fxRand.range(...(o.speed ?? [20, 80]));
    w.particles.push({
      x,
      y,
      z: o.z ?? 0,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.7,
      vz: fxRand.range(...(o.up ?? [20, 80])),
      g: o.g ?? 220,
      life: fxRand.range(...(o.life ?? [0.3, 0.7])),
      age: 0,
      c: hexc(o.color),
      c2: hexc(o.color2 ?? o.color),
      glow: o.glow ?? 0,
      drag: o.drag ?? 2,
      size: o.size ?? 1,
    });
  }
}

export function updateParticles(w: World, dt: number) {
  const ps = w.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.age += dt;
    if (p.age >= p.life) {
      ps[i] = ps[ps.length - 1];
      ps.pop();
      continue;
    }
    const f = Math.exp(-p.drag * dt);
    p.vx *= f;
    p.vy *= f;
    p.vz -= p.g * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.z < 0) {
      p.z = 0;
      p.vz *= -0.3;
      p.vx *= 0.6;
      p.vy *= 0.6;
    }
  }
}

export function drawParticles(w: World, frame: any) {
  const C = frame.color, L = frame.light, FW = frame.w, FH = frame.h;
  for (const p of w.particles) {
    const u = p.age / p.life;
    const c = mixc(p.c, p.c2, u);
    const px = Math.round(p.x - frame.ox), py = Math.round(p.y - p.z - frame.oy);
    for (let s = 0; s < p.size; s++) {
      const x = px + (s & 1), y = py + (s >> 1);
      if (x < 0 || y < 0 || x >= FW || y >= FH) continue;
      const i = y * FW + x;
      C[i] = c;
      if (p.glow > 0) {
        const k = p.glow * (1 - u);
        const d = L[i];
        const r = Math.min(255, (d & 255) + (c & 255) * k) | 0, g = Math.min(255, ((d >>> 8) & 255) + ((c >>> 8) & 255) * k) | 0, b = Math.min(255, ((d >>> 16) & 255) + ((c >>> 16) & 255) * k) | 0;
        L[i] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
      }
    }
  }
}
