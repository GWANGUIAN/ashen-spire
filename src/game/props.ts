// Things standing in a room that the hero uses: the reward after a fight, a treasure chest, a healing fountain,
// shop pedestals.

import type { World } from "./world";
import type { FxInst } from "../engine/fxlib";
import { hexc, fxRand } from "../engine/util";
import { audio } from "../engine/audio";
import { painterFor } from "pixelfx";
import { drawText } from "../engine/text";
import { spawnParticles } from "./things";

export abstract class Prop {
  x: number;
  y: number;
  removed = false;
  prompt = "";
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
  get sortY() {
    return this.y;
  }
  near(w: World, d = 16) {
    return !w.player.dead && Math.hypot(w.player.x - this.x, (w.player.y - this.y) * 1.3) < d;
  }
  abstract update(w: World, dt: number): void;
  draw(_w: World, _f: any) {}
  onSwing?(w: World, x: number, y: number, r: number, a: number): void;
  /** A key prompt over the prop when the hero is close. */
  drawPrompt(w: World, text: string, color = "#ffe9b0") {
    const ui = w.r.ui;
    const bob = Math.round(Math.sin(w.time * 4) * 1);
    drawText(ui, text, this.x - ui.ox, this.y - 46 - ui.oy + bob, hexc(color), { font: "s", align: "center", outline: hexc("#0b0710") });
  }
}

export type RewardKind = "skill" | "power" | "rare" | "gold" | "heal";

const REWARD_LOOK: Record<RewardKind, { fx: string; beam: string[]; label: string }> = {
  skill: { fx: "pickups/gem-spin", beam: ["#140a26", "#481c88", "#9a48ec", "#c684ff", "#ecc8ff", "#ffffff"], label: "새 주문" },
  power: { fx: "pickups/power-star", beam: ["#2a1408", "#86520c", "#f0b424", "#ffe066", "#fff6c4", "#ffffff"], label: "강화" },
  rare: { fx: "pickups/power-star", beam: ["#2a0814", "#8c1d4c", "#f53cd1", "#ff86e6", "#ffd2f6", "#ffffff"], label: "희귀 강화" },
  gold: { fx: "pickups/coin-spin", beam: ["#2a1408", "#86520c", "#f0b424", "#ffe066", "#fff6c4", "#ffffff"], label: "황금" },
  heal: { fx: "pickups/heart-pickup", beam: ["#2a0810", "#8c1d2c", "#f53c5c", "#ff8696", "#ffd2d6", "#ffffff"], label: "생명" },
};

/** The prize that rises where the last monster fell. Touch it to claim. */
export class RewardOrb extends Prop {
  kind: RewardKind;
  beam: FxInst;
  icon: FxInst;
  age = 0;
  taken = false;
  constructor(w: World, x: number, y: number, kind: RewardKind) {
    super(x, y);
    this.kind = kind;
    const look = REWARD_LOOK[kind];
    this.beam = w.spawnFx("pickups/loot-beam", { x, y, palette: look.beam }, { glow: { c: [255, 220, 160], r: 70, k: 0.6 } });
    this.icon = w.spawnFx(look.fx, { x, y: y - 10 });
    audio.play("levelup", { pitch: 0.9 });
    spawnParticles(w, 20, x, y, { z: 6, color: look.beam[4], color2: look.beam[2], speed: [30, 90], up: [60, 160], glow: 1, life: [0.5, 1] });
  }
  update(w: World, dt: number) {
    this.age += dt;
    this.icon.o.y = this.y - 12 - Math.sin(this.age * 3) * 2;
    if (!this.taken && this.age > 0.6 && this.near(w, 14)) this.claim(w);
  }
  claim(w: World) {
    this.taken = true;
    this.removed = true;
    this.beam.stop();
    this.icon.stop();
    w.spawnFx("pickups/collect-burst", { x: this.x, y: this.y - 8, palette: REWARD_LOOK[this.kind].beam }, { speed: 1.4 });
    audio.play("confirm");
    if (this.kind === "gold") {
      w.dropGold(this.x, this.y, 40 + w.run.depth * 6);
      w.after(0.4, () => w.openDoors());
    } else if (this.kind === "heal") {
      w.heal(w.player, Math.round(w.player.maxHp * 0.35));
      w.after(0.4, () => w.openDoors());
    } else w.onCards?.(this.kind);
  }
  draw(w: World) {
    if (!this.taken && this.age > 0.6 && this.near(w, 40)) this.drawPrompt(w, REWARD_LOOK[this.kind].label, REWARD_LOOK[this.kind].beam[4]);
  }
}

