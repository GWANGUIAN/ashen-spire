// The Ashen Heart: the thing at the top of the spire. A void orb in an eclipse over a turning rune circle, built from
// pixelfx loops, in three acts: rings of shot and grasping hands, then spirals and a nova, then falling stars of ash.

import { Enemy, telegraph, type EnemyDef } from "./enemies";
import type { World } from "./world";
import type { Hit } from "./types";
import { FxInst, blitFx } from "../engine/fxlib";
import { fxRand, hexc, clamp } from "../engine/util";
import { audio } from "../engine/audio";
import { spawnParticles } from "./things";
import { painterFor } from "pixelfx";

const DEF: EnemyDef = {
  key: "boss",
  name: "잿불 심장",
  hp: 2600,
  r: 20,
  speed: 30,
  contact: 14,
  height: 40,
  lift: 44,
  flying: true,
  heavy: 1,
  gold: 0,
  cost: 99,
  minDepth: 99,
  ai: () => {},
};

type Move = "ring" | "hands" | "summon" | "spiral" | "nova" | "meteors" | "pull" | "rest";

export class Boss extends Enemy {
  phase = 1;
  move: Move = "rest";
  moveT = 0;
  order: Move[] = [];
  halo: FxInst;
  floor: FxInst;
  skulls: FxInst | null = null;
  homeX: number;
  homeY: number;
  shield = 0;
  dying = 0;
  spin = 0;
  shotAcc = 0;

  constructor(w: World, x: number, y: number) {
    super(w, DEF, x, y, false);
    this.boss = true;
    this.hp = this.maxHp = DEF.hp;
    this.dmgK = 1.25;
    this.homeX = x;
    this.homeY = y;
    this.fx = new FxInst("shadow/void-orb", { x, y, seed: 5 });
    this.halo = w.spawnFx("shadow/eclipse", { x, y: y - 64, pearl: ["#2a1040", "#6b2cc0", "#c684ff", "#ffffff"] }, { glow: { c: [170, 90, 255], r: 140, k: 0.7 } });
    this.halo.follow = this;
    this.halo.dy = -64;
    this.floor = w.spawnFx("arcane/rune-circle", { x, y: y + 4, palette: ["#1a0408", "#4a0a14", "#8c1424", "#d42a30", "#ff5a50", "#ffb0a0", "#ffe0d0", "#ffffff"] });
    this.floor.follow = this;
    this.floor.dy = 4;
    this.spawning = 1.2;
    w.spawnFx("spawn/summon-rise", { x, y }, { speed: 1.2 });
    w.shake(10);
    audio.play("bossRoar");
    this.cool = 1.5;
  }

  update(w: World, dt: number) {
    this.animT += dt;
    if (this.spawning > 0) {
      this.spawning -= dt;
      this.fx!.update(dt);
      return;
    }
    if (this.dying > 0) return this.die(w, dt);
    if (this.shield > 0) this.shield -= dt;
    this.fx!.update(dt);
    // drift on a slow figure eight about its home
    const t = this.animT * 0.35;
    const tx = this.homeX + Math.sin(t) * 70, ty = this.homeY + Math.sin(t * 2) * 22;
    this.vx = (tx - this.x) * 1.5;
    this.vy = (ty - this.y) * 1.5;
    if (this.move === "pull") (this.vx *= 0.2), (this.vy *= 0.2);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (this.flash > 0) this.flash -= dt;
    this.fx!.o.x = this.x;
    this.fx!.o.y = this.y;
    // contact
    const p = w.player;
    if (!p.dead && Math.hypot(p.x - this.x, (p.y - this.y) * 1.2) < this.r + p.r && this.contactCd <= 0) {
      const d = Math.hypot(p.x - this.x, p.y - this.y) || 1;
      w.damage(p, { dmg: DEF.contact, el: "shadow", kx: (p.x - this.x) / d, ky: (p.y - this.y) / d, kb: 260 });
      this.contactCd = 0.8;
    }
    if (this.contactCd > 0) this.contactCd -= dt;
    // phases
    const f = this.hp / this.maxHp;
    if (this.phase === 1 && f < 0.66) this.nextPhase(w, 2);
    else if (this.phase === 2 && f < 0.33) this.nextPhase(w, 3);
    this.runMove(w, dt);
  }

