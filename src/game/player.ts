// The hero: a sword and four spell slots. The sword combo plays pixelfx's melee effects and puts the body in the
// poses their `act` describes; their hit timing and freeze drive the hit-stop, so every stroke lands on the frame the
// effect was drawn to land on.

import { posed } from "pixelfx";
import { Actor, silhouetteFromPose } from "./actor";
import type { World } from "./world";
import type { Hit } from "./types";
import type { Enemy } from "./enemies";
import { drawPose, idlePose, runPose, dashPose, castPose, hurtPose, deadPose, actPose, SKINS, type Pose } from "./rig";
import { fxMod, timingOf, type FxInst } from "../engine/fxlib";
import { approach, clamp, fxRand, hexc, wrapAngle } from "../engine/util";
import { audio } from "../engine/audio";
import type { Input } from "../engine/input";
import { SKILLS, type SkillDef } from "./skills";
import { spawnParticles } from "./things";

export interface Stats {
  maxHp: number;
  speed: number;
  dmg: number;
  attackDmg: number;
  skillDmg: number;
  crit: number;
  critMul: number;
  armor: number; // damage taken multiplier
  cdr: number; // cooldown multiplier
  dashCd: number;
  dashCharges: number;
  attackSpeed: number;
  magnet: number;
  goldMul: number;
  lifeOnKill: number;
}

export const baseStats = (): Stats => ({
  maxHp: 100,
  speed: 96,
  dmg: 1,
  attackDmg: 1,
  skillDmg: 1,
  crit: 0.06,
  critMul: 1.8,
  armor: 1,
  cdr: 1,
  dashCd: 0.75,
  dashCharges: 1,
  attackSpeed: 1,
  magnet: 1,
  goldMul: 1,
  lifeOnKill: 0,
});

interface ComboStep {
  id: string;
  start: number; // where in the effect's act the swing begins (skips part of the wind-up)
  speed: number;
  dmg: number;
  reach: number;
  arc: number;
  kb: number;
  end: number; // effect-time when control comes back
  sfx: string;
}

const COMBO: ComboStep[] = [
  { id: "melee/sword-slash", start: -0.2, speed: 1.35, dmg: 13, reach: 46, arc: 2.0, kb: 110, end: 0.26, sfx: "swing" },
  { id: "melee/double-slash", start: -0.16, speed: 1.35, dmg: 9, reach: 48, arc: 2.1, kb: 70, end: 0.32, sfx: "swing2" },
  { id: "melee/heavy-cleave", start: -0.3, speed: 1.3, dmg: 26, reach: 52, arc: 2.3, kb: 240, end: 0.62, sfx: "swing" },
];

export interface SkillSlot {
  id: string;
  lvl: number;
  cd: number;
}

type State = "move" | "attack" | "dash" | "cast" | "hurt" | "dead";

export class Player extends Actor {
  stats = baseStats();
  perks = new Map<string, number>();
  skills: (SkillSlot | null)[] = [null, null, null, null];
  state: State = "move";
  stateT = 0;
  aimX = 0;
  aimY = 0;
  aimA = 0;
  // attack
  combo = 0;
  comboStep: ComboStep | null = null;
  attackT = 0;
  attackFx: FxInst | null = null;
  hitsDone = 0;
  hitTimes: { t: number; freeze: number; shake: number }[] = [];
  buffered: "attack" | "dash" | number | null = null;
  bufferT = 0;
  comboReset = 0;
  // dash
  dashCharges = 1;
  dashCd = 0;
  dashDir = [1, 0];
  ghosts: { pose: Pose; x: number; y: number; flip: boolean; age: number }[] = [];
  // cast
  castT = 0;
  castLen = 0;
  // anim
  animT = 0;
  moving = false;
  input: Input | null = null;
  removed = false;
  deathT = 0;
  hitCount = 0;
  lastPose: Pose = idlePose(0);
  lowHpBeat = 0;

  constructor() {
    super();
    this.team = 0;
    this.r = 6;
    this.height = 34;
    this.hp = this.maxHp = this.stats.maxHp;
    this.dashCharges = this.stats.dashCharges;
  }