/** A chest that opens when touched: gold spills, then a power. */
export class Chest extends Prop {
  fx: FxInst;
  opened = false;
  t = 0;
  constructor(w: World, x: number, y: number) {
    super(x, y);
    this.fx = w.spawnFx("pickups/chest-open", { x, y, coins: 16 });
    this.fx.speed = 0; // shut until touched
  }
  update(w: World, dt: number) {
    if (!this.opened && this.near(w, 22)) {
      this.opened = true;
      this.fx.speed = 1.3;
      audio.play("door", { pitch: 1.8 });
      w.after(0.9, () => {
        audio.play("coin");
        w.dropGold(this.x, this.y + 6, 60 + w.run.depth * 8);
      });
      w.after(1.6, () => w.onCards?.("power"));
    }
    if (this.opened) this.t += dt;
    if (this.opened && this.fx.u > 0.5) this.fx.speed = 0; // hold it open
  }
  draw(w: World) {
    if (!this.opened && this.near(w, 50)) this.drawPrompt(w, "보물 상자");
  }
}

/** A fountain of clear water that heals once. */
export class Fountain extends Prop {
  fx: FxInst;
  used = false;
  constructor(w: World, x: number, y: number) {
    super(x, y);
    this.fx = w.spawnFx("water/fountain", { x, y }, { glow: { c: [120, 200, 255], r: 90, k: 0.6 } });
  }
  update(w: World) {
    if (!this.used && this.near(w, 24)) {
      this.used = true;
      const p = w.player;
      w.heal(p, Math.round(p.maxHp * 0.45));
      p.maxHp += 5;
      p.hp += 5;
      w.spawnFx("holy/blessing", { x: p.x, y: p.y }, { speed: 1.2 }).follow = p;
      w.spawnFx("water/splash", { x: this.x, y: this.y }, { speed: 1.4 });
      audio.play("holy");
      w.banner = { title: "축복받은 샘", sub: "생명력 회복 · 최대 생명력 +5", t: 0 };
      this.fx.stop();
      this.fx.glow = null;
      w.after(1.2, () => w.openDoors());
    }
  }
  draw(w: World) {
    if (!this.used && this.near(w, 50)) this.drawPrompt(w, "샘물 마시기", "#9bdcff");
  }
}

export type ShopKind = "skill" | "power" | "heart" | "maxhp";

const SHOP_LOOK: Record<ShopKind, { fx: string; label: string }> = {
  skill: { fx: "pickups/gem-spin", label: "주문서" },
  power: { fx: "pickups/power-star", label: "강화" },
  heart: { fx: "pickups/potion", label: "회복 물약" },
  maxhp: { fx: "pickups/heart-pickup", label: "생명의 정수" },
};

export class ShopItem extends Prop {
  kind: ShopKind;
  price: number;
  fx: FxInst;
  sold = false;
  constructor(w: World, x: number, y: number, kind: ShopKind, price: number) {
    super(x, y);
    this.kind = kind;
    this.price = price;
    this.fx = w.spawnFx(SHOP_LOOK[kind].fx, { x, y: y - 14, seed: fxRand.int(1, 99) });
  }
  update(w: World) {
    if (this.sold || !this.near(w, 18)) return;
    const inp = w.player.input!;
    if (inp.pressed("interact") || inp.pressed("confirm")) {
      inp.consume("interact");
      inp.consume("confirm");
      if (w.run.gold < this.price) {
        audio.play("uiMove", { pitch: 0.5 });
        w.banner = { title: "황금이 부족하다", sub: `${this.price}G 필요`, t: 1.8 };
        return;
      }
      w.run.gold -= this.price;
      this.sold = true;
      this.fx.stop();
      audio.play("coin", { pitch: 0.8 });
      w.spawnFx("pickups/collect-burst", { x: this.x, y: this.y - 12 }, { speed: 1.4 });
      const p = w.player;
      if (this.kind === "heart") w.heal(p, Math.round(p.maxHp * 0.4));
      else if (this.kind === "maxhp") {
        p.maxHp += 15;
        w.heal(p, 15);
      } else w.onCards?.(this.kind);
    }
  }
  draw(w: World, f: any) {
    // a stone pedestal
    const P = painterFor(f);
    const top = hexc("#5c5462"), side = hexc("#3a343f"), ink = hexc("#0b0710");
    P.rect(this.x - 9, this.y - 8, 18, 9, side);
    P.rect(this.x - 10, this.y - 10, 20, 3, top);
    P.rect(this.x - 10, this.y - 11, 20, 1, ink);
    P.rect(this.x - 10, this.y + 1, 20, 1, ink);
    if (this.sold) return;
    const ui = w.r.ui;
    const can = w.run.gold >= this.price;
    drawText(ui, `${this.price}G`, this.x - ui.ox, this.y + 3 - ui.oy, hexc(can ? "#ffe066" : "#8a6a5a"), { font: "xs", align: "center", outline: hexc("#0b0710") });
    if (this.near(w, 18)) this.drawPrompt(w, `[G] ${SHOP_LOOK[this.kind].label} 구매`, can ? "#ffe9b0" : "#a08a80");
  }
}
