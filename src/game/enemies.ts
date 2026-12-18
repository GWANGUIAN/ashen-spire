// The monsters. Most are pixelfx critters (slime, bat, ghost, flying skull, eyeball, wisp, snake) played as live loops
// and drawn through a scratch frame so they can flash, freeze and wear an elite's rim; the armed ones are the rig,
// recolored, swinging the same melee effects as the hero.

import { posed } from "pixelfx";
import { Actor, silhouetteFrom, silhouetteFromPose } from "./actor";
import type { World } from "./world";
import type { Hit, Element } from "./types";
import { FxInst, blitFx, fxMod, timingOf } from "../engine/fxlib";
import { approach, clamp, fxRand, hexc, wrapAngle } from "../engine/util";
import { audio } from "../engine/audio";
import { drawPose, runPose, idlePose, actPose, hurtPose, SKINS, type Pose, type Skin } from "./rig";
import { spawnParticles } from "./things";
import { createFrame, clearFrame, painterFor } from "pixelfx";

export interface EnemyDef {
  key: string;
  name: string;
  hp: number;
  r: number;
  speed: number;
  contact: number;
  height: number;
  lift?: number;
  flying?: boolean;
  heavy?: number;
  gold: number;
  cost: number;
  minDepth: number;
  fx?: { id: string; opts?: any; speed?: number; dy?: number };
  rig?: { skin: Skin; weapon: string };
  ai: (e: Enemy, w: World, dt: number) => void;
}

const dirTo = (e: Enemy, w: World) => {
  const dx = w.player.x - e.x, dy = w.player.y - e.y, d = Math.hypot(dx, dy) || 1;
  return { dx: dx / d, dy: dy / d, d };
};
/** Walk toward (or away from) the hero at speed, steering. */
function seek(e: Enemy, w: World, dt: number, speed: number, keep = 0, acc = 600) {
  const { dx, dy, d } = dirTo(e, w);
  let sx = dx, sy = dy;
  if (keep > 0) {
    // hold a ring around the hero and drift sideways along it
    const k = clamp((d - keep) / 40, -1, 1);
    sx = dx * k + -dy * e.strafe * 0.7;
    sy = dy * k + dx * e.strafe * 0.7;
  }
  const sp = speed * e.speedMul * e.speedK;
  e.vx = approach(e.vx, sx * sp, acc * dt);
  e.vy = approach(e.vy, sy * sp * 0.85, acc * dt);
  if (Math.abs(e.vx) > 4) e.facing = e.vx < 0 ? -1 : 1;
}
function stopMove(e: Enemy, dt: number, k = 8) {
  const f = Math.exp(-k * dt);
  e.vx *= f;
  e.vy *= f;
}

// ---- the roster