  private nextPhase(w: World, n: number) {
    this.phase = n;
    this.shield = 1.6;
    this.move = "rest";
    this.moveT = 1.6;
    this.order = [];
    audio.play("bossRoar", { pitch: n === 2 ? 1.1 : 1.25 });
    w.shake(12);
    w.flashScreen(0.5, [200, 120, 255]);
    w.spawnFx("shadow/dark-explosion", { x: this.x, y: this.y }, { speed: 1.4 });
    w.banner = { title: n === 2 ? "심장이 고동친다" : "재의 왕관이 불탄다", sub: n === 2 ? "2막" : "3막 · 마지막", t: 0 };
    for (const pr of w.projectiles) if (pr.team === 1) pr.kill(w, null, true);
    // a shove away from the heart
    const p = w.player, d = Math.hypot(p.x - this.x, p.y - this.y) || 1;
    if (d < 110) w.damage(p, { dmg: 6, el: "shadow", kx: (p.x - this.x) / d, ky: (p.y - this.y) / d, kb: 320, pierceInvuln: false });
    if (n === 2) {
      this.skulls = w.spawnFx("shadow/necro-skulls", { x: this.x, y: this.y }, {});
      this.skulls.follow = this;
    }
    if (n === 3) {
      this.halo.o.light = 1.6;
      w.r.ambient = [0.4, 0.18, 0.3];
    }
  }

  private pickMove(): Move {
    if (!this.order.length) {
      const set: Move[] = this.phase === 1 ? ["ring", "hands", "ring", "summon"] : this.phase === 2 ? ["spiral", "hands", "nova", "ring", "summon"] : ["meteors", "spiral", "pull", "nova", "hands"];
      this.order = fxRand.shuffle([...set]);
    }
    return this.order.shift()!;
  }

  private runMove(w: World, dt: number) {
    this.moveT -= dt;
    const p = w.player;
    switch (this.move) {
      case "rest":
        if (this.moveT <= 0) {
          this.move = this.pickMove();
          this.moveT = 0;
          this.startMove(w);
        }
        return;
      case "spiral": {
        this.spin += dt * (this.phase === 3 ? 2.6 : 2);
        this.shotAcc += dt;
        const every = this.phase === 3 ? 0.09 : 0.12;
        while (this.shotAcc > every) {
          this.shotAcc -= every;
          const arms = this.phase === 3 ? 4 : 3;
          for (let k = 0; k < arms; k++) this.shoot(w, this.spin + (k / arms) * Math.PI * 2, 85);
          audio.play("shoot", { pitch: 1.4, vol: 0.25 });
        }
        break;
      }
      case "pull": {
        const dx = this.x - p.x, dy = this.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (!p.dead && p.state !== "dash") {
          p.kx += (dx / d) * 260 * dt;
          p.ky += (dy / d) * 260 * dt;
        }
        this.shotAcc += dt;
        if (this.shotAcc > 0.5) {
          this.shotAcc = 0;
          for (let k = 0; k < 8; k++) this.shoot(w, this.spin + (k / 8) * Math.PI * 2, 70);
          this.spin += 0.2;
        }
        break;
      }
    }
    if (this.moveT <= 0) {
      this.move = "rest";
      this.moveT = this.phase === 3 ? 0.7 : this.phase === 2 ? 0.9 : 1.2;
    }
  }

