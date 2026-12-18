import { describe, it, expect } from "vitest";
import { Rand, wrapAngle, clamp } from "../src/engine/util";
import { offerCards, POWERS } from "../src/game/upgrades";
import { SKILLS, SKILL_IDS } from "../src/game/skills";

const fakePlayer = (skills: ({ id: string; lvl: number } | null)[]) =>
  ({ skills: skills.map((s) => (s ? { ...s, cd: 0 } : null)), perks: new Map<string, number>() }) as any;

describe("Rand", () => {
  it("is deterministic for a seed", () => {
    const a = new Rand(1234), b = new Rand(1234);
    for (let i = 0; i < 50; i++) expect(a.next()).toBe(b.next());
  });
  it("stays in range", () => {
    const r = new Rand(7);
    for (let i = 0; i < 500; i++) {
      const v = r.int(3, 9);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(9);
    }
  });
  it("shuffles without losing items", () => {
    const r = new Rand(99);
    const xs = [1, 2, 3, 4, 5, 6];
    expect(r.shuffle([...xs]).sort()).toEqual(xs);
  });
});

describe("math helpers", () => {
  it("wraps angles into -PI..PI", () => {
    expect(Math.abs(wrapAngle(Math.PI * 3))).toBeCloseTo(Math.PI);
    expect(wrapAngle(0.5)).toBeCloseTo(0.5);
  });
  it("clamps", () => {
    expect(clamp(2)).toBe(1);
    expect(clamp(-1, 0, 5)).toBe(0);
  });
});

describe("skills data", () => {
  it("has at least 12 spells, each with a cooldown and an element", () => {
    expect(SKILL_IDS.length).toBeGreaterThanOrEqual(12);
    for (const id of SKILL_IDS) {
      expect(SKILLS[id].cd).toBeGreaterThan(0);
      expect(SKILLS[id].el).toBeTruthy();
    }
  });
});

describe("offerCards", () => {
  it("offers three new spells when a slot is free", () => {
    const p = fakePlayer([{ id: "fireball", lvl: 1 }, null, null, null]);
    const cards = offerCards(p, "skill", new Rand(5), []);
    expect(cards.length).toBe(3);
    const ids = cards.map((c: any) => c.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids).not.toContain("skill:fireball");
  });
  it("offers ranks or powers when all slots are full", () => {
    const p = fakePlayer(["fireball", "iceLance", "chainLightning", "meteor"].map((id) => ({ id, lvl: 1 })));
    const cards = offerCards(p, "skill", new Rand(5), []);
    expect(cards.length).toBe(3);
    for (const c of cards as any[]) expect(String(c.id)).not.toMatch(/^skill:/);
  });
  it("is deterministic for a seed", () => {
    const p = fakePlayer([{ id: "fireball", lvl: 1 }, null, null, null]);
    const a = offerCards(p, "power", new Rand(42), []).map((c: any) => c.id);
    const b = offerCards(p, "power", new Rand(42), []).map((c: any) => c.id);
    expect(a).toEqual(b);
  });
  it("has a healthy pool of powers", () => {
    expect(POWERS.length).toBeGreaterThanOrEqual(20);
  });
});