export const ENEMIES: Record<string, EnemyDef> = {
  slime: {
    key: "slime",
    name: "잿물 슬라임",
    hp: 34,
    r: 9,
    speed: 72,
    contact: 10,
    height: 22,
    gold: 3,
    cost: 1,
    minDepth: 1,
    fx: { id: "critters/slime", opts: { hop: 20 } },
    ai: (e, w, dt) => {
      // move only while the slime is in the air: its loop is the gait
      const ph = e.fx!.t % 1.8;
      const air = ph > 0.9 && ph < 1.44;
      if (air) {
        if (!e.hopDir) {
          const { dx, dy } = dirTo(e, w);
          e.hopDir = [dx, dy];
        }
        e.vx = e.hopDir[0] * e.def.speed * e.speedMul * e.speedK;
        e.vy = e.hopDir[1] * e.def.speed * 0.85 * e.speedMul * e.speedK;
        if (Math.abs(e.vx) > 2) e.facing = e.vx < 0 ? -1 : 1;
      } else {
        if (e.hopDir) {
          e.hopDir = null;
          spawnParticles(w, 5, e.x, e.y, { speed: [20, 50], up: [10, 30], color: e.elite ? "#c684ff" : "#47c752", color2: "#0b2f2b" });
        }
        stopMove(e, dt, 14);
      }
    },
  },
  bat: {
    key: "bat",
    name: "재날개 박쥐",
    hp: 16,
    r: 7,
    speed: 82,
    contact: 8,
    height: 16,
    lift: 22,
    flying: true,
    gold: 2,
    cost: 1,
    minDepth: 1,
    fx: { id: "critters/bat", speed: 1.4 },
    ai: (e, w, dt) => {
      e.cool -= dt;
      if (e.mode === "swoop") {
        e.modeT -= dt;
        if (e.modeT <= 0) (e.mode = "idle"), (e.cool = fxRand.range(1.8, 3));
        return;
      }
      if (e.mode === "tell") {
        stopMove(e, dt, 10);
        e.modeT -= dt;
        if (e.modeT <= 0) {
          const { dx, dy } = dirTo(e, w);
          e.vx = dx * 230;
          e.vy = dy * 230 * 0.85;
          e.mode = "swoop";
          e.modeT = 0.38;
          audio.play("dash", { pitch: 1.8, vol: 0.4 });
        }
        return;
      }
      seek(e, w, dt, e.def.speed, 60);
      // a wobble
      e.vy += Math.sin(w.time * 6 + e.id) * 30 * dt * 10;
      if (e.cool <= 0 && dirTo(e, w).d < 120) (e.mode = "tell"), (e.modeT = 0.35), (e.tellT = 0.35);
    },
  },
  snake: {
    key: "snake",
    name: "독니 뱀",
    hp: 34,
    r: 8,
    speed: 46,
    contact: 0,
    height: 12,
    gold: 3,
    cost: 2,
    minDepth: 2,
    fx: { id: "critters/snake" },
    ai: (e, w, dt) => {
      e.cool -= dt;
      if (e.mode === "lunge") {
        e.modeT -= dt;
        if (!e.didHit && Math.hypot(w.player.x - e.x, w.player.y - e.y) < e.r + 10) {
          e.didHit = true;
          w.damage(w.player, { dmg: 12 * e.dmgK, el: "poison", kx: Math.sign(e.vx), ky: 0, kb: 140, status: { kind: "poison", power: 2, dur: 4 } });
        }
        if (e.modeT <= 0) (e.mode = "idle"), (e.cool = 1.6);
        return;
      }
      if (e.mode === "tell") {
        stopMove(e, dt, 12);
        if ((e.modeT -= dt) <= 0) {
          const { dx, dy } = dirTo(e, w);
          e.vx = dx * 250;
          e.vy = dy * 250 * 0.85;
          e.facing = dx < 0 ? -1 : 1;
          e.mode = "lunge";
          e.modeT = 0.3;
          e.didHit = false;
          audio.play("shoot", { pitch: 0.7, vol: 0.5 });
        }
        return;
      }
      seek(e, w, dt, e.def.speed);
      if (e.cool <= 0 && dirTo(e, w).d < 90) (e.mode = "tell"), (e.modeT = 0.45), (e.tellT = 0.45);
    },
  },
  thrall: {
    key: "thrall",
    name: "타락한 병사",
    hp: 52,
    r: 7,
    speed: 48,
    contact: 0,
    height: 34,
    gold: 4,
    cost: 2,
    minDepth: 1,
    rig: { skin: SKINS.thrall, weapon: "sword" },
    ai: (e, w, dt) => rigMelee(e, w, dt, { fx: "melee/sword-slash", reach: 42, dmg: 13, start: -0.5, speed: 1.0, cd: 1.6, range: 38 }),
  },
  ghost: {
    key: "ghost",
    name: "떠도는 원혼",
    hp: 38,
    r: 8,
    speed: 40,
    contact: 9,
    height: 28,
    gold: 3,
    cost: 2,
    minDepth: 2,
    fx: { id: "critters/ghost" },
    ai: (e, w, dt) => {
      e.ghost = true;
      e.cool -= dt;
      if (e.mode === "lunge") {
        if ((e.modeT -= dt) <= 0) (e.mode = "idle"), (e.cool = 2.4);
        return;
      }
      if (e.mode === "tell") {
        stopMove(e, dt, 6);
        if ((e.modeT -= dt) <= 0) {
          const { dx, dy } = dirTo(e, w);
          e.vx = dx * 210;
          e.vy = dy * 210 * 0.85;
          e.mode = "lunge";
          e.modeT = 0.45;
          audio.play("shadow", { pitch: 1.8, vol: 0.4 });
        }
        return;
      }
      seek(e, w, dt, e.def.speed, 0, 200);
      if (e.cool <= 0 && dirTo(e, w).d < 110) (e.mode = "tell"), (e.modeT = 0.55), (e.tellT = 0.55);
    },
  },
  skull: {
    key: "skull",
    name: "불타는 해골",
    hp: 40,
    r: 8,
    speed: 50,
    contact: 6,
    height: 20,
    lift: 34,
    flying: true,
    gold: 4,
    cost: 3,
    minDepth: 3,
    fx: { id: "critters/flying-skull", opts: { hover: 30, floor: false } },
    ai: (e, w, dt) => {
      e.cool -= dt;
      if (e.mode === "tell") {
        stopMove(e, dt);
        if ((e.modeT -= dt) <= 0) {
          const { dx, dy } = dirTo(e, w);
          const a = Math.atan2(dy, dx);
          for (const da of e.elite ? [-0.4, -0.2, 0, 0.2, 0.4] : [-0.25, 0, 0.25]) fireOrb(w, e, a + da, 125, "fire");
          audio.play("shoot", { pitch: 0.9 });
          e.mode = "idle";
          e.cool = fxRand.range(2.2, 3);
        }
        return;
      }
      seek(e, w, dt, e.def.speed, 120);
      if (e.cool <= 0 && dirTo(e, w).d < 220) (e.mode = "tell"), (e.modeT = 0.55), (e.tellT = 0.55);
    },
  },
  wisp: {
    key: "wisp",
    name: "폭발 위스프",
    hp: 18,
    r: 7,
    speed: 92,
    contact: 0,
    height: 16,
    lift: 18,
    flying: true,
    gold: 2,
    cost: 2,
    minDepth: 3,
    fx: { id: "critters/wisp", opts: { hover: 14 } },
    ai: (e, w, dt) => {
      if (e.mode === "fuse") {
        stopMove(e, dt, 5);
        e.modeT -= dt;
        e.flash = Math.floor(e.modeT * 12) % 2 ? 0.08 : 0;
        if (e.modeT <= 0) {
          explode(w, e.x, e.y, 42, 18 * e.dmgK, "fire", 1);
          e.hp = 0;
          w.kill(e, { dmg: 0, el: "fire" });
        }
        return;
      }
      seek(e, w, dt, e.def.speed, 0, 300);
      if (dirTo(e, w).d < 34) {
        e.mode = "fuse";
        e.modeT = 0.7;
        audio.play("charge", { pitch: 2.4, vol: 0.6 });
      }
    },
  },
  eye: {
    key: "eye",
    name: "감시자의 눈",
    hp: 56,
    r: 9,
    speed: 36,
    contact: 6,
    height: 22,
    lift: 30,
    flying: true,
    gold: 5,
    cost: 3,
    minDepth: 4,
    fx: { id: "critters/eyeball", opts: { hover: 26 } },
    ai: (e, w, dt) => {
      e.cool -= dt;
      if (e.mode === "aim") {
        stopMove(e, dt);
        e.modeT -= dt;
        // tracks the hero, then locks a moment before firing
        if (e.modeT > 0.3) {
          const { dx, dy } = dirTo(e, w);
          e.beamA = Math.atan2(dy, dx);
        }
        if (e.modeT <= 0) {
          e.mode = "beam";
          e.modeT = 0.35;
          audio.play("zap", { pitch: 0.5 });
          w.shake(3);
        }
        return;
      }
      if (e.mode === "beam") {
        e.modeT -= dt;
        const p = w.player;
        // distance from the hero to the beam's line
        const bx = Math.cos(e.beamA), by = Math.sin(e.beamA);
        const px = p.x - e.x, py = p.y - e.y, along = px * bx + py * by, off = Math.abs(px * by - py * bx);
        if (along > 0 && off < 9) w.damage(p, { dmg: 16 * e.dmgK, el: "arcane", kx: bx, ky: by, kb: 120 });
        if (e.modeT <= 0) (e.mode = "idle"), (e.cool = fxRand.range(2.8, 3.6));
        return;
      }
      seek(e, w, dt, e.def.speed, 130);
      if (e.cool <= 0 && dirTo(e, w).d < 240) (e.mode = "aim"), (e.modeT = 1.0);
    },
  },
  cultist: {
    key: "cultist",
    name: "공허의 사제",
    hp: 48,
    r: 7,
    speed: 40,
    contact: 0,
    height: 34,
    gold: 5,
    cost: 3,
    minDepth: 4,
    rig: { skin: SKINS.cultist, weapon: "none" },
    ai: (e, w, dt) => {
      e.cool -= dt;
      if (e.mode === "cast") {
        stopMove(e, dt);
        if ((e.modeT -= dt) <= 0) e.mode = "idle";
        return;
      }
      seek(e, w, dt, e.def.speed, 120);
      if (e.cool <= 0 && dirTo(e, w).d < 230) {
        e.mode = "cast";
        e.modeT = 0.6;
        e.cool = fxRand.range(3, 4);
        const p = w.player;
        const x = p.x + p.vx * 0.3, y = p.y + p.vy * 0.3;
        telegraph(w, x, y, 32, 0.9, () => {
          w.spawnFx("shadow/grasping-hands", { x, y }, { speed: 1.3, glow: { c: [160, 80, 255], r: 70, k: 0.6 } });
          w.after(0.32 / 1.3, () => {
            audio.play("shadow");
            if (Math.hypot(p.x - x, (p.y - y) / 0.75) < 34) w.damage(p, { dmg: 15 * e.dmgK, el: "shadow", kx: 0, ky: 0, kb: 0, status: { kind: "root", power: 1, dur: 0.6 } });
          });
        });
      }
    },
  },
  brute: {
    key: "brute",
    name: "잿불 거한",
    hp: 170,
    r: 10,
    speed: 34,
    contact: 0,
    height: 38,
    heavy: 0.75,
    gold: 10,
    cost: 5,
    minDepth: 5,
    rig: { skin: SKINS.brute, weapon: "hammer" },
    ai: (e, w, dt) => rigMelee(e, w, dt, { fx: "melee/hammer-smash", reach: 50, dmg: 24, start: -0.72, speed: 0.95, cd: 2.4, range: 46, aoe: true }),
  },
};

