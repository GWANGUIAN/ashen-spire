// The cards offered after a room: new spells, spell ranks, and powers that change how the sword and the dash play.

import type { Player } from "./player";
import { SKILLS, SKILL_IDS } from "./skills";
import type { Rand } from "../engine/util";
import type { Element } from "./types";

export type Rarity = "common" | "rare" | "epic";

export interface Card {
  id: string;
  kind: "skill" | "rank" | "power";
  title: string;
  desc: string;
  rarity: Rarity;
  el?: Element;
  /** The pixelfx effect shown live on the card. */
  preview?: string;
  previewOpts?: any;
  apply: (p: Player) => void;
}

interface PowerDef {
  id: string;
  title: string;
  desc: (n: number) => string;
  rarity: Rarity;
  max: number;
  el?: Element;
  preview: string;
  previewOpts?: any;
  apply: (p: Player, n: number) => void;
  needs?: (p: Player) => boolean;
}

const perk = (id: string) => (p: Player) => p.perks.set(id, (p.perks.get(id) ?? 0) + 1);

export const POWERS: PowerDef[] = [
  { id: "edge", title: "날 선 검", desc: (n) => `검 공격 피해 +20% (${n}/3)`, rarity: "common", max: 3, preview: "melee/sword-slash", apply: (p) => (p.stats.attackDmg += 0.2) },
  { id: "focus", title: "마력 증폭", desc: (n) => `주문 피해 +20% (${n}/3)`, rarity: "common", max: 3, preview: "arcane/spell-charge", apply: (p) => (p.stats.skillDmg += 0.2) },
  { id: "swift", title: "재빠른 발", desc: (n) => `이동 속도 +10%, 대시 재사용 -15% (${n}/2)`, rarity: "common", max: 2, preview: "status/haste", apply: (p) => ((p.stats.speed *= 1.1), (p.stats.dashCd *= 0.85)) },
  { id: "vigor", title: "강인한 육체", desc: (n) => `최대 생명력 +20, 즉시 회복 20 (${n}/3)`, rarity: "common", max: 3, preview: "holy/heal", apply: (p) => ((p.maxHp += 20), (p.hp = Math.min(p.maxHp, p.hp + 20))) },
  { id: "keen", title: "급소 노리기", desc: (n) => `치명타 확률 +8% (${n}/3)`, rarity: "common", max: 3, preview: "impacts/crit-hit", apply: (p) => (p.stats.crit += 0.08) },
  { id: "iron", title: "강철 피부", desc: (n) => `받는 피해 -12% (${n}/2)`, rarity: "common", max: 2, preview: "holy/divine-shield", apply: (p) => (p.stats.armor *= 0.88) },
  { id: "greed", title: "탐욕", desc: () => `황금 획득 +35%, 줍는 범위 증가`, rarity: "common", max: 1, preview: "pickups/coin-spin", apply: (p) => ((p.stats.goldMul *= 1.35), (p.stats.magnet = 1.8)) },
  { id: "thirst", title: "피의 갈증", desc: (n) => `적 처치 시 생명력 ${n * 2} 회복 (${n}/2)`, rarity: "rare", max: 2, preview: "shadow/life-steal", apply: (p) => (p.stats.lifeOnKill += 2) },
  { id: "executioner", title: "처형자", desc: (n) => `치명타 피해 +40% (${n}/2)`, rarity: "rare", max: 2, preview: "impacts/crit-hit", apply: (p) => (p.stats.critMul += 0.4) },
  { id: "windstep", title: "바람걸음", desc: () => `대시 충전 +1`, rarity: "rare", max: 1, preview: "arcane/blink-out", apply: (p) => ((p.stats.dashCharges += 1), (p.dashCharges += 1)) },
  { id: "timewarp", title: "시간 왜곡", desc: (n) => `주문 재사용 대기시간 -12% (${n}/2)`, rarity: "rare", max: 2, preview: "arcane/time-stop", apply: (p) => (p.stats.cdr *= 0.88) },
  { id: "emberBlade", title: "잿불 검", desc: (n) => `검 공격이 화상을 입힘 (초당 ${4 + 3 * n})`, rarity: "rare", max: 2, el: "fire", preview: "status/burning", apply: perk("emberBlade") },
  { id: "frostBlade", title: "서리 검", desc: (n) => `검 공격이 냉기를 ${n}회 누적`, rarity: "rare", max: 2, el: "ice", preview: "status/frozen", apply: perk("frostBlade") },
  { id: "stormBlade", title: "폭풍 검", desc: (n) => `검 공격이 ${25 * n}% 확률로 감전 (감전된 적은 피해 일부가 주변으로 튐)`, rarity: "rare", max: 2, el: "bolt", preview: "lightning/electrified", apply: perk("stormBlade") },
  { id: "venomBlade", title: "맹독 검", desc: (n) => `검 공격이 독을 ${n}회 누적 (화염과 만나면 폭발)`, rarity: "rare", max: 2, el: "poison", preview: "status/poisoned", apply: perk("venomBlade") },
  { id: "flow", title: "검과 마법의 흐름", desc: (n) => `검이 적중할 때마다 모든 주문 대기 -${(0.12 * n).toFixed(2)}초`, rarity: "rare", max: 2, preview: "arcane/mana-burst", apply: perk("flow") },
  { id: "thorns", title: "가시 갑옷", desc: (n) => `피격 시 주변에 반격 피해 (${n}/2)`, rarity: "rare", max: 2, el: "earth", preview: "nature/thorns", apply: perk("thorns") },
  { id: "frostDash", title: "서리 질주", desc: (n) => `대시가 끝날 때 서리 폭발 (${n}/2)`, rarity: "rare", max: 2, el: "ice", preview: "ice/snowflake-burst", apply: perk("frostDash") },
  { id: "flameDash", title: "화염 질주", desc: () => `대시 경로에 불길을 남김`, rarity: "epic", max: 1, el: "fire", preview: "fire/flame-pillar", previewOpts: { height: 40 }, apply: perk("flameDash") },
  { id: "shockwave", title: "대지 가르기", desc: (n) => `세 번째 베기가 충격파를 일으킴 (${n}/2)`, rarity: "epic", max: 2, el: "earth", preview: "impacts/ground-slam", apply: perk("shockwave") },
  { id: "detonate", title: "영혼 폭발", desc: (n) => `처치한 적이 폭발해 주변에 피해 (${n}/2)`, rarity: "epic", max: 2, el: "arcane", preview: "explosions/implosion", apply: perk("detonate") },
  { id: "soulReap", title: "영혼 수확", desc: (n) => `처치 시 ${12 * n}% 확률로 생명의 구슬`, rarity: "rare", max: 2, preview: "spawn/soul-rise", apply: perk("soulReap") },
  { id: "berserk", title: "광전사", desc: () => `생명력 40% 이하일 때 모든 피해 +30%`, rarity: "epic", max: 1, preview: "status/rage", apply: perk("berserk") },
  { id: "critHeal", title: "피의 일격", desc: () => `치명타마다 생명력 1 회복`, rarity: "epic", max: 1, preview: "status/bleeding", apply: perk("critHeal") },
];