  private startMove(w: World) {
    const p = w.player;
    switch (this.move) {
      case "ring": {
        this.moveT = 2.2;
        audio.play("charge", { pitch: 0.8 });
        const volleys = this.phase === 1 ? 2 : 3;
        for (let v = 0; v < volleys; v++)
          w.after(0.5 + v * 0.55, () => {
            const n = this.phase === 1 ? 14 : 18, off = v * 0.5 * ((Math.PI * 2) / n);
            for (let k = 0; k < n; k++) this.shoot(w, off + (k / n) * Math.PI * 2, 95);
            audio.play("shadow", { pitch: 1.4, vol: 0.6 });
          });
        break;
      }
      case "hands": {
        const n = this.phase === 1 ? 3 : 5;
        this.moveT = 0.5 + n * 0.45 + 0.8;
        for (let i = 0; i < n; i++)
          w.after(i * 0.45, () => {
            const x = p.x + p.vx * 0.25 + fxRand.range(-10, 10), y = p.y + p.vy * 0.25 + fxRand.range(-6, 6);
            telegraph(w, x, y, 30, 0.85, () => {
              w.spawnFx("shadow/grasping-hands", { x, y }, { speed: 1.4, glow: { c: [160, 80, 255], r: 70, k: 0.6 } });
              w.after(0.32 / 1.4, () => {
                audio.play("shadow");
                if (Math.hypot(p.x - x, (p.y - y) / 0.75) < 32) w.damage(p, { dmg: 18, el: "shadow", kx: 0, ky: 0, kb: 0 });
              });
            });
          });
        break;
      }
      case "summon": {
        this.moveT = 2;
        const adds = w.enemies.filter((e) => !e.dead && !e.boss).length;
        const n = Math.max(0, Math.min(this.phase + 1, 5 - adds));
        audio.play("spawn");
        for (let i = 0; i < n; i++) {
          const [x, y] = w.room.freeSpot(fxRand, p.x, p.y, 70);
          w.spawnFx("spawn/spawn-portal", { x, y, width: 18 }, { speed: 2.2 });
          w.after(0.5, () => w.addEnemy(fxRand.pick(this.phase === 1 ? ["thrall", "bat", "slime"] : ["thrall", "skull", "wisp", "ghost"]), x, y, false));
        }
        break;
      }
      case "spiral":
        this.moveT = this.phase === 3 ? 3 : 2.6;
        this.shotAcc = 0;
        audio.play("charge", { pitch: 0.6 });
        break;
      case "nova": {
        this.moveT = 2.4;
        const r = 104;
        audio.play("charge", { pitch: 0.5 });
        telegraph(w, this.x, this.y, r, 1.3, () => {
          w.spawnFx("shadow/dark-explosion", { x: this.x, y: this.y }, { speed: 1.3, glow: { c: [170, 80, 255], r: 160, k: 1.2 } });
          audio.play("boom", { pitch: 0.6, vol: 1.3 });
          w.shake(12);
          w.flashScreen(0.3, [190, 120, 255]);
          if (Math.hypot(p.x - this.x, (p.y - this.y) / 0.62) < r) {
            const d = Math.hypot(p.x - this.x, p.y - this.y) || 1;
            w.damage(p, { dmg: 26, el: "shadow", kx: (p.x - this.x) / d, ky: (p.y - this.y) / d, kb: 300 });
          }
        });
        break;
      }
      case "meteors": {
        const n = 6;
        this.moveT = n * 0.35 + 1.6;
        for (let i = 0; i < n; i++)
          w.after(i * 0.35, () => {
            const x = clamp(p.x + fxRand.range(-50, 50), w.room.x0 + 20, w.room.x1 - 20), y = clamp(p.y + fxRand.range(-30, 30), w.room.y0 + 10, w.room.y1 - 10);
            const speed = 1.3, hit = 0.62 / speed, warn = 1.2;
            telegraph(w, x, y, 34, warn, null);
            w.after(warn - hit, () => w.spawnFx("fire/meteor", { x, y, palette: ["#14060a", "#380a10", "#6e1210", "#ac2410", "#e8501a", "#ff8c2a", "#ffd25a"] }, { speed, glow: { c: [255, 110, 40], r: 110, k: 1 } }));
            w.after(warn, () => {
              audio.play("boom", { pitch: 0.8 });
              w.shake(9);
              if (Math.hypot(p.x - x, (p.y - y) / 0.62) < 36) w.damage(p, { dmg: 22, el: "fire", kx: Math.sign(p.x - x) || 1, ky: 0, kb: 220, status: { kind: "burn", power: 4, dur: 2 } });
            });
          });
        break;
      }
      case "pull": {
        this.moveT = 3;
        const bh = w.spawnFx("shadow/black-hole", { x: this.x, y: this.y + 8 }, { glow: { c: [150, 80, 255], r: 120, k: 0.9 } });
        bh.stopIn(3);
        audio.play("shadow", { pitch: 0.5 });
        break;
      }
    }
  }