  perk(id: string) {
    return this.perks.get(id) ?? 0;
  }

  damageMul(h: Hit) {
    let m = this.stats.dmg;
    if (h.tag === "attack") m *= this.stats.attackDmg;
    if (h.tag === "skill") m *= this.stats.skillDmg;
    if (this.perk("berserk") && this.hp < this.maxHp * 0.4) m *= 1 + 0.3 * this.perk("berserk");
    return m;
  }

  /** Called whenever the hero's hit lands on a monster. */
  onDealt(w: World, t: Actor, h: Hit, _dmg: number, crit: boolean) {
    if (h.tag === "attack") {
      if (this.perk("emberBlade")) t.status.apply(w, "burn", 4 + 3 * this.perk("emberBlade"), 3);
      if (this.perk("frostBlade")) t.status.apply(w, "chill", this.perk("frostBlade"), 3);
      if (this.perk("stormBlade") && fxRand.next() < 0.25 * this.perk("stormBlade")) t.status.apply(w, "shock", 1, 3);
      if (this.perk("venomBlade")) t.status.apply(w, "poison", this.perk("venomBlade"), 4);
      // every strike shaves cooldowns a little
      if (this.perk("flow")) for (const s of this.skills) if (s) s.cd = Math.max(0, s.cd - 0.12 * this.perk("flow"));
    }
    if (crit && this.perk("critHeal")) w.heal(this, this.perk("critHeal"));
  }

  onKill(w: World, e: Enemy, _h: Hit) {
    if (this.stats.lifeOnKill > 0) w.heal(this, this.stats.lifeOnKill);
    if (this.perk("soulReap") && fxRand.next() < 0.12 * this.perk("soulReap")) w.drop(e.x, e.y, "heart", 6);
    if (this.perk("detonate")) {
      w.after(0.05, () => {
        w.spawnFx("explosions/implosion", { x: e.x, y: e.y - 10, palette: ["#140a26", "#481c88", "#9a48ec", "#c684ff", "#ecc8ff", "#ffffff"] }, { speed: 2.2 });
        for (const o of w.enemiesIn(e.x, e.y, 40)) w.damage(o, { dmg: 8 + 6 * this.perk("detonate"), el: "arcane", kx: Math.sign(o.x - e.x) || 1, ky: 0, kb: 90, tag: "reaction" });
      });
    }
  }

  onHurt(w: World, h: Hit, dmg: number) {
    if (h.dot) return;
    this.invuln = 0.9;
    this.state = this.state === "dead" ? "dead" : "hurt";
    this.stateT = 0;
    this.endAttack();
    w.r.hurt = 1;
    w.shake(6);
    w.hitstop(0.09);
    audio.play("hurt");
    spawnParticles(w, 10, this.x, this.y, { z: 18, color: "#ff5a50", color2: "#6a101c", speed: [30, 110], up: [40, 120] });
    if (this.perk("thorns")) for (const e of w.enemiesIn(this.x, this.y, 46)) w.damage(e, { dmg: 6 * this.perk("thorns") + dmg * 0.5, el: "earth", kx: Math.sign(e.x - this.x) || 1, ky: Math.sign(e.y - this.y), kb: 160, tag: "reaction" });
  }

  onDeath(w: World, _h: Hit) {
    this.state = "dead";
    this.stateT = 0;
    this.dead = true;
    w.slowmo(0.25, 1.4);
    w.flashScreen(0.6, [255, 80, 80]);
    audio.play("die", { pitch: 0.7 });
  }

  // ---- input and state