interface MeleeSpec {
  fx: string;
  reach: number;
  dmg: number;
  start: number;
  speed: number;
  cd: number;
  range: number;
  aoe?: boolean;
}

/** The armed rig's routine: close in, wind up as its melee effect's act says, strike on the act's hit time. */
function rigMelee(e: Enemy, w: World, dt: number, s: MeleeSpec) {
  e.cool -= dt;
  if (e.mode === "attack") {
    stopMove(e, dt, 10);
    const t0 = e.actT;
    e.actT += dt * s.speed;
    if (t0 < 0 && e.actT >= 0) {
      w.spawnFx(s.fx, { x: e.x, y: e.y, flip: e.facing < 0, ...(s.aoe ? {} : { sparks: ["#173a14", "#3f8a1e", "#9dff6a", "#e0ff8a", "#ffffff"] }) }, { speed: s.speed });
      audio.play(s.aoe ? "heavy" : "swing", { pitch: 0.8 });
    }
    const hits = timingOf(s.fx)?.hits ?? [];
    for (const h of hits) {
      if (t0 < h.t && e.actT >= h.t) {
        const p = w.player;
        const cx = e.x + e.facing * (s.aoe ? 30 : 12), cy = e.y;
        const dx = p.x - cx, dy = (p.y - cy) / 0.8, d = Math.hypot(dx, dy);
        const inArc = s.aoe ? d < s.reach : d < s.reach && (Math.sign(dx) === e.facing || d < 14);
        if (s.aoe) {
          w.shake(6);
          w.spawnFx("impacts/ground-slam", { x: cx, y: cy, reach: 50 }, { speed: 1.8 });
        }
        if (inArc) w.damage(p, { dmg: s.dmg * e.dmgK, el: "phys", kx: e.facing, ky: 0, kb: s.aoe ? 220 : 140 });
      }
    }
    if (e.actT >= (hits[hits.length - 1]?.t ?? 0) + 0.45) {
      e.mode = "idle";
      e.cool = s.cd;
    }
    return;
  }
  const { d, dx } = dirTo(e, w);
  seek(e, w, dt, e.def.speed);
  if (e.cool <= 0 && d < s.range + 6) {
    e.mode = "attack";
    e.actFx = s.fx;
    e.actT = s.start;
    e.facing = dx < 0 ? -1 : 1;
    e.tellT = -s.start / s.speed;
    if (s.aoe) telegraph(w, e.x + e.facing * 30, e.y, s.reach, -s.start / s.speed + 0.15, null);
  }
}

