// One room being played: its actors, effects, projectiles, pickups and particles, the combat rules (damage,
// statuses, elemental reactions, hit-stop, shake), the camera, and the draw order that makes pixelfx effects sit
// behind or in front of the characters.

import { painterFor } from "pixelfx";
import { FxInst, type FxOpts } from "../engine/fxlib";
import type { Renderer } from "../engine/renderer";
import { W, H, clamp, fxRand, hexc, lerp, Rand } from "../engine/util";
import { audio } from "../engine/audio";
import { Room, WALL_FACE, type Door } from "./room";
import type { Actor } from "./actor";
import type { Hit, StatusKind } from "./types";
import { ELEMENT_COLOR, ELEMENT_LIGHT } from "./types";
import { Projectile, Pickup, type ProjSpec, type Particle, spawnParticles, updateParticles, drawParticles, type PickupKind } from "./things";
import type { Player } from "./player";
import { Enemy, spawnEnemy } from "./enemies";
import type { Run } from "./run";
import { drawText } from "../engine/text";
import type { Prop } from "./props";

export interface NumberPop {
  x: number;
  y: number;
  text: string;
  c: number;
  age: number;
  life: number;
  big: boolean;
  vx: number;
}

export class World {
  r: Renderer;
  run: Run;
  room: Room;
  player: Player;
  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  pickups: Pickup[] = [];
  props: Prop[] = [];
  fx: FxInst[] = [];
  ufx: FxInst[] = [];
  particles: Particle[] = [];
  numbers: NumberPop[] = [];
  timers: { t: number; fn: () => void }[] = [];
  time = 0;
  stop = 0;
  slowT = 0;
  slowK = 1;
  camX = 0;
  camY = 0;
  trauma = 0;
  shakeX = 0;
  shakeY = 0;
  /** Room flow: fighting, cleared (reward out), open (doors usable), leaving. */
  phase: "intro" | "fight" | "cleared" | "open" | "leaving" = "intro";
  waves: (() => void)[] = [];
  waveIdx = 0;
  waveDelay = 0;
  combo = 0;
  comboT = 0;
  kills = 0;
  ambientFx: FxInst[] = [];
  rng: Rand;
  onLeave: ((d: Door) => void) | null = null;
  onCards: ((kind: "skill" | "power" | "rare") => void) | null = null;
  bossBar: { name: string; a: Actor } | null = null;
  banner: { title: string; sub: string; t: number } | null = null;
  debug = false;
  /** The title screen's backdrop: nobody moves, nothing ends. */
  demo = false;
  music: ((name: string) => void) | null = null;
  settings: { shake: number; flashes: boolean; damageNumbers: boolean };

  constructor(r: Renderer, run: Run, room: Room, settings: World["settings"]) {
    this.r = r;
    this.run = run;
    this.room = room;
    this.player = run.player;
    this.rng = new Rand(room.rng.s ^ 0x5bd1);
    this.settings = settings;
    r.ambient = room.theme.ambient;
    this.setupAmbience();
  }

  // ---- effects and timers

  spawnFx(id: string | any, o: FxOpts, opt: { speed?: number; ui?: boolean; glow?: { c: [number, number, number]; r: number; k: number } } = {}) {
    const f = new FxInst(id, { seed: fxRand.int(1, 999), ...o }, opt.speed ?? 1, opt.ui ? "ui" : "world");
    if (opt.glow) f.glow = opt.glow;
    (opt.ui ? this.ufx : this.fx).push(f);
    return f;
  }
  after(t: number, fn: () => void) {
    this.timers.push({ t: this.time + t, fn });
  }
  painter(frame: any) {
    return painterFor(frame);
  }

  // ---- feel

  hitstop(t: number) {
    this.stop = Math.max(this.stop, t);
  }
  shake(px: number) {
    this.trauma = Math.min(14, Math.max(this.trauma, px * this.settings.shake));
  }
  slowmo(k: number, t: number) {
    this.slowK = k;
    this.slowT = t;
  }
  flashScreen(k: number, c: [number, number, number] = [255, 255, 255]) {
    if (!this.settings.flashes) k *= 0.25;
    this.r.flash = Math.max(this.r.flash, k);
    this.r.flashColor = c;
  }