  update(w: World, dt: number) {
    const inp = this.input!;
    this.animT += dt;
    this.stateT += dt;
    if (this.dashCd > 0) {
      this.dashCd -= dt;
      if (this.dashCd <= 0 && this.dashCharges < this.stats.dashCharges) {
        this.dashCharges++;
        if (this.dashCharges < this.stats.dashCharges) this.dashCd = this.stats.dashCd;
      }
    }
    for (const s of this.skills) if (s && s.cd > 0) s.cd = Math.max(0, s.cd - dt);
    for (const g of this.ghosts) g.age += dt;
    this.ghosts = this.ghosts.filter((g) => g.age < 0.25);
    if (this.comboReset > 0 && (this.comboReset -= dt) <= 0) this.combo = 0;
    if (this.bufferT > 0 && (this.bufferT -= dt) <= 0) this.buffered = null;

    // aim: the mouse, or the right stick, or where we're walking
    if (inp.usingPad) {
      if (inp.padAimX || inp.padAimY) {
        this.aimX = this.x + inp.padAimX * 80;
        this.aimY = this.y - 14 + inp.padAimY * 80;
      } else if (inp.padMoveX || inp.padMoveY) {
        this.aimX = this.x + inp.padMoveX * 80;
        this.aimY = this.y - 14 + inp.padMoveY * 80;
      }
    } else {
      this.aimX = inp.mouseX + w.camX;
      this.aimY = inp.mouseY + w.camY;
    }
    this.aimA = Math.atan2(this.aimY - (this.y - 14), this.aimX - this.x);

    if (this.state === "dead") {
      this.vx = this.vy = 0;
      this.integrate(w, dt);
      return;
    }

    // read buttons into the buffer
    if (inp.pressed("attack")) (this.buffered = "attack"), (this.bufferT = 0.3);
    if (inp.pressed("dash")) (this.buffered = "dash"), (this.bufferT = 0.2);
    (["s1", "s2", "s3", "s4"] as const).forEach((a, i) => {
      if (inp.pressed(a)) (this.buffered = i), (this.bufferT = 0.25);
    });
    if (inp.held("attack") && this.buffered === null && this.state === "move") (this.buffered = "attack"), (this.bufferT = 0.05);

    const [mx, my] = inp.move();
    const frozen = this.status.speedMul;
    switch (this.state) {
      case "move": {
        this.tryAct(w);
        if (this.state !== "move") break;
        const sp = this.stats.speed * frozen;
        this.vx = approach(this.vx, mx * sp, 900 * dt);
        this.vy = approach(this.vy, my * sp * 0.85, 900 * dt);
        this.moving = Math.abs(mx) + Math.abs(my) > 0.1;
        if (Math.abs(this.aimX - this.x) > 3) this.facing = this.aimX < this.x ? -1 : 1;
        else if (Math.abs(mx) > 0.1) this.facing = mx < 0 ? -1 : 1;
        // footstep dust
        if (this.moving && Math.floor(this.animT * 6) !== Math.floor((this.animT - dt) * 6) && fxRand.next() < 0.6)
          spawnParticles(w, 1, this.x - this.facing * 4, this.y, { speed: [4, 12], up: [6, 16], color: "#6e5a40", color2: "#2a2026", life: [0.25, 0.4] });
        break;
      }
      case "attack":
        this.updateAttack(w, dt, mx, my);
        break;
      case "dash": {
        const dashT = 0.17;
        const sp = 330;
        this.vx = this.dashDir[0] * sp;
        this.vy = this.dashDir[1] * sp * 0.85;
        if (Math.floor(this.stateT * 60) % 2 === 0) this.ghosts.push({ pose: dashPose(), x: this.x, y: this.y, flip: this.facing < 0, age: 0 });
        if (this.perk("flameDash") && Math.floor(this.stateT * 40) !== Math.floor((this.stateT - dt) * 40)) this.dashFlame(w);
        if (this.stateT >= dashT) {
          this.state = "move";
          this.vx *= 0.35;
          this.vy *= 0.35;
          if (this.perk("frostDash")) this.dashNova(w);
        }
        break;
      }
      case "cast": {
        this.vx = approach(this.vx, mx * this.stats.speed * 0.35, 900 * dt);
        this.vy = approach(this.vy, my * this.stats.speed * 0.3, 900 * dt);
        if (this.stateT >= this.castLen) this.state = "move";
        else if (this.stateT > this.castLen * 0.5) this.tryAct(w, true);
        break;
      }
      case "hurt":
        this.vx *= Math.exp(-8 * dt);
        this.vy *= Math.exp(-8 * dt);
        if (this.stateT > 0.22) this.state = "move";
        else if (this.stateT > 0.1 && this.buffered === "dash") this.tryAct(w);
        break;
    }
    this.integrate(w, dt);
    // a heartbeat when low
    if (this.hp < this.maxHp * 0.25) {
      this.lowHpBeat += dt;
      if (this.lowHpBeat > 1.1) {
        this.lowHpBeat = 0;
        w.r.hurt = Math.max(w.r.hurt, 0.5);
      }
    }
  }