/** A warning ring on the floor that fills, then calls `then`. */
export function telegraph(w: World, x: number, y: number, r: number, t: number, then: (() => void) | null) {
  w.spawnFx(DANGER, { x, y, radius: r }, { speed: 1 / Math.max(0.15, t) });
  if (then) w.after(t, then);
}
/** The game's own effect: lib/pixelfx/src/fx/ashen/danger-ring.js, made with the pixelfx skill loop. */
export const DANGER = "ashen/danger-ring";

export function fireOrb(w: World, e: Actor, a: number, speed: number, el: Element) {
  const pal: Record<string, [string, string, number]> = { fire: ["#fff1a8", "#ff6a1a", 3], shadow: ["#f0d8ff", "#9a48ec", 3], arcane: ["#f0d8ff", "#c684ff", 3] };
  w.spawnProjectile(e.x + Math.cos(a) * 8, e.y + Math.sin(a) * 6, a, 1, { orb: pal[el] ?? pal.fire, speed, r: 4, dmg: 10 * ((e as any).dmgK ?? 1), el, life: 3, lift: e.lift + 8, kb: 80, light: 0.6 });
}

export function explode(w: World, x: number, y: number, r: number, dmg: number, el: Element, scale = 1) {
  w.spawnFx("explosions/plasma-explosion", { x, y: y - 10, palette: el === "fire" ? ["#1f0b10", "#8c1d1c", "#f2701f", "#ffae35", "#ffe27a", "#fff8d6"] : undefined }, { speed: 1.6, glow: { c: [255, 140, 50], r: 80, k: 0.9 } });
  audio.play("boom", { pitch: 1.2 });
  w.shake(6 * scale);
  const p = w.player;
  if (Math.hypot(p.x - x, (p.y - y) / 0.75) < r) w.damage(p, { dmg, el, kx: Math.sign(p.x - x) || 1, ky: Math.sign(p.y - y), kb: 200 });
  for (const o of w.enemiesIn(x, y, r)) w.damage(o, { dmg: dmg * 1.5, el, kx: Math.sign(o.x - x) || 1, ky: 0, kb: 150, dot: true });
}