  private shoot(w: World, a: number, speed: number) {
    w.spawnProjectile(this.x + Math.cos(a) * 14, this.y + Math.sin(a) * 8, a, 1, { orb: ["#f6e6ff", "#9a48ec", 3], speed, r: 4, dmg: 12, el: "shadow", life: 5, lift: 30, kb: 90, light: 0.5 });
  }

  onHurt(w: World, h: Hit, _dmg: number) {
    if (!h.dot) spawnParticles(w, 3, this.x, this.y, { z: this.lift, color: "#ecc8ff", color2: "#481c88", speed: [40, 100], up: [20, 80], glow: 0.8 });
  }

  /** Damage on the boss is reduced while it changes acts. */
  get takenMulBoss() {
    return this.shield > 0 ? 0.1 : 1;
  }

  onDeath(w: World, _h: Hit) {
    this.dead = false; // it dies slowly
    this.dying = 0.001;
    this.hp = 0;
    this.move = "rest";
    w.slowmo(0.3, 2.5);
    audio.play("bossRoar", { pitch: 0.7 });
    w.music?.("victory");
    for (const pr of w.projectiles) if (pr.team === 1) pr.kill(w, null, true);
    for (const e of w.enemies) if (e !== this && !e.dead) w.kill(e, { dmg: 999, el: "holy" });
  }

  private die(w: World, dt: number) {
    this.dying += dt;
    this.flash = Math.floor(this.dying * 14) % 2 ? 0.1 : 0;
    this.fx!.update(dt);
    if (Math.floor(this.dying * 6) !== Math.floor((this.dying - dt) * 6)) {
      const x = this.x + fxRand.range(-30, 30), y = this.y + fxRand.range(-20, 10);
      w.spawnFx("explosions/plasma-explosion", { x, y: y - 40, palette: ["#140a26", "#481c88", "#9a48ec", "#c684ff", "#ecc8ff", "#ffffff"] }, { speed: 1.6 });
      audio.play("boom", { pitch: fxRand.range(0.8, 1.2) });
      w.shake(8);
    }
    if (this.dying > 2.4 && !this.removed) {
      this.removed = true;
      this.dead = true;
      this.halo.stop();
      this.floor.stop();
      this.skulls?.stop();
      w.spawnFx("explosions/implosion", { x: this.x, y: this.y - 44, palette: ["#2a1040", "#6b2cc0", "#c684ff", "#ecc8ff", "#ffffff"] }, { speed: 1 });
      w.spawnFx("holy/sunburst", { x: this.x, y: this.y - 44 }, { speed: 1 }).stopIn(2.5);
      w.flashScreen(1, [255, 255, 255]);
      w.shake(14);
      audio.play("thunder", { pitch: 0.7 });
      w.dropGold(this.x, this.y, 120);
      for (let i = 0; i < 6; i++) w.drop(this.x, this.y, "shard", 2);
      w.r.ambient = w.room.theme.ambient;
      w.bossBar = null;
    }
  }

  draw(w: World, frame: any) {
    if (this.removed) return;
    if (this.spawning > 0) {
      const S = blitFx(frame, this.fx!, { alpha: 1 - this.spawning / 1.2 });
      void S;
      return;
    }
    const st = { flash: this.flash > 0 ? 0.7 : this.shield > 0 ? 0.3 : 0 };
    blitFx(frame, this.fx!, st);
    w.r.light(this.x, this.y - 50, 120, [180, 90, 255], 0.6);
    if (this.shield > 0) painterFor(frame).ring(this.x, this.y - 44, 30 + Math.sin(w.time * 20) * 2, 1, hexc("#ecc8ff"), 0.8);
  }
}