  /** Start what's buffered, if anything. */
  private tryAct(w: World, castCancel = false) {
    const b = this.buffered;
    if (b === null) return;
    if (b === "dash") {
      if (this.dashCharges > 0 && this.status.speedMul > 0) {
        this.buffered = null;
        this.startDash(w);
      }
      return;
    }
    if (b === "attack" && !castCancel) {
      this.buffered = null;
      this.startAttack(w);
      return;
    }
    if (typeof b === "number") {
      const s = this.skills[b];
      if (s && s.cd <= 0) {
        this.buffered = null;
        this.cast(w, b);
      } else if (s) {
        this.buffered = null;
        audio.play("uiMove", { pitch: 0.6 });
      } else this.buffered = null;
    }
  }

  private startDash(w: World) {
    const inp = this.input!;
    let [mx, my] = inp.move();
    if (Math.abs(mx) + Math.abs(my) < 0.1) {
      mx = Math.cos(this.aimA);
      my = Math.sin(this.aimA);
    }
    const l = Math.hypot(mx, my) || 1;
    this.dashDir = [mx / l, my / l];
    if (Math.abs(mx) > 0.1) this.facing = mx < 0 ? -1 : 1;
    this.endAttack();
    this.state = "dash";
    this.stateT = 0;
    this.dashCharges--;
    if (this.dashCd <= 0) this.dashCd = this.stats.dashCd;
    this.invuln = Math.max(this.invuln, 0.24);
    audio.play("dash");
    spawnParticles(w, 8, this.x, this.y, { speed: [20, 70], up: [10, 40], color: "#8a7f8c", color2: "#2a2026", life: [0.25, 0.45], angle: Math.atan2(-this.dashDir[1], -this.dashDir[0]), spread: 0.9 });
    w.spawnFx("spawn/poof", { x: this.x, y: this.y + 2, palette: ["#1d1a22", "#433e4b", "#7b7484", "#a39cab"] }, { speed: 2.6 }).stopIn(0.4);
  }

  private dashFlame(w: World) {
    const f = w.spawnFx("fire/flame-pillar", { x: this.x, y: this.y, height: 26 }, { speed: 2.4, glow: { c: [255, 140, 60], r: 40, k: 0.4 } });
    f.stopIn(0.9);
    for (const e of w.enemiesIn(this.x, this.y, 18)) w.damage(e, { dmg: 6, el: "fire", status: { kind: "burn", power: 6, dur: 3 }, tag: "dash" });
  }
  private dashNova(w: World) {
    w.spawnFx("ice/snowflake-burst", { x: this.x, y: this.y }, { speed: 2 });
    for (const e of w.enemiesIn(this.x, this.y, 40)) w.damage(e, { dmg: 6 + 4 * this.perk("frostDash"), el: "ice", status: { kind: "chill", power: 2, dur: 3 }, tag: "dash" });
  }

  // ---- the sword

  private startAttack(w: World) {
    const step = COMBO[this.combo % COMBO.length];
    this.comboStep = step;
    this.state = "attack";
    this.attackT = step.start;
    this.hitsDone = 0;
    const tm = timingOf(step.id);
    this.hitTimes = tm?.hits ?? [];
    this.facing = Math.cos(this.aimA) < 0 ? -1 : 1;
    this.attackA = this.aimA;
    this.attackFx = null;
    this.vx *= 0.3;
    this.vy *= 0.3;
    this.hitCount = 0;
    void w;
  }
  attackA = 0;