// ---- the actor

const ELITE_RIM = hexc("#ffcf4a");
const ELITE_PAL: Record<string, any> = {
  slime: { palette: ["#140a1e", "#2b1252", "#481c88", "#6b2cc0", "#9a48ec", "#c684ff", "#f6e6ff"] },
};

export class Enemy extends Actor {
  def: EnemyDef;
  fx: FxInst | null = null;
  elite: boolean;
  mode = "idle";
  modeT = 0;
  cool = 1;
  tellT = 0;
  strafe = fxRand.chance(0.5) ? 1 : -1;
  spawning = 0.8;
  speedK = 1;
  dmgK = 1;
  hopDir: [number, number] | null = null;
  didHit = false;
  beamA = 0;
  actT = 0;
  actFx = "";
  stagger = 0;
  animT = fxRand.range(0, 3);
  deathT = 0;
  corpse = false;
  boss = false;
  contactCd = 0;
  hurtT = 0;

  constructor(w: World, def: EnemyDef, x: number, y: number, elite: boolean) {
    super();
    this.def = def;
    this.elite = elite;
    this.x = x;
    this.y = y;
    const depth = w.run.depth;
    const hpK = (1 + (depth - 1) * 0.13) * (elite ? 2.8 : 1);
    this.hp = this.maxHp = Math.round(def.hp * hpK);
    this.dmgK = (1 + (depth - 1) * 0.07) * (elite ? 1.3 : 1);
    this.speedK = elite ? 1.15 : 1;
    this.r = def.r * (elite ? 1.15 : 1);
    this.height = def.height;
    this.lift = def.lift ?? 0;
    this.flying = !!def.flying;
    this.heavy = elite ? Math.max(def.heavy ?? 0, 0.4) : def.heavy ?? 0;
    this.cool = fxRand.range(0.6, 1.6);
    if (def.fx) {
      this.fx = new FxInst(def.fx.id, { x, y: y - (def.fx.dy ?? 0), seed: fxRand.int(1, 999), ...(def.fx.opts ?? {}), ...(elite ? ELITE_PAL[def.key] ?? {} : {}) }, def.fx.speed ?? 1);
    }
  }