const taken = (p: Player, id: string) => p.perks.get("card:" + id) ?? 0;

function powerCard(p: Player, d: PowerDef): Card {
  const n = taken(p, d.id) + 1;
  return {
    id: "power:" + d.id,
    kind: "power",
    title: d.title,
    desc: d.desc(n),
    rarity: d.rarity,
    el: d.el,
    preview: d.preview,
    previewOpts: d.previewOpts,
    apply: (pl) => {
      pl.perks.set("card:" + d.id, taken(pl, d.id) + 1);
      d.apply(pl, n);
    },
  };
}

function skillCard(p: Player, id: string): Card {
  const s = SKILLS[id];
  return {
    id: "skill:" + id,
    kind: "skill",
    title: s.name,
    desc: s.desc(1),
    rarity: "rare",
    el: s.el,
    preview: SKILL_PREVIEW[id],
    apply: (pl) => {
      const slot = pl.skills.findIndex((x) => !x);
      if (slot >= 0) pl.skills[slot] = { id, lvl: 1, cd: 0 };
    },
  };
  void p;
}

function rankCard(p: Player, i: number): Card {
  const slot = p.skills[i]!;
  const s = SKILLS[slot.id];
  return {
    id: "rank:" + slot.id,
    kind: "rank",
    title: `${s.name} Lv.${slot.lvl + 1}`,
    desc: s.desc(slot.lvl + 1),
    rarity: slot.lvl + 1 >= 3 ? "epic" : "rare",
    el: s.el,
    preview: SKILL_PREVIEW[slot.id],
    apply: (pl) => {
      const sl = pl.skills.find((x) => x && x.id === slot.id);
      if (sl) sl.lvl++;
    },
  };
}

/** The effect a spell's card shows. */
export const SKILL_PREVIEW: Record<string, string> = {
  fireball: "fire/fireball",
  iceLance: "ice/ice-lance",
  chainLightning: "lightning/chain-lightning",
  flamePillar: "fire/flame-pillar",
  frostNova: "ice/frost-nova",
  lightningStrike: "lightning/lightning-strike",
  meteor: "fire/meteor",
  smite: "holy/smite",
  heal: "holy/heal",
  tendrils: "shadow/shadow-tendrils",
  blackHole: "shadow/black-hole",
  earthSpike: "nature/earth-spike",
  poisonCloud: "nature/poison-cloud",
  spinSlash: "melee/spin-slash",
  arcaneMissiles: "arcane/arcane-orb",
  thunderclap: "lightning/thunderclap",
  starfall: "arcane/star-fall",
};

/** Three cards for a reward of the given kind. */
export function offerCards(p: Player, kind: "skill" | "power" | "rare", R: Rand, unlocked: string[]): Card[] {
  const out: Card[] = [];
  const owned = new Set(p.skills.filter(Boolean).map((s) => s!.id));
  const free = p.skills.some((s) => !s);
  const skillPool = SKILL_IDS.filter((id) => !owned.has(id) && (SKILLS[id].starter || unlocked.includes(id) || true));
  const rankable = p.skills.map((s, i) => (s && s.lvl < 3 ? i : -1)).filter((i) => i >= 0);
  if (kind === "skill") {
    const pool = R.shuffle(free ? [...skillPool] : []);
    for (const id of pool.slice(0, 3)) out.push(skillCard(p, id));
    // no free slot, or few spells left: ranks fill the hand
    for (const i of R.shuffle([...rankable])) if (out.length < 3) out.push(rankCard(p, i));
  }
  if (kind === "power" || kind === "rare" || out.length < 3) {
    const powers = POWERS.filter((d) => taken(p, d.id) < d.max && (!d.needs || d.needs(p)));
    const w = (d: PowerDef) => (kind === "rare" ? (d.rarity === "common" ? 0.2 : d.rarity === "rare" ? 1 : 1.2) : d.rarity === "common" ? 1 : d.rarity === "rare" ? 0.7 : 0.3);
    const pool = [...powers];
    // a rank-up now and then among the powers
    if (kind !== "skill" && rankable.length && R.chance(0.45)) out.push(rankCard(p, R.pick(rankable)));
    while (out.length < 3 && pool.length) {
      const d = R.weighted(pool.map((x) => [x, w(x)] as const));
      pool.splice(pool.indexOf(d), 1);
      out.push(powerCard(p, d));
    }
  }
  return out.slice(0, 3);
}