  private spawnSlash(w: World, step: ComboStep) {
    const left = this.facing < 0;
    // tilt the stroke toward the aim, within reason: the effect is drawn side-on
    const a = this.attackA;
    const tilt = clamp(Math.atan2(Math.sin(a), Math.abs(Math.cos(a))) * 0.55, -0.55, 0.55);
    const opts: any = { x: this.x, y: this.y, flip: left, angle: left ? -tilt : tilt };
    if (this.perk("emberBlade")) opts.sparks = ["#3d1012", "#a8301a", "#ff8a2a", "#ffc46a", "#fff8d6"];
    else if (this.perk("frostBlade")) opts.sparks = ["#0c1430", "#1f4f94", "#58b4ec", "#d8f4ff", "#ffffff"];
    const f = w.spawnFx(step.id, opts, { speed: step.speed * this.stats.attackSpeed });
    f.follow = this;
    this.attackFx = f;
    audio.play(step.sfx, { pitch: 1 + this.combo * 0.06 });
  }

  private updateAttack(w: World, dt: number, mx: number, my: number) {
    const step = this.comboStep!;
    const sp = step.speed * this.stats.attackSpeed;
    const t0 = this.attackT;
    this.attackT += dt * sp;
    if (t0 < 0 && this.attackT >= 0) this.spawnSlash(w, step);
    // a step into the blow
    const lunge = this.attackT > -0.05 && this.attackT < 0.12 ? 70 : 0;
    this.vx = approach(this.vx, Math.cos(this.attackA) * lunge + mx * 18, 1400 * dt);
    this.vy = approach(this.vy, Math.sin(this.attackA) * lunge * 0.8 + my * 15, 1400 * dt);
    // hits at the act's own times
    while (this.hitsDone < this.hitTimes.length && this.attackT >= this.hitTimes[this.hitsDone].t) {
      const h = this.hitTimes[this.hitsDone++];
      this.swingHit(w, step, h.freeze, h.shake);
    }
    const lastHit = this.hitTimes.length ? this.hitTimes[this.hitTimes.length - 1].t : 0;
    // cancel windows: dash any time after the first hit, the next stroke a beat later
    if (this.attackT > lastHit + 0.02 && this.buffered === "dash") {
      this.endAttack();
      this.state = "move";
      this.tryAct(w);
      return;
    }
    if (this.attackT > lastHit + 0.1 && this.buffered !== null && this.buffered !== "dash") {
      const b = this.buffered;
      this.endAttack(true);
      this.state = "move";
      if (b === "attack") {
        this.buffered = null;
        this.startAttack(w);
      } else this.tryAct(w);
      return;
    }
    if (this.attackT >= step.end) {
      this.endAttack(true);
      this.state = "move";
    }
  }

  private endAttack(advance = false) {
    if (this.attackFx) {
      this.attackFx.follow = null;
      this.attackFx = null;
    }
    if (this.state === "attack" && advance) {
      this.combo = (this.combo + 1) % COMBO.length;
      this.comboReset = 0.55;
    } else if (this.state === "attack") this.combo = 0;
    this.comboStep = null;
  }

  private swingHit(w: World, step: ComboStep, freeze: number, shake: number) {
    const cx = this.x + Math.cos(this.attackA) * 6, cy = this.y + Math.sin(this.attackA) * 5;
    let n = 0;
    const heavy = step.id === "melee/heavy-cleave";
    for (const e of w.enemies) {
      if (e.dead || e.spawning > 0) continue;
      const dx = e.x - cx, dy = (e.y - cy) / 0.8;
      const d = Math.hypot(dx, dy) - e.r;
      if (d > step.reach) continue;
      const ang = Math.atan2(dy, dx);
      if (Math.abs(wrapAngle(ang - this.attackA)) > step.arc / 2 && d > 10) continue;
      n++;
      const k = Math.hypot(e.x - this.x, e.y - this.y) || 1;
      w.damage(e, { dmg: step.dmg, el: "phys", kx: (e.x - this.x) / k, ky: (e.y - this.y) / k, kb: step.kb, tag: "attack", stop: 0, shake: 0 });
      spawnParticles(w, heavy ? 10 : 5, e.x, e.y, { z: e.height * 0.5 + e.lift, color: "#fff8d6", color2: "#ff8a2a", speed: [60, 160], up: [20, 90], glow: 0.9, angle: this.attackA, spread: 0.8, life: [0.15, 0.35] });
    }
    for (const pr of w.props) pr.onSwing?.(w, cx, cy, step.reach, this.attackA);
    if (n > 0) {
      this.hitCount += n;
      w.hitstop(Math.min(0.16, freeze * 0.7 + (heavy ? 0.03 : 0)));
      w.shake(heavy ? 7 : 3 + Math.min(3, shake * 10));
      audio.play(heavy ? "heavy" : "hit", { pitch: heavy ? 1 : 1 + fxRand.range(-0.05, 0.1) });
      if (heavy) w.spawnFx("impacts/hit-spark", { x: cx + Math.cos(this.attackA) * 26, y: cy + Math.sin(this.attackA) * 16, flip: this.facing < 0 }, { speed: 1.6 });
      if (this.perk("shockwave") && heavy) {
        w.spawnFx("impacts/ground-slam", { x: cx + Math.cos(this.attackA) * 20, y: cy + Math.sin(this.attackA) * 12, reach: 60 }, { speed: 2 });
        for (const e of w.enemiesIn(cx, cy, 64)) w.damage(e, { dmg: 10 * this.perk("shockwave"), el: "earth", kx: Math.sign(e.x - cx) || 1, ky: 0, kb: 160, tag: "reaction" });
      }
    }
  }