  update(w: World, dt: number) {
    this.animT += dt;
    if (this.spawning > 0) {
      this.spawning -= dt;
      if (this.spawning <= 0) {
        w.spawnFx("spawn/poof", { x: this.x, y: this.y, palette: ["#1d1a22", "#433e4b", "#7b7484", "#a39cab"] }, { speed: 2.2 });
      }
      return;
    }
    if (this.tellT > 0) this.tellT -= dt;
    if (this.contactCd > 0) this.contactCd -= dt;
    const frozen = this.status.frozen > 0;
    if (this.fx && !frozen) this.fx.update(dt * (this.status.speedMul < 1 ? 0.6 : 1));
    if (this.stagger > 0) {
      this.stagger -= dt;
      stopMove(this, dt, 6);
    } else if (!frozen && this.status.root <= 0) this.def.ai(this, w, dt);
    else stopMove(this, dt, 10);
    // touching the hero hurts
    if (this.def.contact > 0 && !frozen && this.contactCd <= 0) {
      const p = w.player;
      if (!p.dead && Math.hypot(p.x - this.x, (p.y - this.y) * 1.2) < this.r + p.r) {
        const d = Math.hypot(p.x - this.x, p.y - this.y) || 1;
        w.damage(p, { dmg: this.def.contact * this.dmgK, el: "phys", kx: (p.x - this.x) / d, ky: (p.y - this.y) / d, kb: 160 });
        this.contactCd = 0.6;
      }
    }
    this.integrate(w, dt);
    if (this.fx) {
      this.fx.o.x = this.x;
      this.fx.o.y = this.y - (this.def.fx!.dy ?? 0);
      this.fx.o.flip = this.facing < 0;
    }
  }

