// The hero's spells, as data plus a cast function each. Every one is a pixelfx effect played where it lands, with
// damage scheduled on the frame the effect itself strikes (its own HIT / ERUPT / CHARGE constants).

import type { World } from "./world";
import type { Player } from "./player";
import type { Element } from "./types";
import { audio } from "../engine/audio";
import { clamp, fxRand } from "../engine/util";
import { spawnParticles } from "./things";
import { PAL } from "pixelfx";

export interface SkillDef {
  id: string;
  name: string;
  el: Element;
  cd: number;
  castTime?: number;
  desc: (lvl: number) => string;
  cast: (w: World, p: Player, lvl: number, ax: number, ay: number) => void;
  /** Starter spells are available from the first run. */
  starter?: boolean;
  unlockCost?: number;
}

/** Where a targeted spell lands: the cursor, but not farther than `range`, and inside the room. */
function target(w: World, p: Player, ax: number, ay: number, range = 150): [number, number] {
  // the cursor points at a body's middle; the spell lands on the floor under it
  let tx = ax, ty = ay + 12;
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  if (d > range) (tx = p.x + (dx / d) * range), (ty = p.y + (dy / d) * range);
  return w.room.clampPoint(tx, ty, 4);
}

const sc = (lvl: number, base: number, per: number) => Math.round(base + per * (lvl - 1));

function area(w: World, x: number, y: number, r: number, dmg: number, el: Element, extra: Partial<Parameters<World["damage"]>[1]> = {}) {
  let n = 0;
  for (const e of w.enemiesIn(x, y, r)) {
    const d = Math.hypot(e.x - x, e.y - y) || 1;
    w.damage(e, { dmg, el, kx: (e.x - x) / d, ky: (e.y - y) / d, kb: 120, tag: "skill", ...extra });
    n++;
  }
  return n;
}