  // ---- spells

  private cast(w: World, slot: number) {
    const s = this.skills[slot]!;
    const def: SkillDef = SKILLS[s.id];
    this.endAttack();
    this.facing = Math.cos(this.aimA) < 0 ? -1 : 1;
    const len = def.castTime ?? 0.28;
    this.state = "cast";
    this.stateT = 0;
    this.castLen = len;
    s.cd = def.cd * this.stats.cdr * (1 - 0.06 * (s.lvl - 1));
    def.cast(w, this, s.lvl, this.aimX, this.aimY);
  }

  skillCdFrac(i: number) {
    const s = this.skills[i];
    if (!s) return 0;
    const def = SKILLS[s.id];
    const full = def.cd * this.stats.cdr * (1 - 0.06 * (s.lvl - 1));
    return clamp(s.cd / full);
  }

  // ---- drawing

  currentPose(): Pose {
    switch (this.state) {
      case "attack": {
        const step = this.comboStep!;
        const p = { ...actPose(fxMod(step.id), this.attackT) };
        p.x = 0;
        return p;
      }
      case "dash":
        return dashPose();
      case "cast":
        return castPose(Math.min(1, this.stateT / (this.castLen * 0.4)));
      case "hurt":
        return hurtPose();
      case "dead":
        return deadPose(Math.min(1, this.stateT / 0.6));
      default:
        return this.moving && Math.hypot(this.vx, this.vy) > 20 ? runPose(this.animT) : idlePose(this.animT);
    }
  }

  draw(w: World, frame: any) {
    const pose = this.currentPose();
    this.lastPose = pose;
    const flip = this.facing < 0;
    for (const g of this.ghosts) drawPose(frame, g.pose, g.x, g.y, g.flip, SKINS.hero, { asLight: 0.5 * (1 - g.age / 0.25), lightColor: hexc("#ff9a4a") });
    if (this.wantSil) this.sil = silhouetteFromPose(posed(pose), flip);
    if (this.removed) return;
    const blink = this.invuln > 0 && this.state !== "dash" && Math.floor(this.invuln * 20) % 2 === 0;
    const frozen = this.status.frozen > 0;
    drawPose(frame, pose, this.x, this.y, flip, SKINS.hero, {
      flash: this.flash > 0 ? 0.8 : 0,
      alpha: blink ? 0.45 : 1,
      tint: frozen ? hexc("#9bdcff") : undefined,
      tintK: frozen ? 0.5 : 0,
    });
    void w;
  }

  /** Bring the hero into a new room. */
  enter(w: World, x: number, y: number) {
    this.x = x;
    this.y = y;
    this.vx = this.vy = this.kx = this.ky = 0;
    this.state = "move";
    this.status.clear();
    this.status = new (this.status.constructor as any)(this);
    this.endAttack();
    this.buffered = null;
    this.ghosts = [];
    this.facing = 1;
    void w;
  }
}