  onHurt(w: World, h: Hit, dmg: number) {
    this.hurtT = 0.15;
    if (h.dot) return;
    // big hits stagger the small ones out of their attacks
    const force = (h.kb ?? 0) * (1 - this.heavy);
    if (force > 150 || (dmg > this.maxHp * 0.3 && this.heavy < 0.5)) {
      this.stagger = 0.3;
      if (this.mode === "attack" || this.mode === "tell" || this.mode === "aim" || this.mode === "cast") (this.mode = "idle"), (this.cool = Math.max(this.cool, 0.6));
    }
    void w;
  }

  onDeath(w: World, h: Hit) {
    this.deathT = 0;
    this.removed = true;
    const sil = this.captureSil();
    const x = this.x, y = this.y - this.lift;
    // how it dies depends on what killed it
    const el = h.el;
    const actorOpt = sil ? { actor: sil } : {};
    if (el === "ice" || this.status.frozen > 0) w.spawnFx("spawn/shatter-death", { x, y, ...actorOpt }, { speed: 1.6 });
    else if (el === "fire") w.spawnFx("spawn/dissolve-burn", { x, y, ...actorOpt }, { speed: 1.8, glow: { c: [255, 120, 40], r: 50, k: 0.6 } });
    else if (el === "bolt") w.spawnFx("spawn/disintegrate", { x, y, ...actorOpt, accent: ["#172a78", "#3f8cff", "#c8f0ff", "#ffffff"] }, { speed: 1.8 });
    else if (el === "shadow" || el === "arcane") w.spawnFx("spawn/soul-rise", { x, y, ...actorOpt }, { speed: 1.8 });
    else w.spawnFx("spawn/disintegrate", { x, y, ...actorOpt }, { speed: 1.8 });
    spawnParticles(w, 10, this.x, this.y, { z: this.lift + this.height * 0.5, color: "#ffffff", color2: "#6a5a7a", speed: [40, 120], up: [30, 100], life: [0.3, 0.6] });
    audio.play("die", { pitch: 1 + fxRand.range(-0.1, 0.2) });
    w.dropGold(this.x, this.y, this.def.gold * (this.elite ? 3 : 1) + fxRand.int(0, 2));
    if (this.elite) {
      w.drop(this.x, this.y, "heart", 10);
      w.drop(this.x, this.y, "shard", 1);
    } else if (fxRand.next() < 0.05) w.drop(this.x, this.y, "heart", 8);
    if (fxRand.next() < 0.06 + (this.def.cost >= 3 ? 0.06 : 0)) w.drop(this.x, this.y, "shard", 1);
    w.hitstop(this.elite ? 0.12 : 0.04);
  }

  /** The silhouette as it stands now, for effects that wrap the body. */
  captureSil() {
    if (this.def.rig) return silhouetteFromPose(posed(this.pose()), this.facing < 0);
    if (!this.fx) return null;
    const S = scratchCapture(this.fx);
    return silhouetteFrom(S, this.x, this.y - this.lift);
  }

  pose(): Pose {
    const weapon = this.def.rig!.weapon;
    if (this.mode === "attack" && this.actFx) {
      const p = { ...actPose(fxMod(this.actFx), this.actT) };
      p.x = 0;
      return p;
    }
    if (this.stagger > 0 || this.hurtT > 0) return { ...hurtPose(), weapon: weapon === "none" ? undefined : weapon };
    if (this.mode === "cast") return { lean: -2, crouch: 2, fx: -6, fy: -32, bx: 8, by: -32, ffx: 4, fbx: -5 };
    const moving = Math.hypot(this.vx, this.vy) > 12;
    return moving ? runPose(this.animT * 0.8, weapon) : idlePose(this.animT, weapon);
  }