export const SKILLS: Record<string, SkillDef> = {
  fireball: {
    id: "fireball",
    name: "화염구",
    el: "fire",
    cd: 2.0,
    starter: true,
    desc: (l) => `불덩이를 던져 착탄 지점에 ${sc(l, 22, 8)} 피해 폭발. 화상을 입힘.${l >= 3 ? " 세 갈래로 발사." : ""}`,
    cast: (w, p, lvl) => {
      audio.play("fire", { pitch: 1.3 });
      const n = lvl >= 3 ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const a = p.aimA + (i - (n - 1) / 2) * 0.22;
        w.spawnProjectile(p.x + Math.cos(a) * 10, p.y + Math.sin(a) * 6, a, 0, {
          fx: "fire/fireball",
          fxOpts: { radius: 5 },
          speed: 250,
          r: 6,
          dmg: 6,
          el: "fire",
          life: 1.1,
          light: 0.8,
          onExpire: (w, pr) => {
            w.spawnFx("explosions/plasma-explosion", { x: pr.x, y: pr.y - 10, palette: PAL.fire, accent: PAL.ember }, { speed: 1.7, glow: { c: [255, 140, 50], r: 90, k: 0.9 } });
            audio.play("boom", { pitch: 1.4, vol: 0.7 });
            w.shake(3);
            area(w, pr.x, pr.y, 34, sc(lvl, 22, 8), "fire", { status: { kind: "burn", power: 5 + lvl * 2, dur: 3 } });
            spawnParticles(w, 12, pr.x, pr.y, { z: 8, color: "#ffe27a", color2: "#8c1d1c", speed: [40, 130], up: [30, 110], glow: 1 });
          },
        });
      }
    },
  },
  iceLance: {
    id: "iceLance",
    name: "얼음창",
    el: "ice",
    cd: 1.4,
    castTime: 0.2,
    starter: true,
    desc: (l) => `관통하는 얼음창. ${sc(l, 14, 5)} 피해, 냉기 누적(5회 누적 시 빙결).${l >= 2 ? " 관통 +1." : ""}`,
    cast: (w, p, lvl) => {
      audio.play("ice");
      w.spawnProjectile(p.x + Math.cos(p.aimA) * 8, p.y + Math.sin(p.aimA) * 5, p.aimA, 0, {
        fx: "ice/ice-lance",
        fxOpts: { length: 26 },
        speed: 380,
        r: 6,
        dmg: sc(lvl, 14, 5),
        el: "ice",
        life: 0.9,
        pierce: lvl >= 2 ? 3 : 2,
        kb: 60,
        status: { kind: "chill", power: lvl >= 3 ? 2 : 1, dur: 3.5 },
        onHit: (w, pr, t) => {
          spawnParticles(w, 6, pr.x, pr.y, { z: 14, color: "#d8f4ff", color2: "#2f7fcc", speed: [30, 100], up: [20, 70], glow: 0.7 });
          if (!t) w.spawnFx("ice/snowflake-burst", { x: pr.x, y: pr.y, count: 5 }, { speed: 2.4 });
        },
      });
    },
  },
  chainLightning: {
    id: "chainLightning",
    name: "연쇄 번개",
    el: "bolt",
    cd: 2.8,
    castTime: 0.22,
    starter: true,
    desc: (l) => `번개가 적 사이를 ${3 + l}번 튀며 각각 ${sc(l, 15, 5)} 피해. 감전시킴.`,
    cast: (w, p, lvl, ax, ay) => {
      audio.play("zap");
      let from = { x: p.x + Math.cos(p.aimA) * 10, y: p.y - 18 };
      const hit = new Set<number>();
      // first: whoever is nearest the cursor, within reach of the hero
      let cur = w.enemies.filter((e) => !e.dead && e.spawning <= 0 && Math.hypot(e.x - p.x, e.y - p.y) < 190).sort((a, b) => Math.hypot(a.x - ax, a.y - ay) - Math.hypot(b.x - ax, b.y - ay))[0];
      if (!cur) {
        // nothing to strike: the bolt spends itself into the floor
        const [tx, ty] = target(w, p, ax, ay, 110);
        w.boltLine(from.x, from.y, tx, ty, 0.2, "#7cc8ff", 2);
        w.spawnFx("lightning/zap-hit", { x: tx, y: ty - 6 }, { speed: 1.5 });
        return;
      }
      const jumps = 3 + lvl;
      let delay = 0;
      for (let i = 0; i < jumps && cur; i++) {
        const t = cur;
        hit.add(t.id);
        const fx0 = from.x, fy0 = from.y;
        w.after(delay, () => {
          if (t.dead && i > 0) return;
          w.boltLine(fx0, fy0, t.x, t.y - t.height * 0.5 - t.lift, 0.22, "#7cc8ff", 2);
          w.spawnFx("lightning/zap-hit", { x: t.x, y: t.y - t.height * 0.5 - t.lift }, { speed: 1.6, glow: { c: [140, 190, 255], r: 60, k: 0.8 } });
          w.damage(t, { dmg: sc(lvl, 15, 5), el: "bolt", kx: 0, ky: 0, kb: 0, stop: 0.03, shake: 2, status: { kind: "shock", power: 1, dur: 3 }, tag: "skill" });
          audio.play("zap", { pitch: 1 + i * 0.1 });
        });
        from = { x: t.x, y: t.y - t.height * 0.5 - t.lift };
        delay += 0.07;
        cur = w.enemies.filter((e) => !e.dead && e.spawning <= 0 && !hit.has(e.id) && Math.hypot(e.x - t.x, e.y - t.y) < 95).sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y))[0];
      }
    },
  },
  flamePillar: {
    id: "flamePillar",
    name: "화염 기둥",
    el: "fire",
    cd: 6,
    castTime: 0.32,
    unlockCost: 30,
    desc: (l) => `지정 위치에 불기둥이 솟아 ${sc(l, 30, 10)} 피해 후 2초간 태움.`,
    cast: (w, p, lvl, ax, ay) => {
      const [x, y] = target(w, p, ax, ay);
      const speed = 1.3;
      w.spawnFx("fire/flame-pillar", { x, y, height: 96 }, { speed, glow: { c: [255, 130, 40], r: 110, k: 1.1 } });
      audio.play("charge", { pitch: 1.6 });
      w.after(0.55 / speed, () => {
        audio.play("fire", { pitch: 0.8 });
        w.shake(5);
        area(w, x, y, 30, sc(lvl, 30, 10), "fire", { status: { kind: "burn", power: 8, dur: 3 }, stop: 0.05 });
      });
      for (let i = 1; i <= 5; i++) w.after(0.55 / speed + i * 0.3, () => area(w, x, y, 28, sc(lvl, 6, 2), "fire", { kb: 0, status: { kind: "burn", power: 8, dur: 3 } }));
    },
  },
  frostNova: {
    id: "frostNova",
    name: "서리 폭발",
    el: "ice",
    cd: 7,
    castTime: 0.4,
    unlockCost: 30,
    desc: (l) => `주변에 서리를 터뜨려 ${sc(l, 18, 6)} 피해, 냉기 3회 누적, 밀쳐냄.`,
    cast: (w, p, lvl) => {
      const speed = 1.5;
      const x = p.x, y = p.y;
      w.spawnFx("ice/frost-nova", { x, y, reach: 84 }, { speed, glow: { c: [120, 200, 255], r: 120, k: 0.8 } });
      audio.play("charge", { pitch: 2 });
      w.after(0.42 / speed, () => {
        audio.play("shatter", { pitch: 0.7 });
        w.shake(6);
        w.flashScreen(0.15, [180, 230, 255]);
        area(w, x, y, 86, sc(lvl, 18, 6), "ice", { kb: 200, stop: 0.08, status: { kind: "chill", power: 3, dur: 4 } });
      });
    },
  },
  lightningStrike: {
    id: "lightningStrike",
    name: "낙뢰",
    el: "bolt",
    cd: 5,
    castTime: 0.3,
    unlockCost: 40,
    desc: (l) => `하늘에서 번개가 내리쳐 ${sc(l, 40, 14)} 피해, 감전.${l >= 3 ? " 두 번 내리침." : ""}`,
    cast: (w, p, lvl, ax, ay) => {
      const [x, y] = target(w, p, ax, ay, 170);
      const speed = 1.4;
      const strike = (dx: number, dy: number, d: number) => {
        w.after(d, () => {
          w.spawnFx("lightning/lightning-strike", { x: x + dx, y: y + dy }, { speed, glow: { c: [150, 200, 255], r: 130, k: 1.2 } });
          w.after(0.5 / speed, () => {
            audio.play("thunder");
            w.shake(8);
            w.flashScreen(0.35, [200, 225, 255]);
            area(w, x + dx, y + dy, 34, sc(lvl, 40, 14), "bolt", { stop: 0.1, status: { kind: "shock", power: 1, dur: 3 } });
          });
        });
      };
      strike(0, 0, 0);
      if (lvl >= 3) strike(fxRand.range(-24, 24), fxRand.range(-14, 14), 0.35);
    },
  },
  meteor: {
    id: "meteor",
    name: "운석 낙하",
    el: "fire",
    cd: 11,
    castTime: 0.45,
    unlockCost: 60,
    desc: (l) => `거대한 운석을 떨어뜨려 넓은 범위에 ${sc(l, 75, 25)} 피해와 화상.`,
    cast: (w, p, lvl, ax, ay) => {
      const [x, y] = target(w, p, ax, ay, 170);
      const speed = 1.15;
      w.spawnFx("fire/meteor", { x, y }, { speed, glow: { c: [255, 120, 40], r: 140, k: 1.2 } });
      audio.play("charge");
      w.after(0.62 / speed, () => {
        audio.play("boom", { pitch: 0.7, vol: 1.2 });
        w.shake(13);
        w.flashScreen(0.4, [255, 190, 120]);
        area(w, x, y, 54, sc(lvl, 75, 25), "fire", { kb: 260, stop: 0.14, status: { kind: "burn", power: 10, dur: 4 } });
      });
    },
  },
  smite: {
    id: "smite",
    name: "신성 강타",
    el: "holy",
    cd: 5,
    castTime: 0.3,
    unlockCost: 40,
    desc: (l) => `빛의 칼날이 내려꽂혀 ${sc(l, 38, 12)} 피해. 적을 취약(받는 피해 +30%)하게 만듦.`,
    cast: (w, p, lvl, ax, ay) => {
      const [x, y] = target(w, p, ax, ay);
      const speed = 1.4;
      w.spawnFx("holy/smite", { x, y }, { speed, glow: { c: [255, 230, 150], r: 100, k: 1 } });
      audio.play("holy");
      w.after(0.54 / speed, () => {
        w.shake(7);
        area(w, x, y, 32, sc(lvl, 38, 12), "holy", { stop: 0.09, status: { kind: "vuln", power: 1, dur: 5 } });
      });
    },
  },
  heal: {
    id: "heal",
    name: "치유의 빛",
    el: "holy",
    cd: 16,
    castTime: 0.5,
    unlockCost: 50,
    desc: (l) => `생명력을 ${sc(l, 22, 10)} 회복하고 주변 적에게 ${sc(l, 12, 6)} 신성 피해.`,
    cast: (w, p, lvl) => {
      w.spawnFx("holy/heal-aoe", { x: p.x, y: p.y, reach: 70 }, { speed: 1.4, glow: { c: [140, 255, 160], r: 100, k: 0.8 } });
      w.heal(p, sc(lvl, 22, 10));
      w.after(0.35, () => area(w, p.x, p.y, 72, sc(lvl, 12, 6), "holy", { kb: 140 }));
    },
  },
  tendrils: {
    id: "tendrils",
    name: "그림자 촉수",
    el: "shadow",
    cd: 8,
    castTime: 0.35,
    unlockCost: 50,
    desc: (l) => `땅에서 촉수가 솟아 ${(1.8 + l * 0.4).toFixed(1)}초간 적을 묶고 지속 피해.`,
    cast: (w, p, lvl, ax, ay) => {
      const [x, y] = target(w, p, ax, ay);
      const speed = 1.2;
      w.spawnFx("shadow/shadow-tendrils", { x, y }, { speed, glow: { c: [170, 90, 255], r: 80, k: 0.6 } });
      audio.play("shadow");
      w.after(0.34 / speed, () => area(w, x, y, 44, sc(lvl, 10, 4), "shadow", { kb: 0, status: { kind: "root", power: 1, dur: 1.8 + lvl * 0.4 } }));
      for (let i = 1; i <= 5; i++) w.after(0.34 / speed + i * 0.35, () => area(w, x, y, 42, sc(lvl, 5, 2), "shadow", { kb: 0 }));
    },
  },
  blackHole: {
    id: "blackHole",
    name: "공허의 구",
    el: "shadow",
    cd: 13,
    castTime: 0.4,
    unlockCost: 70,
    desc: (l) => `3초간 적을 빨아들이는 공허를 열고, 닫힐 때 ${sc(l, 40, 15)} 피해.`,
    cast: (w, p, lvl, ax, ay) => {
      const [x, y] = target(w, p, ax, ay);
      const f = w.spawnFx("shadow/black-hole", { x, y: y + 6 }, { glow: { c: [150, 80, 255], r: 90, k: 0.7 } });
      f.stopIn(3);
      audio.play("shadow", { pitch: 0.6 });
      const pull = (t: number) => {
        for (const e of w.enemies) {
          if (e.dead || e.spawning > 0 || (e as any).boss) continue;
          const dx = x - e.x, dy = y - e.y, d = Math.hypot(dx, dy);
          if (d < 100 && d > 4) {
            const k = (1 - d / 100) * 520 * (1 - e.heavy) * t;
            e.kx += (dx / d) * k;
            e.ky += (dy / d) * k;
          }
        }
      };
      for (let i = 0; i < 30; i++) w.after(i * 0.1, () => {
        pull(0.1);
        if (i % 5 === 0) area(w, x, y, 30, 5, "shadow", { kb: 0 });
      });
      w.after(3.0, () => {
        w.spawnFx("explosions/implosion", { x, y: y - 8, palette: PAL.arcane }, { speed: 1.4 });
        audio.play("boom", { pitch: 0.8 });
        w.shake(8);
        area(w, x, y, 48, sc(lvl, 40, 15), "shadow", { stop: 0.1, kb: 200 });
      });
    },
  },
  earthSpike: {
    id: "earthSpike",
    name: "대지 송곳",
    el: "earth",
    cd: 5,
    castTime: 0.3,
    unlockCost: 30,
    desc: (l) => `바위 송곳을 솟구쳐 ${sc(l, 34, 12)} 피해와 강한 넉백. 빙결된 적을 파쇄.`,
    cast: (w, p, lvl, ax, ay) => {
      const [x, y] = target(w, p, ax, ay);
      const speed = 1.4;
      w.spawnFx("nature/earth-spike", { x, y, height: 50 }, { speed });
      audio.play("earth");
      w.after(0.34 / speed, () => {
        w.shake(8);
        area(w, x, y, 30, sc(lvl, 34, 12), "earth", { kb: 300, stop: 0.1 });
      });
    },
  },
  poisonCloud: {
    id: "poisonCloud",
    name: "독안개",
    el: "poison",
    cd: 9,
    castTime: 0.3,
    unlockCost: 40,
    desc: (l) => `4초간 독안개를 깔아 독을 계속 누적(최대 8). 화염과 만나면 폭발.`,
    cast: (w, p, lvl, ax, ay) => {
      const [x, y] = target(w, p, ax, ay);
      const f = w.spawnFx("nature/poison-cloud", { x, y, spread: 0.6 }, { glow: { c: [120, 220, 60], r: 70, k: 0.4 } });
      f.stopIn(4);
      audio.play("poison");
      for (let i = 0; i < 8; i++) w.after(0.3 + i * 0.5, () => area(w, x, y, 56, 3 + lvl, "poison", { kb: 0, status: { kind: "poison", power: lvl >= 2 ? 2 : 1, dur: 4 } }));
    },
  },
  spinSlash: {
    id: "spinSlash",
    name: "회오리 베기",
    el: "phys",
    cd: 4,
    castTime: 0.3,
    unlockCost: 30,
    desc: (l) => `검을 휘돌려 주변 모든 적에게 ${sc(l, 20, 7)} 피해 두 번.`,
    cast: (w, p, lvl) => {
      w.spawnFx("melee/spin-slash", { x: p.x, y: p.y, radius: 46, flip: p.facing < 0 }, { speed: 1.6 }).follow = p;
      audio.play("swing2", { pitch: 0.8 });
      for (const d of [0.1, 0.2]) w.after(d, () => {
        const n = area(w, p.x, p.y, 50, sc(lvl, 20, 7), "phys", { kb: 150, tag: "attack" });
        if (n) {
          w.hitstop(0.06);
          w.shake(4);
          audio.play("hit");
        }
      });
    },
  },
  arcaneMissiles: {
    id: "arcaneMissiles",
    name: "비전 화살",
    el: "arcane",
    cd: 4,
    castTime: 0.35,
    unlockCost: 40,
    desc: (l) => `적을 추적하는 비전 화살 ${4 + l}발, 각 ${sc(l, 9, 3)} 피해.`,
    cast: (w, p, lvl) => {
      const n = 4 + lvl;
      for (let i = 0; i < n; i++) {
        w.after(i * 0.06, () => {
          const a = p.aimA + (i - (n - 1) / 2) * 0.35;
          audio.play("arcane", { pitch: 1 + i * 0.05 });
          w.spawnProjectile(p.x, p.y - 2, a, 0, {
            orb: ["#ecc8ff", "#9a48ec", 3],
            speed: 210,
            r: 5,
            dmg: sc(lvl, 9, 3),
            el: "arcane",
            life: 1.6,
            homing: 7,
            kb: 40,
            lift: 18,
            onHit: (w, pr) => w.spawnFx("arcane/mana-burst", { x: pr.x, y: pr.y + 6 }, { speed: 3 }).stopIn(0.4),
          });
        });
      }
    },
  },
  thunderclap: {
    id: "thunderclap",
    name: "뇌명",
    el: "bolt",
    cd: 6,
    castTime: 0.3,
    unlockCost: 40,
    desc: (l) => `천둥을 터뜨려 주변에 ${sc(l, 22, 8)} 피해, 감전, 크게 밀쳐냄.`,
    cast: (w, p, lvl) => {
      w.spawnFx("lightning/thunderclap", { x: p.x, y: p.y, reach: 80 }, { speed: 1.3, glow: { c: [140, 190, 255], r: 110, k: 1 } });
      w.after(0.12 / 1.3, () => {
        audio.play("thunder", { pitch: 1.3 });
        w.shake(7);
        w.flashScreen(0.2, [190, 220, 255]);
        area(w, p.x, p.y, 80, sc(lvl, 22, 8), "bolt", { kb: 280, stop: 0.08, status: { kind: "shock", power: 1, dur: 3 } });
      });
    },
  },
  starfall: {
    id: "starfall",
    name: "별비",
    el: "arcane",
    cd: 10,
    castTime: 0.4,
    unlockCost: 60,
    desc: (l) => `별이 쏟아져 내려 넓은 범위에 ${sc(l, 9, 3)} 피해 x 8.`,
    cast: (w, p, lvl, ax, ay) => {
      const [x, y] = target(w, p, ax, ay);
      w.spawnFx("arcane/star-fall", { x, y }, { speed: 1.2, glow: { c: [190, 140, 255], r: 110, k: 0.8 } });
      audio.play("arcane", { pitch: 0.7 });
      for (let i = 0; i < 8; i++) w.after(0.4 + i * 0.16, () => {
        audio.play("hit", { pitch: 1.6, vol: 0.5 });
        area(w, x + fxRand.range(-20, 20), y + fxRand.range(-12, 12), 30, sc(lvl, 9, 3), "arcane", { kb: 50, stop: 0.02 });
      });
    },
  },
};

export const SKILL_IDS = Object.keys(SKILLS);
export const skillCdLabel = (s: number) => (s >= 1 ? String(Math.ceil(s)) : clamp(s, 0, 1).toFixed(1).slice(1));