  // ---- queries

  nearestFoe(x: number, y: number, team: 0 | 1, maxD = 1e9): Actor | null {
    if (team === 1) return this.player.dead ? null : this.player;
    let best: Actor | null = null, bd = maxD;
    for (const e of this.enemies) {
      if (e.dead || e.spawning > 0) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < bd) (bd = d), (best = e);
    }
    return best;
  }
  enemiesIn(x: number, y: number, r: number, ry = 0.75): Enemy[] {
    return this.enemies.filter((e) => !e.dead && e.spawning <= 0 && Math.hypot(e.x - x, (e.y - y) / ry) < r + e.r);
  }
  get aliveEnemies() {
    return this.enemies.filter((e) => !e.dead).length;
  }

  // ---- combat

  damage(t: Actor, h: Hit): number {
    if (t.dead) return 0;
    if ((t as any).spawning > 0) return 0;
    if (t.invuln > 0 && !h.pierceInvuln) return 0;
    let dmg = h.dmg;
    const p = this.player;
    let crit = false;
    if (t.team === 1) {
      dmg *= p.damageMul(h);
      if (!h.dot && (h.crit || fxRand.next() < p.stats.crit)) {
        crit = true;
        dmg *= p.stats.critMul;
      }
      // reactions
      if (!h.dot && t.status.frozen > 0 && (h.el === "phys" || h.el === "earth" || h.el === "bolt")) {
        dmg *= 1.6;
        t.status.frozen = 0;
        this.shatter(t);
      }
      if (!h.dot && ((h.el === "fire" && t.status.poison >= 3) || (h.el === "poison" && t.status.burn > 0))) {
        this.combust(t);
      }
      if (!h.dot && h.el === "bolt" && t.status.chill > 0) dmg *= 1.25;
      if (!h.dot && t.status.shock > 0 && h.el !== "bolt") this.arc(t, dmg * 0.35);
    } else {
      dmg *= p.stats.armor;
    }
    dmg *= t.status.takenMul;
    if ((t as any).takenMulBoss !== undefined) dmg *= (t as any).takenMulBoss;
    dmg = Math.max(1, Math.round(dmg));
    t.hp -= dmg;
    if (!h.dot) t.flash = 0.11;
    if (h.kb && !h.dot) {
      const k = h.kb * (1 - t.heavy);
      t.kx += (h.kx ?? 0) * k;
      t.ky += (h.ky ?? 0) * k;
    }
    if (h.status) t.status.apply(this, h.status.kind, h.status.power, h.status.dur);
    if (h.stop && !h.dot) this.hitstop(h.stop * (crit ? 1.4 : 1));
    if (h.shake) this.shake(h.shake * (crit ? 1.3 : 1));
    this.number(t, dmg, h, crit);
    t.onHurt(this, h, dmg);
    if (t.team === 1 && !h.dot) p.onDealt(this, t, h, dmg, crit);
    if (t.hp <= 0) this.kill(t, h);
    return dmg;
  }

  heal(a: Actor, n: number) {
    if (a.dead) return;
    const before = a.hp;
    a.hp = Math.min(a.maxHp, a.hp + n);
    const got = Math.round(a.hp - before);
    if (got > 0) {
      this.numbers.push({ x: a.x, y: a.y - a.height - 4, text: "+" + got, c: hexc("#7ee88a"), age: 0, life: 0.9, big: false, vx: 0 });
      this.spawnFx("holy/heal", { x: a.x, y: a.y, palette: ["#08201a", "#0f3f2c", "#17663e", "#24924e", "#3ec466", "#7ee88a", "#c8ffc4", "#ffffff"] }, { speed: 1.6 }).follow = a;
      audio.play("heal");
    }
  }

  kill(t: Actor, h: Hit) {
    if (t.dead) return;
    t.dead = true;
    t.hp = 0;
    t.status.end();
    t.onDeath(this, h);
    if (t.team === 1) {
      this.kills++;
      this.run.kills++;
      this.combo++;
      this.comboT = 2.4;
      this.player.onKill(this, t as Enemy, h);
    }
  }

  private number(t: Actor, dmg: number, h: Hit, crit: boolean) {
    if (!this.settings.damageNumbers) return;
    const y = t.y - t.lift - t.height - 2;
    if (crit && t.team === 1) {
      this.spawnFx("ui/crit-number", { x: t.x, y: y - 6, text: String(dmg) + "!", label: "CRIT" }, { ui: true, speed: 1.5 });
      return;
    }
    const c = t.team === 0 ? hexc("#ff5a50") : h.dot ? (h.el === "fire" ? hexc("#e0561e") : hexc("#6cb82a")) : ELEMENT_COLOR[h.el];
    this.numbers.push({ x: t.x + fxRand.range(-4, 4), y, text: String(dmg), c, age: 0, life: h.dot ? 0.6 : 0.8, big: !h.dot && dmg >= 40, vx: fxRand.range(-14, 14) });
  }

  /** Frozen solid and hit hard: the ice breaks for extra damage. */
  shatter(t: Actor) {
    this.spawnFx("ice/ice-shatter", { x: t.x - 20, y: t.y - t.lift }, { speed: 1.6 });
    audio.play("shatter");
    spawnParticles(this, 14, t.x, t.y, { z: 14, color: "#d8f4ff", color2: "#2f7fcc", speed: [40, 140], up: [40, 120], glow: 0.8 });
    this.shake(4);
    this.reactionText(t, "파쇄!", "#9bdcff");
  }
  private combustAt = new Map<number, number>();
  /** Burning and poisoned: the poison goes up in a toxic blast that hurts everything near. */
  combust(t: Actor) {
    const last = this.combustAt.get(t.id) ?? -9;
    if (this.time - last < 1.2) return;
    this.combustAt.set(t.id, this.time);
    this.spawnFx("explosions/plasma-explosion", { x: t.x, y: t.y - 10, palette: ["#0d1a0c", "#265e18", "#6cb82a", "#ffae35", "#ffe27a", "#fff8d6"] }, { speed: 1.4 });
    audio.play("boom", { pitch: 1.3 });
    this.shake(6);
    this.hitstop(0.05);
    this.reactionText(t, "연소 폭발!", "#a8e04a");
    const stacks = t.status.poison;
    t.status.poison = 0;
    for (const e of this.enemiesIn(t.x, t.y, 52)) {
      this.damage(e, { dmg: 14 + stacks * 6, el: "fire", kx: Math.sign(e.x - t.x) || 1, ky: 0, kb: 120, dot: false, tag: "reaction", status: { kind: "burn", power: 6, dur: 3 } });
    }
  }
  /** Shocked: part of any hit jumps to a neighbour as a spark. */
  arc(t: Actor, dmg: number) {
    const near = this.enemies.filter((e) => e !== t && !e.dead && Math.hypot(e.x - t.x, e.y - t.y) < 70);
    const n = near[0];
    if (!n) return;
    this.boltLine(t.x, t.y - t.height * 0.5, n.x, n.y - n.height * 0.5, 0.18);
    this.after(0.05, () => this.damage(n, { dmg: Math.max(2, dmg), el: "bolt", dot: true, pierceInvuln: true }));
  }
  reactionText(t: Actor, s: string, c: string) {
    this.numbers.push({ x: t.x, y: t.y - t.lift - t.height - 14, text: s, c: hexc(c), age: 0, life: 1.0, big: true, vx: 0 });
  }

  onFrozen(a: Actor) {
    this.spawnFx("ice/freeze", { x: a.x, y: a.y - a.lift, ...(a.sil ? { actor: a.sil } : {}) }, { speed: 3 }).stopIn(0.6);
    audio.play("ice", { pitch: 0.8 });
  }
  onStatus(_a: Actor, _k: StatusKind) {}

  /** A jagged bolt drawn for a moment (chain lightning, arcs, the eyeball's beam). */
  bolts: { x0: number; y0: number; x1: number; y1: number; t: number; life: number; c: number; w: number; seed: number }[] = [];
  boltLine(x0: number, y0: number, x1: number, y1: number, life = 0.2, c = "#c8f0ff", w = 1) {
    this.bolts.push({ x0, y0, x1, y1, t: 0, life, c: hexc(c), w, seed: fxRand.int(1, 9999) });
  }

  spawnProjectile(x: number, y: number, angle: number, team: 0 | 1, spec: ProjSpec) {
    const p = new Projectile(this, x, y, angle, team, spec);
    this.projectiles.push(p);
    return p;
  }
  drop(x: number, y: number, kind: PickupKind, value: number) {
    this.pickups.push(new Pickup(this, x, y, kind, value));
  }
  dropGold(x: number, y: number, total: number) {
    let left = Math.round(total * this.player.stats.goldMul);
    while (left > 0) {
      const v = left >= 10 ? 5 : left >= 3 ? 2 : 1;
      this.drop(x, y, "coin", Math.min(v, left));
      left -= v;
    }
  }

  addEnemy(kind: string, x: number, y: number, elite = false) {
    const e = spawnEnemy(this, kind, x, y, elite);
    this.enemies.push(e);
    return e;
  }

  // ---- ambience

  private setupAmbience() {
    const th = this.room.theme;
    for (const t of this.room.torches) {
      const f = this.spawnFx("fire/torch", { x: t.x, y: t.y + 2, seed: fxRand.int(1, 99), ...(th.torch ? { palette: th.torch } : {}) });
      this.ambientFx.push(f);
    }
    for (const o of this.room.obstacles)
      if (o.type === "brazier") {
        const f = this.spawnFx("fire/brazier", { x: o.x, y: o.y + 4, seed: fxRand.int(1, 99), ...(th.torch ? { palette: th.torch } : {}) });
        this.ambientFx.push(f);
      }
  }

  // ---- the frame

  update(dt: number) {
    if (this.r.flash > 0) this.r.flash = Math.max(0, this.r.flash - dt * 4);
    this.r.hurt = Math.max(0, this.r.hurt - dt * 1.6);
    // shake keeps going through hit-stop: that's what sells it
    this.trauma = Math.max(0, this.trauma - dt * 30);
    const tr = this.trauma;
    this.shakeX = tr > 0.2 ? Math.round(fxRand.range(-1, 1) * tr) : 0;
    this.shakeY = tr > 0.2 ? Math.round(fxRand.range(-1, 1) * tr * 0.7) : 0;
    // numbers float even in hit-stop
    for (const n of this.numbers) {
      n.age += dt;
      n.x += n.vx * dt;
    }
    this.numbers = this.numbers.filter((n) => n.age < n.life);
    for (const f of this.ufx) f.update(dt);
    this.ufx = this.ufx.filter((f) => !f.dead);
    if (this.banner) {
      this.banner.t += dt;
      if (this.banner.t > 3.2) this.banner = null;
    }
    if (this.stop > 0) {
      this.stop -= dt;
      return;
    }
    if (this.slowT > 0) {
      this.slowT -= dt;
      dt *= this.slowK;
    }
    this.time += dt;
    // timers
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.timers[i].t <= this.time) {
        const t = this.timers[i];
        this.timers.splice(i, 1);
        t.fn();
      }
    }
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) this.combo = 0;

    const p = this.player;
    if (!this.demo) {
      p.update(this, dt);
      p.status.update(this, dt);
    }
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.update(this, dt);
      e.status.update(this, dt);
    }
    this.separate();
    this.enemies = this.enemies.filter((e) => !e.removed);
    for (const pr of this.projectiles) pr.update(this, dt);
    this.projectiles = this.projectiles.filter((pr) => !pr.dead);
    for (const pk of this.pickups) pk.update(this, dt);
    this.pickups = this.pickups.filter((pk) => !pk.dead);
    for (const pr of this.props) pr.update(this, dt);
    this.props = this.props.filter((pr) => !pr.removed);
    for (const f of this.fx) f.update(dt);
    this.fx = this.fx.filter((f) => !f.dead);
    for (const b of this.bolts) b.t += dt;
    this.bolts = this.bolts.filter((b) => b.t < b.life);
    updateParticles(this, dt);
    this.ambientParticles(dt);
    if (this.demo) return;
    this.flow(dt);
    this.updateCamera(dt);
  }

  /** Keep actors from standing inside each other. */
  private separate() {
    const all: Actor[] = [this.player, ...this.enemies];
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a.dead || a.ghost) continue;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        if (b.dead || b.ghost || a.flying !== b.flying) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), m = (a.r + b.r) * 0.85;
        if (d < m && d > 0.01) {
          const push = (m - d) / d / 2;
          const wa = a.team === 0 ? 0.25 : 0.5 + a.heavy * 0.4, wb = b.team === 0 ? 0.25 : 0.5 + b.heavy * 0.4;
          const ka = wb / (wa + wb), kb = wa / (wa + wb);
          a.x -= dx * push * ka * 2;
          a.y -= dy * push * ka * 2;
          b.x += dx * push * kb * 2;
          b.y += dy * push * kb * 2;
        }
      }
    }
  }

  private emberAcc = 0;
  private ambientParticles(dt: number) {
    this.emberAcc += dt;
    const [r, g, b] = this.room.theme.ember;
    while (this.emberAcc > 0.12) {
      this.emberAcc -= 0.12;
      const x = this.camX + fxRand.range(0, W), y = this.camY + fxRand.range(H * 0.3, H + 20);
      const hex = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
      spawnParticles(this, 1, x, y, { z: fxRand.range(0, 30), speed: [2, 10], up: [8, 22], g: -6, life: [2.5, 4.5], color: hex, color2: "#2a1a24", glow: 0.7, drag: 0.4 });
    }
  }

  /** Waves, the clear, the reward and the doors. */
  private flow(dt: number) {
    if (this.phase === "fight") {
      if (this.aliveEnemies === 0 && this.enemies.every((e) => e.removed || e.dead)) {
        if (this.waveIdx < this.waves.length) {
          this.waveDelay -= dt;
          if (this.waveDelay <= 0) {
            this.waves[this.waveIdx++]();
            this.waveDelay = 0.9;
          }
        } else {
          this.roomCleared();
        }
      }
    }
    if (this.phase === "open" && !this.player.dead) {
      for (const d of this.room.doors) {
        d.glow = Math.min(1, d.glow + dt * 2);
        if (Math.abs(this.player.x - d.x) < 12 && this.player.y < this.room.y0 - 4) {
          this.phase = "leaving";
          audio.play("door");
          this.onLeave?.(d);
        }
      }
    }
  }

  roomCleared() {
    this.phase = "cleared";
    this.run.roomsCleared++;
    if (this.room.kind === "combat" || this.room.kind === "elite") {
      audio.play("levelup");
      this.slowmo(0.35, 0.5);
      this.banner = { title: "정화 완료", sub: "", t: 0 };
    }
    this.onCleared?.();
  }
  onCleared: (() => void) | null = null;

  openDoors() {
    this.phase = "open";
    for (const d of this.room.doors) d.open = true;
    audio.play("door", { pitch: 1.4 });
  }

  updateCamera(dt: number) {
    const p = this.player;
    const aimX = p.aimX - p.x, aimY = p.aimY - p.y;
    const tx = p.x + clamp(aimX * 0.18, -40, 40) - W / 2, ty = p.y - 16 + clamp(aimY * 0.18, -30, 30) - H / 2;
    const k = 1 - Math.exp(-7 * dt);
    this.camX = lerp(this.camX, tx, k);
    this.camY = lerp(this.camY, ty, k);
    this.clampCam();
  }
  clampCam() {
    const rw = this.room.w, rh = this.room.h;
    this.camX = rw <= W ? (rw - W) / 2 : clamp(this.camX, 0, rw - W);
    this.camY = rh <= H ? (rh - H) / 2 : clamp(this.camY, -8, rh - H);
  }
  snapCamera() {
    const p = this.player;
    this.camX = p.x - W / 2;
    this.camY = p.y - 16 - H / 2;
    this.clampCam();
  }

  draw() {
    const r = this.r;
    r.begin(this.camX + this.shakeX, this.camY + this.shakeY);
    const f = r.frame;
    this.drawRoom(f);
    // lights: the hero carries a warm one, torches and braziers flicker
    const p = this.player;
    r.light(p.x, p.y - 14, 120, [255, 214, 170], 0.55);
    for (const t of this.room.torches) r.light(t.x, t.y + 14, 90, this.room.theme.ember, 0.55 + 0.08 * Math.sin(this.time * 9 + t.x));
    for (const o of this.room.obstacles) if (o.type === "brazier") r.light(o.x, o.y, 100, this.room.theme.ember, 0.6 + 0.08 * Math.sin(this.time * 7 + o.x));
    for (const fx of this.fx) if (fx.glow) r.light(fx.o.x, fx.o.y, fx.glow.r, fx.glow.c, fx.glow.k * (1 - fx.u * 0.7));
    // effects well outside the view are skipped
    const vx0 = f.ox - 90, vx1 = f.ox + W + 90, vy0 = f.oy - 90, vy1 = f.oy + H + 120;
    const vis = this.fx.filter((fx) => fx.o.x > vx0 && fx.o.x < vx1 && fx.o.y > vy0 && fx.o.y < vy1);
    for (const fx of vis) fx.fx.draw(f, "back");
    // shadows under everyone
    const P = painterFor(f);
    for (const a of [p, ...this.enemies]) {
      if (a.removed || (a.dead && !(a as any).corpse)) continue;
      const k = a.flying ? 0.35 : 0.55;
      const rx = a.r + 2 - Math.min(4, a.lift / 10);
      P.ellipse(a.x, a.y, rx, rx * 0.42, hexc("#000000"), k);
    }
    // the depth-sorted middle: actors, pillars, props, projectiles
    const items: { y: number; d: () => void }[] = [];
    if (!p.removed) items.push({ y: p.sortY, d: () => p.draw(this, f) });
    for (const e of this.enemies) if (!e.removed) items.push({ y: e.sortY, d: () => e.draw(this, f) });
    for (const o of this.room.obstacles) if (o.sprite) items.push({ y: o.y, d: () => this.drawSprite(f, o.sprite!, o.x, o.y) });
    for (const pr of this.props) items.push({ y: pr.sortY, d: () => pr.draw(this, f) });
    for (const pr of this.projectiles) items.push({ y: pr.y, d: () => pr.draw(this, f) });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.d();
    for (const fx of vis) fx.fx.draw(f, "front");
    this.drawBolts(f);
    drawParticles(this, f);
    // world overlays (unlit): numbers, telegraphs above everything
    for (const fx of this.ufx) fx.fx.draw(r.ui, undefined);
    this.drawNumbers(r.ui);
    for (const e of this.enemies) e.drawOverlay?.(this, r.ui);
    if (this.debug) this.drawDebug(r.ui);
  }

  private drawRoom(f: any) {
    const room = this.room, bg = room.bg, RW = room.w;
    const C = f.color, ox = f.ox, oy = f.oy;
    const voidC = hexc("#050408");
    for (let y = 0; y < H; y++) {
      const sy = y + oy;
      const row = y * W;
      if (sy < 0 || sy >= room.h) {
        C.fill(voidC, row, row + W);
        continue;
      }
      const x0 = Math.max(0, -ox), x1 = Math.min(W, RW - ox);
      if (x0 > 0) C.fill(voidC, row, row + x0);
      if (x1 < W) C.fill(voidC, row + Math.max(0, x1), row + W);
      if (x1 > x0) C.set(bg.subarray(sy * RW + ox + x0, sy * RW + ox + x1), row + x0);
    }
    // doors: sealed by a ward while monsters live, open with the next room's reward shown above
    const P = painterFor(f);
    for (const d of room.doors) {
      const top = 8, hw = 13;
      if (!d.open) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 4 + d.x);
        for (let y = top; y < WALL_FACE; y++)
          for (let x = -hw; x <= hw; x++) {
            const ry = y - (top + hw);
            if (!(ry >= 0 ? true : x * x + ry * ry <= hw * hw)) continue;
            const ward = ((x + y + Math.floor(this.time * 10)) & 7) === 0 || ((x - y) & 7) === 0;
            if (ward) P.dot(d.x + x, y, hexc("#ff3a4a"), 0.85);
          }
        P.glow(d.x, (top + WALL_FACE) / 2, 22, hexc("#ff2030"), 0.25 + pulse * 0.15);
      } else {
        const icon = REWARD_COLOR[d.reward] ?? "#ffffff";
        const g = d.glow;
        P.glow(d.x, WALL_FACE - 14, 26, hexc(icon), 0.35 * g);
        for (let y = top + 6; y < WALL_FACE; y++) for (let x = -hw + 2; x <= hw - 2; x++) if (((x * 3 + y * 5) & 15) === 0) P.dot(d.x + x, y, hexc(icon), 0.3 * g);
        this.r.light(d.x, WALL_FACE + 6, 60, hexRgb(icon), 0.5 * g);
      }
    }
  }

  drawSprite(f: any, s: { w: number; h: number; px: Uint32Array; ox: number; oy: number }, x: number, y: number) {
    const C = f.color, X = Math.round(x) - s.ox - f.ox, Y = Math.round(y) - s.oy - f.oy;
    for (let j = 0; j < s.h; j++) {
      const py = Y + j;
      if (py < 0 || py >= H) continue;
      for (let i = 0; i < s.w; i++) {
        const c = s.px[j * s.w + i];
        if (!c) continue;
        const px = X + i;
        if (px < 0 || px >= W) continue;
        C[py * W + px] = c;
      }
    }
  }

  private drawBolts(f: any) {
    if (!this.bolts.length) return;
    const P = painterFor(f);
    for (const b of this.bolts) {
      const R = new Rand(b.seed + Math.floor(b.t * 30));
      const n = Math.max(3, Math.floor(Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 7));
      const pts: [number, number][] = [];
      const nx = -(b.y1 - b.y0), ny = b.x1 - b.x0, nl = Math.hypot(nx, ny) || 1;
      for (let i = 0; i <= n; i++) {
        const u = i / n, j = i === 0 || i === n ? 0 : R.range(-6, 6);
        pts.push([lerp(b.x0, b.x1, u) + (nx / nl) * j, lerp(b.y0, b.y1, u) + (ny / nl) * j]);
      }
      const fade = 1 - b.t / b.life;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
        if (b.w > 1) P.beam(x0, y0, x1, y1, b.w, b.c, fade);
        P.line(x0, y0, x1, y1, hexc("#ffffff"), fade);
        P.glowLine(x0, y0, x1, y1, 7 + b.w * 2, b.c, 0.5 * fade);
      }
    }
  }

  private drawNumbers(ui: any) {
    const P = painterFor(ui);
    for (const n of this.numbers) {
      const u = n.age / n.life;
      const rise = n.big ? 14 : 10;
      const y = n.y - rise * (1 - Math.pow(1 - Math.min(1, u * 2.2), 3)) - Math.max(0, u - 0.6) * 10;
      const pop = u < 0.12 ? 1 : 0;
      const a = u > 0.75 ? 1 - (u - 0.75) / 0.25 : 1;
      if (/^[0-9+\-!]+$/.test(n.text)) {
        P.text(n.text, n.x, y - pop, pop ? hexc("#ffffff") : n.c, { font: n.big ? "big" : "mini", align: "center", outline: hexc("#120a12"), a });
      } else {
        drawText(ui, n.text, n.x - ui.ox, y - ui.oy - 4, n.c, { font: "b", align: "center", outline: hexc("#120a12"), alpha: a });
      }
    }
  }

  private drawDebug(ui: any) {
    const P = painterFor(ui);
    for (const a of [this.player, ...this.enemies]) {
      if (a.dead) continue;
      P.ring(a.x, a.y, a.r, 1, hexc("#00ff88"), 0.8);
    }
    for (const o of this.room.obstacles) P.ring(o.x, o.y, o.r, 1, hexc("#ffff00"), 0.6);
  }
}

export const REWARD_COLOR: Record<string, string> = {
  skill: "#c684ff",
  power: "#ffb347",
  gold: "#ffe066",
  heal: "#ff6a7a",
  none: "#9aa6ba",
};
export const hexRgb = (s: string): [number, number, number] => {
  const c = hexc(s);
  return [c & 255, (c >>> 8) & 255, (c >>> 16) & 255];
};

export { spawnParticles, ELEMENT_LIGHT };