  draw(w: World, frame: any) {
    if (this.hurtT > 0) this.hurtT -= 1 / 60;
    if (this.spawning > 0) {
      // a gathering of ash where it will stand
      const P = painterFor(frame);
      const u = 1 - this.spawning / 0.8;
      P.ring(this.x, this.y, 4 + u * 10, 1, hexc(this.elite ? "#ffcf4a" : "#ff4a5a"), 0.4 + u * 0.6);
      P.glow(this.x, this.y - 6, 18, hexc(this.elite ? "#ffcf4a" : "#ff4a5a"), 0.2 + u * 0.4);
      return;
    }
    const frozen = this.status.frozen > 0;
    const tell = this.tellT > 0 && Math.floor(this.tellT * 16) % 2 === 0;
    const st = {
      flash: this.flash > 0 ? 0.85 : tell ? 0.35 : 0,
      tint: frozen ? hexc("#9bdcff") : undefined,
      tintK: frozen ? 0.55 : 0,
      outline: this.elite ? ELITE_RIM : 0,
    };
    if (this.def.rig) {
      const pose = this.pose();
      drawPose(frame, pose, this.x, this.y, this.facing < 0, this.def.rig.skin, st);
      if (this.wantSil) this.sil = silhouetteFromPose(posed(pose), this.facing < 0);
    } else if (this.fx) {
      const S = blitFx(frame, this.fx, st);
      if (this.wantSil && S) this.sil = silhouetteFrom(S, this.x, this.y - (this.def.fx!.dy ?? 0));
    }
    if (this.elite) w.r.light(this.x, this.y - this.height / 2, 40, [255, 200, 80], 0.35);
  }

  /** Above everything: the eyeball's aim line, health bars of hurt monsters. */
  drawOverlay(w: World, ui: any) {
    if (this.dead || this.spawning > 0) return;
    const P = painterFor(ui);
    if (this.def.key === "eye" && (this.mode === "aim" || this.mode === "beam")) {
      const len = 340, x0 = this.x, y0 = this.y - this.lift - 6;
      const x1 = x0 + Math.cos(this.beamA) * len, y1 = y0 + Math.sin(this.beamA) * len;
      if (this.mode === "aim") {
        const k = this.modeT < 0.3 ? 1 : 0.45;
        P.line(x0, y0, x1, y1, hexc("#ff3a6a"), k * (Math.floor(w.time * 20) % 2 ? 1 : 0.6));
      } else {
        P.beam(x0, y0, x1, y1, 5, hexc("#ff9ad0"), 1);
        P.beam(x0, y0, x1, y1, 2, hexc("#ffffff"), 1);
        P.glowLine(x0, y0, x1, y1, 14, hexc("#ff3a9a"), 0.7);
      }
    }
    if (this.hp < this.maxHp && !this.boss) {
      const wbar = this.elite ? 22 : 16, x = Math.round(this.x - wbar / 2), y = Math.round(this.y - this.lift - this.height - 8);
      P.rect(x - 1, y - 1, wbar + 2, 4, hexc("#0b0710"));
      P.rect(x, y, wbar, 2, hexc("#3a1a24"));
      P.rect(x, y, Math.max(1, Math.round((wbar * this.hp) / this.maxHp)), 2, hexc(this.elite ? "#ffcf4a" : "#ff4a5a"));
    }
  }
}

const capFrames = new Map<string, any>();
function scratchCapture(inst: FxInst) {
  const [w, h] = inst.meta.size, [ox, oy] = inst.meta.origin;
  const k = w + "x" + h;
  let S = capFrames.get(k);
  if (!S) capFrames.set(k, (S = createFrame(w + 16, h + 16)));
  const flip = !!inst.o.flip;
  S.ox = Math.round(inst.o.x) - (flip ? w - ox : ox) - 8;
  S.oy = Math.round(inst.o.y) - oy - 8;
  clearFrame(S);
  inst.fx.draw(S);
  return S;
}

export function spawnEnemy(w: World, kind: string, x: number, y: number, elite = false) {
  const def = ENEMIES[kind];
  return new Enemy(w, def, x, y, elite);
}

export const ENEMY_KEYS = Object.keys(ENEMIES);
void wrapAngle;
